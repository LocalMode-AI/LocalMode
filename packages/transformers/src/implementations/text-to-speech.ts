/**
 * Transformers Text-to-Speech Model Implementation
 *
 * Implements TextToSpeechModel interface using Transformers.js.
 * Routes Kokoro models to a dedicated phonemizer-backed path for
 * dramatically better pronunciation; non-Kokoro models (SpeechT5,
 * MMS-TTS/VITS) use the generic pipeline.
 *
 * @packageDocumentation
 */

import type {
  TextToSpeechModel,
} from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { fetchModelFile, installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';
import { isKokoroModel, kokoroSynthesize, getKokoroVoiceIds } from './kokoro-tts.js';
import { KOKORO_DEFAULT_VOICE } from '../kokoro-voices.js';

/** The voice of SpeechT5: a file of 512 numbers that describe one speaker. */
const SPEECHT5_SPEAKER_URL =
  'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin';

/** SpeechT5 speaks at 16 kHz. */
const SPEECHT5_SAMPLE_RATE = 16000;

/** Speaks one text. */
type Speaker = (text: string) => Promise<{ audio: Float32Array; sampling_rate: number }>;

/**
 * Text-to-speech model implementation using Transformers.js
 */
export class TransformersTextToSpeechModel implements TextToSpeechModel {
  readonly modelId: string;
  readonly provider = 'transformers';
  readonly sampleRate: number;
  readonly voices: string[];

  private readonly isKokoro: boolean;
  private speaker: Speaker | null = null;
  private loadPromise: Promise<Speaker> | null = null;

  constructor(
    private baseModelId: string,
    private settings: {
      device?: TransformersDevice;
      revision?: string;
      quantized?: boolean;
      sampleRate?: number;
      onProgress?: (progress: ModelLoadProgress) => void;
    } = {}
  ) {
    this.modelId = `transformers:${baseModelId}`;
    this.isKokoro = isKokoroModel(baseModelId);

    if (this.isKokoro) {
      this.sampleRate = 24000;
      this.voices = getKokoroVoiceIds();
    } else {
      this.sampleRate = settings.sampleRate ?? 16000;
      this.voices = [];
    }
  }

  private async loadSpeaker(): Promise<Speaker> {
    if (this.speaker) {
      return this.speaker;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(
      async () => (this.speaker = await this.createSpeaker()),
      () => {
        this.loadPromise = null;
      }
    );

    return this.loadPromise;
  }

  private async createSpeaker(): Promise<Speaker> {
    const { pipeline, env } = await import('@huggingface/transformers');

    env.backends.onnx.logLevel = 'error';
    installResilientModelCache(env);

    const source = {
      revision: this.settings.revision ?? 'main',
      progress_callback: this.settings.onProgress,
    };
    const weights = {
      device: this.settings.device ?? 'wasm',
      dtype: this.settings.quantized === true ? ('q8' as const) : ('fp32' as const),
    };

    if (this.baseModelId.toLowerCase().includes('speecht5')) {
      return this.createSpeechT5Speaker(source, weights);
    }

    const pipe = await pipeline('text-to-speech', this.baseModelId, { ...weights, ...source });
    return async (text) => {
      const output = await pipe(text);
      return {
        audio: (output as { audio: Float32Array }).audio,
        sampling_rate: output.sampling_rate || this.sampleRate,
      };
    };
  }

  /**
   * Load SpeechT5 without the speech pipeline of Transformers.js 4.2, which runs it as
   * a model that needs no speaker, and cuts its one-dimensional output to no samples.
   */
  private async createSpeechT5Speaker(
    source: { revision: string; progress_callback?: (progress: ModelLoadProgress) => void },
    weights: { device: TransformersDevice; dtype: 'q8' | 'fp32' }
  ): Promise<Speaker> {
    const { AutoTokenizer, SpeechT5ForTextToSpeech, SpeechT5HifiGan, Tensor, env } = await import(
      '@huggingface/transformers'
    );

    const [tokenizer, model, vocoder, voice] = await Promise.all([
      AutoTokenizer.from_pretrained(this.baseModelId, source),
      SpeechT5ForTextToSpeech.from_pretrained(this.baseModelId, {
        device: weights.device,
        // The 8-bit decoder does not speak the words of the text.
        dtype: { encoder_model: weights.dtype, decoder_model_merged: 'fp32' },
        ...source,
      }),
      SpeechT5HifiGan.from_pretrained('Xenova/speecht5_hifigan', {
        device: weights.device,
        dtype: 'fp32',
        progress_callback: source.progress_callback,
      }),
      fetchModelFile(env, SPEECHT5_SPEAKER_URL),
    ]);
    if (!voice.ok) {
      throw new Error(`Failed to download the SpeechT5 speaker file (HTTP ${voice.status}).`);
    }
    const values = new Float32Array(await voice.arrayBuffer());

    return async (text) => {
      const { input_ids } = tokenizer(text, { truncation: true });
      const { waveform } = await (model as InstanceType<typeof SpeechT5ForTextToSpeech>).generate_speech(
        input_ids,
        new Tensor('float32', values, [1, values.length]),
        { vocoder }
      );
      return { audio: waveform!.data as Float32Array, sampling_rate: SPEECHT5_SAMPLE_RATE };
    };
  }

  async doSynthesize(options: {
    text: string;
    voice?: string;
    speed?: number;
    pitch?: number;
    abortSignal?: AbortSignal;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    audio: Blob;
    sampleRate: number;
    usage: {
      characterCount: number;
      durationMs: number;
    };
  }> {
    const { text, voice, speed, abortSignal, providerOptions } = options;

    abortSignal?.throwIfAborted();

    if (this.isKokoro) {
      return this.synthesizeKokoro(text, voice, speed, abortSignal, providerOptions);
    }

    return this.synthesizeGeneric(text, abortSignal);
  }

  private async synthesizeKokoro(
    text: string,
    voice: string | undefined,
    speed: number | undefined,
    abortSignal: AbortSignal | undefined,
    providerOptions: Record<string, Record<string, unknown>> | undefined,
  ): Promise<{
    audio: Blob;
    sampleRate: number;
    usage: { characterCount: number; durationMs: number };
  }> {
    const startTime = Date.now();
    const kokoroOpts = providerOptions?.kokoro ?? {};
    const dtype = (kokoroOpts.dtype as string) ?? 'q8';

    const result = await kokoroSynthesize({
      modelId: this.baseModelId,
      text,
      voice: voice ?? KOKORO_DEFAULT_VOICE,
      speed: speed ?? 1.0,
      dtype: dtype as 'q8' | 'fp16' | 'fp32' | 'q4' | 'q4f16',
      device: this.settings.device ?? 'wasm',
      abortSignal,
      onProgress: this.settings.onProgress,
      revision: this.settings.revision,
    });

    const wavBlob = this.floatToWav(result.audio, result.sampleRate);

    return {
      audio: wavBlob,
      sampleRate: result.sampleRate,
      usage: {
        characterCount: text.length,
        durationMs: Date.now() - startTime,
      },
    };
  }

  private async synthesizeGeneric(
    text: string,
    abortSignal: AbortSignal | undefined,
  ): Promise<{
    audio: Blob;
    sampleRate: number;
    usage: { characterCount: number; durationMs: number };
  }> {
    const startTime = Date.now();
    const speak = await this.loadSpeaker();

    abortSignal?.throwIfAborted();

    const { audio, sampling_rate: samplingRate } = await speak(text);

    const wavBlob = this.floatToWav(audio, samplingRate);

    return {
      audio: wavBlob,
      sampleRate: samplingRate,
      usage: {
        characterCount: text.length,
        durationMs: Date.now() - startTime,
      },
    };
  }

  private floatToWav(audioData: Float32Array, sampleRate: number): Blob {
    const numChannels = 1;
    const bitsPerSample = 16;
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataSize = audioData.length * bytesPerSample;
    const headerSize = 44;
    const totalSize = headerSize + dataSize;

    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);

    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, totalSize - 8, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    const offset = 44;
    for (let i = 0; i < audioData.length; i++) {
      const sample = Math.max(-1, Math.min(1, audioData[i]));
      view.setInt16(offset + i * 2, sample * 0x7fff, true);
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }
}

/**
 * Create a text-to-speech model using Transformers.js
 */
export function createTextToSpeechModel(
  modelId: string,
  settings?: ModelSettings & { sampleRate?: number }
): TransformersTextToSpeechModel {
  return new TransformersTextToSpeechModel(modelId, settings);
}

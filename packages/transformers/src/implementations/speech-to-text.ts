/**
 * Transformers Speech-to-Text Model Implementation
 *
 * Implements SpeechToTextModel interface using Transformers.js
 *
 * @packageDocumentation
 */

import type {
  SpeechToTextModel,
  AudioInput,
  TranscriptionSegment,
  AudioUsage,
} from '@localmode/core';
import type { ModelSettings, TransformersDevice, ModelLoadProgress } from '../types.js';
import { encoderDecoderWeights } from '../quantized-options.js';
import { installResilientModelCache } from '../resilient-cache.js';
import { retryableLoad } from '../retryable-load.js';

// Dynamic import types
type AutomaticSpeechRecognitionPipeline = Awaited<
  ReturnType<typeof import('@huggingface/transformers').pipeline<'automatic-speech-recognition'>>
>;

/**
 * Speech-to-text model implementation using Transformers.js (Whisper)
 */
export class TransformersSpeechToTextModel implements SpeechToTextModel {
  readonly modelId: string;
  readonly provider = 'transformers';
  readonly languages = [
    'en',
    'zh',
    'de',
    'es',
    'ru',
    'ko',
    'fr',
    'ja',
    'pt',
    'tr',
    'pl',
    'ca',
    'nl',
    'ar',
    'sv',
    'it',
    'id',
    'hi',
    'fi',
    'vi',
    'he',
    'uk',
    'el',
    'ms',
    'cs',
    'ro',
    'da',
    'hu',
    'ta',
    'no',
    'th',
    'ur',
    'hr',
    'bg',
    'lt',
    'la',
    'mi',
    'ml',
    'cy',
    'sk',
    'te',
    'fa',
    'lv',
    'bn',
    'sr',
    'az',
    'sl',
    'kn',
    'et',
    'mk',
    'br',
    'eu',
    'is',
    'hy',
    'ne',
    'mn',
    'bs',
    'kk',
    'sq',
    'sw',
    'gl',
    'mr',
    'pa',
    'si',
    'km',
    'sn',
    'yo',
    'so',
    'af',
    'oc',
    'ka',
    'be',
    'tg',
    'sd',
    'gu',
    'am',
    'yi',
    'lo',
    'uz',
    'fo',
    'ht',
    'ps',
    'tk',
    'nn',
    'mt',
    'sa',
    'lb',
    'my',
    'bo',
    'tl',
    'mg',
    'as',
    'tt',
    'haw',
    'ln',
    'ha',
    'ba',
    'jw',
    'su',
  ];

  private pipeline: AutomaticSpeechRecognitionPipeline | null = null;
  private loadPromise: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

  constructor(
    private baseModelId: string,
    private settings: {
      device?: TransformersDevice;
      revision?: string;
      quantized?: boolean;
      onProgress?: (progress: ModelLoadProgress) => void;
    } = {}
  ) {
    this.modelId = `transformers:${baseModelId}`;
  }

  private async loadPipeline(): Promise<AutomaticSpeechRecognitionPipeline> {
    if (this.pipeline) {
      return this.pipeline;
    }

    if (this.loadPromise) {
      return this.loadPromise;
    }

    this.loadPromise = retryableLoad(async () => {
      const { pipeline, env } = await import('@huggingface/transformers');

      // Suppress ONNX runtime warnings — both the JS-side `logLevel`
      // (used by the loader) AND the C++/WASM-side `logSeverityLevel`
      // (3 = ERROR, 4 = FATAL) that emits the noisy
      // `[W:onnxruntime:, session_state.cc:1280 VerifyEachNodeIsAssignedToAnEp]`
      // verbose mixed-EP warnings on every WebGPU/WASM split inference.
      env.backends.onnx.logLevel = 'error';
      installResilientModelCache(env);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (env.backends.onnx as any).logSeverityLevel = 3;
      if (env.backends.onnx.wasm) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (env.backends.onnx.wasm as any).logLevel = 'error';
      }

      // Pass an explicit `dtype` even on the default path — Transformers.js
      // logs "dtype not specified for ..." when it's undefined and falls
      // back to fp32 anyway. Whisper-style encoder/decoder + Moonshine
      // single-model both accept the string form; it's applied to every
      // sub-model. Using fp32 by default preserves accuracy.
      const pipe = await pipeline('automatic-speech-recognition', this.baseModelId, {
        device: this.settings.device ?? 'auto',
        ...encoderDecoderWeights(this.settings.quantized),
        revision: this.settings.revision ?? 'main',
        progress_callback: this.settings.onProgress,
      });

      this.pipeline = pipe;
      return pipe;
    }, () => {
      this.loadPromise = null;
    });

    return this.loadPromise;
  }

  // Track object URLs for cleanup
  private objectUrls: string[] = [];

  /**
   * Convert Float32Array PCM samples to a WAV blob URL.
   * This ensures transformers.js correctly interprets the audio format.
   */
  private createWavUrl(samples: Float32Array, sampleRate: number = 16000): string {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    // WAV header
    const writeString = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, samples.length * 2, true);

    // Convert Float32 to Int16
    let offset = 44;
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    this.objectUrls.push(url);
    return url;
  }

  /**
   * Convert AudioInput to a format Transformers.js can process.
   * For raw PCM samples, converts to WAV URL to ensure correct interpretation.
   */
  private async prepareAudio(audio: AudioInput): Promise<string> {
    // Float32Array - convert to WAV URL for reliable processing
    if (audio instanceof Float32Array) {
      return this.createWavUrl(audio, 16000);
    }

    // For Blob/ArrayBuffer, decode via AudioContext then convert to WAV.
    // This ensures WebM, OGG, and other browser-recorded formats are properly
    // decoded to PCM before Whisper processes them (avoids hallucination).
    if (audio instanceof Blob || audio instanceof ArrayBuffer) {
      const arrayBuffer = audio instanceof Blob ? await audio.arrayBuffer() : audio;
      const pcmSamples = await this.decodeToFloat32(arrayBuffer);
      return this.createWavUrl(pcmSamples, 16000);
    }

    // If it's a URL string, return as-is
    return audio as string;
  }

  /**
   * Decode an audio ArrayBuffer to mono Float32Array at 16kHz using AudioContext.
   * Handles WebM, OGG, MP3, WAV, and other browser-supported formats.
   */
  private async decodeToFloat32(arrayBuffer: ArrayBuffer): Promise<Float32Array> {
    const audioContext = new (globalThis.AudioContext || (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({
      sampleRate: 16000,
    });

    try {
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      // Get mono channel data (use first channel)
      const channelData = audioBuffer.getChannelData(0);

      // If AudioContext resampled to 16kHz, use directly
      if (audioBuffer.sampleRate === 16000) {
        return channelData;
      }

      // Manual resample to 16kHz
      const ratio = audioBuffer.sampleRate / 16000;
      const newLength = Math.floor(channelData.length / ratio);
      const resampled = new Float32Array(newLength);
      for (let i = 0; i < newLength; i++) {
        resampled[i] = channelData[Math.floor(i * ratio)];
      }
      return resampled;
    } finally {
      await audioContext.close();
    }
  }

  /**
   * Cleanup any created Object URLs
   */
  private cleanupObjectUrls(): void {
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls = [];
  }

  async doTranscribe(options: {
    audio: AudioInput;
    language?: string;
    task?: 'transcribe' | 'translate';
    returnTimestamps?: boolean | 'word';
    abortSignal?: AbortSignal;
    headers?: Record<string, string>;
    providerOptions?: Record<string, Record<string, unknown>>;
  }): Promise<{
    text: string;
    segments?: TranscriptionSegment[];
    language?: string;
    usage: AudioUsage;
  }> {
    const { audio, language, task, returnTimestamps, abortSignal } = options;
    const startTime = Date.now();

    abortSignal?.throwIfAborted();

    const pipe = await this.loadPipeline();

    abortSignal?.throwIfAborted();

    const preparedAudio = await this.prepareAudio(audio);

    abortSignal?.throwIfAborted();

    try {
      // Build pipeline options
      const pipelineOptions: Record<string, unknown> = {
        return_timestamps: returnTimestamps ?? false,
      };

      if (returnTimestamps === 'word') {
        pipelineOptions.return_timestamps = 'word';
      }

      // English-only Whisper checkpoints (e.g. whisper-tiny.en) reject BOTH
      // `language` and `task`: Transformers.js throws "Cannot specify `task`
      // or `language` for an English-only model" (_retrieve_init_tokens).
      // Mirror the exact signal the library uses — `generation_config
      // .is_multilingual` — and only apply the defaults to multilingual
      // models. For English-only models, drop redundant values ('en' /
      // 'transcribe') and pass anything else through so Transformers.js
      // surfaces its own descriptive error.
      const generationConfig = (
        pipe.model as unknown as { generation_config?: { is_multilingual?: boolean } }
      ).generation_config;
      if (generationConfig?.is_multilingual === true) {
        // Default to English to avoid multilingual hallucination on short/noisy clips
        pipelineOptions.language = language ?? 'en';
        pipelineOptions.task = task ?? 'transcribe';
      } else {
        if (language && language !== 'en') pipelineOptions.language = language;
        if (task && task !== 'transcribe') pipelineOptions.task = task;
      }

      const output = await pipe(preparedAudio, pipelineOptions);

      // Output format depends on options
      // Without timestamps: { text: string }
      // With timestamps: { text: string, chunks: Array<{ text, timestamp }> }
      const result = output as {
        text: string;
        chunks?: Array<{ text: string; timestamp: [number, number] }>;
      };

      let segments: TranscriptionSegment[] | undefined;

      if (result.chunks && result.chunks.length > 0) {
        segments = result.chunks.map((chunk) => ({
          text: chunk.text,
          start: chunk.timestamp[0],
          end: chunk.timestamp[1],
        }));
      }

      // Estimate audio duration from segments or from original audio
      let audioDurationSec = 0;
      if (segments && segments.length > 0) {
        audioDurationSec = segments[segments.length - 1].end;
      } else if (audio instanceof Float32Array) {
        // Original audio at 16kHz sample rate
        audioDurationSec = audio.length / 16000;
      }

      return {
        text: result.text.trim(),
        segments,
        language,
        usage: {
          audioDurationSec,
          durationMs: Date.now() - startTime,
        },
      };
    } finally {
      // Clean up any Object URLs we created
      this.cleanupObjectUrls();
    }
  }
}

/**
 * Create a speech-to-text model using Transformers.js
 */
export function createSpeechToTextModel(
  modelId: string,
  settings?: ModelSettings
): TransformersSpeechToTextModel {
  return new TransformersSpeechToTextModel(modelId, settings);
}

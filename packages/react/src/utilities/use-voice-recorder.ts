/**
 * @file use-voice-recorder.ts
 * @description Hook for managing MediaRecorder lifecycle (start/stop recording)
 */

import { useState, useRef, useEffect } from 'react';
import type { AppError } from '../core/app-error.js';

const IS_SERVER = typeof window === 'undefined';

/** Default MIME type preference order */
const DEFAULT_MIME_TYPE = 'audio/webm;codecs=opus';
const FALLBACK_MIME_TYPE = 'audio/webm';

/** Options for the useVoiceRecorder hook */
export interface UseVoiceRecorderOptions {
  /** Preferred MIME type for recording (default: 'audio/webm;codecs=opus') */
  mimeType?: string;
  /**
   * Specific audio input device to record from (a `deviceId` from
   * `navigator.mediaDevices.enumerateDevices()`). Forwarded to
   * `getUserMedia` as `{ deviceId: { exact: deviceId } }` so the selected
   * microphone is actually used — recording fails (with `error` set) if
   * the device is unavailable rather than silently falling back.
   */
  deviceId?: string;
  /**
   * Additional audio track constraints merged into the `getUserMedia`
   * request (e.g. `{ echoCancellation: true }`). When `deviceId` is also
   * provided it takes precedence over any `constraints.deviceId`.
   */
  constraints?: MediaTrackConstraints;
}

/** Return type from useVoiceRecorder */
export interface UseVoiceRecorderReturn {
  /** Whether audio is currently being recorded */
  isRecording: boolean;
  /** The live MediaStream while recording, null otherwise */
  stream: MediaStream | null;
  /** Error from recording (e.g., permission denied) */
  error: AppError | null;
  /**
   * Start recording audio from the microphone. Does nothing while a recording
   * is running; a second call before the permission is granted replaces the first.
   */
  startRecording: () => Promise<void>;
  /**
   * Stop recording and return the audio blob. Before the microphone permission
   * is answered this cancels the start and returns null: a microphone granted
   * later is released at once.
   */
  stopRecording: () => Promise<Blob | null>;
  /**
   * Current input volume as RMS in [0, 1]. Returns 0 when not recording.
   * The backing AnalyserNode is created lazily on the first call while
   * recording and torn down on stop/unmount — call this from a
   * `requestAnimationFrame` loop to drive level meters.
   */
  getVolume: () => number;
  /** Clear the error state */
  clearError: () => void;
}

/**
 * Hook for managing MediaRecorder lifecycle.
 *
 * Handles microphone permission, device selection, MIME type negotiation,
 * recording start/stop, live volume metering, and cleanup on unmount.
 * Pairs naturally with `useTranscribe`.
 *
 * @param options - Optional MIME type / device / constraint configuration
 * @returns Recording state and controls
 *
 * @example
 * ```tsx
 * import { useVoiceRecorder, useTranscribe } from '@localmode/react';
 *
 * function VoiceInput() {
 *   const recorder = useVoiceRecorder({ deviceId: selectedMicId });
 *   const transcriber = useTranscribe({ model });
 *
 *   const handleStop = async () => {
 *     const blob = await recorder.stopRecording();
 *     if (blob) await transcriber.execute(blob);
 *   };
 *
 *   return (
 *     <button onClick={recorder.isRecording ? handleStop : recorder.startRecording}>
 *       {recorder.isRecording ? 'Stop' : 'Record'}
 *     </button>
 *   );
 * }
 * ```
 */
export function useVoiceRecorder(
  options?: UseVoiceRecorderOptions
): UseVoiceRecorderReturn {
  const [isRecording, setRecording] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  // Raised by every start, stop and unmount. A start whose number is no longer
  // the current one must release the microphone it receives.
  const sessionRef = useRef(0);

  // Lazy volume-metering plumbing — created on first getVolume() while
  // recording, torn down on stop/unmount.
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const volumeBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  /** Tear down the analyser graph and close the owned AudioContext. */
  const teardownAnalyser = () => {
    try {
      sourceRef.current?.disconnect();
    } catch {
      // ignore — node may already be disconnected
    }
    sourceRef.current = null;
    analyserRef.current = null;
    volumeBufferRef.current = null;
    const ctx = audioContextRef.current;
    audioContextRef.current = null;
    if (ctx && ctx.state !== 'closed') {
      void Promise.resolve(ctx.close()).catch(() => {
        // ignore close failures during teardown
      });
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionRef.current += 1;
      teardownAnalyser();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.stream.getTracks().forEach(track => track.stop());
        recorder.stop();
      }
      mediaRecorderRef.current = null;
      streamRef.current = null;
    };
     
  }, []);

  const startRecording = async () => {
    if (IS_SERVER || !mountedRef.current) return;

    const active = mediaRecorderRef.current;
    if (active && active.state !== 'inactive') return;

    const session = ++sessionRef.current;
    setError(null);

    let mediaStream: MediaStream | null = null;
    try {
      // Build the audio constraint: explicit deviceId wins over any
      // constraints.deviceId; without either we keep the simple `true`.
      const { deviceId, constraints } = options ?? {};
      const audio: MediaStreamConstraints['audio'] =
        deviceId || constraints
          ? {
              ...constraints,
              ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            }
          : true;

      mediaStream = await navigator.mediaDevices.getUserMedia({ audio });

      if (session !== sessionRef.current) {
        mediaStream.getTracks().forEach(track => track.stop());
        return;
      }

      // Determine supported MIME type
      const preferredType = options?.mimeType ?? DEFAULT_MIME_TYPE;
      const mimeType =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(preferredType)
          ? preferredType
          : FALLBACK_MIME_TYPE;

      const mediaRecorder = new MediaRecorder(mediaStream, { mimeType });
      const chunks: Blob[] = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = chunks;
      streamRef.current = mediaStream;
      setStream(mediaStream);
      setRecording(true);
    } catch (err) {
      // Release the microphone if we acquired it before failing.
      mediaStream?.getTracks().forEach(track => track.stop());

      // Stopped, replaced or unmounted in the meantime: nothing to report.
      if (session !== sessionRef.current) return;

      const isDenied =
        err instanceof DOMException && err.name === 'NotAllowedError';
      setError({
        message: isDenied
          ? 'Microphone access denied. Please allow microphone access in your browser settings.'
          : 'Failed to start recording. Please check your microphone.',
        recoverable: true,
      });
    }
  };

  const stopRecording = (): Promise<Blob | null> => {
    if (IS_SERVER) return Promise.resolve(null);

    // Cancels a start that still waits for the microphone permission.
    sessionRef.current += 1;

    return new Promise((resolve) => {
      const mediaRecorder = mediaRecorderRef.current;
      if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        teardownAnalyser();
        streamRef.current = null;
        if (mountedRef.current) {
          setRecording(false);
          setStream(null);
        }
        resolve(null);
        return;
      }

      const chunks = chunksRef.current;
      mediaRecorder.onstop = () => {
        // Stop all tracks to release the microphone
        mediaRecorder.stream.getTracks().forEach(track => track.stop());

        // A new recording may have begun before this event; it keeps its state.
        if (mediaRecorderRef.current === mediaRecorder) {
          teardownAnalyser();
          chunksRef.current = [];
          mediaRecorderRef.current = null;
          streamRef.current = null;
          if (mountedRef.current) {
            setRecording(false);
            setStream(null);
          }
        }
        resolve(chunks.length > 0 ? new Blob(chunks, { type: mediaRecorder.mimeType }) : null);
      };

      mediaRecorder.stop();
    });
  };

  const getVolume = (): number => {
    if (IS_SERVER) return 0;

    const activeStream = streamRef.current;
    if (!activeStream) return 0;

    // Lazily build AudioContext → MediaStreamSource → AnalyserNode once
    // per recording session.
    let analyser = analyserRef.current;
    if (!analyser) {
      const Ctor =
        (globalThis as { AudioContext?: typeof AudioContext }).AudioContext ??
        (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return 0;

      try {
        const ctx = new Ctor();
        const source = ctx.createMediaStreamSource(activeStream);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);

        audioContextRef.current = ctx;
        sourceRef.current = source;
        analyserRef.current = analyser;
        volumeBufferRef.current = new Uint8Array(analyser.fftSize);
      } catch {
        return 0;
      }
    }

    const buffer = volumeBufferRef.current;
    if (!buffer) return 0;

    analyser.getByteTimeDomainData(buffer);

    // RMS over the time-domain samples (0–255 centered at 128) → [0, 1].
    let sumSquares = 0;
    for (let i = 0; i < buffer.length; i++) {
      const v = (buffer[i] - 128) / 128;
      sumSquares += v * v;
    }
    return Math.min(1, Math.sqrt(sumSquares / buffer.length));
  };

  const clearError = () => setError(null);

  if (IS_SERVER) {
    return {
      isRecording: false,
      stream: null,
      error: null,
      startRecording: async () => {},
      stopRecording: async () => null,
      getVolume: () => 0,
      clearError: () => {},
    };
  }

  return { isRecording, stream, error, startRecording, stopRecording, getVolume, clearError };
}

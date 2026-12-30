/**
 * @file use-live-microphone-release.test.ts
 * @description useLiveTranscribe and useTurnTaker over the real core
 * transcriber: a microphone that is granted after stop, dispose or unmount is
 * released at once.
 *
 * BOUNDARY NOTE: jsdom has no microphone and no Web Audio. `getUserMedia` is a
 * promise the test settles by hand (the permission prompt), and the
 * AudioContext and the VAD provider do nothing. The hooks and
 * createLiveTranscriber()/createTurnTaker() run unmodified.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  createLiveTranscriber,
  createMockLanguageModel,
  createMockSpeechToTextModel,
  createMockTextToSpeechModel,
} from '@localmode/core';
import type { VADProvider } from '@localmode/core';
import { useLiveTranscribe } from '../src/hooks/use-live-transcribe.js';
import { useTurnTaker } from '../src/hooks/use-turn-taker.js';

class FakeTrack extends EventTarget {
  readyState: 'live' | 'ended' = 'live';
  muted = false;
  enabled = true;
  label = 'fake';
  getSettings() {
    return {};
  }
  stop() {
    this.readyState = 'ended';
  }
}

function createFakeStream() {
  const track = new FakeTrack();
  return {
    track,
    stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream,
  };
}

class FakeAudioContext {
  state = 'running';
  destination = {};
  createMediaStreamSource() {
    return { connect() {}, disconnect() {} };
  }
  async resume() {}
  async close() {
    this.state = 'closed';
  }
}

const vad: VADProvider = {
  provider: 'test',
  frameSize: 512,
  sampleRate: 16000,
  start: async () => {},
  stop: async () => {},
  dispose: async () => {},
  processFrame: () => {},
};

interface PendingRequest {
  grant: (stream: MediaStream) => void;
  deny: (error: unknown) => void;
}
let requests: PendingRequest[];

beforeEach(() => {
  requests = [];
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      getUserMedia: () =>
        new Promise<MediaStream>((grant, deny) => {
          requests.push({ grant, deny });
        }),
    },
    configurable: true,
  });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('ScriptProcessorNode', class {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Wait until the hook has asked the browser for the microphone `count` times. */
async function microphoneAsked(count: number): Promise<void> {
  await act(async () => {
    await vi.waitFor(() => expect(requests).toHaveLength(count));
  });
}

function renderLive() {
  const model = createMockSpeechToTextModel();
  return renderHook(() => useLiveTranscribe({ model, vad }));
}

describe('useLiveTranscribe releases a microphone that arrives late', () => {
  it.each(['stop', 'dispose'] as const)('after %s()', async (method) => {
    const { result } = renderLive();
    const { track, stream } = createFakeStream();

    let started!: Promise<void>;
    act(() => {
      started = result.current.start();
    });
    await microphoneAsked(1);
    await act(async () => {
      await result.current[method]();
      requests[0].grant(stream);
      await started;
    });

    expect(track.readyState).toBe('ended');
    expect(result.current.isListening).toBe(false);
  });

  it('after unmount', async () => {
    const { result, unmount } = renderLive();
    const { track, stream } = createFakeStream();

    let started!: Promise<void>;
    act(() => {
      started = result.current.start();
    });
    await microphoneAsked(1);
    unmount();
    await act(async () => {
      requests[0].grant(stream);
      await started;
    });

    expect(track.readyState).toBe('ended');
  });

  it('does not ask for the microphone when started after unmount', async () => {
    const { result, unmount } = renderLive();
    unmount();

    void result.current.start();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(requests).toHaveLength(0);
  });

  it('ignores a denial that arrives after stop()', async () => {
    const { result } = renderLive();

    let started!: Promise<void>;
    act(() => {
      started = result.current.start();
    });
    await microphoneAsked(1);
    await act(async () => {
      await result.current.stop();
      requests[0].deny(new DOMException('denied', 'NotAllowedError'));
      await expect(started).resolves.toBeUndefined();
    });
    expect(result.current.error).toBeNull();
  });

  it('listens normally in the next session', async () => {
    const { result } = renderLive();
    const first = createFakeStream();
    const second = createFakeStream();

    let firstStart!: Promise<void>;
    let secondStart!: Promise<void>;
    act(() => {
      firstStart = result.current.start();
    });
    await microphoneAsked(1);
    await act(async () => {
      await result.current.stop();
    });
    act(() => {
      secondStart = result.current.start();
    });
    await microphoneAsked(2);
    await act(async () => {
      requests[1].grant(second.stream);
      await secondStart;
      requests[0].grant(first.stream);
      await firstStart;
    });

    expect(first.track.readyState).toBe('ended');
    expect(second.track.readyState).toBe('live');
    expect(result.current.isListening).toBe(true);

    await act(async () => {
      await result.current.dispose();
    });
    expect(second.track.readyState).toBe('ended');
  });

  it('opens one microphone for two starts in a row', async () => {
    const { result } = renderLive();
    const { track, stream } = createFakeStream();

    let starts!: Promise<void[]>;
    act(() => {
      starts = Promise.all([result.current.start(), result.current.start()]);
    });
    await microphoneAsked(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests).toHaveLength(1);

    await act(async () => {
      requests[0].grant(stream);
      await starts;
    });
    expect(result.current.isListening).toBe(true);
    await act(async () => {
      await result.current.dispose();
    });
    expect(track.readyState).toBe('ended');
  });
});

describe('useTurnTaker', () => {
  /** A turn-taker over a transcriber that already holds the microphone. */
  async function renderTurn() {
    const { track, stream } = createFakeStream();
    const pending = createLiveTranscriber({
      model: createMockSpeechToTextModel(),
      mode: 'open-mic',
      vad,
    });
    requests[0].grant(stream);
    const transcriber = await pending;
    const planner = createMockLanguageModel();
    const voice = createMockTextToSpeechModel();
    const hook = renderHook(() => useTurnTaker({ transcriber, planner, voice }));
    return { ...hook, track, transcriber };
  }

  it('stays stopped when stop() is called while start() is still preparing', async () => {
    const { result, transcriber, track } = await renderTurn();

    await act(async () => {
      const started = result.current.start();
      await result.current.stop();
      await started;
    });

    expect(transcriber.state).toBe('idle');
    expect(result.current.state).toBe('idle');

    // The caller's transcriber is still usable for the next session.
    await act(async () => {
      await result.current.start();
    });
    expect(transcriber.state).toBe('listening');
    expect(result.current.state).toBe('listening');
    await act(async () => {
      await result.current.dispose();
    });
    expect(track.readyState).toBe('ended');
  });

  it('releases the microphone when dispose() is called while start() is still preparing', async () => {
    const { result, track } = await renderTurn();

    await act(async () => {
      const started = result.current.start();
      await result.current.dispose();
      await started;
    });

    expect(track.readyState).toBe('ended');
  });

  it('releases the microphone when the component leaves while start() is still preparing', async () => {
    const { result, unmount, track } = await renderTurn();

    let started!: Promise<void>;
    act(() => {
      started = result.current.start();
    });
    unmount();
    await started;
    await vi.waitFor(() => expect(track.readyState).toBe('ended'));
  });
});

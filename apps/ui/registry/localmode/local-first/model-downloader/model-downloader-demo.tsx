'use client';

import { useEffect, useState } from 'react';

import { DownloadProgress, ModelDownloader } from './model-downloader';

/**
 * Demo for ModelDownloader / DownloadProgress. Animates a simulated download
 * from 0→100%, a short start-up, and then the ready state, to show the
 * "Downloading…" → "Starting the model…" → "Model ready" transition, plus a
 * standalone DownloadProgress bar and a cache-load card. No real model is downloaded here.
 */
export default function ModelDownloaderDemo() {
  // Past 1 the bytes are in and the simulated model starts; from 1.4 it is ready.
  const [elapsed, setElapsed] = useState(0);
  const fraction = Math.min(1, elapsed);
  const ready = elapsed >= 1.4;

  useEffect(() => {
    const id = setInterval(() => {
      setElapsed((t) => (t >= 2 ? 0 : t + 0.04));
    }, 200);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <ModelDownloader
        name="Llama 3.2 1B Instruct"
        size="808 MB"
        contextLength={8192}
        category="Chat"
        progress={fraction}
        ready={ready}
      />
      <ModelDownloader
        name="bge-small-en-v1.5"
        size="134 MB"
        contextLength={512}
        category="Embedding"
        progress={{ percent: 0.6, cached: true }}
      />
      <div className="flex flex-col gap-1.5">
        <p className="text-xs text-muted-foreground">
          Standalone <code className="font-mono">DownloadProgress</code> bar
        </p>
        <DownloadProgress value={fraction} complete={ready} />
      </div>
    </div>
  );
}

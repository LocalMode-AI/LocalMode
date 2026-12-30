// @vitest-environment jsdom
/**
 * @file model-download-states.test.ts
 * @description What the download cards tell the user: finished bytes are not a
 * finished load, so only an explicit `ready`/`complete` may say so.
 */
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { mount, type Mounted } from './_equivalence-dom';
import { DownloadProgress, ModelDownloader } from '@/registry/localmode/local-first/model-downloader/model-downloader';
import { ModelLoadingPanel } from '@/registry/localmode/local-first/model-loading-panel/model-loading-panel';

let view: Mounted;
afterEach(() => view.unmount());

const text = () => view.container.textContent ?? '';
const bar = () => view.container.querySelector('[role="progressbar"]')!;

describe('ModelDownloader', () => {
  it('does not call the model ready when all bytes are in but it has not started', async () => {
    view = await mount(createElement(ModelDownloader, { name: 'BGE small', progress: 1 }));
    expect(text()).not.toMatch(/ready/i);
    expect(text()).toContain('Starting the model…');
    expect(text()).toContain('100%');
    expect(bar().getAttribute('aria-valuenow')).toBe('100');
  });

  it('says "Model ready" once the caller reports ready', async () => {
    view = await mount(createElement(ModelDownloader, { name: 'BGE small', progress: 1, ready: true }));
    expect(text()).toContain('Model ready');
    expect(text()).not.toContain('Starting the model…');
  });

  it('says what it is doing while bytes arrive, from the network or the cache', async () => {
    view = await mount(createElement(ModelDownloader, { name: 'BGE small', progress: 0.42 }));
    expect(text()).toContain('Downloading…');
    await view.render(createElement(ModelDownloader, { name: 'BGE small', progress: 0.42, cached: true }));
    expect(text()).toContain('Loading from cache…');
  });
});

describe('DownloadProgress', () => {
  it('shows 100% rather than "Ready" until the caller says it is complete', async () => {
    view = await mount(createElement(DownloadProgress, { value: { loaded: 10, total: 10 } }));
    expect(text()).toBe('100%');
    await view.render(createElement(DownloadProgress, { value: 1, complete: true }));
    expect(text()).toBe('Ready');
  });
});

describe('ModelLoadingPanel', () => {
  it('never says ready: it is only shown while the model is loading', async () => {
    view = await mount(createElement(ModelLoadingPanel, { name: 'Kokoro', progress: 1 }));
    expect(text()).not.toMatch(/ready/i);
    expect(text()).toContain('Starting the model');
    await view.render(createElement(ModelLoadingPanel, { name: 'Kokoro', progress: 0.5 }));
    expect(text()).toContain('Downloading');
    expect(text()).toContain('50%');
  });
});

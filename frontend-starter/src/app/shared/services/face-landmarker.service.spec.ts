import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FaceLandmarkerService } from './face-landmarker.service';

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postedMessages: unknown[] = [];
  postMessage = vi.fn((message: unknown) => this.postedMessages.push(message));
  terminate = vi.fn();

  constructor() {
    FakeWorker.instances.push(this);
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

describe('FaceLandmarkerService', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('initializes the worker and records its active delegate', async () => {
    const service = new FaceLandmarkerService();

    const initialized = service.initialize();
    const worker = FakeWorker.instances[0];
    expect(worker?.postedMessages).toEqual([{ type: 'initialize' }]);
    worker?.emit({ type: 'ready', delegate: 'GPU' });
    await initialized;

    expect(service.getDelegate()).toBe('GPU');
    service.close();
  });

  it('surfaces worker initialization errors', async () => {
    const service = new FaceLandmarkerService();
    const initialized = service.initialize();
    const worker = FakeWorker.instances[0];
    worker?.emit({
      type: 'error',
      phase: 'initialization',
      message: 'No compatible delegate',
    });

    await expect(initialized).rejects.toThrow('No compatible delegate');
    expect(worker?.terminate).toHaveBeenCalledOnce();
    service.close();
  });

  it('transfers camera frames to the worker and returns asynchronous poses and timings', async () => {
    const service = new FaceLandmarkerService();
    const initialized = service.initialize();
    const worker = FakeWorker.instances[0];
    worker?.emit({ type: 'ready', delegate: 'CPU' });
    await initialized;

    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const createBitmap = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', createBitmap);
    const video = document.createElement('video');
    await service.detect(video, 123, 8);

    expect(createBitmap).toHaveBeenCalledWith(video);
    expect(worker?.postMessage).toHaveBeenLastCalledWith(
      { type: 'detect', id: 1, frameNumber: 8, timestamp: 123, frame: bitmap },
      [bitmap],
    );

    worker?.emit({
      type: 'result',
      id: 1,
      frameNumber: 8,
      pose: { roll: 0.1, centerX: 0.5, centerY: 0.4, width: 0.2, height: 0.3 },
      preprocessMs: 1.5,
      inferenceMs: 6,
    });

    expect(service.consumeLatestDetection()).toEqual({
      pose: { roll: 0.1, centerX: 0.5, centerY: 0.4, width: 0.2, height: 0.3 },
      frameNumber: 8,
    });
    const [sample] = service.consumePerformanceSamples();
    expect(sample?.workerPreprocessMs).toBe(1.5);
    expect(sample?.inferenceMs).toBe(6);
    expect(sample?.inputFrameMs).toEqual(expect.any(Number));
    expect(sample?.roundTripMs).toEqual(expect.any(Number));
    service.close();
  });

  it('discards stale worker results after detection state is reset', async () => {
    const service = new FaceLandmarkerService();
    const initialized = service.initialize();
    const worker = FakeWorker.instances[0];
    worker?.emit({ type: 'ready', delegate: 'GPU' });
    await initialized;

    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ close: vi.fn() }));
    await service.detect(document.createElement('video'), 123, 8);
    service.resetDetectionState();
    worker?.emit({
      type: 'result',
      id: 1,
      frameNumber: 8,
      pose: null,
      preprocessMs: 0,
      inferenceMs: 6,
    });

    expect(service.consumeLatestDetection()).toBeNull();
    expect(service.consumePerformanceSamples()).toEqual([]);
    service.close();
  });
});

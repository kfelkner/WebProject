import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FaceLandmarkerService } from './face-landmarker.service';

const mediaPipeMocks = vi.hoisted(() => ({
  createFromOptions: vi.fn(),
  forVisionTasks: vi.fn(),
}));

vi.mock('@mediapipe/tasks-vision', () => ({
  FaceLandmarker: { createFromOptions: mediaPipeMocks.createFromOptions },
  FilesetResolver: { forVisionTasks: mediaPipeMocks.forVisionTasks },
}));

describe('FaceLandmarkerService', () => {
  beforeEach(() => {
    mediaPipeMocks.forVisionTasks.mockResolvedValue({});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('initializes with the GPU delegate when available', async () => {
    const landmarker = { close: vi.fn() };
    mediaPipeMocks.createFromOptions.mockResolvedValue(landmarker);
    const service = new FaceLandmarkerService();

    await service.initialize();

    expect(mediaPipeMocks.createFromOptions).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        baseOptions: expect.objectContaining({ delegate: 'GPU' }),
      }),
    );
    expect(service.getDelegate()).toBe('GPU');
    service.close();
  });

  it('logs GPU initialization failure and retries with the CPU delegate', async () => {
    const landmarker = { close: vi.fn() };
    mediaPipeMocks.createFromOptions
      .mockRejectedValueOnce(new Error('GPU unavailable'))
      .mockResolvedValueOnce(landmarker);
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const service = new FaceLandmarkerService();

    await service.initialize();

    expect(mediaPipeMocks.createFromOptions).toHaveBeenNthCalledWith(
      2,
      {},
      expect.objectContaining({
        baseOptions: expect.objectContaining({ delegate: 'CPU' }),
      }),
    );
    expect(warning).toHaveBeenCalledOnce();
    expect(service.getDelegate()).toBe('CPU');
    service.close();
  });

  it('runs detection from the reusable 320x240 input canvas', () => {
    const service = new FaceLandmarkerService();
    const canvas = { width: 320, height: 240 } as HTMLCanvasElement;
    const drawImage = vi.fn();
    const inputContext = { drawImage } as unknown as CanvasRenderingContext2D;
    const landmarks = Array.from({ length: 468 }, (_, index) => ({
      x: (index % 20) / 20,
      y: Math.floor(index / 20) / 24,
    }));
    landmarks[33] = { x: 0.2, y: 0.4 };
    landmarks[263] = { x: 0.8, y: 0.4 };
    const detectForVideo = vi.fn(() => ({ faceLandmarks: [landmarks] }));
    const landmarker = { detectForVideo } as unknown as FaceLandmarker;
    const video = document.createElement('video');
    service['inputCanvas'] = canvas;
    service['inputContext'] = inputContext;
    service['landmarker'] = landmarker;

    expect(service.detect(video, 123)).not.toBeNull();
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 320, 240);
    expect(detectForVideo).toHaveBeenCalledWith(canvas, 123);
  });
});

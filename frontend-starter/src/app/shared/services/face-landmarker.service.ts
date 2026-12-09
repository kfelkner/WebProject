import { Injectable } from '@angular/core';

export interface FaceLandmarkPose {
  roll: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

export interface FaceLandmarkDetection {
  pose: FaceLandmarkPose | null;
  frameNumber: number;
}

export interface FaceLandmarkPerformanceSample {
  inputFrameMs: number;
  workerPreprocessMs: number;
  inferenceMs: number;
  roundTripMs: number;
}

type WorkerResponse =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | {
    type: 'result';
    id: number;
    frameNumber: number;
    pose: FaceLandmarkPose | null;
    preprocessMs: number;
    inferenceMs: number;
  }
  | { type: 'error'; id?: number; phase: 'initialization' | 'detection'; message: string };

interface PendingDetection {
  id: number;
  frameNumber: number;
  generation: number;
  startedAt: number;
  inputFrameMs: number;
}

@Injectable({ providedIn: 'root' })
export class FaceLandmarkerService {
  private worker: Worker | null = null;
  private delegate: 'GPU' | 'CPU' | null = null;
  private initializing: Promise<void> | null = null;
  private initializationGeneration = 0;
  private detectionGeneration = 0;
  private nextDetectionId = 0;
  private pendingDetection: PendingDetection | null = null;
  private latestDetection: FaceLandmarkDetection | null = null;
  private workerError: Error | null = null;
  private performanceSamples: FaceLandmarkPerformanceSample[] = [];
  private resolveInitialization: (() => void) | null = null;
  private rejectInitialization: ((error: Error) => void) | null = null;

  async initialize(): Promise<void> {
    if (this.delegate) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }

    const generation = this.initializationGeneration;
    const initializing = this.createWorker(generation);
    this.initializing = initializing;
    try {
      await initializing;
    } finally {
      if (this.initializing === initializing) {
        this.initializing = null;
      }
    }
  }

  async detect(video: HTMLVideoElement, timestamp: number, frameNumber: number): Promise<void> {
    const worker = this.worker;
    if (!worker || this.pendingDetection) {
      return;
    }

    const id = ++this.nextDetectionId;
    const generation = this.detectionGeneration;
    const startedAt = performance.now();
    this.pendingDetection = {
      id,
      frameNumber,
      generation,
      startedAt,
      inputFrameMs: 0,
    };

    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(video);
      if (worker !== this.worker || generation !== this.detectionGeneration) {
        bitmap.close();
        this.clearPendingDetection(id);
        return;
      }
      const inputFrameMs = performance.now() - startedAt;
      const pendingDetection = this.pendingDetection;
      if (pendingDetection?.id !== id) {
        bitmap.close();
        return;
      }
      pendingDetection.inputFrameMs = inputFrameMs;
      worker.postMessage(
        { type: 'detect', id, frameNumber, timestamp, frame: bitmap },
        [bitmap],
      );
      bitmap = null;
    } catch (error) {
      bitmap?.close();
      this.clearPendingDetection(id);
      throw error;
    }
  }

  consumeLatestDetection(): FaceLandmarkDetection | null {
    const detection = this.latestDetection;
    this.latestDetection = null;
    return detection;
  }

  consumePerformanceSamples(): FaceLandmarkPerformanceSample[] {
    const samples = this.performanceSamples;
    this.performanceSamples = [];
    return samples;
  }

  consumeError(): Error | null {
    const error = this.workerError;
    this.workerError = null;
    return error;
  }

  getDelegate(): 'GPU' | 'CPU' | null {
    return this.delegate;
  }

  resetDetectionState(): void {
    this.detectionGeneration += 1;
    this.latestDetection = null;
    this.performanceSamples = [];
  }

  close(): void {
    this.initializationGeneration += 1;
    this.resetDetectionState();
    this.worker?.terminate();
    this.worker = null;
    this.delegate = null;
    this.pendingDetection = null;
    this.workerError = null;
    const rejectInitialization = this.rejectInitialization;
    this.resolveInitialization = null;
    this.rejectInitialization = null;
    rejectInitialization?.(new Error('Face landmark worker was closed during initialization'));
    this.initializing = null;
  }

  private createWorker(generation: number): Promise<void> {
    if (typeof Worker === 'undefined') {
      return Promise.reject(new Error('Web Workers are not available in this browser'));
    }

    const worker = new Worker(
      new URL('./face-landmarker.worker', import.meta.url),
      { type: 'module' },
    );
    this.worker = worker;

    return new Promise<void>((resolve, reject) => {
      this.resolveInitialization = resolve;
      this.rejectInitialization = reject;
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (worker !== this.worker || generation !== this.initializationGeneration) {
          return;
        }
        this.handleWorkerResponse(data);
      };
      worker.onerror = (event: ErrorEvent) => {
        if (worker !== this.worker) {
          return;
        }
        event.preventDefault();
        this.failWorker(new Error(event.message || 'Face landmark worker failed'));
      };
      try {
        worker.postMessage({ type: 'initialize' });
      } catch (error) {
        this.failWorker(
          error instanceof Error ? error : new Error('Could not start face landmark worker'),
        );
      }
    });
  }

  private handleWorkerResponse(response: WorkerResponse): void {
    if (response.type === 'ready') {
      this.delegate = response.delegate;
      const resolveInitialization = this.resolveInitialization;
      this.resolveInitialization = null;
      this.rejectInitialization = null;
      resolveInitialization?.();
      return;
    }

    if (response.type === 'error') {
      const error = new Error(response.message);
      if (response.phase === 'initialization') {
        this.failWorker(error);
      } else if (this.pendingDetection?.id === response.id) {
        this.pendingDetection = null;
        this.workerError = error;
      }
      return;
    }

    const pendingDetection = this.pendingDetection;
    if (!pendingDetection || pendingDetection.id !== response.id) {
      return;
    }
    this.pendingDetection = null;
    if (pendingDetection.generation !== this.detectionGeneration) {
      return;
    }
    this.latestDetection = {
      pose: response.pose,
      frameNumber: response.frameNumber,
    };
    this.performanceSamples.push({
      inputFrameMs: pendingDetection.inputFrameMs,
      workerPreprocessMs: response.preprocessMs,
      inferenceMs: response.inferenceMs,
      roundTripMs: performance.now() - pendingDetection.startedAt,
    });
  }

  private failWorker(error: Error): void {
    const rejectInitialization = this.rejectInitialization;
    this.resolveInitialization = null;
    this.rejectInitialization = null;
    if (rejectInitialization) {
      rejectInitialization(error);
    } else {
      this.workerError = error;
    }
    this.worker?.terminate();
    this.worker = null;
    this.delegate = null;
    this.pendingDetection = null;
  }

  private clearPendingDetection(id: number): void {
    if (this.pendingDetection?.id === id) {
      this.pendingDetection = null;
    }
  }
}

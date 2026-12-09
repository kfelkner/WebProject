import { Injectable } from '@angular/core';
import {
  FaceLandmarker,
  FilesetResolver,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';

export interface FaceLandmarkPose {
  roll: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

@Injectable({ providedIn: 'root' })
export class FaceLandmarkerService {
  private static readonly INPUT_WIDTH = 320;
  private static readonly INPUT_HEIGHT = 240;
  private landmarker: FaceLandmarker | null = null;
  private delegate: 'GPU' | 'CPU' | null = null;
  private initializing: Promise<void> | null = null;
  private initializationGeneration = 0;
  private inputCanvas: HTMLCanvasElement | null = null;
  private inputContext: CanvasRenderingContext2D | null = null;

  async initialize(): Promise<void> {
    if (this.landmarker) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }

    const generation = this.initializationGeneration;
    const initializing = this.createLandmarker(generation);
    this.initializing = initializing;
    try {
      await initializing;
    } finally {
      if (this.initializing === initializing) {
        this.initializing = null;
      }
    }
  }

  detect(video: HTMLVideoElement, timestamp: number): FaceLandmarkPose | null {
    if (!this.landmarker || !this.inputCanvas || !this.inputContext) {
      return null;
    }

    this.inputContext.drawImage(
      video,
      0,
      0,
      FaceLandmarkerService.INPUT_WIDTH,
      FaceLandmarkerService.INPUT_HEIGHT,
    );
    const result = this.landmarker.detectForVideo(this.inputCanvas, timestamp);
    const landmarks = result.faceLandmarks[0];
    if (!landmarks) {
      return null;
    }

    const leftEye = landmarks[33];
    const rightEye = landmarks[263];
    if (!leftEye || !rightEye) {
      return null;
    }

    const bounds = this.faceBounds(landmarks);
    if (!bounds) {
      return null;
    }

    return {
      roll: Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x),
      ...bounds,
    };
  }

  getDelegate(): 'GPU' | 'CPU' | null {
    return this.delegate;
  }

  close(): void {
    this.initializationGeneration += 1;
    this.landmarker?.close();
    this.landmarker = null;
    this.delegate = null;
    this.initializing = null;
    if (this.inputCanvas) {
      this.inputCanvas.width = 0;
      this.inputCanvas.height = 0;
    }
    this.inputCanvas = null;
    this.inputContext = null;
  }

  private faceBounds(landmarks: NormalizedLandmark[]): Pick<
    FaceLandmarkPose,
    'centerX' | 'centerY' | 'width' | 'height'
  > | null {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const landmark of landmarks) {
      if (!Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) {
        continue;
      }
      minX = Math.min(minX, landmark.x);
      minY = Math.min(minY, landmark.y);
      maxX = Math.max(maxX, landmark.x);
      maxY = Math.max(maxY, landmark.y);
    }

    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
      return null;
    }
    return {
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
    };
  }

  private async createLandmarker(generation: number): Promise<void> {
    const inputCanvas = document.createElement('canvas');
    inputCanvas.width = FaceLandmarkerService.INPUT_WIDTH;
    inputCanvas.height = FaceLandmarkerService.INPUT_HEIGHT;
    const inputContext = inputCanvas.getContext('2d');
    if (!inputContext) {
      throw new Error('Could not create the face landmark input canvas');
    }

    const vision = await FilesetResolver.forVisionTasks('/mediapipe');
    if (generation !== this.initializationGeneration) {
      return;
    }
    const taskOptions = {
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.7,
      minFacePresenceConfidence: 0.7,
      minTrackingConfidence: 0.7,
    } as const;
    let landmarker: FaceLandmarker;
    let delegate: 'GPU' | 'CPU';
    try {
      landmarker = await FaceLandmarker.createFromOptions(vision, {
        ...taskOptions,
        baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task', delegate: 'GPU' },
      });
      delegate = 'GPU';
    } catch (gpuError) {
      if (generation !== this.initializationGeneration) {
        return;
      }
      console.warn('[FaceLandmarker] GPU delegate unavailable; retrying with CPU', gpuError);
      landmarker = await FaceLandmarker.createFromOptions(vision, {
        ...taskOptions,
        baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task', delegate: 'CPU' },
      });
      delegate = 'CPU';
    }
    if (generation !== this.initializationGeneration) {
      landmarker.close();
      return;
    }
    this.landmarker = landmarker;
    this.delegate = delegate;
    this.inputCanvas = inputCanvas;
    this.inputContext = inputContext;
  }
}

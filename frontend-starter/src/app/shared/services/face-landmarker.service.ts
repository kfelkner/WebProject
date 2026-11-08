import { Injectable } from '@angular/core';
import {
  FaceLandmarker,
  FilesetResolver,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';

export interface FaceLandmarkPose {
  roll: number;
}

@Injectable({ providedIn: 'root' })
export class FaceLandmarkerService {
  private landmarker: FaceLandmarker | null = null;
  private initializing: Promise<void> | null = null;

  async initialize(): Promise<void> {
    if (this.landmarker) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }

    this.initializing = this.createLandmarker();
    try {
      await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  detect(video: HTMLVideoElement, timestamp: number): FaceLandmarkPose | null {
    if (!this.landmarker) {
      return null;
    }

    const result = this.landmarker.detectForVideo(video, timestamp);
    const landmarks = result.faceLandmarks[0];
    if (!landmarks) {
      return null;
    }

    const leftEye = landmarks[33];
    const rightEye = landmarks[263];
    if (!leftEye || !rightEye) {
      return null;
    }

    return { roll: Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) };
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = null;
  }

  private async createLandmarker(): Promise<void> {
    const vision = await FilesetResolver.forVisionTasks('/mediapipe');
    this.landmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task' },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.7,
      minFacePresenceConfidence: 0.7,
      minTrackingConfidence: 0.7,
    });
  }
}

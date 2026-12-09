import {
  FaceLandmarker,
  FilesetResolver,
  NormalizedLandmark,
} from '@mediapipe/tasks-vision';

interface FaceLandmarkPose {
  roll: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

const INPUT_WIDTH = 320;
const INPUT_HEIGHT = 240;

type WorkerRequest =
  | { type: 'initialize' }
  | {
    type: 'detect';
    id: number;
    frameNumber: number;
    timestamp: number;
    frame: ImageBitmap;
  };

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

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse): void;
}

const workerScope = self as unknown as WorkerScope;
let landmarker: FaceLandmarker | null = null;
let inputCanvas: OffscreenCanvas | null = null;
let inputContext: OffscreenCanvasRenderingContext2D | null = null;

workerScope.onmessage = async ({ data }): Promise<void> => {
  if (data.type === 'initialize') {
    try {
      inputCanvas = new OffscreenCanvas(INPUT_WIDTH, INPUT_HEIGHT);
      inputContext = inputCanvas.getContext('2d');
      if (!inputContext) {
        throw new Error('Could not create the face landmark worker canvas');
      }
      const vision = await FilesetResolver.forVisionTasks('/mediapipe', true);
      const taskOptions = {
        runningMode: 'VIDEO',
        numFaces: 1,
        minFaceDetectionConfidence: 0.7,
        minFacePresenceConfidence: 0.7,
        minTrackingConfidence: 0.7,
      } as const;
      try {
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          ...taskOptions,
          baseOptions: {
            modelAssetPath: '/mediapipe/face_landmarker.task',
            delegate: 'GPU',
          },
        });
        workerScope.postMessage({ type: 'ready', delegate: 'GPU' });
      } catch (gpuError) {
        console.warn('[FaceLandmarker] GPU delegate unavailable; retrying with CPU', gpuError);
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          ...taskOptions,
          baseOptions: {
            modelAssetPath: '/mediapipe/face_landmarker.task',
            delegate: 'CPU',
          },
        });
        workerScope.postMessage({ type: 'ready', delegate: 'CPU' });
      }
    } catch (error) {
      workerScope.postMessage({
        type: 'error',
        phase: 'initialization',
        message: error instanceof Error ? error.message : 'Could not initialize face landmarks',
      });
    }
    return;
  }

  const { id, frameNumber, timestamp, frame } = data;
  if (!landmarker || !inputCanvas || !inputContext) {
    frame.close();
    workerScope.postMessage({
      type: 'error',
      id,
      phase: 'detection',
      message: 'Face landmark worker is not initialized',
    });
    return;
  }

  try {
    const preprocessStartedAt = performance.now();
    inputContext.drawImage(frame, 0, 0, INPUT_WIDTH, INPUT_HEIGHT);
    const preprocessMs = performance.now() - preprocessStartedAt;
    const startedAt = performance.now();
    const result = landmarker.detectForVideo(inputCanvas, timestamp);
    const inferenceMs = performance.now() - startedAt;
    workerScope.postMessage({
      type: 'result',
      id,
      frameNumber,
      pose: toPose(result.faceLandmarks[0] ?? null),
      preprocessMs,
      inferenceMs,
    });
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id,
      phase: 'detection',
      message: error instanceof Error ? error.message : 'Face landmark detection failed',
    });
  } finally {
    frame.close();
  }
};

function toPose(landmarks: NormalizedLandmark[] | null): FaceLandmarkPose | null {
  if (!landmarks) {
    return null;
  }
  const leftEye = landmarks[33];
  const rightEye = landmarks[263];
  if (!leftEye || !rightEye) {
    return null;
  }
  const bounds = faceBounds(landmarks);
  if (!bounds) {
    return null;
  }
  return {
    roll: Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x),
    ...bounds,
  };
}

function faceBounds(landmarks: NormalizedLandmark[]): Pick<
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

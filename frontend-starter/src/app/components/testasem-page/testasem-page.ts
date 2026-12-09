import {
  Component,
  computed,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { WasmFace, WasmService } from '../../shared/services/wasm.service';
import {
  WebglCameraRendererService,
  WebglRenderTimings,
  WebglObjectOptions,
} from '../../shared/services/webgl-camera-renderer.service';
import { FaceLandmarkerService } from '../../shared/services/face-landmarker.service';
import {
  AudioFeatures,
  AudioProcessTimings,
  AudioWasmService,
} from '../../shared/services/audio-wasm.service';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

interface AudioFeatureSample extends AudioFeatures {
  elapsedMs: number;
  trackTimeSeconds: number;
}

interface AudioMotion {
  pulse: number;
  horizontalSway: number;
  verticalFloat: number;
}

interface CameraPerformanceSample {
  frameIntervalMs: number | null;
  cameraCaptureMs: number;
  landmarkDetectionMs: number | null;
  grayscaleMs: number | null;
  picoDetectionMs: number | null;
  faceFilteringMs: number | null;
  displayFilterMs: number;
  objectUpdateMs: number;
  webglTextureUploadMs: number | null;
  webglDrawSubmissionMs: number | null;
  renderMs: number;
  processingMs: number;
}

interface AudioPerformanceSample extends AudioProcessTimings {
  audioCaptureMs: number;
}

interface PerformanceMetric {
  label: string;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

interface PerformanceSummary {
  captureDurationMs: number;
  cameraSampleCount: number;
  audioSampleCount: number;
  landmarkDelegate: string;
  medianFps: number | null;
  meets30FpsBudget: boolean | null;
  meets60FpsBudget: boolean | null;
  metrics: PerformanceMetric[];
}

@Component({
  templateUrl: './testasem-page.html',
  styleUrl: './testasem-page.css',
})
export class TestAsemPageComponent implements OnInit, OnDestroy {
  private static readonly OBJECT_INSTANCE_COUNT = 3;
  private static readonly OBJECT_RING_PHASE = (Math.PI * 2) / TestAsemPageComponent.OBJECT_INSTANCE_COUNT;
  private static readonly FACE_DETECTION_FRAME_INTERVAL = 1;
  private static readonly FACE_MISS_HOLD_DETECTIONS = 5;
  private static readonly FACE_MISS_RESET_DETECTIONS = 60;
  private static readonly LANDMARK_FRAME_INTERVAL = 4;
  private static readonly LANDMARK_FACE_MAX_AGE_FRAMES = 4;
  private static readonly LANDMARK_ROLL_SMOOTHING_TIME_MS = 50;
  private static readonly AUDIO_IDLE_SCALE_MULTIPLIER = 0.55;
  private static readonly AUDIO_POP_SCALE_RANGE = 2.1;
  private static readonly AUDIO_IDLE_OPACITY = 0.45;
  private static readonly AUDIO_ONSET_THRESHOLD = 0.2;
  private static readonly AUDIO_ONSET_RANGE = 0.65;
  private static readonly AUDIO_BASS_PULSE_GAIN = 8;
  private static readonly AUDIO_TREBLE_PULSE_THRESHOLD = 0.06;
  private static readonly AUDIO_TREBLE_PULSE_RANGE = 0.12;
  private static readonly AUDIO_TREBLE_PULSE_GAIN = 0.45;
  private static readonly AUDIO_PULSE_CURVE = 1.35;
  private static readonly AUDIO_CAPTURE_DURATION_MS = 10_000;
  private static readonly PERFORMANCE_CAPTURE_DURATION_MS = 30_000;
  private static readonly PERFORMANCE_SAMPLE_LIMIT = 4096;
  private static readonly PERFORMANCE_UPDATE_INTERVAL = 30;
  private readonly wasm = inject(WasmService);
  private readonly webgl = inject(WebglCameraRendererService);
  private readonly faceLandmarker = inject(FaceLandmarkerService);
  private readonly audioWasm = inject(AudioWasmService);
  private readonly trackService = inject(TrackService);
  private readonly cameraTrackEndedHandler = (): void => {
    if (!this.cameraRunning() && !this.cameraStarting()) {
      return;
    }
    this.stopCamera();
    this.status.set('Unavailable');
    this.error.set('The camera stream ended. Restart the camera to continue.');
  };
  @ViewChild('cameraVideo') private cameraVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('cameraOutput') private cameraOutput?: ElementRef<HTMLCanvasElement>;
  @ViewChild('cameraFallback') private cameraFallback?: ElementRef<HTMLCanvasElement>;
  private cameraStream: MediaStream | null = null;
  private cameraStartRequest = 0;
  private destroyed = false;
  private cameraFrameRequest: number | null = null;
  private cameraCanvas = document.createElement('canvas');
  private cameraContext: CanvasRenderingContext2D | null = null;
  private cameraFrameBusy = false;
  private cameraFrameNumber = 0;
  private lastCameraFrameTimestamp: number | null = null;
  private cameraPerformanceSamples: CameraPerformanceSample[] = [];
  private audioPerformanceSamples: AudioPerformanceSample[] = [];
  private performanceFrameCount = 0;
  private performanceAudioCount = 0;
  private performanceCaptureStartedAt: number | null = null;
  private performanceCaptureEndedAt: number | null = null;
  private landmarkRoll = 0;
  private targetLandmarkRoll = 0;
  private lastLandmarkRollTimestamp: number | null = null;
  private latestLandmarkFace: WasmFace | null = null;
  private latestLandmarkFaceFrame = 0;
  private objectOrbitPhase = 0;
  private lastObjectOrbitTimestamp: number | null = null;
  private audioContext: AudioContext | null = null;
  private audioAnalyser: AnalyserNode | null = null;
  private audioSource: MediaElementAudioSourceNode | null = null;
  private audioAnalysisTimer: number | null = null;
  private audioSamples = new Float32Array(1024);
  private audioReady = false;
  private audioInitializing: Promise<void> | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private audioFeatureCaptureSamples: AudioFeatureSample[] = [];
  private audioFeatureCaptureStartedAt = 0;
  private audioFeatureCaptureTimeout: number | null = null;
  readonly audioUrl = signal('');
  readonly audioFeatureCaptureActive = signal(false);
  readonly audioFeatureCaptureStatus = signal('');
  private trackLoadRequest = 0;
  private trackCoverRequest = 0;
  private objectImage: HTMLImageElement | null = null;
  private readonly grayscaleFrame = new Uint8Array(640 * 480);
  private readonly displayRgba = new Uint8ClampedArray(640 * 480 * 4);
  private readonly objectInstances: WebglObjectOptions[] = Array.from(
    { length: TestAsemPageComponent.OBJECT_INSTANCE_COUNT },
    () => ({
      x: 0.5,
      y: 0.5,
      scale: 0.1,
      rotation: 0,
      opacity: 1,
      depthStrength: 0,
      audioIntensity: 0,
    }),
  );
  readonly status = signal('Loading');
  readonly error = signal('');
  readonly faces = signal<WasmFace[]>([]);
  readonly selectedFile = signal('');
  readonly cameraStarting = signal(false);
  readonly cameraRunning = signal(false);
  readonly filterEnabled = signal(false);
  readonly clubModeEnabled = signal(false);
  readonly renderingMode = signal<'webgl' | 'canvas'>('canvas');
  readonly objectVisible = signal(true);
  readonly objectX = signal(0.5);
  readonly objectY = signal(0.3);
  readonly objectScale = signal(0.25);
  readonly objectRotation = signal(0);
  readonly objectOpacity = signal(1);
  readonly objectDepthStrength = signal(0);
  readonly multipleObjectsEnabled = signal(false);
  readonly selectedObjectFile = signal('');
  readonly tracks = signal<Track[]>([]);
  readonly selectedTrackId = signal('');
  readonly selectedTrack = computed(
    () => this.tracks().find((track) => track.id === this.selectedTrackId()) ?? null,
  );
  readonly trackCoverUrl = signal('');
  readonly audioFeatures = signal<AudioFeatures | null>(null);
  readonly laserMotion = computed(() => this.audioMotion(this.audioFeatures(), performance.now()));
  readonly laserIntensity = computed(() => this.laserMotion().pulse);
  readonly laserOpacity = computed(() => 0.55 + this.laserIntensity() * 0.25);
  readonly laserBeamOpacity = computed(() => 0.22 + this.laserIntensity() * 0.28);
  readonly laserCoreOpacity = computed(() => 0.1 + this.laserIntensity() * 0.18);
  readonly lasersEnabled = signal(true);
  readonly audioStatus = signal('');
  readonly performanceSummary = signal<PerformanceSummary | null>(null);
  readonly performanceCaptureStatus = signal<'idle' | 'capturing' | 'complete' | 'stopped'>('idle');
  readonly landmarkDelegate = signal<'GPU' | 'CPU' | null>(null);
  readonly audioReactiveEnabled = signal(true);
  readonly faceTrackingEnabled = signal(false);
  readonly landmarkTrackingEnabled = signal(false);
  private trackedFaceVisible = false;
  private lastTrackedFace: WasmFace | null = null;
  private missedFaceFrames = 0;
  private smoothedFaceX = 0.5;
  private smoothedFaceY = 0.3;
  private smoothedFaceScale = 0.25;
  private candidateFace: WasmFace | null = null;
  private candidateFaceFrames = 0;
  private trackingConfirmed = false;

  async ngOnInit(): Promise<void> {
    this.loadTracks();
    try {
      await this.wasm.initialize(640, 480);
      if (this.destroyed) {
        return;
      }
      this.status.set('Ready');
    } catch (error) {
      if (this.destroyed) {
        return;
      }
      console.error('[TestAsemPage] Wasm initialization failed', error);
      this.status.set('Unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not initialize Wasm');
    }

  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.trackLoadRequest += 1;
    this.trackCoverRequest += 1;
    this.audioElement?.pause();
    this.audioElement = null;
    this.cancelAudioFeatureCapture();
    this.stopCamera();
    this.stopAudioAnalysisLoop();
    this.wasm.shutdown();
    this.faceLandmarker.close();
    this.audioWasm.shutdown();
    this.audioReady = false;
    this.audioInitializing = null;
    this.audioSource?.disconnect();
    this.audioSource = null;
    const audioContext = this.audioContext;
    this.audioContext = null;
    if (audioContext) {
      void audioContext.close().catch((error: unknown) => {
        console.error('[TestAsemPage] Audio context shutdown failed', error);
      });
    }
    const audioUrl = this.audioUrl();
    this.audioUrl.set('');
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }
    const trackCoverUrl = this.trackCoverUrl();
    this.trackCoverUrl.set('');
    if (trackCoverUrl) {
      URL.revokeObjectURL(trackCoverUrl);
    }
  }

  async startCamera(): Promise<void> {
    if (this.cameraRunning() || this.cameraStarting()) {
      return;
    }

    const requestId = ++this.cameraStartRequest;
    this.cameraStarting.set(true);
    this.error.set('');
    try {
      const video = this.cameraVideo?.nativeElement;
      if (!video) {
        throw new Error('Camera preview is not available');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      if (requestId !== this.cameraStartRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.cameraStream = stream;
      stream.getTracks().forEach((track) => {
        track.addEventListener('ended', this.cameraTrackEndedHandler);
      });
      video.srcObject = stream;
      await video.play();
      if (requestId !== this.cameraStartRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.cameraCanvas.width = 640;
      this.cameraCanvas.height = 480;
      this.cameraContext = this.cameraCanvas.getContext('2d', { willReadFrequently: true });
      if (!this.cameraContext) {
        throw new Error('Could not create the camera canvas');
      }
      try {
        const output = this.cameraOutput?.nativeElement;
        if (!output) {
          throw new Error('Camera output is not available');
        }
        this.webgl.initialize(output);
        this.renderingMode.set('webgl');
      } catch (error) {
        console.warn('[TestAsemPage] WebGL unavailable, using 2D canvas fallback', error);
        this.renderingMode.set('canvas');
      }

      this.cameraRunning.set(true);
      this.resetPerformanceSamples();
      this.status.set('Camera running');
      this.processCameraFrame();
    } catch (error) {
      if (requestId !== this.cameraStartRequest) {
        return;
      }
      this.stopCamera();
      console.error('[TestAsemPage] Camera initialization failed', error);
      this.status.set('Unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not start the camera');
    } finally {
      if (requestId === this.cameraStartRequest) {
        this.cameraStarting.set(false);
      }
    }
  }

  stopCamera(): void {
    this.cameraStartRequest += 1;
    this.finishPerformanceCapture(true);
    this.cameraStarting.set(false);
    if (this.cameraFrameRequest !== null) {
      cancelAnimationFrame(this.cameraFrameRequest);
      this.cameraFrameRequest = null;
    }
    this.cameraStream?.getTracks().forEach((track) => {
      track.removeEventListener('ended', this.cameraTrackEndedHandler);
      track.stop();
    });
    this.cameraStream = null;
    const video = this.cameraVideo?.nativeElement;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    this.cameraRunning.set(false);
    this.cameraFrameBusy = false;
    this.cameraFrameNumber = 0;
    this.lastCameraFrameTimestamp = null;
    this.cameraContext = null;
    this.faces.set([]);
    this.resetFaceTracking();
    this.landmarkRoll = 0;
    this.targetLandmarkRoll = 0;
    this.lastLandmarkRollTimestamp = null;
    this.latestLandmarkFace = null;
    this.latestLandmarkFaceFrame = 0;
    this.webgl.dispose();
  }

  toggleFilter(): void {
    this.filterEnabled.update((enabled) => !enabled);
  }

  toggleClubMode(): void {
    this.clubModeEnabled.update((enabled) => !enabled);
  }

  toggleObject(): void {
    this.objectVisible.update((visible) => !visible);
  }

  toggleMultipleObjects(): void {
    this.multipleObjectsEnabled.update((enabled) => !enabled);
  }

  toggleFaceTracking(): void {
    const enabled = !this.faceTrackingEnabled();
    this.faceTrackingEnabled.set(enabled);
    this.resetFaceTracking();
  }

  async toggleLandmarkTracking(): Promise<void> {
    const enabled = !this.landmarkTrackingEnabled();
    if (enabled) {
      try {
        this.status.set('Loading face landmarks');
        await this.faceLandmarker.initialize();
        if (this.destroyed) {
          return;
        }
        this.landmarkDelegate.set(this.faceLandmarker.getDelegate());
        this.landmarkTrackingEnabled.set(true);
        this.status.set(this.cameraRunning() ? 'Camera running' : 'Ready');
      } catch (error) {
        if (this.destroyed) {
          return;
        }
        console.error('[TestAsemPage] Face landmark initialization failed', error);
        this.error.set(error instanceof Error ? error.message : 'Could not initialize face landmarks');
        this.landmarkTrackingEnabled.set(false);
      }
    } else {
      this.landmarkTrackingEnabled.set(false);
      this.landmarkDelegate.set(null);
      this.landmarkRoll = 0;
      this.targetLandmarkRoll = 0;
      this.lastLandmarkRollTimestamp = null;
      this.latestLandmarkFace = null;
      this.latestLandmarkFaceFrame = 0;
    }
  }

  updateObjectPosition(axis: 'x' | 'y', event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (axis === 'x') {
      this.objectX.set(value);
    } else {
      this.objectY.set(value);
    }
  }

  updateObjectScale(event: Event): void {
    this.objectScale.set(Number((event.target as HTMLInputElement).value));
  }

  updateObjectDepth(event: Event): void {
    this.objectDepthStrength.set(Number((event.target as HTMLInputElement).value));
  }

  toggleAudioReactive(): void {
    const enabled = !this.audioReactiveEnabled();
    this.audioReactiveEnabled.set(enabled);
    if (enabled && this.audioReady && this.isAudioPlaybackActive()) {
      this.startAudioAnalysisLoop();
    } else {
      this.stopAudioAnalysisLoop();
      this.audioWasm.reset();
      this.audioFeatures.set(null);
    }
  }

  toggleLasers(): void {
    this.lasersEnabled.update((enabled) => !enabled);
  }

  async processImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    this.selectedFile.set(file.name);
    this.error.set('');
    this.status.set('Processing');
    try {
      const grayscaleFrame = await this.toGrayscaleFrame(file, 640, 480);
      const result = this.wasm.processFrame(grayscaleFrame);
      this.faces.set(result.faces);
      this.status.set('Complete');
    } catch (error) {
      console.error('[TestAsemPage] Image processing failed', error);
      this.status.set('Unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not process image');
    }
  }

  async processObjectImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }

    if (!file.type.startsWith('image/')) {
      this.error.set('Please select a PNG or JPG image for the object');
      return;
    }

    this.error.set('');
    try {
      const image = await this.prepareObjectImage(await this.loadImage(file));
      this.objectImage = image;
      this.webgl.setObjectImage(image);
      this.selectedObjectFile.set(file.name);
      this.objectVisible.set(true);
    } catch (error) {
      console.error('[TestAsemPage] Object image loading failed', error);
      this.error.set(error instanceof Error ? error.message : 'Could not load object image');
    }
  }

  selectTrack(event: Event): void {
    const trackId = (event.target as HTMLSelectElement).value;
    const track = this.tracks().find((item) => item.id === trackId);
    if (track) {
      this.loadTrack(track);
    }
  }

  async analyzeAudio(audio: HTMLAudioElement): Promise<void> {
    try {
      this.audioElement = audio;
      if (!this.audioContext) {
        this.audioContext = new AudioContext();
        this.audioAnalyser = this.audioContext.createAnalyser();
        this.audioAnalyser.fftSize = 1024;
        this.audioAnalyser.smoothingTimeConstant = 0;
        this.audioSource = this.audioContext.createMediaElementSource(audio);
        this.audioSource.connect(this.audioAnalyser);
        this.audioAnalyser.connect(this.audioContext.destination);
      }

      if (!this.audioInitializing) {
        this.audioInitializing = this.audioWasm.initialize(
          this.audioContext.sampleRate,
          1024,
        );
      }
      await this.audioInitializing;
      if (this.destroyed) {
        return;
      }
      this.audioReady = true;
      await this.audioContext.resume();
      if (this.isAudioPlaybackActive()) {
        this.startAudioAnalysisLoop();
        this.audioStatus.set('Audio analysis active');
      } else {
        this.stopAudioAnalysisLoop();
      }
    } catch (error) {
      if (this.destroyed) {
        return;
      }
      console.error('[TestAsemPage] Audio analysis failed', error);
      this.stopAudioAnalysisLoop();
      this.audioReady = false;
      this.audioInitializing = null;
      this.audioStatus.set('Audio analysis unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not analyze audio');
    }
  }

  stopAudioAnalysis(): void {
    this.stopAudioAnalysisLoop();
    this.audioWasm.reset();
    this.audioFeatures.set(null);
    this.audioStatus.set('Track paused');
  }

  handleAudioStopped(audio: HTMLAudioElement): void {
    if (this.audioFeatureCaptureActive()) {
      this.finishAudioFeatureCapture();
    }
    this.stopAudioAnalysis();
    if (audio.ended) {
      this.audioStatus.set('Track ended');
    }
  }

  toggleAudioFeatureCapture(): void {
    if (this.audioFeatureCaptureActive()) {
      this.finishAudioFeatureCapture();
      return;
    }
    if (!this.isAudioPlaybackActive()) {
      this.audioFeatureCaptureStatus.set('Start or resume a track before capturing its audio data.');
      return;
    }

    this.audioFeatureCaptureSamples = [];
    this.audioFeatureCaptureStartedAt = performance.now();
    this.audioFeatureCaptureActive.set(true);
    this.audioFeatureCaptureStatus.set('Capturing up to 10 seconds of audio feature data...');
    this.audioFeatureCaptureTimeout = window.setTimeout(
      () => this.finishAudioFeatureCapture(),
      TestAsemPageComponent.AUDIO_CAPTURE_DURATION_MS,
    );
  }

  private loadTracks(): void {
    this.trackService.list(1, 50).subscribe({
      next: (response) => {
        if (!this.destroyed) {
          this.tracks.set(response.items);
        }
      },
      error: (error) => {
        if (this.destroyed) {
          return;
        }
        console.error('[TestAsemPage] Track loading failed', error);
        this.audioStatus.set('Could not load tracks');
      },
    });
  }

  private loadTrack(track: Track): void {
    const requestId = ++this.trackLoadRequest;
    this.audioElement?.pause();
    this.stopAudioAnalysis();
    this.audioWasm.reset();
    this.audioFeatures.set(null);
    this.audioStatus.set('Loading track');
    this.trackService.audio(track.id).subscribe({
      next: (blob) => {
        if (this.destroyed || requestId !== this.trackLoadRequest) {
          return;
        }
        if (this.audioUrl()) {
          URL.revokeObjectURL(this.audioUrl());
        }
        this.audioUrl.set(URL.createObjectURL(blob));
        this.selectedTrackId.set(track.id);
        this.loadTrackCover(track);
        this.audioStatus.set('Track ready');
      },
      error: (error) => {
        if (this.destroyed || requestId !== this.trackLoadRequest) {
          return;
        }
        console.error('[TestAsemPage] Track loading failed', error);
        this.audioStatus.set('Could not load track');
      },
    });
  }

  private loadTrackCover(track: Track): void {
    const requestId = ++this.trackCoverRequest;
    const previousUrl = this.trackCoverUrl();
    this.trackCoverUrl.set('');
    if (previousUrl) {
      URL.revokeObjectURL(previousUrl);
    }

    if (!track.hasCover) {
      return;
    }

    this.trackService.cover(track.id).subscribe({
      next: (blob) => {
        if (this.destroyed || requestId !== this.trackCoverRequest) {
          return;
        }
        this.trackCoverUrl.set(URL.createObjectURL(blob));
      },
      error: (error) => {
        if (this.destroyed || requestId !== this.trackCoverRequest) {
          return;
        }
        console.error('[TestAsemPage] Cover image loading failed', error);
      },
    });
  }

  private async toGrayscaleFrame(file: File, width: number, height: number): Promise<Uint8Array> {
    const image = await this.loadImage(file);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('Could not create an image canvas');
    }

    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    const offsetX = (width - drawWidth) / 2;
    const offsetY = (height - drawHeight) / 2;
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);

    const rgba = context.getImageData(0, 0, width, height).data;
    const grayscale = new Uint8Array(width * height);
    for (let index = 0, pixel = 0; index < rgba.length; index += 4, pixel += 1) {
      grayscale[pixel] = Math.round(
        rgba[index] * 0.299 + rgba[index + 1] * 0.587 + rgba[index + 2] * 0.114,
      );
    }
    return grayscale;
  }

  private processCameraFrame(timestamp: number = performance.now()): void {
    const video = this.cameraVideo?.nativeElement;
    const context = this.cameraContext;
    if (!this.cameraRunning() || !video || !context) {
      return;
    }

    if (!this.cameraFrameBusy && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      this.cameraFrameBusy = true;
      const processingStartedAt = performance.now();
      const frameIntervalMs = this.lastCameraFrameTimestamp === null
        ? null
        : timestamp - this.lastCameraFrameTimestamp;
      this.lastCameraFrameTimestamp = timestamp;
      let cameraCaptureMs = 0;
      let landmarkDetectionMs: number | null = null;
      let grayscaleMs: number | null = null;
      let picoDetectionMs: number | null = null;
      let faceFilteringMs: number | null = null;
      let displayFilterMs = 0;
      let objectUpdateMs = 0;
      let webglTextureUploadMs: number | null = null;
      let webglDrawSubmissionMs: number | null = null;
      let renderMs = 0;
      try {
        this.cameraFrameNumber += 1;
        const captureStartedAt = performance.now();
        context.drawImage(video, 0, 0, 640, 480);
        const rgba = context.getImageData(0, 0, 640, 480).data;
        cameraCaptureMs = performance.now() - captureStartedAt;
        if (
          this.landmarkTrackingEnabled()
          && this.cameraFrameNumber % TestAsemPageComponent.LANDMARK_FRAME_INTERVAL === 0
        ) {
          const landmarkStartedAt = performance.now();
          try {
            const pose = this.faceLandmarker.detect(video, timestamp);
            if (pose) {
              this.targetLandmarkRoll = pose.roll;
              this.latestLandmarkFace = {
                centerX: pose.centerX * 640,
                centerY: pose.centerY * 480,
                size: Math.max(pose.width * 640, pose.height * 480),
                confidence: 1,
              };
              this.latestLandmarkFaceFrame = this.cameraFrameNumber;
            }
          } catch (error) {
            console.error('[TestAsemPage] Landmark detection failed; disabling landmark rotation', error);
            this.landmarkTrackingEnabled.set(false);
            this.landmarkRoll = 0;
            this.targetLandmarkRoll = 0;
            this.lastLandmarkRollTimestamp = null;
            this.latestLandmarkFace = null;
            this.latestLandmarkFaceFrame = 0;
            this.error.set('Landmark tracking failed. Face-box tracking remains available.');
          } finally {
            landmarkDetectionMs = performance.now() - landmarkStartedAt;
          }
        }
        if (this.landmarkTrackingEnabled()) {
          this.updateLandmarkRoll(timestamp);
        }
        let validFaces = this.faces();
        if (this.cameraFrameNumber % TestAsemPageComponent.FACE_DETECTION_FRAME_INTERVAL === 0) {
          const landmarkFace = this.getRecentLandmarkFace();
          let candidates: WasmFace[];
          if (landmarkFace) {
            candidates = [landmarkFace];
          } else {
            const grayscaleStartedAt = performance.now();
            for (let index = 0, pixel = 0; index < rgba.length; index += 4, pixel += 1) {
              this.grayscaleFrame[pixel] = Math.round(
                rgba[index] * 0.299 + rgba[index + 1] * 0.587 + rgba[index + 2] * 0.114,
              );
            }
            grayscaleMs = performance.now() - grayscaleStartedAt;
            const picoStartedAt = performance.now();
            const picoFaces = this.wasm.processFrame(this.grayscaleFrame).faces;
            picoDetectionMs = performance.now() - picoStartedAt;
            const filteringStartedAt = performance.now();
            candidates = this.filterFaceCandidates(picoFaces);
            faceFilteringMs = performance.now() - filteringStartedAt;
          }
          validFaces = this.updateFaceTracking(candidates, landmarkFace !== null);
          this.faces.set(validFaces);
        }
        const displayStartedAt = performance.now();
        const displayFrame = this.prepareDisplayFrame(rgba, validFaces);
        displayFilterMs = performance.now() - displayStartedAt;
        const objectUpdateStartedAt = performance.now();
        const objectCount = this.updateObjectOptions(timestamp);
        objectUpdateMs = performance.now() - objectUpdateStartedAt;
        if (this.renderingMode() === 'webgl') {
          const renderStartedAt = performance.now();
          try {
            const renderTimings = this.webgl.render(
              displayFrame,
              640,
              480,
              this.objectInstances,
              objectCount,
            );
            webglTextureUploadMs = renderTimings.textureUploadMs;
            webglDrawSubmissionMs = renderTimings.drawSubmissionMs;
          } catch (error) {
            console.warn('[TestAsemPage] WebGL rendering failed, using 2D canvas fallback', error);
            this.renderingMode.set('canvas');
            this.renderFrame(displayFrame, this.objectInstances, objectCount);
          } finally {
            renderMs = performance.now() - renderStartedAt;
          }
        } else {
          const renderStartedAt = performance.now();
          this.renderFrame(displayFrame, this.objectInstances, objectCount);
          renderMs = performance.now() - renderStartedAt;
        }
        this.recordCameraPerformance({
          frameIntervalMs,
          cameraCaptureMs,
          landmarkDetectionMs,
          grayscaleMs,
          picoDetectionMs,
          faceFilteringMs,
          displayFilterMs,
          objectUpdateMs,
          webglTextureUploadMs,
          webglDrawSubmissionMs,
          renderMs,
          processingMs: performance.now() - processingStartedAt,
        });
      } catch (error) {
        console.error('[TestAsemPage] Camera frame processing failed', error);
        this.stopCamera();
        this.status.set('Unavailable');
        this.error.set(error instanceof Error ? error.message : 'Could not process camera frame');
        return;
      } finally {
        this.cameraFrameBusy = false;
      }
    }

    this.cameraFrameRequest = requestAnimationFrame((frameTimestamp) =>
      this.processCameraFrame(frameTimestamp));
  }

  private renderFrame(
    rgba: Uint8ClampedArray,
    objects: readonly WebglObjectOptions[],
    objectCount: number,
  ): void {
    const canvas = this.cameraFallback?.nativeElement;
    if (!canvas) {
      return;
    }

    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not create the filtered output canvas');
    }

    const image = context.createImageData(640, 480);
    for (let source = 0; source < rgba.length; source += 4) {
      image.data[source] = rgba[source];
      image.data[source + 1] = rgba[source + 1];
      image.data[source + 2] = rgba[source + 2];
      image.data[source + 3] = rgba[source + 3];
    }
    context.putImageData(image, 0, 0);
    for (let index = 0; index < objectCount; index += 1) {
      const object = objects[index];
      const objectImage = this.objectImage;
      context.save();
      const depthOffset = object.depthStrength * 20;
      context.translate(object.x * 640 + depthOffset, object.y * 480 - depthOffset);
      context.rotate(object.rotation);
      context.globalAlpha = object.opacity;
      if (objectImage) {
        const size = object.scale * 640;
        context.drawImage(objectImage, -size / 2, -size / 2, size, size);
      } else {
        context.fillStyle = '#35c9a1';
        context.beginPath();
        context.arc(0, 0, object.scale * 320, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
    }
  }

  private prepareDisplayFrame(rgba: Uint8ClampedArray, faces: WasmFace[]): Uint8ClampedArray {
    if (!this.filterEnabled()) {
      return rgba;
    }

    for (let source = 0; source < rgba.length; source += 4) {
      const pixel = source / 4;
      const x = pixel % 640;
      const y = Math.floor(pixel / 640);
      const inverted = this.isInsideFace(x, y, faces);
      this.displayRgba[source] = inverted ? 255 - rgba[source] : rgba[source];
      this.displayRgba[source + 1] = inverted ? 255 - rgba[source + 1] : rgba[source + 1];
      this.displayRgba[source + 2] = inverted ? 255 - rgba[source + 2] : rgba[source + 2];
      this.displayRgba[source + 3] = rgba[source + 3];
    }
    return this.displayRgba;
  }

  private isInsideFace(x: number, y: number, faces: WasmFace[]): boolean {
    return faces.some((face) => {
      const halfSize = face.size / 2;
      return (
        x >= face.centerX - halfSize &&
        x <= face.centerX + halfSize &&
        y >= face.centerY - halfSize &&
        y <= face.centerY + halfSize
      );
    });
  }

  private audioPulse(features: AudioFeatures | null): number {
    if (!features) {
      return 0;
    }

    const beatPulse = Math.pow(
      Math.max(
        Math.min(
          1,
          Math.max(
            0,
            (features.onset - TestAsemPageComponent.AUDIO_ONSET_THRESHOLD)
              / TestAsemPageComponent.AUDIO_ONSET_RANGE,
          ),
        ),
        Math.min(1, features.bass * TestAsemPageComponent.AUDIO_BASS_PULSE_GAIN),
      ),
      TestAsemPageComponent.AUDIO_PULSE_CURVE,
    );
    const treblePulse = Math.min(
      1,
      Math.max(
        0,
        (features.treble - TestAsemPageComponent.AUDIO_TREBLE_PULSE_THRESHOLD)
          / TestAsemPageComponent.AUDIO_TREBLE_PULSE_RANGE,
      ),
    ) * TestAsemPageComponent.AUDIO_TREBLE_PULSE_GAIN;

    return Math.max(beatPulse, treblePulse);
  }

  private audioMotion(features: AudioFeatures | null, timestamp: number): AudioMotion {
    return {
      pulse: this.audioPulse(features),
      horizontalSway: features
        ? Math.sin(timestamp * 0.004) * Math.min(0.06, features.mid * 0.35)
        : 0,
      verticalFloat: features
        ? Math.sin(timestamp * 0.007) * Math.min(0.05, features.treble * 0.2)
        : 0,
    };
  }

  private updateObjectOptions(timestamp: number): number {
    const orbitPhase = this.updateObjectOrbitPhase(
      timestamp,
      this.multipleObjectsEnabled() && this.isAudioPlaybackActive(),
    );
    if (!this.objectVisible() ||
        (this.faceTrackingEnabled() && !this.trackedFaceVisible)) {
      return 0;
    }
    const baseX = this.faceTrackingEnabled() ? this.smoothedFaceX : this.objectX();
    const baseY = this.faceTrackingEnabled() ? this.smoothedFaceY : this.objectY();
    const baseScale = this.faceTrackingEnabled() ? this.smoothedFaceScale : this.objectScale();
    const audioPlaybackActive = this.isAudioPlaybackActive();
    const features = audioPlaybackActive
      ? this.audioFeatures()
      : null;
    const bass = features?.bass ?? 0;
    const mid = features?.mid ?? 0;
    const treble = features?.treble ?? 0;
    const onset = features?.onset ?? 0;
    const motion = this.audioMotion(features, timestamp);
    const audioPulse = motion.pulse;
    const horizontalSway = motion.horizontalSway;
    const verticalFloat = motion.verticalFloat;
    const x = baseX + horizontalSway;
    const y = baseY + verticalFloat - audioPulse * 0.1;
    const scaleMultiplier = audioPlaybackActive
      ? TestAsemPageComponent.AUDIO_IDLE_SCALE_MULTIPLIER
        + audioPulse * TestAsemPageComponent.AUDIO_POP_SCALE_RANGE
      : 1;
    const scale = baseScale * scaleMultiplier;
    const depthStrength = Math.min(
      1,
      this.objectDepthStrength() + treble * 1.5 + onset * 0.5,
    );
    const rotation = this.landmarkTrackingEnabled() ? this.landmarkRoll : this.objectRotation();
    const opacity = this.objectOpacity() * (
      audioPlaybackActive
        ? TestAsemPageComponent.AUDIO_IDLE_OPACITY
          + audioPulse * (1 - TestAsemPageComponent.AUDIO_IDLE_OPACITY)
        : 1
    );
    const audioIntensity = Math.min(
      1,
      Math.max(bass * 0.5 + mid * 0.25 + treble * 0.25 + onset * 0.5, audioPulse),
    );

    if (!this.multipleObjectsEnabled()) {
      this.setObjectInstance(this.objectInstances[0], x, y, scale, rotation, opacity,
        depthStrength, audioIntensity);
      return 1;
    }

    const orbitRadiusX = baseScale * 0.8;
    const orbitRadiusY = orbitRadiusX * (640 / 480);
    for (let index = 0; index < TestAsemPageComponent.OBJECT_INSTANCE_COUNT; index += 1) {
      const angle = orbitPhase + index * TestAsemPageComponent.OBJECT_RING_PHASE;
      const instanceX = x + Math.cos(angle) * orbitRadiusX;
      const instanceY = y + Math.sin(angle) * orbitRadiusY;
      this.setObjectInstance(
        this.objectInstances[index],
        instanceX,
        instanceY,
        scale * 0.42,
        rotation,
        opacity,
        depthStrength,
        audioIntensity,
      );
    }
    return TestAsemPageComponent.OBJECT_INSTANCE_COUNT;
  }

  private updateObjectOrbitPhase(timestamp: number, playbackActive: boolean): number {
    if (!playbackActive) {
      this.lastObjectOrbitTimestamp = null;
      return this.objectOrbitPhase;
    }

    const previousTimestamp = this.lastObjectOrbitTimestamp;
    if (previousTimestamp !== null && timestamp > previousTimestamp) {
      this.objectOrbitPhase = (
        this.objectOrbitPhase + (timestamp - previousTimestamp) * 0.0015
      ) % (Math.PI * 2);
    }
    this.lastObjectOrbitTimestamp = timestamp;
    return this.objectOrbitPhase;
  }

  private setObjectInstance(
    object: WebglObjectOptions,
    x: number,
    y: number,
    scale: number,
    rotation: number,
    opacity: number,
    depthStrength: number,
    audioIntensity: number,
  ): void {
    object.x = x;
    object.y = y;
    object.scale = scale;
    object.rotation = rotation;
    object.opacity = opacity;
    object.depthStrength = depthStrength;
    object.audioIntensity = audioIntensity;
  }

  private updateLandmarkRoll(timestamp: number): void {
    const previousTimestamp = this.lastLandmarkRollTimestamp;
    if (previousTimestamp === null || timestamp <= previousTimestamp) {
      this.landmarkRoll = this.targetLandmarkRoll;
    } else {
      const elapsed = timestamp - previousTimestamp;
      const smoothing = 1 - Math.exp(
        -elapsed / TestAsemPageComponent.LANDMARK_ROLL_SMOOTHING_TIME_MS,
      );
      const difference = Math.atan2(
        Math.sin(this.targetLandmarkRoll - this.landmarkRoll),
        Math.cos(this.targetLandmarkRoll - this.landmarkRoll),
      );
      this.landmarkRoll += difference * smoothing;
    }
    this.lastLandmarkRollTimestamp = timestamp;
  }

  private getRecentLandmarkFace(): WasmFace | null {
    if (
      !this.faceTrackingEnabled()
      || !this.landmarkTrackingEnabled()
      || !this.latestLandmarkFace
      || this.cameraFrameNumber - this.latestLandmarkFaceFrame
        > TestAsemPageComponent.LANDMARK_FACE_MAX_AGE_FRAMES
    ) {
      return null;
    }
    return this.latestLandmarkFace;
  }

  private updateFaceTracking(faces: WasmFace[], landmarkAnchor = false): WasmFace[] {
    if (!this.faceTrackingEnabled()) {
      return faces;
    }

    const face = faces[0];
    if (!face) {
      this.missedFaceFrames += 1;
      if (
        this.missedFaceFrames <= TestAsemPageComponent.FACE_MISS_HOLD_DETECTIONS
        && this.trackingConfirmed
        && this.lastTrackedFace
      ) {
        this.trackedFaceVisible = true;
        return [this.lastTrackedFace];
      }
      if (this.missedFaceFrames > TestAsemPageComponent.FACE_MISS_HOLD_DETECTIONS) {
        this.trackedFaceVisible = false;
      }
      if (this.missedFaceFrames > TestAsemPageComponent.FACE_MISS_RESET_DETECTIONS) {
        this.resetFaceTracking();
      }
      return [];
    }

    if (this.candidateFace && this.isSameFaceCandidate(this.candidateFace, face)) {
      this.candidateFaceFrames += 1;
    } else {
      this.candidateFace = face;
      this.candidateFaceFrames = 1;
    }

    if (this.candidateFaceFrames >= 3) {
      this.trackingConfirmed = true;
    }
    const targetX = Math.min(1, Math.max(0, face.centerX / 640));
    const targetY = Math.min(1, Math.max(0, face.centerY / 480));
    const targetScale = Math.min(0.8, Math.max(0.08, (face.size / 640) * 1.25));
    const smoothing = landmarkAnchor ? 0.2 : 0.08;
    const positionDeadZone = landmarkAnchor ? 0.005 : 0.015;
    this.smoothedFaceX = this.smoothFaceValue(
      this.smoothedFaceX,
      targetX,
      positionDeadZone,
      smoothing,
    );
    this.smoothedFaceY = this.smoothFaceValue(
      this.smoothedFaceY,
      targetY,
      landmarkAnchor ? 0.006 : 0.018,
      smoothing,
    );
    this.smoothedFaceScale = this.smoothFaceValue(
      this.smoothedFaceScale,
      targetScale,
      landmarkAnchor ? 0.01 : 0.03,
      smoothing,
    );
    this.missedFaceFrames = 0;
    this.trackedFaceVisible = this.trackingConfirmed;
    if (this.trackingConfirmed) {
      this.lastTrackedFace = face;
    }
    return this.trackingConfirmed ? [face] : [];
  }

  private resetFaceTracking(): void {
    this.trackedFaceVisible = false;
    this.lastTrackedFace = null;
    this.missedFaceFrames = 0;
    this.candidateFace = null;
    this.candidateFaceFrames = 0;
    this.trackingConfirmed = false;
    this.smoothedFaceX = this.objectX();
    this.smoothedFaceY = this.objectY();
    this.smoothedFaceScale = this.objectScale();
  }

  private smoothFaceValue(
    current: number,
    target: number,
    deadZone: number,
    smoothing = 0.08,
  ): number {
    if (Math.abs(target - current) <= deadZone) {
      return current;
    }
    return current + (target - current) * smoothing;
  }

  private filterFaceCandidates(faces: WasmFace[]): WasmFace[] {
    return faces.filter((face) => {
      const withinBounds = face.centerX >= 0 && face.centerX <= 640
        && face.centerY >= 0 && face.centerY <= 480;
      const plausibleSize = face.size >= 45 && face.size <= 360;
      return withinBounds && plausibleSize && face.confidence >= 0.1;
    });
  }

  private isSameFaceCandidate(previous: WasmFace, current: WasmFace): boolean {
    const allowedDistance = Math.max(30, Math.min(previous.size, current.size) * 0.35);
    return Math.hypot(
      previous.centerX - current.centerX,
      previous.centerY - current.centerY,
    ) <= allowedDistance;
  }

  private loadImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      const objectUrl = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not decode the selected image'));
      };
      image.src = objectUrl;
    });
  }

  private loadImageSource(source: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not prepare the object image'));
      image.src = source;
    });
  }

  private async prepareObjectImage(image: HTMLImageElement): Promise<HTMLImageElement> {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('Could not prepare object image data');
    }

    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < pixels.data.length; index += 4) {
      const isNearBlack = pixels.data[index] < 16
        && pixels.data[index + 1] < 16
        && pixels.data[index + 2] < 16;
      if (isNearBlack) {
        pixels.data[index + 3] = 0;
      }

    }
    context.putImageData(pixels, 0, 0);
    return this.loadImageSource(canvas.toDataURL('image/png'));
  }

  private processAudioFrame(): void {
    if (!this.audioReady || !this.audioAnalyser || !this.audioContext) {
      return;
    }
    if (!this.isAudioPlaybackActive()) {
      this.stopAudioAnalysis();
      return;
    }
    const captureStartedAt = performance.now();
    this.audioAnalyser.getFloatTimeDomainData(this.audioSamples);
    const audioCaptureMs = performance.now() - captureStartedAt;
    try {
      const features = this.audioWasm.process(this.audioSamples);
      this.recordAudioPerformance(audioCaptureMs, this.audioWasm.getLastProcessTimings());
      this.recordAudioFeatureSample(features);
      if (features.rms < 0.01) {
        this.audioFeatures.set({
          ...features,
          bass: 0,
          mid: 0,
          treble: 0,
          onset: 0,
        });
        return;
      }
      this.audioFeatures.set(features);
    } catch (error) {
      console.error('[TestAsemPage] Audio frame analysis failed', error);
      this.stopAudioAnalysisLoop();
      this.audioReady = false;
      this.audioStatus.set('Audio analysis unavailable');
    }
  }

  private resetPerformanceSamples(): void {
    this.cameraPerformanceSamples = [];
    this.audioPerformanceSamples = [];
    this.performanceFrameCount = 0;
    this.performanceAudioCount = 0;
    this.lastCameraFrameTimestamp = null;
    this.performanceCaptureStartedAt = performance.now();
    this.performanceCaptureEndedAt = null;
    this.performanceCaptureStatus.set('capturing');
    this.performanceSummary.set(null);
  }

  private recordCameraPerformance(sample: CameraPerformanceSample): void {
    if (this.performanceCaptureStatus() !== 'capturing') {
      return;
    }
    this.cameraPerformanceSamples.push(sample);
    if (this.cameraPerformanceSamples.length > TestAsemPageComponent.PERFORMANCE_SAMPLE_LIMIT) {
      this.cameraPerformanceSamples.shift();
    }
    this.performanceFrameCount += 1;
    if (this.isPerformanceCaptureExpired()) {
      this.finishPerformanceCapture(false);
      return;
    }
    if (this.performanceFrameCount % TestAsemPageComponent.PERFORMANCE_UPDATE_INTERVAL === 0) {
      this.updatePerformanceSummary();
    }
  }

  private recordAudioPerformance(
    audioCaptureMs: number,
    timings: AudioProcessTimings,
  ): void {
    if (this.performanceCaptureStatus() !== 'capturing') {
      return;
    }
    this.audioPerformanceSamples.push({ audioCaptureMs, ...timings });
    if (this.audioPerformanceSamples.length > TestAsemPageComponent.PERFORMANCE_SAMPLE_LIMIT) {
      this.audioPerformanceSamples.shift();
    }
    this.performanceAudioCount += 1;
    if (this.isPerformanceCaptureExpired()) {
      this.finishPerformanceCapture(false);
      return;
    }
    if (this.performanceAudioCount % TestAsemPageComponent.PERFORMANCE_UPDATE_INTERVAL === 0) {
      this.updatePerformanceSummary();
    }
  }

  private isPerformanceCaptureExpired(): boolean {
    return this.performanceCaptureStartedAt !== null
      && performance.now() - this.performanceCaptureStartedAt
        >= TestAsemPageComponent.PERFORMANCE_CAPTURE_DURATION_MS;
  }

  private finishPerformanceCapture(stoppedEarly: boolean): void {
    if (this.performanceCaptureStatus() !== 'capturing') {
      return;
    }
    this.performanceCaptureEndedAt = performance.now();
    this.performanceCaptureStatus.set(
      stoppedEarly && !this.isPerformanceCaptureExpired() ? 'stopped' : 'complete',
    );
    this.updatePerformanceSummary();
  }

  private updatePerformanceSummary(): void {
    const cameraSamples = this.cameraPerformanceSamples;
    const audioSamples = this.audioPerformanceSamples;
    const metric = (
      label: string,
      values: number[],
    ): PerformanceMetric => {
      if (values.length === 0) {
        return { label, p50Ms: null, p95Ms: null, maxMs: null };
      }
      values.sort((left, right) => left - right);
      const percentile = (fraction: number): number =>
        values[Math.max(0, Math.ceil(values.length * fraction) - 1)];
      const round = (value: number): number => Math.round(value * 100) / 100;
      return {
        label,
        p50Ms: round(percentile(0.5)),
        p95Ms: round(percentile(0.95)),
        maxMs: round(values[values.length - 1]),
      };
    };
    const cameraMetric = (
      label: string,
      read: (sample: CameraPerformanceSample) => number | null,
    ): PerformanceMetric => metric(
      label,
      cameraSamples
        .map(read)
        .filter((value): value is number => value !== null),
    );
    const audioMetric = (
      label: string,
      read: (sample: AudioPerformanceSample) => number,
    ): PerformanceMetric => metric(label, audioSamples.map(read));
    const captureDurationMs = this.performanceCaptureStartedAt === null
      ? 0
      : Math.max(
        0,
        Math.min(
          this.performanceCaptureEndedAt ?? performance.now(),
          this.performanceCaptureStartedAt + TestAsemPageComponent.PERFORMANCE_CAPTURE_DURATION_MS,
        ) - this.performanceCaptureStartedAt,
      );
    const frameInterval = cameraMetric('Frame interval', (sample) => sample.frameIntervalMs);
    const processing = cameraMetric('Total frame processing', (sample) => sample.processingMs);

    this.performanceSummary.set({
      captureDurationMs,
      cameraSampleCount: cameraSamples.length,
      audioSampleCount: audioSamples.length,
      landmarkDelegate: this.landmarkDelegate() ?? 'not enabled',
      medianFps: frameInterval.p50Ms && frameInterval.p50Ms > 0
        ? Math.round((1000 / frameInterval.p50Ms) * 10) / 10
        : null,
      meets30FpsBudget: processing.p95Ms === null ? null : processing.p95Ms <= 1000 / 30,
      meets60FpsBudget: processing.p95Ms === null ? null : processing.p95Ms <= 1000 / 60,
      metrics: [
        frameInterval,
        cameraMetric('Camera capture + readback', (sample) => sample.cameraCaptureMs),
        cameraMetric('Face landmarks (320×240, every 4 frames)', (sample) => sample.landmarkDetectionMs),
        cameraMetric('RGBA to grayscale', (sample) => sample.grayscaleMs),
        cameraMetric('Pico detection', (sample) => sample.picoDetectionMs),
        cameraMetric('Face candidate filtering', (sample) => sample.faceFilteringMs),
        cameraMetric('Display filter', (sample) => sample.displayFilterMs),
        cameraMetric('Object updates', (sample) => sample.objectUpdateMs),
        cameraMetric('WebGL texture upload (CPU)', (sample) => sample.webglTextureUploadMs),
        cameraMetric('WebGL draw submission (CPU)', (sample) => sample.webglDrawSubmissionMs),
        cameraMetric('Render total', (sample) => sample.renderMs),
        processing,
        audioMetric('Audio capture', (sample) => sample.audioCaptureMs),
        audioMetric('PCM transfer to Wasm', (sample) => sample.pcmTransferMs),
        audioMetric('Wasm audio processing', (sample) => sample.wasmProcessMs),
      ],
    });
  }

  private recordAudioFeatureSample(features: AudioFeatures): void {
    if (!this.audioFeatureCaptureActive()) {
      return;
    }
    this.audioFeatureCaptureSamples.push({
      elapsedMs: Math.round(performance.now() - this.audioFeatureCaptureStartedAt),
      trackTimeSeconds: this.audioElement?.currentTime ?? 0,
      ...features,
    });
  }

  private finishAudioFeatureCapture(): void {
    if (!this.audioFeatureCaptureActive()) {
      return;
    }
    if (this.audioFeatureCaptureTimeout !== null) {
      window.clearTimeout(this.audioFeatureCaptureTimeout);
      this.audioFeatureCaptureTimeout = null;
    }
    this.audioFeatureCaptureActive.set(false);
    if (this.audioFeatureCaptureSamples.length === 0) {
      this.audioFeatureCaptureStatus.set('No audio feature samples were captured.');
      return;
    }

    const csv = this.buildAudioFeatureCsv(this.audioFeatureCaptureSamples);
    const sampleCount = this.audioFeatureCaptureSamples.length;
    this.audioFeatureCaptureSamples = [];
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = `audio-features-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      this.audioFeatureCaptureStatus.set(`Downloaded ${sampleCount} samples as CSV.`);
    } catch (error) {
      console.error('[TestAsemPage] Audio feature capture download failed', error);
      this.audioFeatureCaptureStatus.set('Could not download the audio feature capture.');
    }
  }

  private buildAudioFeatureCsv(samples: AudioFeatureSample[]): string {
    const header = 'elapsed_ms,track_time_s,rms,bass,mid,treble,onset';
    const rows = samples.map((sample) => [
      sample.elapsedMs,
      sample.trackTimeSeconds.toFixed(3),
      sample.rms.toFixed(6),
      sample.bass.toFixed(6),
      sample.mid.toFixed(6),
      sample.treble.toFixed(6),
      sample.onset.toFixed(6),
    ].join(','));
    return [header, ...rows].join('\n');
  }

  private cancelAudioFeatureCapture(): void {
    if (this.audioFeatureCaptureTimeout !== null) {
      window.clearTimeout(this.audioFeatureCaptureTimeout);
      this.audioFeatureCaptureTimeout = null;
    }
    this.audioFeatureCaptureActive.set(false);
    this.audioFeatureCaptureSamples = [];
  }

  private startAudioAnalysisLoop(): void {
    if (this.audioAnalysisTimer === null && this.isAudioPlaybackActive()) {
      this.audioAnalysisTimer = window.setInterval(
        () => this.processAudioFrame(),
        1000 / 30,
      );
    }
  }

  private stopAudioAnalysisLoop(): void {
    if (this.audioAnalysisTimer !== null) {
      window.clearInterval(this.audioAnalysisTimer);
      this.audioAnalysisTimer = null;
    }
  }

  private isAudioPlaybackActive(): boolean {
    return this.audioReactiveEnabled()
      && this.audioContext?.state === 'running'
      && this.audioElement !== null
      && !this.audioElement.paused
      && !this.audioElement.ended;
  }
}

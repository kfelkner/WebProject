import {
  Component,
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
  WebglObjectOptions,
} from '../../shared/services/webgl-camera-renderer.service';
import { FaceLandmarkerService } from '../../shared/services/face-landmarker.service';
import { AudioFeatures, AudioWasmService } from '../../shared/services/audio-wasm.service';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

@Component({
  templateUrl: './testasem-page.html',
  styleUrl: './testasem-page.css',
})
export class TestAsemPageComponent implements OnInit, OnDestroy {
  private static readonly FACE_DETECTION_FRAME_INTERVAL = 1;
  private static readonly FACE_MISS_HOLD_DETECTIONS = 30;
  private static readonly FACE_MISS_RESET_DETECTIONS = 60;
  private static readonly LANDMARK_FRAME_INTERVAL = 2;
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
  private landmarkRoll = 0;
  private audioContext: AudioContext | null = null;
  private audioAnalyser: AnalyserNode | null = null;
  private audioSource: MediaElementAudioSourceNode | null = null;
  private audioAnalysisTimer: number | null = null;
  private audioSamples = new Float32Array(1024);
  private audioReady = false;
  private audioInitializing: Promise<void> | null = null;
  private audioElement: HTMLAudioElement | null = null;
  readonly audioUrl = signal('');
  private trackLoadRequest = 0;
  private objectImage: HTMLImageElement | null = null;
  private readonly grayscaleFrame = new Uint8Array(640 * 480);
  private readonly displayRgba = new Uint8ClampedArray(640 * 480 * 4);
  readonly status = signal('Loading');
  readonly error = signal('');
  readonly faces = signal<WasmFace[]>([]);
  readonly selectedFile = signal('');
  readonly cameraStarting = signal(false);
  readonly cameraRunning = signal(false);
  readonly filterEnabled = signal(false);
  readonly renderingMode = signal<'webgl' | 'canvas'>('canvas');
  readonly objectVisible = signal(true);
  readonly objectX = signal(0.5);
  readonly objectY = signal(0.3);
  readonly objectScale = signal(0.25);
  readonly objectRotation = signal(0);
  readonly objectOpacity = signal(1);
  readonly objectDepthStrength = signal(0);
  readonly selectedObjectFile = signal('');
  readonly tracks = signal<Track[]>([]);
  readonly selectedTrackId = signal('');
  readonly audioFeatures = signal<AudioFeatures | null>(null);
  readonly audioStatus = signal('');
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
    this.audioElement?.pause();
    this.audioElement = null;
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
    this.cameraContext = null;
    this.faces.set([]);
    this.resetFaceTracking();
    this.landmarkRoll = 0;
    this.webgl.dispose();
  }

  toggleFilter(): void {
    this.filterEnabled.update((enabled) => !enabled);
  }

  toggleObject(): void {
    this.objectVisible.update((visible) => !visible);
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
      this.landmarkRoll = 0;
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
      try {
        this.cameraFrameNumber += 1;
        context.drawImage(video, 0, 0, 640, 480);
        const rgba = context.getImageData(0, 0, 640, 480).data;
        let landmarkFace: WasmFace | null = null;
        if (
          this.landmarkTrackingEnabled()
          && this.cameraFrameNumber % TestAsemPageComponent.LANDMARK_FRAME_INTERVAL === 0
        ) {
          try {
            const pose = this.faceLandmarker.detect(video, timestamp);
            if (pose) {
              this.landmarkRoll += (pose.roll - this.landmarkRoll) * 0.35;
              landmarkFace = {
                centerX: pose.centerX * 640,
                centerY: pose.centerY * 480,
                size: Math.max(pose.width * 640, pose.height * 480),
                confidence: 1,
              };
            }
          } catch (error) {
            console.error('[TestAsemPage] Landmark detection failed; disabling landmark rotation', error);
            this.landmarkTrackingEnabled.set(false);
            this.landmarkRoll = 0;
            this.error.set('Landmark tracking failed. Face-box tracking remains available.');
          }
        }
        let validFaces = this.faces();
        if (this.cameraFrameNumber % TestAsemPageComponent.FACE_DETECTION_FRAME_INTERVAL === 0) {
          for (let index = 0, pixel = 0; index < rgba.length; index += 4, pixel += 1) {
            this.grayscaleFrame[pixel] = Math.round(
              rgba[index] * 0.299 + rgba[index + 1] * 0.587 + rgba[index + 2] * 0.114,
            );
          }
          const result = this.wasm.processFrame(this.grayscaleFrame);
          const candidates = this.filterFaceCandidates(result.faces);
          if (this.faceTrackingEnabled() && candidates.length === 0 && landmarkFace) {
            candidates.push(landmarkFace);
          }
          validFaces = this.updateFaceTracking(candidates);
          this.faces.set(validFaces);
        }
        const displayFrame = this.prepareDisplayFrame(rgba, validFaces);
        const object = this.objectOptions(timestamp);
        if (this.renderingMode() === 'webgl') {
          try {
            this.webgl.render(displayFrame, 640, 480, object);
          } catch (error) {
            console.warn('[TestAsemPage] WebGL rendering failed, using 2D canvas fallback', error);
            this.renderingMode.set('canvas');
            this.renderFrame(displayFrame, object);
          }
        } else {
          this.renderFrame(displayFrame, object);
        }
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
    object: WebglObjectOptions | null = null,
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
    if (object) {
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

  private objectOptions(timestamp: number): WebglObjectOptions | null {
    if (!this.objectVisible() ||
        (this.faceTrackingEnabled() && !this.trackedFaceVisible)) {
      return null;
    }
    const baseX = this.faceTrackingEnabled() ? this.smoothedFaceX : this.objectX();
    const baseY = this.faceTrackingEnabled() ? this.smoothedFaceY : this.objectY();
    const baseScale = this.faceTrackingEnabled() ? this.smoothedFaceScale : this.objectScale();
    const features = this.isAudioPlaybackActive()
      ? this.audioFeatures()
      : null;
    const bass = features?.bass ?? 0;
    const mid = features?.mid ?? 0;
    const treble = features?.treble ?? 0;
    const onset = features?.onset ?? 0;
    const horizontalSway = features
      ? Math.sin(timestamp * 0.004) * Math.min(0.06, mid * 0.35)
      : 0;
    const verticalFloat = features
      ? Math.sin(timestamp * 0.007) * Math.min(0.05, treble * 0.2)
      : 0;
    const x = Math.min(0.96, Math.max(0.04, baseX + horizontalSway));
    const y = Math.min(0.96, Math.max(0.04, baseY + verticalFloat - onset * 0.04));
    const scalePulse = Math.min(0.5, bass * 1.5 + onset * 0.5);
    const scale = baseScale * (1 + scalePulse);
    const depthStrength = Math.min(
      1,
      this.objectDepthStrength() + treble * 1.5 + onset * 0.5,
    );
    return {
      x,
      y,
      scale,
      rotation: this.landmarkTrackingEnabled() ? this.landmarkRoll : this.objectRotation(),
      opacity: this.objectOpacity(),
      depthStrength,
      audioIntensity: Math.min(
        1,
        bass * 0.5 + (features?.mid ?? 0) * 0.25
          + (features?.treble ?? 0) * 0.25 + onset * 0.5,
      ),
    };
  }

  private updateFaceTracking(faces: WasmFace[]): WasmFace[] {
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
    this.smoothedFaceX = this.smoothFaceValue(this.smoothedFaceX, targetX, 0.015);
    this.smoothedFaceY = this.smoothFaceValue(this.smoothedFaceY, targetY, 0.018);
    this.smoothedFaceScale = this.smoothFaceValue(
      this.smoothedFaceScale,
      targetScale,
      0.03,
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

  private smoothFaceValue(current: number, target: number, deadZone: number): number {
    if (Math.abs(target - current) <= deadZone) {
      return current;
    }
    return current + (target - current) * 0.08;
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
    this.audioAnalyser.getFloatTimeDomainData(this.audioSamples);
    try {
      const features = this.audioWasm.process(this.audioSamples);
      if (features.rms < 0.01) {
        this.audioFeatures.set(null);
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

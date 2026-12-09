import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestAsemPageComponent } from './testasem-page';
import { AuthService } from '../../shared/services/auth.service';
import { AudioWasmService } from '../../shared/services/audio-wasm.service';
import { FaceLandmarkerService } from '../../shared/services/face-landmarker.service';
import { Track } from '../../shared/models/track.model';
import { User } from '../../shared/models/user.model';
import { TrackService } from '../../shared/services/track.service';
import { WasmService } from '../../shared/services/wasm.service';
import { WebglCameraRendererService } from '../../shared/services/webgl-camera-renderer.service';

describe('TestAsemPageComponent camera lifecycle', () => {
  let fixture: ComponentFixture<TestAsemPageComponent>;
  let currentUser: WritableSignal<User | null>;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let track: MediaStreamTrack;
  let stream: MediaStream;
  let wasmMock: {
    initialize: ReturnType<typeof vi.fn>;
    shutdown: ReturnType<typeof vi.fn>;
    processFrame: ReturnType<typeof vi.fn>;
  };
  let webglMock: {
    initialize: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    renderVideo: ReturnType<typeof vi.fn>;
    setObjectImage: ReturnType<typeof vi.fn>;
  };
  let getCanvasContext: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    const user: User = {
      id: 'user-1',
      name: 'Demo',
      email: 'demo@example.com',
      isDemo: true,
      createdAt: '',
    };
    currentUser = signal<User | null>(user);
    wasmMock = {
      initialize: vi.fn(),
      shutdown: vi.fn(),
      processFrame: vi.fn(() => ({ faces: [] })),
    };
    webglMock = {
      initialize: vi.fn(),
      dispose: vi.fn(),
      renderVideo: vi.fn(() => ({ textureUploadMs: 1, drawSubmissionMs: 1 })),
      setObjectImage: vi.fn(),
    };
    track = {
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as MediaStreamTrack;
    stream = {
      getTracks: () => [track],
    } as unknown as MediaStream;
    getUserMedia = vi.fn().mockResolvedValue(stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn().mockReturnValue(123));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    getCanvasContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as CanvasRenderingContext2D,
    );

    await TestBed.configureTestingModule({
      imports: [TestAsemPageComponent],
      providers: [
        {
          provide: AuthService,
          useValue: { currentUser, profile: vi.fn(() => of(user)) },
        },
        { provide: WasmService, useValue: wasmMock },
        {
          provide: WebglCameraRendererService,
          useValue: webglMock,
        },
        {
          provide: FaceLandmarkerService,
          useValue: {
            close: vi.fn(),
            resetDetectionState: vi.fn(),
            consumeError: vi.fn(() => null),
            consumeLatestDetection: vi.fn(() => null),
            consumePerformanceSamples: vi.fn(() => []),
            detect: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: AudioWasmService,
          useValue: { shutdown: vi.fn(), reset: vi.fn() },
        },
        {
          provide: TrackService,
          useValue: {
            list: vi.fn(() => of({ items: [] })),
            audio: vi.fn(() => of(new Blob())),
            cover: vi.fn(() => of(new Blob())),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestAsemPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });
    TestBed.resetTestingModule();
  });

  it('shows diagnostics and capture tools only for the demo account', () => {
    const component = fixture.componentInstance;
    component.audioUrl.set('blob:demo-track');
    component.audioFeatures.set({ rms: 0.1, bass: 0.2, mid: 0.3, treble: 0.4, onset: 0.5 });
    component.performanceSummary.set({
      captureDurationMs: 30_000,
      cameraSampleCount: 1,
      audioSampleCount: 1,
      landmarkSampleCount: 1,
      landmarkDelegate: 'GPU',
      medianFps: 60,
      averageFps: 50,
      meets30FpsBudget: true,
      meets60FpsBudget: true,
      metrics: [],
    });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    currentUser.set({
      id: 'user-1',
      name: 'Test User',
      email: 'user@example.com',
      isDemo: false,
      createdAt: '',
    });
    fixture.detectChanges();
    expect(root.querySelector('.diagnostics-panel')).toBeNull();
    expect(root.querySelector('.performance-panel')).toBeNull();
    expect(root.querySelector('.capture-button')).toBeNull();
    expect(root.querySelector('.feature-grid')).toBeNull();

    currentUser.set({
      id: 'demo-user',
      name: 'Demo',
      email: 'demo@example.com',
      isDemo: true,
      createdAt: '',
    });
    fixture.detectChanges();

    expect(root.querySelector('.diagnostics-panel')).not.toBeNull();
    expect(root.querySelector('.performance-panel')).not.toBeNull();
    expect(root.querySelector('.capture-button')).not.toBeNull();
    expect(root.querySelector('.feature-grid')).not.toBeNull();
  });

  it('releases the stream and frame callback when camera stops', async () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    vi.spyOn(video, 'play').mockResolvedValue();

    await fixture.componentInstance.startCamera();
    expect(fixture.componentInstance.cameraRunning()).toBe(true);

    fixture.componentInstance.stopCamera();

    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(fixture.componentInstance.cameraRunning()).toBe(false);
    expect(fixture.componentInstance.status()).toBe('Ready');
    expect(cancelAnimationFrame).toHaveBeenCalledWith(123);
  });

  it('stops a late stream when camera startup is cancelled', async () => {
    let resolveStream!: (value: MediaStream) => void;
    getUserMedia.mockReturnValue(new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    }));

    const startRequest = fixture.componentInstance.startCamera();
    fixture.componentInstance.stopCamera();
    resolveStream(stream);
    await startRequest;

    expect(track.stop).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.cameraRunning()).toBe(false);
    expect(fixture.componentInstance.cameraStarting()).toBe(false);
  });

  it('reports camera permission failures without leaving startup active', async () => {
    const component = fixture.componentInstance;
    getUserMedia.mockRejectedValue(new Error('Permission denied'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await component.startCamera();

    expect(component.cameraRunning()).toBe(false);
    expect(component.cameraStarting()).toBe(false);
    expect(component.status()).toBe('Unavailable');
    expect(component.error()).toBe('Permission denied');
  });

  it('stops rendering and reports an externally ended camera track', async () => {
    const component = fixture.componentInstance;
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    vi.spyOn(video, 'play').mockResolvedValue();

    await component.startCamera();
    component['cameraTrackEndedHandler']();

    expect(track.stop).toHaveBeenCalledOnce();
    expect(component.cameraRunning()).toBe(false);
    expect(component.status()).toBe('Unavailable');
    expect(component.error()).toContain('camera stream ended');
  });

  it('keeps the 2D renderer available when WebGL initialization fails', async () => {
    const component = fixture.componentInstance;
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    vi.spyOn(video, 'play').mockResolvedValue();
    webglMock.initialize.mockImplementation(() => {
      throw new Error('WebGL2 is not available');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await component.startCamera();

    expect(component.cameraRunning()).toBe(true);
    expect(component.renderingMode()).toBe('canvas');
    component.stopCamera();
  });

  it('switches to the 2D renderer when WebGL rendering reports a lost context', async () => {
    const component = fixture.componentInstance;
    const cameraContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(640 * 480 * 4),
      })),
    };
    const picoContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(320 * 240 * 4),
      })),
    };
    const fallbackContext = {
      createImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(640 * 480 * 4),
      })),
      putImageData: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      restore: vi.fn(),
    };
    getCanvasContext.mockReset()
      .mockReturnValueOnce(cameraContext as unknown as CanvasRenderingContext2D)
      .mockReturnValueOnce(picoContext as unknown as CanvasRenderingContext2D)
      .mockReturnValueOnce(fallbackContext as unknown as CanvasRenderingContext2D);
    webglMock.renderVideo.mockImplementation(() => {
      throw new Error('WebGL context is lost');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'readyState', {
      configurable: true,
      value: HTMLMediaElement.HAVE_CURRENT_DATA,
    });
    vi.spyOn(video, 'play').mockResolvedValue();

    await component.startCamera();

    expect(component.renderingMode()).toBe('canvas');
    expect(cameraContext.getImageData).toHaveBeenCalledWith(0, 0, 640, 480);
    expect(fallbackContext.putImageData).toHaveBeenCalledOnce();
    component.stopCamera();
  });

  it('initializes Pico at 320x240 and scales its detections to camera coordinates', () => {
    const component = fixture.componentInstance;
    const picoFace = {
      centerX: 120,
      centerY: 80,
      size: 60,
      confidence: 0.9,
    };

    expect(wasmMock.initialize).toHaveBeenCalledWith(320, 240);
    expect(component['scalePicoFacesToCamera']([picoFace])).toEqual([{
      centerX: 240,
      centerY: 160,
      size: 120,
      confidence: 0.9,
    }]);
  });

  it('uses the low-resolution Pico readback and direct video WebGL rendering', async () => {
    const component = fixture.componentInstance;
    const cameraContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(640 * 480 * 4),
      })),
    };
    const picoContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(320 * 240 * 4),
      })),
    };
    getCanvasContext
      .mockReset()
      .mockReturnValueOnce(cameraContext as unknown as CanvasRenderingContext2D)
      .mockReturnValueOnce(picoContext as unknown as CanvasRenderingContext2D);
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'readyState', {
      configurable: true,
      value: HTMLMediaElement.HAVE_CURRENT_DATA,
    });
    vi.spyOn(video, 'play').mockResolvedValue();

    await component.startCamera();

    expect(picoContext.drawImage).toHaveBeenCalledWith(video, 0, 0, 320, 240);
    expect(picoContext.getImageData).toHaveBeenCalledWith(0, 0, 320, 240);
    expect(cameraContext.drawImage).not.toHaveBeenCalled();
    expect(cameraContext.getImageData).not.toHaveBeenCalled();
    expect(webglMock.renderVideo).toHaveBeenCalledWith(
      video,
      640,
      480,
      expect.any(Array),
      expect.any(Number),
    );
    component.stopCamera();
  });

  it('rejects object image formats outside PNG and JPEG', async () => {
    const component = fixture.componentInstance;
    const input = document.createElement('input');
    const file = new File(['image'], 'object.gif', { type: 'image/gif' });
    Object.defineProperty(input, 'files', { value: [file] });

    await component.processObjectImage({ target: input } as unknown as Event);

    expect(component.error()).toBe('Please select a PNG or JPG image for the object');
    expect(webglMock.setObjectImage).not.toHaveBeenCalled();
  });

  it('rejects object images over 5 MB before decoding', async () => {
    const component = fixture.componentInstance;
    const input = document.createElement('input');
    const file = new File(
      [new Uint8Array(5 * 1024 * 1024 + 1)],
      'large.png',
      { type: 'image/png' },
    );
    Object.defineProperty(input, 'files', { value: [file] });

    await component.processObjectImage({ target: input } as unknown as Event);

    expect(component.error()).toBe('The image must be no larger than 5 MB.');
    expect(webglMock.setObjectImage).not.toHaveBeenCalled();
  });

  it('rejects object image dimensions beyond the supported texture edge', async () => {
    const component = fixture.componentInstance;

    await expect(component['prepareObjectImage']({
      naturalWidth: 4097,
      naturalHeight: 1000,
    } as HTMLImageElement)).rejects.toThrow(
      'Image dimensions must be between 1 and 4096 pixels per side.',
    );
  });

  it('reports an error when a PNG file cannot be decoded', async () => {
    const component = fixture.componentInstance;
    const input = document.createElement('input');
    const file = new File(['not a PNG'], 'corrupt.png', { type: 'image/png' });
    const revokeObjectURL = vi.fn();
    class BrokenImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    Object.defineProperty(input, 'files', { value: [file] });
    vi.stubGlobal('Image', BrokenImage);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:corrupt'),
      revokeObjectURL,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await component.processObjectImage({ target: input } as unknown as Event);

    expect(component.error()).toBe('Could not decode the selected image');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:corrupt');
    expect(webglMock.setObjectImage).not.toHaveBeenCalled();
  });

  it('preserves transparent pixels when preparing an object image', async () => {
    const component = fixture.componentInstance;
    const pixels = {
      data: new Uint8ClampedArray([100, 120, 140, 0]),
    };
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => pixels),
      putImageData: vi.fn(),
    };
    class ImmediateImage {
      naturalWidth = 1;
      naturalHeight = 1;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    getCanvasContext.mockReset()
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.stubGlobal('Image', ImmediateImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,test');

    await component['prepareObjectImage']({
      naturalWidth: 1,
      naturalHeight: 1,
    } as HTMLImageElement);

    expect(context.putImageData).toHaveBeenCalledWith(pixels, 0, 0);
    expect(pixels.data[3]).toBe(0);
  });

  it('reports camera percentiles and the measured frame budgets', () => {
    const component = fixture.componentInstance;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    component['resetPerformanceSamples']();
    const sample = {
      frameIntervalMs: 33.3,
      cameraCaptureMs: 2,
      grayscaleMs: 4,
      picoDetectionMs: 5,
      faceFilteringMs: 0.2,
      displayFilterMs: 1,
      objectUpdateMs: 0.1,
      webglTextureUploadMs: 1.5,
      webglDrawSubmissionMs: 0.5,
      renderMs: 3,
      processingMs: 20,
    };

    for (let frame = 0; frame < 30; frame += 1) {
      component['recordCameraPerformance'](sample);
    }

    const summary = component.performanceSummary();
    expect(summary?.cameraSampleCount).toBe(30);
    expect(summary?.medianFps).toBe(30);
    expect(summary?.meets30FpsBudget).toBe(true);
    expect(summary?.meets60FpsBudget).toBe(false);
    expect(summary?.metrics.find((metric) => metric.label === 'Total frame processing')?.p95Ms)
      .toBe(20);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.performance-table')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Total frame processing');
  });

  it('distinguishes median-interval FPS from average sample throughput', () => {
    const component = fixture.componentInstance;
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    component['resetPerformanceSamples']();
    const sample = {
      frameIntervalMs: 33.3,
      cameraCaptureMs: 2,
      grayscaleMs: 4,
      picoDetectionMs: 5,
      faceFilteringMs: 0.2,
      displayFilterMs: 1,
      objectUpdateMs: 0.1,
      webglTextureUploadMs: 1.5,
      webglDrawSubmissionMs: 0.5,
      renderMs: 3,
      processingMs: 20,
    };
    for (let frame = 0; frame < 10; frame += 1) {
      component['recordCameraPerformance'](sample);
    }

    now = 1100;
    component['updatePerformanceSummary']();

    expect(component.performanceSummary()?.medianFps).toBe(30);
    expect(component.performanceSummary()?.averageFps).toBe(10);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Average throughput');
  });

  it('uses the entire capture window instead of only the latest frames', () => {
    const component = fixture.componentInstance;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    component['resetPerformanceSamples']();
    const sample = (processingMs: number) => ({
      frameIntervalMs: 33.3,
      cameraCaptureMs: 2,
      grayscaleMs: 4,
      picoDetectionMs: 5,
      faceFilteringMs: 0.2,
      displayFilterMs: 1,
      objectUpdateMs: 0.1,
      webglTextureUploadMs: 1.5,
      webglDrawSubmissionMs: 0.5,
      renderMs: 3,
      processingMs,
    });

    for (let frame = 1; frame <= 150; frame += 1) {
      component['recordCameraPerformance'](sample(frame));
    }

    const summary = component.performanceSummary();
    expect(summary?.cameraSampleCount).toBe(150);
    expect(summary?.metrics.find((metric) => metric.label === 'Total frame processing')?.p50Ms)
      .toBe(75);
    expect(summary?.metrics.find((metric) => metric.label === 'Total frame processing')?.p95Ms)
      .toBe(143);
  });

  it('freezes camera and audio samples when the 30-second profile completes', () => {
    const component = fixture.componentInstance;
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    component['resetPerformanceSamples']();
    const sample = {
      frameIntervalMs: 33.3,
      cameraCaptureMs: 2,
      grayscaleMs: 4,
      picoDetectionMs: 5,
      faceFilteringMs: 0.2,
      displayFilterMs: 1,
      objectUpdateMs: 0.1,
      webglTextureUploadMs: 1.5,
      webglDrawSubmissionMs: 0.5,
      renderMs: 3,
      processingMs: 20,
    };

    for (let frame = 0; frame < 30; frame += 1) {
      component['recordCameraPerformance'](sample);
    }
    component['recordAudioPerformance'](0.1, {
      pcmTransferMs: 0.2,
      wasmProcessMs: 0.9,
    });
    expect(component.performanceCaptureStatus()).toBe('capturing');

    now = 30_100;
    component['recordCameraPerformance'](sample);
    expect(component.performanceCaptureStatus()).toBe('complete');
    expect(component.performanceSummary()?.captureDurationMs).toBe(30_000);
    expect(component.performanceSummary()?.cameraSampleCount).toBe(31);
    expect(component.performanceSummary()?.audioSampleCount).toBe(1);

    component['recordCameraPerformance'](sample);
    component['recordAudioPerformance'](0.1, {
      pcmTransferMs: 0.2,
      wasmProcessMs: 0.9,
    });
    expect(component.performanceSummary()?.cameraSampleCount).toBe(31);
    expect(component.performanceSummary()?.audioSampleCount).toBe(1);
  });

  it('reports PCM transfer and Wasm audio processing percentiles', () => {
    const component = fixture.componentInstance;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    component['resetPerformanceSamples']();
    for (let block = 0; block < 30; block += 1) {
      component['recordAudioPerformance'](0.1, {
        pcmTransferMs: 0.2,
        wasmProcessMs: 0.9,
      });
    }

    const summary = component.performanceSummary();
    expect(summary?.audioSampleCount).toBe(30);
    expect(summary?.metrics.find((metric) => metric.label === 'PCM transfer to Wasm')?.p95Ms)
      .toBe(0.2);
    expect(summary?.metrics.find((metric) => metric.label === 'Wasm audio processing')?.p95Ms)
      .toBe(0.9);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Wasm audio processing');
  });

  it('reports landmark worker timings separately from camera-frame processing', () => {
    const component = fixture.componentInstance;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    component['resetPerformanceSamples']();
    component['recordLandmarkPerformance']({
      inputFrameMs: 1,
      workerPreprocessMs: 2,
      inferenceMs: 8,
      roundTripMs: 12,
    });

    const summary = component.performanceSummary();
    expect(summary?.landmarkSampleCount).toBe(1);
    expect(summary?.metrics.find((metric) => metric.label === 'Face landmark worker inference')?.p95Ms)
      .toBe(8);
    expect(summary?.metrics.find((metric) => metric.label === 'Total frame processing')?.p95Ms)
      .toBeNull();
  });

  it('toggles club mode on the full camera display', () => {
    const component = fixture.componentInstance;
    const stage = fixture.nativeElement.querySelector('.camera-stage') as HTMLElement;
    const button = fixture.nativeElement.querySelector('.club-mode-button') as HTMLButtonElement;

    expect(stage.classList.contains('camera-stage--club-mode')).toBe(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');

    button.click();
    fixture.detectChanges();

    expect(stage.classList.contains('camera-stage--club-mode')).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    fixture.detectChanges();

    expect(stage.classList.contains('camera-stage--club-mode')).toBe(false);
  });

  it('smooths landmark roll along the shortest path across the angle boundary', () => {
    const component = fixture.componentInstance;
    component['landmarkRoll'] = 3.1;
    component['targetLandmarkRoll'] = -3.1;
    component['lastLandmarkRollTimestamp'] = 0;

    component['updateLandmarkRoll'](33);

    expect(component['landmarkRoll']).toBeGreaterThan(3.1);
    expect(component['landmarkRoll']).toBeLessThan(Math.PI * 2);
  });

  it('keeps the object orbit moving through quiet audio and resumes without a phase jump', () => {
    const component = fixture.componentInstance;
    const initialPhase = component['updateObjectOrbitPhase'](100, true);
    const phaseDuringQuietAudio = component['updateObjectOrbitPhase'](500, true);

    expect(phaseDuringQuietAudio).toBeGreaterThan(initialPhase);

    const phaseWhilePaused = component['updateObjectOrbitPhase'](1000, false);
    const phaseOnResume = component['updateObjectOrbitPhase'](2000, true);

    expect(phaseOnResume).toBe(phaseWhilePaused);
    expect(component['updateObjectOrbitPhase'](2100, true)).toBeGreaterThan(phaseOnResume);
  });

  it('limits the face-position hold to five missed detections', () => {
    const component = fixture.componentInstance;
    const lastFace = {
      centerX: 320,
      centerY: 240,
      size: 120,
      confidence: 1,
    };
    component.faceTrackingEnabled.set(true);
    component['trackingConfirmed'] = true;
    component['trackedFaceVisible'] = true;
    component['lastTrackedFace'] = lastFace;

    for (let miss = 0; miss < 5; miss += 1) {
      expect(component['updateFaceTracking']([])).toEqual([lastFace]);
    }

    expect(component['updateFaceTracking']([])).toEqual([]);
    expect(component['trackedFaceVisible']).toBe(false);
  });

  it('does not confirm or display a face when detection is empty', () => {
    const component = fixture.componentInstance;
    component.faceTrackingEnabled.set(true);

    expect(component['updateFaceTracking']([])).toEqual([]);
    expect(component['trackingConfirmed']).toBe(false);
    expect(component['trackedFaceVisible']).toBe(false);
  });

  it('locks tracking to the first face after three consistent detections', () => {
    const component = fixture.componentInstance;
    const firstFace = {
      centerX: 220,
      centerY: 210,
      size: 130,
      confidence: 0.9,
    };
    const secondFace = {
      centerX: 430,
      centerY: 215,
      size: 125,
      confidence: 0.95,
    };
    component.faceTrackingEnabled.set(true);

    expect(component['updateFaceTracking']([firstFace, secondFace])).toEqual([]);
    expect(component['updateFaceTracking']([firstFace, secondFace])).toEqual([]);
    expect(component['updateFaceTracking']([firstFace, secondFace])).toEqual([firstFace]);
    expect(component['lastTrackedFace']).toBe(firstFace);
  });

  it('uses a fresh landmark face as the anchor only when both tracking options are enabled', () => {
    const component = fixture.componentInstance;
    const landmarkFace = {
      centerX: 320,
      centerY: 240,
      size: 120,
      confidence: 1,
    };
    component.faceTrackingEnabled.set(true);
    component.landmarkTrackingEnabled.set(true);
    component['latestLandmarkFace'] = landmarkFace;
    component['latestLandmarkFaceFrame'] = 10;
    component['cameraFrameNumber'] = 14;

    expect(component['getRecentLandmarkFace']()).toBe(landmarkFace);

    component['cameraFrameNumber'] = 15;
    expect(component['getRecentLandmarkFace']()).toBeNull();
  });

  it('keeps ring positions independent from head roll while rotating each object', () => {
    const component = fixture.componentInstance;
    component.multipleObjectsEnabled.set(true);
    component.landmarkTrackingEnabled.set(true);

    component['landmarkRoll'] = 0;
    component['updateObjectOptions'](100);
    const initialX = component['objectInstances'][0].x;
    const initialY = component['objectInstances'][0].y;

    component['landmarkRoll'] = 1;
    component['updateObjectOptions'](100);

    expect(component['objectInstances'][0].x).toBe(initialX);
    expect(component['objectInstances'][0].y).toBe(initialY);
    expect(component['objectInstances'][0].rotation).toBe(1);
  });

  it('distinguishes a naturally ended track from a paused track', () => {
    const component = fixture.componentInstance;

    component.handleAudioStopped({ ended: true } as HTMLAudioElement);
    expect(component.audioStatus()).toBe('Track ended');

    component.handleAudioStopped({ ended: false } as HTMLAudioElement);
    expect(component.audioStatus()).toBe('Track paused');
  });

  it('shows the selected track cover in the sound panel', () => {
    const component = fixture.componentInstance;
    const track: Track = {
      id: 'track-1',
      title: 'Neon Drive',
      originalName: 'neon-drive.mp3',
      mimeType: 'audio/mpeg',
      size: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      hasCover: true,
    };
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:audio')
      .mockReturnValueOnce('blob:cover');
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL: vi.fn(),
    });
    component.tracks.set([track]);

    component['loadTrack'](track);
    fixture.detectChanges();

    const image = fixture.nativeElement.querySelector(
      '.soundtrack-card__cover:not(.soundtrack-card__cover--placeholder)',
    ) as HTMLImageElement;
    expect(image.getAttribute('src')).toBe('blob:cover');
    expect(fixture.nativeElement.textContent).toContain('Neon Drive');
    expect(TestBed.inject(TrackService).cover).toHaveBeenCalledWith('track-1');
  });

  it('shows placeholder artwork and skips the cover request when a track has no cover', () => {
    const component = fixture.componentInstance;
    const track: Track = {
      id: 'track-2',
      title: 'No Cover',
      originalName: 'no-cover.mp3',
      mimeType: 'audio/mpeg',
      size: 1024,
      createdAt: '2026-01-01T00:00:00.000Z',
      hasCover: false,
    };
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn().mockReturnValue('blob:audio'),
      revokeObjectURL: vi.fn(),
    });
    component.tracks.set([track]);

    component['loadTrack'](track);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.soundtrack-card__cover--placeholder'))
      .not.toBeNull();
    expect(TestBed.inject(TrackService).cover).not.toHaveBeenCalled();
  });

  it('pops on audio hits but remains visible between hits', () => {
    const component = fixture.componentInstance;
    component['isAudioPlaybackActive'] = vi.fn().mockReturnValue(true);
    component.audioFeatures.set({
      rms: 0.8,
      bass: 1,
      mid: 0.5,
      treble: 0.5,
      onset: 1,
    });

    component['updateObjectOptions'](100);
    const hitScale = component['objectInstances'][0].scale;
    const hitOpacity = component['objectInstances'][0].opacity;

    component.audioFeatures.set(null);
    component['updateObjectOptions'](133);

    expect(hitScale).toBeGreaterThan(component.objectScale() * 2.5);
    expect(hitOpacity).toBe(1);
    expect(component['objectInstances'][0].scale).toBe(component.objectScale() * 0.55);
    expect(component['objectInstances'][0].opacity).toBe(0.45);
  });

  it('exports all analyzer bands and onset in the audio capture CSV', () => {
    const component = fixture.componentInstance;
    const csv = component['buildAudioFeatureCsv']([{
      elapsedMs: 33,
      trackTimeSeconds: 12.5,
      rms: 0.8,
      bass: 0.7,
      mid: 0.4,
      treble: 0.2,
      onset: 0.9,
    }]);

    expect(csv.split('\n')[0]).toBe('elapsed_ms,track_time_s,rms,bass,mid,treble,onset');
    expect(csv.split('\n')[1]).toBe('33,12.500,0.800000,0.700000,0.400000,0.200000,0.900000');
  });

  it('maps captured onset peaks to a visibly stronger pulse than the troughs', () => {
    const component = fixture.componentInstance;
    component['isAudioPlaybackActive'] = vi.fn().mockReturnValue(true);
    component.audioFeatures.set({
      rms: 0.4,
      bass: 0.0039,
      mid: 0.04,
      treble: 0.05,
      onset: 0.2662,
    });
    component['updateObjectOptions'](100);
    const troughScale = component['objectInstances'][0].scale;
    const troughOpacity = component['objectInstances'][0].opacity;

    component.audioFeatures.set({
      rms: 0.8,
      bass: 0.0233,
      mid: 0.07,
      treble: 0.1,
      onset: 0.8426,
    });
    component['updateObjectOptions'](133);

    expect(component['objectInstances'][0].scale).toBeGreaterThan(troughScale * 2);
    expect(component['objectInstances'][0].opacity).toBeGreaterThan(troughOpacity * 2);
  });

  it('adds a secondary pulse for high-frequency peaks', () => {
    const component = fixture.componentInstance;
    component['isAudioPlaybackActive'] = vi.fn().mockReturnValue(true);
    component.audioFeatures.set({
      rms: 0.7,
      bass: 0,
      mid: 0,
      treble: 0.05,
      onset: 0.1,
    });
    component['updateObjectOptions'](100);
    const lowTrebleScale = component['objectInstances'][0].scale;
    const lowTrebleOpacity = component['objectInstances'][0].opacity;

    component.audioFeatures.set({
      rms: 0.7,
      bass: 0,
      mid: 0,
      treble: 0.18,
      onset: 0.1,
    });
    component['updateObjectOptions'](133);

    expect(component['objectInstances'][0].scale).toBeGreaterThan(lowTrebleScale * 2);
    expect(component['objectInstances'][0].opacity).toBeGreaterThan(lowTrebleOpacity);
  });

  it('preserves the full beat pulse when treble is also high', () => {
    const component = fixture.componentInstance;
    component['isAudioPlaybackActive'] = vi.fn().mockReturnValue(true);
    component.audioFeatures.set({
      rms: 0.8,
      bass: 0.02,
      mid: 0.05,
      treble: 0.05,
      onset: 0.95,
    });
    component['updateObjectOptions'](100);
    const beatScale = component['objectInstances'][0].scale;
    const beatOpacity = component['objectInstances'][0].opacity;

    component.audioFeatures.set({
      rms: 0.8,
      bass: 0.02,
      mid: 0.05,
      treble: 0.18,
      onset: 0.95,
    });
    component['updateObjectOptions'](133);

    expect(component['objectInstances'][0].scale).toBe(beatScale);
    expect(component['objectInstances'][0].opacity).toBe(beatOpacity);
  });

  it('keeps the sample bass range below saturation so onset peaks stand out', () => {
    const component = fixture.componentInstance;
    component['isAudioPlaybackActive'] = vi.fn().mockReturnValue(true);
    component.audioFeatures.set({
      rms: 1,
      bass: 0.055,
      mid: 0.09,
      treble: 0.06,
      onset: 0.4,
    });
    component['updateObjectOptions'](100);
    const steadyScale = component['objectInstances'][0].scale;

    component.audioFeatures.set({
      rms: 1,
      bass: 0.055,
      mid: 0.09,
      treble: 0.06,
      onset: 0.72,
    });
    component['updateObjectOptions'](133);

    expect(component['objectInstances'][0].scale).toBeGreaterThan(steadyScale * 1.5);
    expect(component['objectInstances'][0].scale).toBeLessThan(component.objectScale() * 2.5);
  });

  it('pulses the laser overlay using the same beat intensity as the filter objects', () => {
    const component = fixture.componentInstance;
    component.audioFeatures.set({
      rms: 0.4,
      bass: 0,
      mid: 0,
      treble: 0.05,
      onset: 0.1,
    });
    const quietIntensity = component.laserIntensity();
    const quietBeamOpacity = component.laserBeamOpacity();

    component.audioFeatures.set({
      rms: 0.8,
      bass: 0.02,
      mid: 0.05,
      treble: 0.1,
      onset: 0.95,
    });

    expect(component.laserIntensity()).toBeGreaterThan(quietIntensity);
    expect(component.laserBeamOpacity()).toBeGreaterThan(quietBeamOpacity);
    expect(component.laserBeamOpacity()).toBeCloseTo(0.5);
    expect(component.laserOpacity()).toBeCloseTo(0.8);
  });

  it('uses the shared object motion values for laser movement and width', () => {
    const component = fixture.componentInstance;
    component.audioFeatures.set({
      rms: 0.8,
      bass: 0.02,
      mid: 0.05,
      treble: 0.1,
      onset: 0.95,
    });
    fixture.detectChanges();

    const overlay = fixture.nativeElement.querySelector('.laser-overlay') as HTMLDivElement;
    const motion = component.laserMotion();

    expect(overlay.style.getPropertyValue('--laser-sway-x'))
      .toBe(`${motion.horizontalSway * 100}%`);
    expect(overlay.style.getPropertyValue('--laser-rise-y')).toBe('');
    expect(overlay.style.getPropertyValue('--laser-spread'))
      .toBe(`${motion.pulse * 8}%`);
    expect(overlay.style.getPropertyValue('--laser-beam-opacity'))
      .toBe(`${0.22 + motion.pulse * 0.28}`);
    expect(overlay.style.getPropertyValue('--laser-core-opacity'))
      .toBe(`${0.1 + motion.pulse * 0.18}`);
    expect(fixture.nativeElement.querySelectorAll('.laser-beam')).toHaveLength(4);
  });

  it('turns the laser overlay off and back on from the sound panel button', () => {
    const component = fixture.componentInstance;
    const button = fixture.nativeElement.querySelector('.laser-toggle') as HTMLButtonElement;

    button.click();
    fixture.detectChanges();
    expect(component.lasersEnabled()).toBe(false);
    expect(fixture.nativeElement.querySelector('.laser-overlay')).toBeNull();

    button.click();
    fixture.detectChanges();
    expect(component.lasersEnabled()).toBe(true);
    expect(fixture.nativeElement.querySelector('.laser-overlay')).not.toBeNull();
  });
});

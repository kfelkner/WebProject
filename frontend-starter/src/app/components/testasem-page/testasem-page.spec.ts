import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestAsemPageComponent } from './testasem-page';
import { AudioWasmService } from '../../shared/services/audio-wasm.service';
import { FaceLandmarkerService } from '../../shared/services/face-landmarker.service';
import { TrackService } from '../../shared/services/track.service';
import { WasmService } from '../../shared/services/wasm.service';
import { WebglCameraRendererService } from '../../shared/services/webgl-camera-renderer.service';

describe('TestAsemPageComponent camera lifecycle', () => {
  let fixture: ComponentFixture<TestAsemPageComponent>;
  let getUserMedia: ReturnType<typeof vi.fn>;
  let track: MediaStreamTrack;
  let stream: MediaStream;

  beforeEach(async () => {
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as CanvasRenderingContext2D,
    );

    await TestBed.configureTestingModule({
      imports: [TestAsemPageComponent],
      providers: [
        { provide: WasmService, useValue: { initialize: vi.fn(), shutdown: vi.fn() } },
        {
          provide: WebglCameraRendererService,
          useValue: { initialize: vi.fn(), dispose: vi.fn() },
        },
        {
          provide: FaceLandmarkerService,
          useValue: { close: vi.fn() },
        },
        {
          provide: AudioWasmService,
          useValue: { shutdown: vi.fn(), reset: vi.fn() },
        },
        {
          provide: TrackService,
          useValue: { list: vi.fn(() => of({ items: [] })) },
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

  it('releases the stream and frame callback when camera stops', async () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    vi.spyOn(video, 'play').mockResolvedValue();

    await fixture.componentInstance.startCamera();
    expect(fixture.componentInstance.cameraRunning()).toBe(true);

    fixture.componentInstance.stopCamera();

    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(fixture.componentInstance.cameraRunning()).toBe(false);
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
});

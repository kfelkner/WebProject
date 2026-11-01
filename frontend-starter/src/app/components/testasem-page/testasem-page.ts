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

@Component({
  templateUrl: './testasem-page.html',
  styleUrl: './testasem-page.css',
})
export class TestAsemPageComponent implements OnInit, OnDestroy {
  private readonly wasm = inject(WasmService);
  @ViewChild('cameraVideo') private cameraVideo?: ElementRef<HTMLVideoElement>;
  @ViewChild('cameraOutput') private cameraOutput?: ElementRef<HTMLCanvasElement>;
  private cameraStream: MediaStream | null = null;
  private cameraFrameRequest: number | null = null;
  private cameraCanvas = document.createElement('canvas');
  private cameraContext: CanvasRenderingContext2D | null = null;
  private cameraFrameBusy = false;
  readonly status = signal('Loading');
  readonly error = signal('');
  readonly faces = signal<WasmFace[]>([]);
  readonly selectedFile = signal('');
  readonly cameraRunning = signal(false);
  readonly filterEnabled = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      await this.wasm.initialize(640, 480);
      this.status.set('Ready');
    } catch (error) {
      console.error('[TestAsemPage] Wasm initialization failed', error);
      this.status.set('Unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not initialize Wasm');
    }
  }

  ngOnDestroy(): void {
    this.stopCamera();
    this.wasm.shutdown();
  }

  async startCamera(): Promise<void> {
    if (this.cameraRunning()) {
      return;
    }

    this.error.set('');
    try {
      const video = this.cameraVideo?.nativeElement;
      if (!video) {
        throw new Error('Camera preview is not available');
      }

      this.cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      });
      video.srcObject = this.cameraStream;
      await video.play();
      this.cameraCanvas.width = 640;
      this.cameraCanvas.height = 480;
      this.cameraContext = this.cameraCanvas.getContext('2d', { willReadFrequently: true });
      if (!this.cameraContext) {
        throw new Error('Could not create the camera canvas');
      }

      this.cameraRunning.set(true);
      this.status.set('Camera running');
      this.processCameraFrame();
    } catch (error) {
      this.stopCamera();
      console.error('[TestAsemPage] Camera initialization failed', error);
      this.status.set('Unavailable');
      this.error.set(error instanceof Error ? error.message : 'Could not start the camera');
    }
  }

  stopCamera(): void {
    if (this.cameraFrameRequest !== null) {
      cancelAnimationFrame(this.cameraFrameRequest);
      this.cameraFrameRequest = null;
    }
    this.cameraStream?.getTracks().forEach((track) => track.stop());
    this.cameraStream = null;
    const video = this.cameraVideo?.nativeElement;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    this.cameraRunning.set(false);
    this.cameraFrameBusy = false;
  }

  toggleFilter(): void {
    this.filterEnabled.update((enabled) => !enabled);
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

  private processCameraFrame(): void {
    const video = this.cameraVideo?.nativeElement;
    const context = this.cameraContext;
    if (!this.cameraRunning() || !video || !context) {
      return;
    }

    if (!this.cameraFrameBusy && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      this.cameraFrameBusy = true;
      try {
        context.drawImage(video, 0, 0, 640, 480);
        const rgba = context.getImageData(0, 0, 640, 480).data;
        const grayscale = new Uint8Array(640 * 480);
        for (let index = 0, pixel = 0; index < rgba.length; index += 4, pixel += 1) {
          grayscale[pixel] = Math.round(
            rgba[index] * 0.299 + rgba[index + 1] * 0.587 + rgba[index + 2] * 0.114,
          );
        }
        const result = this.wasm.processFrame(grayscale);
        this.faces.set(result.faces);
        this.renderFrame(rgba, result.faces);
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

    this.cameraFrameRequest = requestAnimationFrame(() => this.processCameraFrame());
  }

  private renderFrame(rgba: Uint8ClampedArray, faces: WasmFace[]): void {
    const canvas = this.cameraOutput?.nativeElement;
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
      const pixel = source / 4;
      const x = pixel % 640;
      const y = Math.floor(pixel / 640);
      const inverted = this.filterEnabled() && this.isInsideFace(x, y, faces);
      image.data[source] = inverted ? 255 - rgba[source] : rgba[source];
      image.data[source + 1] = inverted ? 255 - rgba[source + 1] : rgba[source + 1];
      image.data[source + 2] = inverted ? 255 - rgba[source + 2] : rgba[source + 2];
      image.data[source + 3] = rgba[source + 3];
    }
    context.putImageData(image, 0, 0);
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
}

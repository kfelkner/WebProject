import { Injectable } from '@angular/core';

export interface AudioFeatures {
  rms: number;
  bass: number;
  mid: number;
  treble: number;
  onset: number;
}

export interface AudioProcessTimings {
  pcmTransferMs: number;
  wasmProcessMs: number;
}

interface AudioModule {
  HEAPF32: Float32Array;
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _audio_init(sampleRate: number, fftSize: number): number;
  _audio_shutdown(): void;
  _audio_input_buffer(): number;
  _audio_input_buffer_size(): number;
  _audio_process(sampleCount: number, output: number): number;
  _audio_reset(): void;
  _audio_last_error(): number;
}

interface AudioModuleFactory {
  default(options?: { locateFile?: (path: string) => string }): Promise<AudioModule>;
}

type AudioModuleLoader = (url: string) => Promise<AudioModuleFactory>;

@Injectable({ providedIn: 'root' })
export class AudioWasmService {
  private module: AudioModule | null = null;
  private initializationGeneration = 0;
  private outputPointer = 0;
  private inputPointer = 0;
  private inputSize = 0;
  private lastProcessTimings: AudioProcessTimings = {
    pcmTransferMs: 0,
    wasmProcessMs: 0,
  };

  async initialize(sampleRate: number, fftSize: number): Promise<void> {
    if (this.module) {
      return;
    }

    const generation = this.initializationGeneration;
    const loadModule = new Function('url', 'return import(url);') as AudioModuleLoader;
    const imported = await loadModule('/wasm/audio_wasm.js');
    if (generation !== this.initializationGeneration) {
      return;
    }
    const module = await imported.default({
      locateFile: (path) => `/wasm/${path}`,
    });
    if (generation !== this.initializationGeneration) {
      return;
    }
    if (module._audio_init(sampleRate, fftSize) !== 0) {
      throw new Error(this.readError(module));
    }

    this.module = module;
    this.inputPointer = module._audio_input_buffer();
    this.inputSize = module._audio_input_buffer_size();
    this.outputPointer = module._malloc(20);
    if (!this.inputPointer || !this.inputSize || !this.outputPointer) {
      this.shutdown();
      throw new Error('Could not allocate Wasm audio buffers');
    }
  }

  process(samples: Float32Array): AudioFeatures {
    const module = this.module;
    if (!module || samples.length !== this.inputSize) {
      throw new Error('Wasm audio analyzer is not initialized');
    }

    const transferStartedAt = performance.now();
    module.HEAPF32.set(samples, this.inputPointer >> 2);
    const pcmTransferMs = performance.now() - transferStartedAt;
    const processStartedAt = performance.now();
    if (module._audio_process(samples.length, this.outputPointer) !== 0) {
      throw new Error(this.readError(module));
    }
    const wasmProcessMs = performance.now() - processStartedAt;
    this.lastProcessTimings = { pcmTransferMs, wasmProcessMs };
    const offset = this.outputPointer >> 2;
    return {
      rms: module.HEAPF32[offset],
      bass: module.HEAPF32[offset + 1],
      mid: module.HEAPF32[offset + 2],
      treble: module.HEAPF32[offset + 3],
      onset: module.HEAPF32[offset + 4],
    };
  }

  getLastProcessTimings(): AudioProcessTimings {
    return this.lastProcessTimings;
  }

  reset(): void {
    this.module?._audio_reset();
  }

  shutdown(): void {
    this.initializationGeneration += 1;
    if (this.module && this.outputPointer) {
      this.module._free(this.outputPointer);
    }
    this.module?._audio_shutdown();
    this.module = null;
    this.outputPointer = 0;
    this.inputPointer = 0;
    this.inputSize = 0;
  }

  private readError(module: AudioModule): string {
    const pointer = module._audio_last_error();
    if (!pointer) {
      return 'Unknown Wasm audio error';
    }
    let message = '';
    for (let index = pointer; module.HEAPU8[index] !== 0; index += 1) {
      message += String.fromCharCode(module.HEAPU8[index]);
    }
    return message;
  }
}

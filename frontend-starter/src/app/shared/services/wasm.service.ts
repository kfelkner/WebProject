import { Injectable } from '@angular/core';

export interface WasmFace {
  centerY: number;
  centerX: number;
  size: number;
  confidence: number;
}

export interface WasmFrameResult {
  faces: WasmFace[];
  grayscaleFrame: Uint8Array;
}

interface WasmModule {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _wasm_init(cascade: number, cascadeSize: number, width: number, height: number): number;
  _wasm_shutdown(): void;
  _wasm_frame_buffer(): number;
  _wasm_frame_buffer_size(): number;
  _wasm_process_frame(): number;
  _wasm_face_count(): number;
  _wasm_get_face(index: number, output: number): number;
  _wasm_last_error(): number;
}

interface WasmModuleFactory {
  default(options?: { locateFile?: (path: string) => string }): Promise<WasmModule>;
}

type WasmModuleLoader = (url: string) => Promise<WasmModuleFactory>;

@Injectable({ providedIn: 'root' })
export class WasmService {
  private module: WasmModule | null = null;
  private initializationGeneration = 0;

  async initialize(width: number, height: number): Promise<void> {
    if (this.module) {
      return;
    }

    const generation = this.initializationGeneration;
    const moduleUrl = '/wasm/pico_wasm.js';
    const loadModule = new Function('url', 'return import(url);') as WasmModuleLoader;
    const imported = await loadModule(moduleUrl);
    if (generation !== this.initializationGeneration) {
      return;
    }
    const module = await imported.default({
      locateFile: (path) => `/wasm/${path}`,
    });
    if (generation !== this.initializationGeneration) {
      return;
    }
    const response = await fetch('/wasm/facefinder');
    if (generation !== this.initializationGeneration) {
      return;
    }
    if (!response.ok) {
      throw new Error(`Could not load facefinder (${response.status})`);
    }

    const cascade = new Uint8Array(await response.arrayBuffer());
    if (generation !== this.initializationGeneration) {
      return;
    }
    const cascadePointer = module._malloc(cascade.byteLength);
    if (cascadePointer === 0) {
      throw new Error('Could not allocate cascade memory');
    }

    try {
      module.HEAPU8.set(cascade, cascadePointer);
      if (module._wasm_init(cascadePointer, cascade.byteLength, width, height) !== 0) {
        throw new Error(this.readError(module));
      }
    } finally {
      module._free(cascadePointer);
    }

    this.module = module;
  }

  shutdown(): void {
    this.initializationGeneration += 1;
    this.module?._wasm_shutdown();
    this.module = null;
  }

  isInitialized(): boolean {
    return this.module !== null;
  }

  processFrame(grayscaleFrame: Uint8Array): WasmFrameResult {
    if (!this.module) {
      throw new Error('Wasm module is not initialized');
    }

    const module = this.module;
    const framePointer = module._wasm_frame_buffer();
    const frameSize = module._wasm_frame_buffer_size();
    if (framePointer === 0 || frameSize !== grayscaleFrame.byteLength) {
      throw new Error('The image does not match the Wasm frame buffer');
    }

    module.HEAPU8.set(grayscaleFrame, framePointer);
    if (module._wasm_process_frame() < 0) {
      throw new Error(this.readError(module));
    }

    const outputPointer = module._malloc(16);
    if (outputPointer === 0) {
      throw new Error('Could not allocate face output memory');
    }

    try {
      const faces: WasmFace[] = [];
      const dataView = new DataView(module.HEAPU8.buffer);
      for (let index = 0; index < module._wasm_face_count(); index += 1) {
        if (module._wasm_get_face(index, outputPointer) !== 0) {
          throw new Error(this.readError(module));
        }
        faces.push({
          centerY: dataView.getFloat32(outputPointer, true),
          centerX: dataView.getFloat32(outputPointer + 4, true),
          size: dataView.getFloat32(outputPointer + 8, true),
          confidence: dataView.getFloat32(outputPointer + 12, true),
        });
      }
      return {
        faces,
        grayscaleFrame: module.HEAPU8.slice(framePointer, framePointer + frameSize),
      };
    } finally {
      module._free(outputPointer);
    }
  }

  private readError(module: WasmModule): string {
    const pointer = module._wasm_last_error();
    if (pointer === 0) {
      return 'Unknown Wasm error';
    }

    let message = '';
    for (let index = pointer; module.HEAPU8[index] !== 0; index += 1) {
      message += String.fromCharCode(module.HEAPU8[index]);
    }
    return message;
  }
}

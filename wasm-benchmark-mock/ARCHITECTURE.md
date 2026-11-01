# WebAssembly and C++ Architecture

This document describes how the Angular browser application, WebAssembly module, C++ processing core, and Pico face detector fit together.

## End-to-end structure

```text
Angular browser
    ↓ camera frames
Canvas 2D
    ↓ grayscale Uint8Array
WebAssembly linear memory
    ↓ C-compatible API
C++ Pico detector
    ↓ face coordinates
Angular canvas rendering
```

The browser owns camera capture and display. The C++ core owns face detection and frame processing. Angular communicates with the C++ core only through the exported C-compatible Wasm API.

## C++ processing core

The reusable native processing code is implemented in:

- [`pico_core.h`](./pico_core.h)
- [`pico_core.cpp`](./pico_core.cpp)

The core:

1. Receives a grayscale image buffer with explicit width, height, and stride.
2. Runs Pico face detection.
3. Clusters detections.
4. Stores bounded face metadata.
5. Returns face coordinates, size, and confidence.

The core does not automatically apply a visual filter. The optional negative effect is controlled by the Angular display layer.

## Face detection library

The project uses **Pico**, a lightweight C face detector. Its vendored runtime is under:

```text
third_party/pico/rnt/
```

The detector uses the `facefinder` cascade:

```text
third_party/pico/rnt/cascades/facefinder
```

Pico was selected for its small footprint and browser suitability compared with a full OpenCV build.

The project also includes `stb_image`, but only for native benchmark fixture decoding. Browser detection uses the Pico runtime directly.

## C-compatible Wasm boundary

The browser does not call C++ classes directly. The exported interface is declared in [`wasm_api.h`](./wasm_api.h) and implemented in [`wasm_api.cpp`](./wasm_api.cpp).

The main functions are:

```text
wasm_init()
wasm_shutdown()
wasm_frame_buffer()
wasm_frame_buffer_size()
wasm_process_frame()
wasm_face_count()
wasm_get_face()
wasm_last_error()
```

`_malloc` and `_free` are also exported so JavaScript can temporarily allocate memory for the `facefinder` cascade during initialization.

## Building the Wasm module

[`CMakeLists.txt`](./CMakeLists.txt) creates the `pico_wasm` target when CMake is running under Emscripten.

[`build-wasm.ps1`](./build-wasm.ps1) runs the Emscripten CMake configuration and builds the target with:

- modular ES module output;
- browser environment support;
- memory growth;
- the narrow C API exports;
- Wasm SIMD enabled with `-msimd128`.

The generated module consists of:

```text
pico_wasm.js
pico_wasm.wasm
```

The build script copies these files and the `facefinder` cascade into:

```text
frontend-starter/public/wasm/
```

These generated files are ignored by Git.

## Angular Wasm loading

[`wasm.service.ts`](../frontend-starter/src/app/shared/services/wasm.service.ts) loads and initializes the module:

1. Dynamically loads `/wasm/pico_wasm.js`.
2. Fetches `/wasm/facefinder`.
3. Allocates temporary cascade memory with `_malloc`.
4. Copies cascade bytes into `HEAPU8`.
5. Calls `wasm_init`.
6. Releases the temporary cascade allocation with `_free`.
7. Reuses the Wasm frame buffer for subsequent frames.

The service also copies grayscale frames into Wasm memory and reads face metadata back through the C API.

## Current camera pipeline

For each camera frame:

1. The hidden video element receives the webcam stream.
2. The frame is drawn to an offscreen canvas.
3. RGBA pixels are converted to one grayscale byte per pixel.
4. The grayscale buffer is copied into the Wasm frame buffer.
5. Pico processes the frame.
6. Face positions and confidence values are returned to Angular.
7. Angular renders the original color frame on the output canvas.
8. When enabled, Angular applies the negative effect only inside detected face rectangles.

The current implementation uses reusable Wasm storage and avoids per-frame C++ allocations. It is not completely zero-copy because canvas pixels are converted and copied into the grayscale detector buffer.

## Browser entry point

The current integration page is:

```text
frontend-starter/src/app/components/testasem-page/
```

It provides:

- Wasm initialization status;
- test-image processing;
- camera start and stop controls;
- live face count;
- optional negative filter toggle;
- camera cleanup when the page is destroyed.

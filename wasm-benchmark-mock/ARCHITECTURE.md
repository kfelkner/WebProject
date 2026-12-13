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

The directory also contains the generated audio module. These deployment
assets are checked in so Render can build the Angular app without installing
Emscripten. Regenerate and commit them after changing the Wasm sources.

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

## Current camera and detection pipeline

The preview stage is 640×480. Pico uses a 320×240 detector image; its face
centers and sizes are scaled back to 640×480 coordinates before tracking or
rendering.

### Pico detector path

1. The hidden video element receives the webcam stream.
2. Unless a fresh landmark result already provides the anchor, the frame is
   drawn to the 320×240 Pico canvas.
3. `getImageData` reads the reduced RGBA image; Angular converts it into one
   grayscale byte per pixel in a reusable `Uint8Array`.
4. `WasmService` copies that buffer into the Wasm-owned frame buffer and calls
   the C-compatible API.
5. Pico returns face centers, sizes, and confidence values in detector
   coordinates. Angular scales the x/y/size values by two for the 640×480
   camera scene.

The frame and grayscale buffers are reused, but the detector path is not
zero-copy: it includes a reduced canvas readback, grayscale conversion, and a
copy into Wasm linear memory.

### Display and optional landmark paths

- With WebGL active and the negative filter off, the renderer uploads the video
  element directly as a texture. It does not read the full 640×480 frame back
  to JavaScript.
- The negative filter reads a 640×480 RGBA frame so it can modify pixels inside
  detected face rectangles before rendering.
- If WebGL initialization or rendering fails, the page switches to the 2D
  canvas renderer. This path also needs the full-resolution RGBA frame.
- Optional MediaPipe landmarks run in a module Web Worker every fourth camera
  frame. The main thread transfers an `ImageBitmap`; the worker downsamples it
  to 320×240 on an `OffscreenCanvas`, runs one-face inference, and closes the
  bitmap. GPU is attempted first, with CPU fallback. Landmark results provide
  normalized bounds and eye-corner roll; the component converts bounds to
  640×480 coordinates. Pico remains the fallback when there is no fresh
  landmark face.

### Screen coordinates and 2.5D limits

Pico and camera rectangles use a top-left origin in 640×480 pixel coordinates.
Object positions are normalized from the top-left (`0..1`); the WebGL vertex
shader maps them to clip space as `(2x - 1, 1 - 2y)`. The camera image is not
mirrored horizontally. The camera shader handles the vertical texture
orientation, and the video upload keeps `UNPACK_FLIP_Y_WEBGL` false.

Uploaded object images are textures on a 16×16 tessellated mesh. The generated
depth texture is based on alpha and radial distance and affects shader lighting;
the vertex shader does not displace the mesh, so this is a 2.5D lighting effect,
not true parallax or geometry deformation. Near-black pixels (each RGB channel
below 16) are made transparent, including in JPEGs; this is only a simple
background heuristic and can remove dark details.

### Memory ownership

- `WasmService` fetches the `facefinder` cascade, temporarily allocates and
  copies it into Wasm memory, calls initialization, then frees that temporary
  allocation. The C++ core owns its initialized cascade and detector storage.
- The component reuses its grayscale input array. The Wasm module owns its
  fixed-size frame buffer; each call copies the input into that buffer.
- JavaScript allocates the 16-byte face-output record once and frees it during
  shutdown. Face results are copied out as JavaScript values.
- The audio core owns and reuses its FFT vectors and PCM input buffer. JavaScript
  copies each PCM block into Wasm memory; the output record is allocated once
  and released when the analyzer shuts down.
- The landmark worker receives each frame through a transferable bitmap and
  closes it after processing.

### Measured performance and known limits

A 30-second camera-only profile recorded 1,546 samples, averaging 51.5 FPS;
the median frame interval implied 59.9 FPS. P95 frame processing was 16.0 ms,
while the p95 frame interval was 16.8 ms. One roughly one-second scheduling
gap reduced the average. This run did not enable audio or landmark inference,
so it is not a full-feature workload benchmark.

A second 30-second profile enabled head rotation and used the GPU landmark
backend. It recorded 1,799 camera samples and 442 landmark samples, with no
audio. Average throughput was 60.0 FPS and median-interval throughput was
59.9 FPS. P95 total frame processing was 11.8 ms (the displayed 30 and 60 FPS
processing budgets passed); p95 frame interval was 16.8 ms, slightly above the
ideal 16.7 ms. Landmark inference p95 was 24.6 ms and worker round-trip p95 was
36.6 ms; their maxima were 555.0 ms and 582.4 ms respectively. The browser
reported Windows 10 x64, VS Code Electron 43.8.13 / Chromium 150.0.7871.250,
12 logical cores, and 16 GB device memory. One face was seen early in the run;
the final snapshot showed none, so continuous face presence was not established.
No camera frames were saved.

Pico's 64-pixel minimum face size applies to the 320×240 detector image, which
is approximately 128 pixels at the 640×480 preview size. Smaller or distant
faces may therefore be missed. The project does not yet define a formal browser
support matrix; deployment targets still need testing for camera access,
WebAssembly SIMD, WebGL, and the optional landmark worker path.

## Third-party licenses and release notes

- The vendored Pico runtime has an MIT license in
  [`third_party/pico/LICENSE`](./third_party/pico/LICENSE). Preserve its notice
  when distributing the runtime. Confirm whether the bundled `facefinder`
  cascade has any separate terms before release.
- The installed `@mediapipe/tasks-vision` package is version 1.2.2 and declares
  Apache-2.0 in its package metadata. This SDK license does not by itself
  establish the license for the separate
  [`face_landmarker.task`](../frontend-starter/public/mediapipe/face_landmarker.task)
  model bundle. The bundled 3,758,596-byte file matches Google's official
  Face Landmarker float16 v1 artifact at
  [`face_landmarker/float16/1`](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task)
  (SHA-256
  `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`).
  Google's [Face Landmarker guide](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker)
  identifies the included detector, landmark, and blendshape models. Their
  Google-hosted [BlazeFace](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Short%20Range).pdf),
  [Face Mesh V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf),
  and [Blendshape V2](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf)
  model cards each state Apache License 2.0. Preserve the relevant notices
  when redistributing the model bundle.
- The radix-2 FFT in [`audio_core.cpp`](./audio_core.cpp) is implemented in this
  project; it does not depend on a third-party FFT library. A project-wide
  license is not needed for the professor-only evaluation; preserve the
  third-party notices listed here.
- `stb_image` is used only by native benchmark fixture decoding, not by the
  browser runtime. Follow the notice and terms in its vendored
  [`README.md`](./third_party/stb/README.md).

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

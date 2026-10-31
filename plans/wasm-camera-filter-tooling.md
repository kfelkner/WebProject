# Wasm Camera Filter Tooling and Design Decisions

## Detector selection

### Initial recommendation: lightweight Pico-style detector

Use a small C/C++ detector for the MVP. It keeps the binary and model footprint low, compiles cleanly with Emscripten, and is sufficient for a frontal-face bounding-box filter.

Known limitations:

- weaker profile and occlusion handling;
- limited landmark support;
- sensitivity to lighting and face scale;
- less suitable for advanced AR placement.

### Minimal OpenCV alternative

Use a selectively compiled OpenCV build if the project needs classical image-processing utilities, multiple detector strategies, or more sophisticated filtering. Exclude unused modules and platform backends.

Trade-offs:

- larger Wasm binary and startup cost;
- more configuration and runtime dependencies;
- broader functionality and easier future expansion.

### Hybrid approach

The recommended educational design is a lightweight detector plus custom C++ filtering. This demonstrates native memory access and optimization without making the project primarily an OpenCV packaging exercise.

Neural or landmark-based models should be deferred until the project proves that a bounding box is insufficient.

## Benchmark-first feasibility gate

Before selecting a detector or integrating the browser, run a native mock workload. The mock must represent the expensive parts that are already known:

- reusable RGBA frame traversal;
- grayscale conversion;
- face-region pixel transformation;
- result/checksum accumulation;
- repeated frame processing without allocation.

It must report p50, p95, maximum frame time, effective FPS, and frame-buffer memory. Compare the results with 33.3 ms at 30 FPS and 16.7 ms at 60 FPS.

This is a feasibility signal, not a detector benchmark. A real detector must be measured again after integration because model complexity and branch-heavy execution can dominate the final result.

The mock source is kept outside the plans directory in [`wasm-benchmark-mock`](../wasm-benchmark-mock/) so the `plans` directory contains documentation only.

## Emscripten build pipeline

The build should have separate stages:

1. Native C++ library and fixture tests.
2. Emscripten compilation of the same core.
3. Link step producing Wasm and loader assets.
4. Angular integration and browser tests.
5. Production packaging and deployment verification.

The exported boundary should be small and C-compatible. Initialization, buffer acquisition, frame processing, metadata retrieval, and cleanup should be explicit.

The build should be reproducible and should record:

- Emscripten version;
- compiler and linker flags;
- detector/model version;
- target browser baseline;
- Wasm and model sizes.

## MEMFS and model loading

Use MEMFS when a native library expects a file path for a cascade, model, or configuration file:

1. package the asset;
2. place it in a known virtual path before detector initialization;
3. parse it once;
4. retain parsed state;
5. never reopen it per frame.

For larger assets, compare MEMFS with fetching binary data and passing it to an explicit initialization API. The choice should be based on startup time and memory measurements.

## Linear memory strategy

- Allocate frame buffers once.
- Reuse typed-array views.
- Avoid per-frame vectors, strings, and temporary image objects.
- Prefer a fixed initial heap when practical.
- If memory growth remains enabled, refresh JavaScript views after growth.
- Keep detector input lower resolution than display output when quality permits.

## SIMD

Enable Wasm SIMD with `-msimd128` only after scalar correctness is established and profiling identifies pixel loops as a meaningful bottleneck.

Good candidates:

- grayscale conversion;
- channel transforms;
- brightness and contrast;
- alpha blending;
- pixelation;
- predictable blur kernels.

Poor candidates:

- branch-heavy detector traversal;
- irregular pointer chasing;
- code dominated by boundary crossings or memory copies.

Maintain a scalar fallback if browser compatibility is a requirement.

## Threads and workers

Do not begin with Wasm threads. They require `SharedArrayBuffer`, cross-origin isolation headers, worker coordination, and careful control of frame transfers.

Consider a worker only after single-threaded SIMD and copy reduction have been measured. Moving full-resolution frames between workers can introduce a new bottleneck.

## Browser and deployment requirements

The implementation must account for:

- HTTPS or localhost for camera access;
- correct Wasm MIME type;
- asynchronous module initialization;
- model asset paths;
- cache headers;
- browser support for `requestVideoFrameCallback`;
- optional SIMD feature detection;
- cross-origin isolation only if threads are later introduced.

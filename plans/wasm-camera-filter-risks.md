# Wasm Camera Filter Risks and Performance Plan

## Risk 1: Excessive pixel transfer

### Failure mode

Camera extraction, format conversion, copying into Wasm, and canvas upload consume more time than the C++ filter itself. Full-resolution RGBA frames can require several megabytes per frame.

### Mitigations

- preallocate and reuse buffers;
- avoid duplicate typed-array copies;
- downsample detector input;
- process only a face region when possible;
- keep full-resolution rendering on the GPU;
- measure each transfer separately.

### Evidence to collect

- input preparation time;
- browser-to-Wasm copy time;
- detector time;
- filter time;
- Wasm-to-canvas upload time;
- total frame time and dropped-frame count.

## Risk 2: Detector quality versus footprint

### Failure mode

A small detector may fail under profile views, poor lighting, occlusion, or small faces. A larger detector may exceed acceptable startup or memory budgets.

### Mitigations

- define the supported face conditions for the MVP;
- start with frontal-face bounding boxes;
- run detection at a reduced resolution;
- detect periodically and reuse recent metadata;
- select OpenCV or a neural model only when requirements justify it;
- show an explicit no-face state rather than applying a misleading filter.

### Evidence to collect

- detection success rate on representative fixtures;
- false positives and missed detections;
- detector latency;
- model and binary sizes;
- startup time.

## Risk 3: Browser and deployment constraints

### Failure mode

Camera access, Wasm loading, model paths, asynchronous initialization, MIME types, or cross-origin requirements work locally but fail in the deployed application.

### Mitigations

- test from HTTPS or localhost;
- document server headers and asset paths;
- make initialization states explicit;
- avoid threads until required;
- test module loading and cleanup through the Angular page;
- provide actionable user-facing errors.

### Evidence to collect

- browser/version matrix;
- permission-denial behavior;
- camera start/stop behavior;
- module and model loading failures;
- production asset requests and response headers.

## Performance budget proposal

Use these as initial targets, then revise from actual hardware:

| Metric | Initial target |
|---|---:|
| Displayed output | At least 30 FPS |
| Detector cadence | 10–20 detections per second |
| Frames in flight | 1 |
| Filter processing | Less than 10 ms per processed frame |
| Startup to camera-ready | Less than 3 seconds on development hardware |
| Unexpected allocations in frame loop | 0 large allocations |

The budget must be reported with hardware, browser, resolution, detector, and build configuration.

## Fallback strategy

If the full target cannot be reached:

1. preserve a correct 30 FPS-capable reduced-resolution mode;
2. reduce detector frequency before reducing display smoothness;
3. keep the last valid face result for a short, documented interval;
4. fall back to a CPU filter if GPU support is unavailable;
5. disable the effect with an explanatory status if camera or Wasm initialization fails.

## Measurement rules

- benchmark release/optimized builds, not development builds only;
- compare scalar and SIMD builds on the same input;
- include cold-start and steady-state measurements;
- test at every supported camera resolution;
- record dropped frames and effective FPS, not only average processing time;
- verify memory stability over a sustained run.

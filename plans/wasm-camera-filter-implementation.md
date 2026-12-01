# Wasm Camera Filter Phased Implementation Plan

## Phase 1: Establish the project foundation

Task: `wasm-project-foundation`

Deliverables:

- define the first browser and device support target;
- decide whether the MVP uses the CPU pipeline;
- define the C++/Wasm API boundary;
- isolate Wasm assets and integration code from existing Angular features;
- establish native and browser build locations.

Acceptance criteria:

- the team can explain ownership of camera, memory, detector, and canvas responsibilities;
- the project has a documented 30 FPS MVP target;
- no implementation depends on Angular internals from C++.

## Phase 2: Benchmark the representative native workload

Task: `wasm-native-benchmark`

Before integrating a real detector or browser APIs, run the mock benchmark in [`wasm-benchmark-mock`](../wasm-benchmark-mock/) and record a baseline on the target development machine.

Deliverables:

- benchmark results at each target resolution;
- p50, p95, maximum frame time, effective FPS, and memory assumptions;
- comparison with the frame budget: 33.3 ms for 30 FPS and 16.7 ms for 60 FPS;
- a decision on whether to continue with the selected detector/filter scope.

Acceptance criteria:

- the benchmark runs in an optimized native build;
- results are repeated enough to distinguish warm-up noise from steady state;
- the report clearly states that the mock measures filtering and buffer handling, not the final detector;
- a workload that misses the frame budget triggers scope reduction or an optimization experiment before browser integration.

The mock is deliberately not a production detector. It approximates the cost of frame-buffer traversal, grayscale conversion, face-region processing, and result accumulation so that the first feasibility decision is data-driven.

## Phase 3: Integrate and benchmark the real detector

Task: `wasm-native-core`

The `pico_detector_benchmark` target now calls the official Pico runtime and `facefinder` cascade. Its current synthetic grayscale frame is suitable for throughput measurement only; real face-image fixtures are still required for detection-quality validation.

Deliverables:

- selected detector source and model asset with license recorded;
- detector adapter using the existing benchmark API;
- static face-image fixtures;
- separate detector, filter, and total timing output;
- detection hit-rate and false-positive test notes.

Acceptance criteria:

- the detector is a real implementation, not a synthetic face heuristic;
- native tests run without Angular, a browser, or a backend;
- detector initialization is outside the per-frame timing loop;
- p95 total processing time is compared with 33.3 ms and 16.7 ms budgets;
- the result documents detector limitations and fixture coverage.

Current baseline: the Pico detector passes 30 FPS at 640x480 but misses at 1280x720, with a 53.92 ms p95 on the current synthetic throughput fixture. Treat this as a blocker for a full-resolution 30 FPS CPU detector path until downsampling, detector cadence, or detector parameters are evaluated.

Fixture evaluation on normalized inputs detects 12/12 positive images, produces 0/5 negative false positives, and detects 2/4 decodable difficult images at an average 4.45 ms per fixture. Proceed with Pico as the MVP detector, while documenting the difficult-image limitation and keeping detector cadence/downsampling as later optimization work.

The reusable native processor is implemented in [`pico_core.h`](../wasm-benchmark-mock/pico_core.h) and [`pico_core.cpp`](../wasm-benchmark-mock/pico_core.cpp). Its smoke test validates cascade initialization, frame processing, and invalid-frame rejection.

## Phase 4: Compile the Emscripten module

Task: `wasm-emscripten-module`

Deliverables:

- reproducible Emscripten build for `pico_core`;
- narrow C-compatible exported API;
- Wasm initialization and cleanup;
- reusable linear-memory frame buffer;
- model/cascade loading strategy, including MEMFS if required;
- browser-side module loading smoke test.

Acceptance criteria:

- native tests pass without a browser or backend;
- output is deterministic for fixed input;
- detector and filter timing are measured separately;
- no frame-loop allocation is required by the core.

## Phase 4: Compile the Emscripten module

Task: `wasm-emscripten-module`

Deliverables:

- reproducible Emscripten build;
- narrow C-compatible exported API;
- Wasm initialization and cleanup;
- reusable linear-memory frame buffer;
- model/cascade loading strategy, including MEMFS if required;
- browser-side module loading smoke test.

Acceptance criteria:

- a known test image can be processed in the browser;
- the browser can obtain the frame-buffer pointer and result metadata;
- model initialization happens once;
- Wasm and asset sizes are recorded.

## Phase 5: Integrate the browser camera pipeline

Task: `wasm-camera-pipeline`

Deliverables:

- camera permission flow;
- resolution negotiation;
- frame scheduler;
- one-frame-in-flight policy;
- reusable frame transfer;
- canvas presentation;
- stop and cleanup behavior;
- user-visible error states.

Acceptance criteria:

- camera denial and unavailable-device cases are handled;
- navigation away from the page stops the stream;
- stale frames are dropped rather than queued;
- the unfiltered camera or test pattern can be displayed reliably.

## Phase 6: Add face detection and filter rendering

Task: `wasm-face-filter`

Deliverables:

- detector invocation from the frame loop;
- face rectangle or landmark metadata;
- visible filter effect;
- no-face behavior;
- multiple-face policy;
- mirrored-preview coordinate handling.

Acceptance criteria:

- the filter appears on a detected face;
- the filter disappears or freezes according to a documented no-face policy;
- multiple-face behavior is deterministic;
- detection failures do not crash the page.

## Phase 7: Optimize measured bottlenecks

Task: `wasm-performance-optimization`

Deliverables:

- timing instrumentation;
- copy, detection, filter, and presentation measurements;
- detector throttling or downsampling where justified;
- buffer reuse verification;
- scalar/SIMD comparison;
- optional GPU filter prototype if CPU rendering is the bottleneck.

Acceptance criteria:

- the measured MVP reaches the agreed minimum FPS on target hardware;
- no optimization is kept without a before/after measurement;
- scalar and SIMD outputs remain visually equivalent within a documented tolerance;
- memory usage and startup time remain acceptable.

## Phase 8: Validate and document

Task: `wasm-validation-documentation`

Deliverables:

- native tests;
- Angular/frontend tests where applicable;
- browser smoke test;
- cross-browser check;
- production deployment plan for the Angular frontend, API, database, and persistent media storage;
- authenticated per-user track and cover-image ownership, upload limits, retention, and deletion;
- deployment checklist covering HTTPS, CORS, environment secrets, backups, and monitoring;
- performance table;
- limitations and future work;
- oral-presentation explanation of the memory pipeline.

Acceptance criteria:

- build and test commands are reproducible;
- camera permissions, module loading, model loading, and cleanup are verified;
- user uploads remain available after service restarts and are accessible only to their owners;
- production secrets are configured outside the repository and public endpoints use HTTPS;
- no sensitive information is logged;
- the report distinguishes zero-copy GPU rendering from the single-copy CPU fallback.

## Suggested milestone order

1. Native mock benchmark.
2. Static native filter test.
3. Browser Wasm test with a fixed image.
4. Camera display without processing.
5. Camera plus detector metadata.
6. Camera plus visible filter.
7. Performance baseline.
8. One optimization at a time.

Do not add landmarks, neural inference, Wasm threads, or a complete OpenCV build before the MVP has passed its acceptance criteria.

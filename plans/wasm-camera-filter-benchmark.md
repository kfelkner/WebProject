# Native Mock Benchmark Guide

## Purpose

The native mock is the first feasibility gate for the camera-filter project. It estimates the cost of processing a stream of reusable RGBA frames without involving camera permissions, Angular, JavaScript, Wasm boundary crossings, or canvas rendering.

The repository contains a `detector_benchmark` baseline and a `pico_detector_benchmark` target. The Pico target calls the real Pico runtime and cascade, but its generated frame is only a throughput fixture. Detection quality still requires real face-image fixtures.

It is intentionally not a face detector. It approximates:

- full-frame grayscale traversal;
- face-region pixelation;
- repeated processing with stable allocations;
- a result checksum that prevents the compiler from removing the work.

## Build

The mock is a standalone C++17 program in [`wasm-benchmark-mock`](../wasm-benchmark-mock/).

With CMake:

```text
cmake -S wasm-benchmark-mock -B wasm-benchmark-mock/build -DCMAKE_BUILD_TYPE=Release
cmake --build wasm-benchmark-mock/build --config Release
```

The executable name may include a configuration directory on multi-configuration generators.

With a compiler directly:

```text
c++ -std=c++17 -O3 -DNDEBUG wasm-benchmark-mock/main.cpp -o wasm-benchmark-mock/frame_benchmark
```

## Run

The default run uses 1280×720, 300 measured frames, and 30 warm-up frames:

```text
wasm-benchmark-mock/build/frame_benchmark
```

Arguments:

```text
frame_benchmark [width] [height] [measured_frames] [warmup_frames]
```

For the initial feasibility matrix, run:

```text
frame_benchmark 640 480 300 30
frame_benchmark 1280 720 300 30
frame_benchmark 1920 1080 300 30
```

## How to interpret results

- 30 FPS allows 33.3 ms per frame.
- 60 FPS allows 16.7 ms per frame.
- p95 is more useful than the average for visible stutter.
- maximum time identifies outliers such as cache or scheduling effects.
- effective FPS is calculated from the measured total time.
- frame-buffer memory is approximately `width × height × 4` bytes for one RGBA buffer.

The mock should be run in an optimized build and repeated on the actual target hardware. Record compiler, CPU, operating system, resolution, and build flags with every result.

## Detector benchmark

After configuring the project, build and run the real Pico detector benchmark:

```text
pico_detector_benchmark 1280 720 300 30
```

It reports detection, filter, and total p50/p95/max timings separately. Use real face-image fixtures before making a detection-quality decision.

## Decision rule

- If p95 is comfortably below 33.3 ms at the target resolution, proceed with the native core and a 30 FPS MVP.
- If p95 is near or above 33.3 ms, reduce detector resolution, reduce filter scope, or test SIMD before browser integration.
- Do not claim 60 FPS based on this mock alone. Confirm it after the real detector and browser transfer path are integrated.

## Limitations

The benchmark does not measure:

- actual face-detector quality or model inference;
- browser-to-Wasm copies;
- canvas or GPU presentation;
- camera capture and frame scheduling;
- JavaScript/Wasm call overhead;
- browser memory pressure.

Those measurements belong to later phases.

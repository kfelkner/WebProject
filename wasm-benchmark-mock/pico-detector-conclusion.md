# Pico Native Detector Benchmark Conclusion

## What was measured

This run uses the official Pico runtime and `facefinder` cascade:

- runtime: `third_party/pico/rnt/picornt.c`;
- cascade: `third_party/pico/rnt/cascades/facefinder`;
- optimized Visual Studio Release build;
- detection and total frame timing measured separately;
- no camera, browser, Wasm, or canvas overhead included.

The current input is a generated grayscale throughput fixture. It contains no real human face, so the zero detection rate is not a quality result.

## Results

| Resolution | Frames | Detection p95 | Total p95 | Maximum total | Effective FPS | 30 FPS |
|---|---:|---:|---:|---:|---:|---|
| 640x480 | 30 | 5.24 ms | 5.24 ms | 5.55 ms | 249.89 | PASS |
| 1280x720 | 300 | 53.92 ms | 53.92 ms | 73.07 ms | 20.97 | MISS |
| 1920x1080 | 30 | 42.54 ms | 42.54 ms | 49.30 ms | 25.36 | MISS |

## Conclusion

The real Pico detector is fast enough for a 30 FPS native prototype at 640x480 in this build, but the unoptimized 1280x720 path is not fast enough: its p95 detection time is 53.92 ms, above the 33.3 ms 30 FPS budget. It also cannot meet 60 FPS at the tested resolutions.

This is the first useful production-feasibility warning. The earlier pixel-filter mock was not the bottleneck; the face detector is. WebAssembly compilation alone should not be expected to close this gap.

The result is not yet a quality evaluation because the fixture has no real face and therefore produces zero detections. Add real face-image fixtures before deciding whether Pico's recall and false-positive behavior are acceptable.

## Recommended next experiments

1. Downsample the detector input to 640x480 while retaining a higher-resolution display.
2. Increase Pico's stride factor or restrict the supported face-size range and measure recall on real face fixtures.
3. Run detection every second or third frame and reuse the last valid result.
4. Compare the 1280x720 result with the detector operating on a reduced grayscale buffer.
5. Only after these experiments, consider SIMD or a different detector.

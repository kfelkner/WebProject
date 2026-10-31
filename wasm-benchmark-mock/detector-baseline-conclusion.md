# Native Detector Benchmark Baseline

## Important scope

This is a **detector-benchmark scaffold**, not a production face detector. It uses a deterministic integral-image sliding-window baseline over a generated synthetic face. Its purpose is to validate the timing separation and benchmark harness before adding a real Pico-style or OpenCV detector.

The results must not be used as evidence that face detection is production-ready.

## Test configuration

- optimized Visual Studio Release build;
- 30 warm-up frames;
- 30 measured frames per resolution;
- generated grayscale frame with a deterministic face-like region;
- detector and pixel filter measured separately.

## Results

| Resolution | Detection p95 | Filter p95 | Total p95 | Maximum total | Effective FPS |
|---|---:|---:|---:|---:|---:|
| 640x480 | 1.35 ms | 0.04 ms | 1.38 ms | 1.61 ms | 1163.12 |
| 1280x720 | 3.31 ms | 0.09 ms | 3.38 ms | 3.66 ms | 396.08 |
| 1920x1080 | 8.60 ms | 0.37 ms | 8.96 ms | 9.55 ms | 138.25 |

## Baseline conclusion

The benchmark harness and the deterministic sliding-window baseline are comfortably below the 30 FPS and 60 FPS frame budgets at all tested resolutions. This confirms that the current native benchmark structure can measure detector time, filter time, and total frame time independently.

The result does **not** validate face-detection quality or production performance. The generated fixture guarantees a detection hit and does not represent real lighting, pose, occlusion, scale, or false-positive conditions.

## Required next step

Replace the baseline detector with the selected real implementation, preferably a lightweight Pico-style detector for the first WebAssembly prototype. Add licensed model/source assets and real face-image fixtures, then rerun the same three-resolution matrix with at least 300 measured frames.

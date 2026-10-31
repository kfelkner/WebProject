# Native Mock Benchmark Conclusion

## Test configuration

- Build: optimized Release build
- Warm-up frames: 30
- Measured frames: 300 per resolution
- Workload: reusable RGBA frame traversal, grayscale conversion, simulated face-region pixelation, and checksum accumulation
- Machine: HP desktop development machine

## Results

| Resolution | p50 | p95 | Maximum | Effective FPS | Buffer |
|---|---:|---:|---:|---:|---:|
| 640x480 | 0.80 ms | 1.23 ms | 1.69 ms | 1153.50 | 1.17 MiB |
| 1280x720 | 1.93 ms | 2.45 ms | 5.12 ms | 494.81 | 3.52 MiB |
| 1920x1080 | 4.31 ms | 5.54 ms | 7.03 ms | 223.27 | 7.91 MiB |

![Benchmark frame-time graph](./benchmark-results.svg)

## Conclusion

The mock C++ frame-processing workload is comfortably fast enough for the planned 30 FPS target and remains below the 16.7 ms frame budget required for 60 FPS at all tested resolutions. At 1920x1080, the p95 frame time was 5.54 ms and the maximum was 7.03 ms, leaving substantial headroom in this native computation-only test.

The result supports continuing to the native detector and WebAssembly integration phases. It does not yet prove production performance because the mock excludes the real face detector, camera capture, browser-to-Wasm memory transfers, JavaScript/Wasm call overhead, and canvas or GPU presentation.

The next feasibility gate is therefore the actual detector benchmark. It should be measured separately from pixel filtering, then repeated through the browser/Wasm pipeline. Production readiness should be evaluated using end-to-end p95 frame time and dropped-frame rate, not the mock's effective FPS alone.

## Decision

Proceed with:

1. implementing the real native detector adapter;
2. measuring detector and filter timings separately;
3. compiling the same core to WebAssembly;
4. measuring browser transfer and presentation overhead before claiming production readiness.

Do not add threading or complex GPU optimization yet. The current native result does not indicate that they are necessary for the mock workload.

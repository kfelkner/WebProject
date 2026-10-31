# Native Pico Core

The reusable native processing core is implemented in:

- [`pico_core.h`](./pico_core.h)
- [`pico_core.cpp`](./pico_core.cpp)

`PicoProcessor` owns the cascade copy and fixed-size detection buffers. Each call to `process` accepts a caller-owned grayscale frame and returns the number of detected faces plus a filter checksum. The frame buffer is not owned by the processor and is modified in place.

The current filter inverts pixels inside each detected face region. It is intentionally simple so detector behavior and timing remain easy to measure. A later filter can replace this operation without changing the detector or browser boundary.

The core rejects invalid frame dimensions, stride, and null pointers. It allocates the cascade and detection storage during initialization; the per-frame path does not allocate large buffers.

## Build and smoke test

From the repository root:

```powershell
cmake -S .\wasm-benchmark-mock -B .\wasm-benchmark-mock\build-core -G "Visual Studio 17 2022" -A x64
cmake --build .\wasm-benchmark-mock\build-core --config Release --target pico_core_smoke_test
ctest --test-dir .\wasm-benchmark-mock\build-core -C Release --output-on-failure
```

The CTest working directory is configured so the test can load the copied `facefinder` cascade.

# Wasm API

The browser-facing C-compatible API is implemented in [`wasm_api.cpp`](./wasm_api.cpp) and declared in [`wasm_api.h`](./wasm_api.h).

## Lifecycle

1. Fetch the `facefinder` cascade in the browser.
2. Allocate cascade memory with `_malloc(cascadeSize)`.
3. Copy the cascade bytes into `Module.HEAPU8` at that pointer.
4. Call `wasm_init(cascadePointer, cascadeSize, width, height)`.
5. Release the temporary cascade allocation with `_free(cascadePointer)`.
6. Obtain the grayscale frame pointer with `wasm_frame_buffer()`.
7. Copy one normalized grayscale frame into that fixed buffer.
8. Call `wasm_process_frame()`.
9. Read face metadata with `wasm_face_count()` and `wasm_get_face()`.
10. Reuse the frame buffer for the next frame.
11. Call `wasm_shutdown()` when leaving the page.

The API uses one grayscale byte per pixel at the detector resolution. It does not expose C++ classes or STL types to JavaScript. Errors are returned as `-1` and can be read with `wasm_last_error()`.

The browser currently initializes Pico at 320×240 (76,800 grayscale bytes)
while keeping the camera preview at 640×480. The Wasm API module owns the
fixed-size frame buffer returned by `wasm_frame_buffer()`; JavaScript copies
each grayscale frame into it and must not free that pointer. Face output is
copied into a 16-byte record allocated once by `WasmService` and freed during
shutdown.
Detector centers and sizes are relative to the 320×240 input; the Angular
component scales them to preview coordinates.

## Build

The native API smoke test can be run with:

```powershell
cmake -S .\wasm-benchmark-mock -B .\wasm-benchmark-mock\build-api -G "Visual Studio 17 2022" -A x64
cmake --build .\wasm-benchmark-mock\build-api --config Release --target wasm_api_smoke_test
ctest --test-dir .\wasm-benchmark-mock\build-api -C Release --output-on-failure
```

Once Emscripten is installed and activated:

```powershell
.\wasm-benchmark-mock\build-wasm.ps1
```

The script enables `-msimd128`, generates a modular ES module, and exports only the API functions required by the browser host.

The current API expects the cascade bytes through `wasm_init`; MEMFS packaging can be added later if the detector is changed to load a path directly. `_malloc` and `_free` are exported for the browser to manage the temporary cascade allocation.

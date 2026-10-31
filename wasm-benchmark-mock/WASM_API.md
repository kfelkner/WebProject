# Wasm API

The browser-facing C-compatible API is implemented in [`wasm_api.cpp`](./wasm_api.cpp) and declared in [`wasm_api.h`](./wasm_api.h).

## Lifecycle

1. Fetch the `facefinder` cascade in the browser.
2. Allocate or copy the cascade bytes into Wasm memory.
3. Call `wasm_init(cascadePointer, cascadeSize, width, height)`.
4. Obtain the grayscale frame pointer with `wasm_frame_buffer()`.
5. Copy one normalized grayscale frame into that fixed buffer.
6. Call `wasm_process_frame()`.
7. Read face metadata with `wasm_face_count()` and `wasm_get_face()`.
8. Reuse the frame buffer for the next frame.
9. Call `wasm_shutdown()` when leaving the page.

The API uses one grayscale byte per pixel at the detector resolution. It does not expose C++ classes or STL types to JavaScript. Errors are returned as `-1` and can be read with `wasm_last_error()`.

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

The current API expects the cascade bytes through `wasm_init`; MEMFS packaging can be added later if the detector is changed to load a path directly.

# Browser Wasm Camera Filter Plans

This directory contains the implementation plans for the C++ computer-vision application compiled to WebAssembly and integrated into the Angular frontend.

The plans are intentionally code-free. Implementation should proceed task by task, following the dependency order recorded in the session task list.

## Documents

- [Architecture blueprint](./wasm-camera-filter-architecture.md): end-to-end data flow, module boundaries, memory ownership, and rendering options.
- [Tooling and design decisions](./wasm-camera-filter-tooling.md): detector choices, Emscripten, MEMFS, SIMD, and browser constraints.
- [Phased implementation plan](./wasm-camera-filter-implementation.md): concrete milestones, acceptance criteria, and validation steps.
- [Risks and performance plan](./wasm-camera-filter-risks.md): main bottlenecks, mitigations, metrics, and fallback strategies.
- [Benchmark guide](./wasm-camera-filter-benchmark.md): how to run and interpret the native mock workload.
- [AR object and audio upgrade](./wasm-ar-object-audio-upgrade.md): phased plan for 2.5D object assets, Wasm audio analysis, face anchoring, and rhythm-reactive shaders.
- [AR object and audio checklist](./wasm-ar-object-audio-checklist.md): step-by-step implementation order, validation gates, and commit milestones for the upgrade.

## Recommended execution order

1. Establish the project foundation.
2. Benchmark the representative native C++ workload.
3. Implement and test the native image-processing core.
4. Compile the Emscripten module and load its assets.
5. Integrate camera capture and frame scheduling.
6. Connect face detection to a visible filter.
7. Profile and optimize only measured bottlenecks.
8. Validate browser behavior and document results.
9. Plan and verify production publishing with persistent, private user media uploads.

The first implementation target is a single-threaded, 30 FPS-capable MVP. GPU rendering, SIMD, and threading are optimization stages rather than prerequisites.

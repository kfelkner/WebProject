# Wasm Camera Filter Architecture

## Goal

Port a C++ face-detection and image-processing core into a browser application that captures webcam frames, detects faces, applies a visual filter, and displays the result in real time.

The initial target is a stable 30 FPS prototype. A 60 FPS target is an optimization objective and must be verified through measurement.

## End-to-end pipeline

```text
Webcam
  -> browser camera API
  -> video frame scheduler
  -> detector input preparation
  -> C++ detector and filter in Wasm
  -> face metadata and processed pixels
  -> canvas presentation
```

The application must limit work in flight to one frame. If processing is slower than capture, stale frames should be dropped rather than queued.

## Browser responsibilities

The Angular/browser layer owns:

- camera permissions and device lifecycle;
- resolution and frame-rate negotiation;
- `HTMLVideoElement` or equivalent frame source;
- `requestVideoFrameCallback`-based scheduling;
- canvas or WebGL/WebGPU presentation;
- loading and initialization state;
- user-visible errors;
- FPS and latency measurements.

The browser layer must not depend on internal C++ detector classes.

## Wasm responsibilities

The C++/Wasm layer owns:

- detector initialization;
- conversion or processing of the detector input;
- face detection;
- pixel transformations;
- reusable frame buffers;
- compact result metadata;
- explicit cleanup.

The JavaScript/Wasm boundary should exchange primitive values, pointers, lengths, dimensions, timestamps, and flat result structures. It should not make per-pixel calls or expose a large C++ object graph.

## CPU MVP pipeline

The first implementation may use one reusable RGBA buffer:

1. Prepare a camera frame at the chosen processing resolution.
2. Copy the pixels once into a preallocated Wasm buffer.
3. Invoke one Wasm processing operation with buffer pointer, dimensions, stride, and frame number.
4. Run detection and filtering in C++.
5. Read the resulting buffer and present it on the canvas.
6. Reuse the same allocations for the next frame.

If the filter cannot operate in place, allocate a second buffer once during initialization. Never allocate a large frame buffer inside the frame loop.

## Preferred optimized pipeline

The long-term design keeps full-resolution visual rendering on the GPU:

```text
Camera video -> GPU texture -> shader filter -> canvas
                  |
                  +-> reduced detector input -> Wasm detector
                                      |
                                      +-> face rectangle/landmarks
```

Wasm should return only compact face metadata. The full-resolution frame should not be copied through Wasm when the GPU can perform the visual transformation.

This is near-zero-copy rather than an absolute zero-copy guarantee. Browser APIs may still perform internal conversions.

## Coordinate and format rules

Document and test these values at the boundary:

- input pixel format, initially RGBA;
- row stride;
- image dimensions;
- camera mirroring policy;
- detector coordinate space;
- canvas coordinate space;
- device-pixel ratio;
- orientation changes.

Face coordinates must be transformed consistently when the preview is mirrored or when detector input is downscaled.

## Angular integration boundary

The existing Angular application should host the feature in its own page and service/component boundary. The feature should expose:

- initialization status;
- camera status;
- processing status;
- face-detection status;
- performance metrics;
- recoverable error messages.

Authentication and existing track functionality should remain independent from the Wasm module.

## Ownership and lifecycle

The feature must explicitly handle:

- module loading;
- model loading;
- camera permission granted or denied;
- camera stopped;
- page navigation;
- component destruction;
- Wasm buffer cleanup;
- video frame or `VideoFrame` release where applicable.

No frame, object URL, or stream should remain alive after the page is destroyed.

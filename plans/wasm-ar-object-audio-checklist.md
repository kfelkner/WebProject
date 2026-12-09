# AR Object and Audio Implementation Checklist

Use this file as the execution reference for the upgrade described in [`wasm-ar-object-audio-upgrade.md`](./wasm-ar-object-audio-upgrade.md). Complete one step, run its validation, and commit before moving to the next step.

## Rules for every step

- Keep the existing camera/Pico path working.
- Change one subsystem at a time.
- Reuse buffers and GPU resources; do not allocate in the render loop unless measured and justified.
- Record timing, memory, and browser behavior for each milestone.
- Stop and fix the current step if its acceptance check fails.

## Step 0: Freeze the current baseline

**Goal:** Preserve the working face-detection MVP.

Implementation:

- Commit the current camera, Pico, Wasm, and optional filter state.
- Record the Angular build command and browser test URL.
- Record detector resolution, observed FPS, and current memory/assets.
- Keep the 2D canvas path available as a fallback.

Validation:

- `npm run build` passes.
- Native Pico/Wasm smoke tests pass.
- `/testasem` loads the module, starts the camera, detects a face, and stops cleanly.

Stop point: do not begin WebGL until this baseline is reproducible.

## Step 1: Create the WebGL camera renderer

**Goal:** Display the camera through WebGL without objects or audio.

Implementation:

- Add a renderer service or focused renderer class under the Angular app.
- Create a WebGL2 context and a fallback path for unavailable WebGL.
- Upload camera frames as a texture.
- Render a fullscreen quad with a basic camera shader.
- Handle canvas resize, device-pixel ratio, mirroring, and alpha.
- Release textures, buffers, and shader programs on destruction.

Validation:

- The camera looks correct through WebGL.
- Mirroring matches the current preview.
- Resizing does not stretch the image incorrectly.
- WebGL failure shows an error and uses the existing 2D path.

Commit milestone: `add WebGL camera renderer`.

## Step 2: Add a static shader object

**Goal:** Prove that an object can be composited over the camera.

Implementation:

- Add a temporary built-in test texture.
- Create a transparent object texture and quad.
- Add object position, scale, rotation, and opacity uniforms.
- Keep camera and object draw calls separate.
- Add a debug mode showing object bounds.

Validation:

- The object appears at a known screen position.
- Alpha edges are transparent.
- Position, scale, rotation, and opacity controls work.
- No object resource is recreated per frame.

Commit milestone: `render static shader object`.

## Step 3: Implement uploaded 2.5D assets

**Goal:** Turn a user image into a reusable shader object.

Current progress: the texture-upload slice and a luminance-derived depth texture are implemented. The depth texture drives a shader lighting/parallax-strength preview; full mesh displacement remains a later refinement.

Implementation:

- Accept PNG first and validate MIME type, dimensions, and size.
- Decode the image once in the browser.
- Preserve alpha for transparent PNG files.
- For JPG, document that background removal is not automatic in the MVP.
- Create a depth texture from alpha, luminance, or a simple configurable gradient.
- Create a subdivided plane or shallow extruded mesh.
- Upload color, alpha, and depth textures once.
- Add object scale, depth strength, and anchor offset settings.

Validation:

- PNG renders with correct transparency.
- JPG renders with its background and displays a clear limitation.
- Depth strength visibly changes parallax/deformation.
- Invalid or oversized files produce a user-facing error.

Commit milestone: `add uploaded 2.5D object assets`.

## Step 4: Attach the object to the existing face box

**Goal:** Move the object with the detected face before adding landmarks.

Implementation:

- Convert Pico center/size to normalized canvas coordinates.
- Define the object anchor point and offset.
- Apply camera mirroring consistently.
- Smooth position and scale with a small temporal filter.
- Hide the object after a short no-face timeout.
- Reset the smoothed state after a longer tracking loss.
- Keep first-face-only behavior for the MVP.

Validation:

- The object follows horizontal and vertical face movement.
- The object scales with face size.
- Short detector misses do not cause visible jumps.
- Leaving the frame hides the object predictably.

Commit milestone: `attach object to face detection`.

## Step 5: Improve face pose and landmarks

**Goal:** Support stable rotation and better Snapchat-style placement.

Current progress: MediaPipe Face Landmarker is integrated as an optional browser layer. It loads the local `face_landmarker.task` model and WebAssembly runtime assets, runs at a reduced cadence, and supplies smoothed eye-corner roll to the object shader. Pico remains the face-box and false-positive-filtering fallback.

Implementation:

- Evaluate a lightweight browser-compatible landmark solution.
- Use `@mediapipe/tasks-vision` with the Apache-2.0 Face Landmarker model/runtime assets.
- Compare model size, license, initialization time, and frame cost.
- Add landmarks or pose output behind an optional Angular service.
- Estimate roll first; add yaw/pitch only if the chosen model supports it reliably.
- Smooth pose values separately from position and scale.
- Retain Pico box fallback when landmark inference fails.

Validation:

- Roll follows head rotation without excessive jitter.
- Landmark/model loading errors do not break box tracking.
- Multiple-face policy remains deterministic.
- Native and browser model sizes are recorded.

Commit milestone: `stabilize face pose tracking`.

## Step 6: Build and test the native Wasm audio core

**Goal:** Analyze PCM audio in C++ without involving the camera.

Current progress: the standalone C++ analyzer and C-compatible Wasm API are implemented. The native tests cover lifecycle errors, silence, input bounds, and a deterministic bass sine signal. Browser track capture is intentionally deferred to Step 7.

Implementation:

- Add an `audio_core` C++ library.
- Define a fixed-size PCM input buffer and ownership rules.
- Implement windowing and FFT.
- Calculate RMS, bass, mid, treble, and spectral-flux onset strength.
- Add smoothing, attack/release, clamping, and reset behavior.
- Expose a C API for initialization, PCM writes, analysis, and feature reads.
- Add deterministic native test signals: silence, sine waves, impulses, and beat pulses.

Validation:

- Silence produces near-zero values.
- Sine waves activate the expected frequency band.
- Impulses produce onset peaks.
- Input bounds and invalid states return explicit errors.
- Native timing stays within the audio budget.

Commit milestone: `add native Wasm audio analysis core`.

## Step 7: Connect application tracks to Wasm audio analysis

**Goal:** Analyze the tracks already available in the application.

Current progress: track selection, blob loading, HTML audio playback, Web Audio analyser capture, and the Wasm feature bridge are implemented on `TestAsem`. A dedicated 30 Hz timer feeds fixed 1024-sample blocks independently of the camera detector loop and displays RMS/band values for browser validation.

Implementation:

- Add track selection and play/pause state to the page or a dedicated service.
- Route the selected HTML audio element through Web Audio.
- Use an analyser tap or audio worklet to obtain PCM blocks.
- Feed bounded blocks to the Wasm audio API.
- Run audio analysis at a controlled cadence independent of camera detection.
- Display feature values temporarily for debugging.
- Handle autoplay restrictions and user gestures.

Validation:

- A selected track plays.
- Wasm features change during playback.
- Silence and pause reduce the values.
- No unbounded PCM queue grows.
- Audio cleanup works on route navigation.

Current validation: `npm run build` passes. Browser checks confirmed track features update during playback, analysis continues across camera stop/restart, pause stops analysis, and route navigation cleans up without continuing analysis.

Commit milestone: `connect tracks to Wasm audio analysis`.

## Step 8: Make the shader react to audio

**Goal:** Map stable audio features to visible object animation.

Current implementation: `TestAsem` maps bass to scale, mid to horizontal sway, treble to vertical float and depth lighting, and onset to a scale/position/depth pulse. Combined features control shader brightness. All effects are bounded and can be disabled. Audio offsets are removed when playback is paused or audio reactivity is disabled; face tracking remains independent.

Implementation:

- Tune the current feature-to-transform gains based on browser playback.
- Consider user-adjustable sensitivity if fixed gains prove insufficient.
- Keep all motion bounded and gated by active playback.

Validation:

- The object reacts visibly but smoothly.
- Sudden spikes do not create unusable jumps.
- Disabling audio reactivity or pausing playback removes audio-driven motion.
- Face tracking continues to provide the base anchor independently of audio.

Current validation: Angular build passes and the user confirmed the current motion is good. Further gain tuning can be done as part of browser testing.

Commit milestone: `add rhythm-reactive shader animation`.

## Step 9: Integrate the complete AR scene

**Goal:** Combine camera, face, object, shader, audio, and Wasm lifecycle.

Current progress: audio feature processing now has a dedicated 30 Hz timer, independent of the camera detector cadence. Pause, track replacement, disabling audio reactivity, errors, and component destruction stop the timer. Browser checks confirmed playback, camera stop/restart, pause, and route cleanup behavior.
The page component coordinates the camera scene with one requestAnimationFrame loop. Its frame timestamp is shared by MediaPipe pose inference and audio-driven object animation, keeping those updates aligned; audio PCM analysis remains independently scheduled.
Pico detection was briefly reduced to every other camera frame, but browser testing showed worse responsiveness during movement. It has been restored to every camera frame, with the original sticky-face hold/reset thresholds. Defer cadence optimization until measured in Step 11; consider motion-adaptive cadence if profiling justifies it.
During head turns, the sticky face lock now holds through 30 missed detector frames before hiding and resets after 60. Optional landmark rotation samples every other camera frame; when enabled, its face bounds supplement Pico if Pico misses a face, and landmark inference errors fall back to face-box tracking.
The grayscale detector input buffer is allocated once and reused across camera frames. The small face-output buffer is also allocated once for the Wasm service lifetime, and the unused full-frame grayscale copy back from Wasm has been removed.
Camera startup is also single-flight: repeated start requests are ignored, and a pending permission/play request is invalidated and its stream stopped if camera stop or route destruction occurs before startup completes.
Browser validation: cancelling during Chrome's permission prompt leaves the camera stopped after the prompt completes; Chrome requests a page reload as part of the permission flow.
Stopping the camera clears stale face/landmark state. An externally ended camera track now stops rendering, releases resources, and reports that the camera stream ended.
Browser validation: disconnecting or disabling the camera while running stops the camera cleanly and reports the ended stream.
Route teardown now pauses audio, invalidates pending track downloads, closes the audio context with explicit error reporting, and invalidates in-flight Wasm/landmark initialization so late completions cannot retain resources.
Current verification: Angular production build passes and the frontend unit suite passes (3 test files, 8 tests), including camera stop cleanup and cancellation of pending camera permission. Browser validation confirmed repeated camera start/stop, face tracking/rendering after restart, and audio analysis continuing across camera restarts without console errors. The page component is the scene coordinator; a separate service is unnecessary for the current single-page scene.
Browser validation: with face tracking and landmark rotation enabled, the object stayed visible during an ear-to-shoulder pose held for more than two seconds and returned to Pico tracking without a large jump.

Implementation:

- Create one scene coordinator for timestamps and state.
- Keep one render loop and one detector frame in flight.
- Decouple camera rendering, face detection cadence, and audio analysis cadence.
- Upload camera and object textures only when their source data changes.
- Keep all WebGL, Wasm, camera, audio, and model cleanup in one lifecycle path.
- Add loading states for each asset/model.

Validation:

- The object follows the face while reacting to music.
- Camera stop releases tracks.
- Route navigation releases audio and GPU resources.
- Repeated start/stop cycles do not leak resources.
- Detector misses and audio failures degrade gracefully.

Commit milestone: `integrate audio reactive AR scene`.

## Step 10: Add multiple face-anchored objects

**Goal:** Render and animate a small group of objects around the tracked face.

Current progress: an opt-in three-object ring uses the same selected texture and preallocated per-instance options for both WebGL and canvas fallback. The ring follows the face/manual anchor and orbits while audio is playing; head roll rotates each object without changing its orbital position, avoiding apparent speed-up/slow-down as the head tilts and returns upright. Strong bass/onset peaks drive a scale/opacity pop and upward punch; a 10-second local capture downloads playback time, RMS, bass, mid, treble, and onset values without sharing audio. Four initial captures showed onset saturated near 1; after the onset detector fix, two new captures showed varying onset values (about 0.27-0.91), but the animation gain still saturated much of that range. The pulse mapping now thresholds the measured onset range and the C++ onset envelope releases faster for clearer beat-to-beat movement. The Wasm module was rebuilt. Single-object mode remains the default. Screen-edge clamping was removed so objects can leave the frame naturally. When landmark rotation is enabled, recent landmark bounds take priority over Pico for the anchor. Landmark roll eases continuously using elapsed frame time and shortest-angle interpolation. Orbit timing is based on playback state, not non-silent audio samples, so quiet intervals no longer pause or reset the circle. The face-position sticky fallback is limited to five missed detections (about 167 ms at 30 FPS). Pico inference is skipped while a fresh landmark face already supplies the anchor, avoiding redundant synchronous work in the camera render loop. The audio status now distinguishes a paused track from a track that reached its end.
Current verification: Angular production build, all 17 frontend tests, both audio C++ tests, and the Emscripten audio Wasm build pass. Browser validation remains: confirm harder per-beat movement from the new pulse curve and verify ring placement, pause behavior, and single-object fallback.
Follow-up browser checks: with music playing and the ring orbiting, hold an ear-to-shoulder turn and confirm the group follows continuously without a pause; move the face to each edge and confirm objects can travel partly or fully out of the visible frame rather than sticking at the boundary.

Implementation:

- Start with three instances of the selected object image, arranged around the confirmed face anchor.
- Keep each instance's position relative to the same smoothed face center and scale.
- Animate the group together from audio features, with small per-instance phase offsets for an orbiting/ring effect.
- Apply the same bounded bass, mid, treble, and onset controls to the group.
- Keep the group stable through brief detector misses and hide/reset all instances together after tracking is lost.
- Reuse the uploaded texture and existing GPU resources; do not upload or allocate per instance per frame.
- Keep the single-object mode available as a fallback and comparison.

Validation:

- All instances follow one face together without visible separation or tracking jitter.
- Audio moves the group as a whole; per-instance offsets remain bounded.
- Pausing audio removes audio-driven motion without breaking face tracking.
- Single-object mode and canvas fallback still work.
- Performance remains within the camera frame budget.

Commit milestone: `add multiple face-anchored objects`.

## Step 11: Measure and optimize

**Goal:** Optimize only demonstrated bottlenecks.

Measure separately:

- camera upload;
- RGBA-to-grayscale conversion;
- Pico detection;
- landmarks;
- PCM transfer;
- FFT;
- WebGL draw;
- total render frame;
- startup time;
- Wasm and GPU memory.

Implementation order:

1. Downsample or reduce detector cadence.
2. Verify buffer reuse.
3. Reduce full-frame CPU readbacks.
4. Bound audio block sizes and queues.
5. Compare scalar and SIMD builds.
6. Move final visual work to shaders.
7. Consider a Worker only if the main thread remains over budget.

Validation:

- 30 FPS camera budget is measured against 33.3 ms.
- Preferred 60 FPS render budget is measured against 16.7 ms.
- Before/after numbers are recorded for every optimization.
- Visual output remains equivalent within documented tolerance.

### Initial browser baseline

One approximately 30-second local run at 640×480 used the WebGL renderer and the selected `POLSKA JUMPSTYLE.mp3` track. The latest rolling window contained 120 camera frames and 120 audio blocks; face landmarks were disabled. No optimization was applied.

| Stage | p50 | p95 | Max |
|---|---:|---:|---:|
| Frame interval | 33.30 ms | 33.40 ms | 50.00 ms |
| Camera capture + readback | 6.50 ms | 10.30 ms | 28.80 ms |
| RGBA to grayscale | 5.30 ms | 6.20 ms | 10.60 ms |
| Pico detection | 11.70 ms | 14.40 ms | 16.40 ms |
| WebGL render total (CPU) | 0.30 ms | 0.50 ms | 1.30 ms |
| Total frame processing | 24.00 ms | 29.70 ms | 47.80 ms |
| Audio capture | 0.00 ms | 0.10 ms | 0.10 ms |
| PCM transfer to Wasm | 0.00 ms | 0.00 ms | 0.10 ms |
| Wasm audio processing | 0.20 ms | 0.30 ms | 0.30 ms |

The p95 frame-processing time is within the 33.3 ms 30 FPS budget, but the maximum frame time exceeds it; the p95 frame interval is also slightly above 33.3 ms. The 16.7 ms 60 FPS target is not met. Camera capture/readback, grayscale conversion, and Pico detection dominate this run; WebGL CPU-side render submission is small. Audio processing is measured as a combined Wasm call, not as an isolated FFT. These are one-session browser results, not a device-independent guarantee; GPU completion time, startup, and memory are not measured here.

### Landmark-enabled run and input-resolution experiment

With head rotation enabled, the original 640×480 landmark input took 36.8 ms p50 / 44.9 ms p95 (80.6 ms max); total frame processing was 45.5 ms p50 / 75.0 ms p95 (116.4 ms max), and the final rolling window reported 20 FPS median throughput.

The follow-up experiment downsamples only the landmark input to 320×240; camera display and Pico input remain 640×480. In the latest 120-sample window after the approximately 30-second run, landmark detection measured 34.2 / 41.4 / 47.9 ms (p50 / p95 / max), and total frame processing measured 36.9 / 65.4 / 77.2 ms. The final window reported 20 FPS median throughput and still missed the 30 FPS p95 processing budget. One face remained detected.

The first 320×240 trial appeared to reduce landmark p95 by about 8% and total-processing p95 by about 13%, but used a rolling sample window. A full fixed-duration repeat is required before attributing any improvement to input resolution.

### Fixed 30-second 320×240 repeat

The repeat used the same camera at 640×480, head rotation enabled, and `POLSKA JUMPSTYLE.mp3`. The fixed capture completed with 458 camera samples and 179 audio samples. The display continued to detect a face during the run.

| Stage | p50 | p95 | Max |
|---|---:|---:|---:|
| Frame interval | 66.60 ms | 100.00 ms | 433.21 ms |
| Camera capture + readback | 7.90 ms | 14.80 ms | 87.00 ms |
| Face landmarks (320×240 input) | 42.40 ms | 55.50 ms | 324.90 ms |
| RGBA to grayscale | 7.00 ms | 8.70 ms | 69.60 ms |
| Pico detection | 20.30 ms | 24.50 ms | 77.00 ms |
| WebGL render total (CPU) | 0.40 ms | 0.70 ms | 16.60 ms |
| Total frame processing | 62.50 ms | 94.10 ms | 406.10 ms |
| Wasm audio processing | 0.20 ms | 0.30 ms | 0.80 ms |

This repeat is much slower than the previous rolling-window trial (20 FPS / 65.4 ms p95 total processing), so by itself it did not confirm a stable gain. The later fixed-duration, matched 640×480 comparison below found a modest advantage for 320×240. The 30 FPS target is not met in this run.

### Matched 320×240 vs 640×480 landmark-input comparison

The fixed-duration comparison used the same 640×480 camera, head-rotation setting, and `POLSKA JUMPSTYLE.mp3`. Both runs used the same 30-second capture panel, with 458 camera / 179 audio samples for 320×240 and 442 camera / 180 audio samples for 640×480.

| Metric | 320×240 p50 / p95 | 640×480 p50 / p95 |
|---|---:|---:|
| Frame interval | 66.60 / 100.00 ms | 66.60 / 100.10 ms |
| Landmark detection | 42.40 / 55.50 ms | 44.30 / 59.50 ms |
| Total frame processing | 62.50 / 94.10 ms | 67.70 / 98.00 ms |
| Median throughput | 15.0 FPS | 15.0 FPS |

The 320×240 input was modestly faster in this paired run (about 7% lower landmark p95 and 4% lower total-processing p95), but did not improve measured median FPS or meet the 30 FPS budget. Keep it as a small provisional improvement for the next isolated cadence experiment; do not treat it as a complete performance fix. This comparison consists of one run per setting on a shared machine and should not be generalized to other devices.

### Landmark cadence comparison: every 2 vs every 4 camera frames

With the 320×240 landmark input, 640×480 camera output, and `POLSKA JUMPSTYLE.mp3` unchanged, a fixed 30-second every-4-frames run recorded 544 camera samples and 272 audio samples. The every-2-frames comparison recorded 458 camera and 179 audio samples.

| Metric | Every 2 frames p50 / p95 | Every 4 frames p50 / p95 |
|---|---:|---:|
| Frame interval | 66.60 / 100.00 ms | 50.00 / 100.00 ms |
| Landmark detection per call | 42.40 / 55.50 ms | 43.70 / 55.40 ms |
| Total frame processing | 62.50 / 94.10 ms | 38.30 / 87.30 ms |
| Median throughput | 15.0 FPS | 20.0 FPS |

Every-4-frames improved the measured median throughput and total-processing p95, though the 30 FPS budget is still missed. The user moved their head during the cadence-4 run and reported the rotation response felt smooth and acceptable. Keep the 4-frame cadence and 320×240 landmark input for now; repeat on other hardware before treating the result as broadly representative.

### MediaPipe GPU delegate experiment

The browser supports the MediaPipe GPU delegate. The landmark service now runs MediaPipe inside a dedicated Web Worker, records the active backend in the panel, and logs then retries on CPU if GPU initialization fails. Camera frames are transferred as `ImageBitmap`s; the worker downsamples them to 320×240 on an `OffscreenCanvas`, preserving the measured input size without blocking the camera loop. Worker input creation, downsampling, inference, and round-trip timings are reported separately from main-thread frame processing.

The worker uses `FilesetResolver.forVisionTasks('/mediapipe', true)` so the ES module Wasm loader works in a module worker. The default classic-script loader failed there with `ModuleFactory not set`; the module loader fixed initialization. The worker build and frontend unit tests pass.

### Worker cold/warm browser profiles

The user authorized two camera profiles. Both used the GPU delegate, 320×240 landmark input, and every-fourth-frame inference; audio stayed stopped, and no camera frames were saved.

| Metric | First worker inference / cold run | Warm run |
|---|---:|---:|
| Landmark samples | 52 | 165 |
| Worker inference p50 / p95 / max | 36.7 / 49.4 / 884.4 ms | 32.7 / 46.1 / 112.6 ms |
| Worker round trip p50 / p95 / max | 78.5 / 87.9 / 920.1 ms | 72.3 / 93.4 / 149.9 ms |
| Main-thread frame processing p50 / p95 / max | 38.7 / 53.0 / 111.8 ms | 35.9 / 51.7 / 73.2 ms |
| Frame interval p50 / p95 / max | 49.9 / 1049.6 / 1116.2 ms | 33.4 / 50.1 / 1016.0 ms |
| Camera sample-average throughput | 7.0 FPS | 22.1 FPS |
| Camera samples | 211 | 662 |

The first worker call took 884.4 ms, but ran outside the camera frame callback; main-thread frame processing peaked at 111.8 ms rather than reproducing the earlier 8.1-second synchronous callback. The first page was backgrounded for much of the cold run, so its frame-count and interval results are not comparable to the warm run. In the warm run, the 33.4 ms p50 interval corresponds to 29.9 FPS, but the measured sample rate was 22.1 FPS over 30 seconds; the profile now reports both values to distinguish median interval from average throughput. It still missed the 30 FPS p95 processing budget (51.7 ms); camera readback (23.2 ms p95) and Pico detection (21.7 ms p95) remain notable costs. Both profiles had an isolated roughly one-second frame-interval maximum, so re-check visibility and browser scheduling before attributing that outlier to inference.

| Metric | CPU, every 4 frames p50 / p95 | GPU warm, every 4 frames p50 / p95 |
|---|---:|---:|
| Frame interval | 50.00 / 100.00 ms | 50.00 / 83.40 ms |
| Landmark detection per call | 43.70 / 55.40 ms | 29.50 / 41.60 ms |
| Total frame processing | 38.30 / 87.30 ms | 41.20 / 74.70 ms |
| Median throughput | 20.0 FPS | 20.0 FPS |

The warm GPU run reduced landmark p95 by about 25% and total-processing p95 by about 14%, but did not raise median throughput above 20 FPS or meet the 30 FPS target. The first GPU run contained a single approximately 8-second stall (8,106 ms maximum total processing); in the repeat without reloading the already initialized model, the maximum was 194 ms. Treat cold-start behavior as a real unresolved risk. Keep GPU preference with the explicit CPU fallback for now, but investigate the first-inference stall before considering the GPU path production-ready. No camera frames were stored.

### Next actions

- [x] Make the profile capture the first 30 seconds and freeze its summary; earlier measurements used a rolling 120-sample window, and values varied during capture.
- [x] Repeat the 320×240 landmark-input run with the same camera, audio, and scene settings; the fixed-duration result did not confirm the earlier improvement.
- [x] Measure a fixed 30-second 640×480 landmark-input baseline with matching settings; the paired result supports keeping 320×240 as a modest provisional improvement.
- [x] With 320×240 input held constant, compare landmark detection every 2 frames with every 4 frames; only landmark cadence changed.
- [x] During the cadence comparison, test head turns and face movement. Record both p95 frame time/FPS and visible pose lag or loss of tracking.
- [x] Keep the 4-frame cadence: it improved measured FPS and p95 without user-observed unacceptable lag.
- [x] Try MediaPipe GPU inference with a CPU fallback and repeat after warm-up; the warm GPU run improved p95 but did not meet 30 FPS.
- [x] Move synchronous landmark inference off the camera frame path using a Web Worker; keep 320×240 input and report worker timings separately. Build and unit tests pass.
- [x] Run a cold worker profile and a warm repeat. The cold inference maximum was 884.4 ms off-thread; the warm run reached 29.9 FPS median but missed the 30 FPS p95 processing budget.
- [x] Downsample Pico input to 320×240 while retaining the 640×480 preview; scale detector coordinates back to camera space and use the same path for uploaded images.
- [x] Use direct video-to-WebGL texture upload when the negative filter is off, avoiding the 640×480 CPU readback; retain full-resolution capture for the filter and canvas fallback.
- [x] Capture a foreground 30-second profile with audio and landmarks off; verify the preview orientation, face detection, and camera shutdown.
- [ ] Check detection quality for small/far faces; 320×240 input means Pico's 64-pixel minimum face size corresponds to roughly 128 pixels in the original preview.
- [ ] Repeat on target hardware with landmarks enabled before treating the frame-rate result as representative of the complete feature set.

Commit milestone: `optimize AR Wasm pipeline`.

### Pico input and direct-WebGL profile

The Pico detector now processes a 320×240 frame while the preview remains 640×480. Pico detections are scaled back to camera coordinates for tracking/rendering, including uploaded-image processing. With the negative filter off, WebGL uploads the video element directly; the CPU reads only the 320×240 detector canvas. Full-size capture remains for the negative filter, the 2D renderer, and WebGL fallback. The first direct-video check exposed a vertical inversion; using the renderer's existing texture orientation fixed it. The preview was checked upright and Pico continued to detect one face.

One foreground 30-second profile used the 640×480 camera output, 320×240 Pico input, WebGL direct-video path, and no audio or landmarks. No camera frames were saved. The camera was stopped after capture.

| Stage | p50 | p95 | Max |
|---|---:|---:|---:|
| Frame interval | 16.70 ms | 16.80 ms | 1016.30 ms |
| Pico capture/readback (320×240) | 4.90 ms | 12.30 ms | 112.20 ms |
| RGBA to grayscale | 0.90 ms | 1.20 ms | 5.00 ms |
| Pico detection | 1.60 ms | 2.50 ms | 6.60 ms |
| WebGL texture upload (CPU) | 0.20 ms | 0.30 ms | 2.80 ms |
| WebGL draw submission (CPU) | 0.00 ms | 0.10 ms | 2.10 ms |
| Total frame processing | 7.90 ms | 16.00 ms | 115.00 ms |

The run recorded 1,546 camera samples (51.5 average FPS); p50 interval implied 59.9 FPS. The 30 FPS and 60 FPS p95 processing budgets passed, but the p95 frame interval was slightly above the ideal 16.7 ms and one approximately one-second scheduling gap drove the maximum and reduced average throughput. The profile did not include landmark inference, so it is not directly comparable to the prior landmark-enabled worker run or a complete-feature workload.

## Step 12: Final compatibility and documentation pass

Current progress: object-image uploads are limited to PNG/JPEG files up to 5 MB and 4096 pixels per side, matching the existing cover-art size limit. Browser checks loaded valid PNG and JPEG files. Focused tests cover rejected MIME types, corrupt and oversized files, excessive dimensions, transparent pixels, empty detection, stable first-face selection and loss hold, camera permission denial/removal, WebGL initialization fallback, and lost-context fallback. Diagnostics, test-image processing, audio capture, and raw audio feature values are now shown only to the demo account; login fields are blank by default. Architecture, API, and audio notes document the current pipeline, memory ownership, coordinates, performance profile and limits, feature definitions, and license notes. The bundled Face Landmarker file matches Google's float16 v1 artifact by size and SHA-256; its three Google-hosted model cards state Apache License 2.0. A 30-second head-rotation profile on the current Windows/VS Code browser recorded 1,799 camera and 442 landmark samples on GPU, averaged 60.0 FPS, and passed both displayed processing budgets; no audio or frames were saved. The project's own license, formal browser support, broader target-device checks, and confirming face presence throughout the run remain.

Test:

- PNG, JPG, invalid, oversized, and transparent assets;
- no face, one face, multiple faces, and face loss;
- camera denial and device removal;
- silence, speech, steady beat, and irregular rhythm;
- WebGL unavailable and context loss;
- refresh, navigation, and repeated start/stop;
- low-end CPU/GPU behavior.

Document:

- 2.5D limitations;
- Pico, landmark, FFT, and model licenses;
- C/Wasm memory ownership;
- shader coordinate and mirror conventions;
- audio feature definitions;
- performance results;
- browser support and known limitations.

Commit milestone: `document AR upgrade validation`.

## Step 13: Publish for professor verification

**Goal:** Deploy a login-restricted evaluation copy, not a public user product.

Implementation:

- choose frontend, API, database, and media hosting that fit the school's constraints;
- configure `NODE_ENV=production`, `JWT_SECRET`, `MONGODB_URI`, and `DEMO_PASSWORD` using the host's private environment/secret settings;
- keep public registration disabled in the production API and omit the registration route from the production frontend build;
- share the demo email and deployment-specific password with the professor through a private channel, not repository files or public pages;
- keep the demo account and its diagnostic tools available to the professor; do not expose test controls to other accounts;
- use HTTPS, which is required for browser camera access outside localhost;
- confirm that the hosted app resolves its API, Wasm, Pico cascade, and MediaPipe model assets at production paths;
- decide whether evaluation uploads need persistence; avoid building general-purpose user storage, quotas, retention, and backup systems unless the evaluation requires them;
- retain third-party license notices for Pico, MediaPipe/model assets, and other bundled dependencies. A project-wide license is not required for this professor-only evaluation.

Validation:

- anonymous visitors see the login page; production registration UI is absent and `POST /api/auth/register` returns `403`;
- startup fails clearly if production `JWT_SECRET` or `DEMO_PASSWORD` is missing;
- the professor can sign in with privately shared credentials and sees the demo-only tools;
- non-demo accounts cannot see demo tools, and protected tracks remain unavailable without authentication;
- HTTPS camera access, the Wasm detector, model assets, and the main audio workflow work on the evaluation host;
- if uploaded tracks are expected to survive restarts, verify that the selected storage actually persists them.

Commit milestone: `publish professor-only evaluation`.

## Recommended execution rule

Do not implement the next step until the current step's validation passes and its milestone is committed. If a step becomes too expensive, use the fallback stated in the main upgrade plan rather than adding unrelated complexity.

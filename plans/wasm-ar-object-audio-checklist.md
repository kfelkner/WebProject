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

Commit milestone: `optimize AR Wasm pipeline`.

## Step 12: Final compatibility and documentation pass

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

## Step 13: Publish with persistent user uploads

**Goal:** Deploy the site so users can securely upload and play their own tracks.

Implementation:

- choose frontend, API, database, and media-storage hosting that fits the project's budget and school constraints;
- replace reliance on local or ephemeral API disk for production audio and cover files with persistent storage;
- keep uploaded media private and enforce authenticated ownership for listing, playback, covers, and deletion;
- set and document per-file size, duration, and per-user storage limits;
- define cleanup for failed uploads, deletion, retention, and backups;
- configure production secrets, HTTPS, CORS, health checks, and error monitoring;
- verify that the published Angular app loads the camera, Wasm, model, and API assets from production paths;
- document users' responsibility for having rights to the music they upload.

Validation:

- a production-like deployment supports registration, sign-in, and upload of audio with cover art;
- uploads remain available after an API restart or redeployment;
- a second account cannot list, play, retrieve covers for, or delete another user's tracks;
- deleting a track removes its metadata and stored media;
- configured limits and upload failures produce clear user-facing feedback;
- HTTPS, backups, health checks, and secret configuration are verified before public release.

Commit milestone: `deploy persistent private user uploads`.

## Recommended execution rule

Do not implement the next step until the current step's validation passes and its milestone is committed. If a step becomes too expensive, use the fallback stated in the main upgrade plan rather than adding unrelated complexity.

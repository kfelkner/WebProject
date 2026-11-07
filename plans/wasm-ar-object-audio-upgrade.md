# Wasm AR Object and Audio-Reactive Filter Plan

## 1. Goal

Extend the current Pico/WebAssembly camera filter into an audio-reactive AR scene:

1. The user submits an image of an object.
2. The browser prepares that image as a renderable 2.5D/3D asset.
3. The asset is rendered with shaders around the detected face.
4. The user selects an audio track already available in the application.
5. WebAssembly analyzes the decoded audio signal for tone, energy, and rhythm.
6. The shader object moves, scales, rotates, or pulses in time with the music.

The target remains a single-user browser MVP with a 30 FPS camera experience and a responsive audio-reactive visual effect.

## 2. Important scope decision: 2D-to-3D

A single ordinary image does not contain enough information to reconstruct a reliable full 3D object. The first implementation should therefore use a **2.5D asset pipeline**:

- transparent cutout or segmented object image;
- generated depth map or artist-provided depth map;
- subdivided plane or shallow extruded mesh;
- camera-facing billboard behavior;
- shader-based parallax, lighting, tint, and deformation.

This delivers a convincing 3D-style object while keeping the project feasible in a browser. Full multi-view reconstruction, photogrammetry, or neural 3D generation should be treated as later research, not an MVP dependency.

## 3. Target architecture

```text
Angular UI
  ├─ object image upload and validation
  ├─ track selection and playback controls
  ├─ camera permission and preview
  └─ render-loop orchestration
        │
        ├─ WebGL/WebGL2 renderer and shaders
        │     ├─ camera texture
        │     ├─ face anchor transform
        │     ├─ object texture/depth texture
        │     └─ audio uniforms
        │
        ├─ Wasm vision module
        │     ├─ Pico detector for initial face box
        │     └─ landmark/head-pose module in a later phase
        │
        ├─ Wasm asset module
        │     ├─ image preprocessing
        │     ├─ alpha/background handling
        │     └─ depth-map/mesh preparation
        │
        └─ Wasm audio module
              ├─ PCM input
              ├─ FFT
              ├─ band-energy extraction
              ├─ onset/rhythm detection
              └─ smoothed control values
```

Angular owns UI, permissions, scheduling, and WebGL resource lifetime. C++/Wasm owns deterministic CPU-heavy processing. WebGL owns final object compositing and shader animation.

## 4. Data contracts

### Object asset

The first asset contract should contain:

- RGBA color texture;
- width and height;
- optional alpha mask;
- optional grayscale depth texture;
- normalized anchor point;
- object scale and rotation defaults.

The asset should be transferred to the GPU once and reused for every camera frame. Do not copy the full object texture through Wasm on every frame.

### Face anchor

The current Pico result provides center and size. Extend the face contract in stages:

1. face center, size, and confidence;
2. stable temporal smoothing;
3. eye/nose/mouth landmarks;
4. roll, yaw, and pitch estimate;
5. tracking confidence and lost-frame count.

The object transform should use normalized coordinates so it remains independent of camera resolution:

```text
anchorX, anchorY, scale, rotation, depth, confidence
```

### Audio features

The audio Wasm API should expose a compact feature frame:

```text
samplePosition
bassEnergy
midEnergy
trebleEnergy
overallRms
onsetStrength
bpmEstimate
beatPhase
```

Values must be normalized and smoothed before becoming shader uniforms.

## 5. Phased implementation

### Phase A: Freeze the current MVP

Tasks:

- commit the current camera, Pico, Wasm, and optional filter milestone;
- record the current browser build and frame timing;
- keep the current negative filter as a regression test only;
- define the target browser and minimum WebGL version.

Acceptance criteria:

- existing face detection still works;
- camera cleanup remains reliable;
- a baseline performance table exists.

### Phase B: Add the WebGL rendering layer

Tasks:

- create a dedicated renderer service/component;
- render the camera frame as a texture;
- render a transparent object texture over the camera;
- define vertex and fragment shader inputs;
- keep the current 2D canvas path as a fallback;
- verify resize, mirroring, alpha blending, and device-pixel-ratio behavior.

Acceptance criteria:

- the camera remains visible through WebGL;
- a static test texture can be placed at a fixed screen position;
- rendering does not block the camera detector loop;
- WebGL failure falls back to the existing canvas output with a visible status.

### Phase C: Implement the 2.5D object asset pipeline

Tasks:

- accept PNG first; accept JPG with an explicit background-removal limitation;
- validate file size, dimensions, and MIME type;
- decode and resize once;
- create or import an alpha mask;
- generate a shallow depth map using a documented MVP heuristic;
- generate a subdivided plane or shallow extruded mesh;
- upload color, alpha, and depth textures once to WebGL;
- expose object scale, depth strength, and anchor offset controls.

Recommended MVP:

- transparent PNG object;
- fallback center-crop for JPG;
- depth map initialized from alpha or luminance;
- parallax/displacement in the vertex shader;
- no claim of physically accurate 3D reconstruction.

Acceptance criteria:

- a user-selected object appears as a shader-rendered 2.5D object;
- the upload is not repeated in the frame loop;
- transparent edges do not create visible black boxes;
- unsupported files produce a clear error.

### Phase D: Improve face anchoring

Tasks:

- keep Pico for coarse detection and fallback;
- benchmark a browser-compatible landmark solution;
- prefer a small landmark model or native landmark library over immediately adopting full OpenCV;
- define landmark model loading and Wasm memory ownership;
- estimate face roll and scale;
- smooth anchor values with an exponential or One Euro-style filter;
- define no-face behavior: hide after a short timeout, then reset after a longer timeout;
- handle mirrored preview coordinates.

Acceptance criteria:

- the object follows face translation and scale;
- roll is stable enough for visible use;
- short detector misses do not make the object jump;
- multiple-face policy is explicit: first face for MVP, selectable face later.

### Phase E: Add Wasm audio analysis

Tasks:

- select tracks from the existing application catalog;
- decode audio through the browser audio element/Web Audio API;
- feed PCM blocks or an analyser tap into a dedicated Wasm audio buffer;
- implement windowing and FFT in C++;
- calculate RMS, bass, mid, treble, and onset strength;
- add smoothing, attack, release, and clamping;
- expose a small C API for feature retrieval;
- keep playback on the browser audio graph; Wasm analyzes data but does not replace playback.

Recommended analysis settings:

- 44.1 kHz or the actual decoded sample rate;
- 1024 or 2048 sample FFT window;
- 50% overlap;
- bass approximately 20–250 Hz;
- mid approximately 250–2000 Hz;
- treble approximately 2000–12000 Hz;
- onset from positive spectral-flux changes;
- beat phase initially derived from onset intervals rather than claiming studio-grade BPM accuracy.

Acceptance criteria:

- a selected track plays;
- Wasm returns changing feature values;
- silence produces low energy;
- a rhythmic test track produces repeatable onset peaks;
- analysis remains below the agreed CPU budget.

### Phase F: Connect audio features to shaders

Tasks:

- define stable uniforms such as `uBass`, `uMid`, `uTreble`, `uBeat`, and `uTime`;
- map bass to scale or depth;
- map mid energy to lateral/orbital movement;
- map treble to color or edge intensity;
- map onset/beat to a short pulse envelope;
- clamp and smooth all mappings;
- add user controls for sensitivity and effect intensity;
- ensure animation continues gracefully when audio is paused or unavailable.

Acceptance criteria:

- the object visibly reacts to the selected track;
- the camera anchor remains stable while the music changes;
- rapid audio spikes do not create unusable jumps;
- disabling audio reverts to time-based animation.

### Phase G: Integrate the complete AR scene

Tasks:

- combine camera texture, face anchor, object mesh, and audio uniforms in one render loop;
- define ownership and cleanup for camera, audio, Wasm, WebGL textures, buffers, and shader programs;
- synchronize timestamps from one `requestAnimationFrame` loop;
- maintain one detector frame in flight;
- decouple audio analysis cadence from camera rendering if needed;
- show loading/progress states for Wasm, cascade, landmark model, object, and track.

Acceptance criteria:

- the object follows the face while reacting to music;
- stopping the camera releases tracks;
- navigating away stops audio and releases WebGL/Wasm resources;
- no repeated texture or model allocation occurs in the frame loop.

### Phase H: Measure and optimize

Measure separately:

- camera-to-canvas upload;
- grayscale conversion;
- Pico detection;
- landmark inference;
- audio PCM transfer;
- FFT;
- WebGL draw time;
- total frame time;
- memory and startup time.

Optimization order:

1. reduce detector resolution or cadence;
2. reuse all Wasm buffers;
3. avoid full-frame CPU readback where possible;
4. keep audio blocks small and bounded;
5. use Wasm SIMD for FFT or preprocessing only after measuring;
6. move final compositing and object animation to WebGL;
7. consider Web Workers only if the main thread remains over budget.

Target budgets:

- 30 FPS camera frame: 33.3 ms;
- preferred 60 FPS render frame: 16.7 ms;
- audio feature update: small enough not to cause visible render stalls;
- no unbounded queue growth.

### Phase I: Validate and document

Test:

- transparent PNG, opaque JPG, oversized image, invalid file;
- no face, one face, multiple faces, face leaving/re-entering frame;
- camera denial and device removal;
- short and long audio tracks;
- silence, speech, steady beat, and irregular rhythm;
- WebGL unavailable or context lost;
- browser refresh and route navigation cleanup;
- low-end CPU/GPU behavior.

Document:

- the 2.5D limitation;
- library licenses and model licenses;
- Wasm memory ownership;
- shader coordinate conventions;
- audio feature definitions;
- performance results and known limitations.

## 6. Proposed module boundaries

### C++/Wasm modules

- `pico_core`: coarse face detection;
- `landmark_core`: optional landmark/head-pose processing;
- `asset_core`: image validation and optional preprocessing;
- `audio_core`: PCM buffering and FFT feature extraction;
- `wasm_api`: stable C exports for each module or one versioned facade.

Keep the APIs independent so audio work can be tested without a camera and asset work can be tested without audio.

### Angular services

- `WasmVisionService`: detector and landmarks;
- `WasmAudioService`: PCM transfer and feature reads;
- `ObjectAssetService`: file validation, decode, and GPU upload preparation;
- `WebglRendererService`: shaders, textures, meshes, uniforms, and resize;
- `CameraService`: permission, stream, and frame source;
- `ArSceneCoordinator`: timestamps, state, and lifecycle.

## 7. Main risks and fallback decisions

| Risk | Mitigation | Fallback |
|---|---|---|
| Single image lacks true 3D information | Use alpha/depth-assisted 2.5D | Flat billboard with shader effects |
| Pico box is unstable for AR placement | Add landmarks and temporal smoothing | Centered face-box attachment |
| Full-resolution CPU path misses frame budget | Downsample and throttle detection | Detect every 2–3 frames |
| Audio transfer stalls the main thread | Fixed PCM blocks and bounded queues | Browser analyser values with Wasm FFT disabled |
| WebGL shader/device incompatibility | WebGL2 first, WebGL1-compatible fallback where practical | Existing 2D canvas filter |
| Beat estimation is noisy | Use onset strength and smoothed pulse | Manual time-based animation |
| Memory growth invalidates typed-array views | Refresh views after Wasm calls that may grow memory | Pre-size memory after measuring |

## 8. Suggested commit milestones

1. Add and validate WebGL camera renderer.
2. Add static uploaded 2.5D object.
3. Add object-to-face box anchoring.
4. Add landmark/head-pose stabilization.
5. Add standalone Wasm FFT benchmark and API.
6. Add track selection and audio feature display.
7. Add shader audio uniforms and beat pulse.
8. Integrate complete scene and cleanup.
9. Run performance and compatibility validation.

Do not begin with full 3D reconstruction, neural face landmarks, Wasm threads, and audio-reactive shaders simultaneously. Each subsystem should first have a deterministic native or browser smoke test before it is connected to the final render loop.

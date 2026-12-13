# Hard-Techno Rave Cam

A browser-based, audio-reactive camera visualizer inspired by hard techno,
industrial techno, and underground rave aesthetics. It combines dark club
visuals, cyan and magenta lasers, face-tracked effects, and music-driven
movement. The visual tuning favors hard techno's driving low end and sharp
transients, but the app can be used with other music too.

## Live demo

- **App:** [gpc-professor-evaluation.onrender.com](https://gpc-professor-evaluation.onrender.com/)
- **Demo email:** `test1@example.com`
- **Demo password:** `aaaaaaaa`

The demo login is shared. Anyone with these credentials can use demo-only
diagnostics and access the demo account's shared track library, including
deleting tracks. Do not upload private or important audio. Render's free
filesystem is temporary, so uploaded audio and cover images may disappear
after a restart, redeploy, or idle sleep.

## How it works

1. **Play music.** Upload a track to the library and select it in Rave Cam.
   The browser plays the audio and analyzes short PCM blocks with the
   project's C++ audio core compiled to WebAssembly.
2. **Turn sound into motion.** The analyzer calculates loudness (RMS), bass,
   mid and treble energy, plus onset strength from sudden loudness rises.
   Bass and onsets drive the main kick-like pulse; mids add horizontal sway;
   treble adds secondary accents, float, and lighting. These are stylized
   audio-reactive cues, not BPM detection or beat-grid synchronization.
3. **Track the camera.** After permission is granted, Pico face detection runs
   in WebAssembly on a reduced camera frame. Optional MediaPipe face landmarks
   run in a Web Worker and can follow head tilt.
4. **Render the scene.** WebGL2 displays the camera and composites the visual
   effects, including the negative filter, 2.5D objects, and laser overlays.
   A 2D canvas renderer is used if WebGL is unavailable or fails.

Camera frames are processed in the browser and are not uploaded to the API.
Track uploads are sent to the backend and belong to the shared demo account
when using the public demo login.

## Try it

1. Sign in with the demo account above.
2. Open **Backing tracks** and upload an audio track (MP3, WAV, OGG, or M4A).
3. Open **Rave Cam**, allow camera access, and select your track.
4. Start the camera, play the track, and enable **Sound-driven movement**.
5. Try Club mode, lasers, face tracking, head rotation, and the negative filter.

Camera access requires HTTPS when viewing the hosted app. The account's
diagnostics, test-image processing, audio capture, and performance tools are
intended for evaluation; they are not required for the main camera experience.

## Technology

- Angular 22 frontend and Node.js/Express API;
- MongoDB Atlas for users and track metadata;
- C++ audio analysis and Pico face detection compiled to WebAssembly;
- Web Audio API, WebGL2, and optional MediaPipe Face Landmarker;
- Render Blueprint deployment configuration in [`render.yaml`](render.yaml).

## Local development

Use Node.js 24.24.0 (the version in [`.node-version`](.node-version)), Git,
a modern browser, and a MongoDB Atlas database.

In PowerShell, create the backend environment file:

```powershell
Copy-Item backend\.env.example backend\.env
```

Replace the `MONGODB_URI`, `JWT_SECRET`, and `DEMO_PASSWORD` placeholders in
`backend\.env`. Use a separate development database rather than the live demo
database: backend startup updates the seeded demo account's password. Never
publish this file or put database credentials in the frontend.

Start the backend:

```powershell
Set-Location backend
npm install
npm start
```

In a second terminal, start Angular:

```powershell
Set-Location frontend-starter
npm install
npm start
```

Open `http://localhost:4200`. For local development, sign in as
`demo@example.com` with the `DEMO_PASSWORD` set in `backend\.env`. If it is
unset or blank, the development fallback is `Demo1234!`. Production uses a
separately configured password.

## Deployment notes

The Render Blueprint builds Angular and serves it with the API on one origin.
It uses Render's free plan, so its filesystem is temporary and the service
spins down after 15 minutes without traffic; the first request after sleeping
may be delayed. MongoDB Atlas stores track metadata, not the uploaded media.
Use external or persistent storage if uploads must survive restarts.

The prebuilt Wasm files in `frontend-starter/public/wasm/` must be included in
Git. Render copies the public assets into the Angular build but does not
install Emscripten to regenerate them. After changing Wasm source code, rebuild
with [`build-wasm.ps1`](wasm-benchmark-mock/build-wasm.ps1) and commit the
generated files.

For Atlas connectivity, allow the Render service's Frankfurt outbound IP
ranges in Atlas **Network Access**. Find the ranges in Render under
**Connect > Outbound**; avoid allowing all IP addresses.

## Project documentation

- [`API_CONTRACT.md`](API_CONTRACT.md): API routes and request/response formats.
- [`wasm-benchmark-mock/ARCHITECTURE.md`](wasm-benchmark-mock/ARCHITECTURE.md):
  camera, face-detection, and Wasm architecture.
- [`wasm-benchmark-mock/AUDIO.md`](wasm-benchmark-mock/AUDIO.md): audio features
  and how they drive the visualizer.
- [`plans/`](plans/): project architecture, risks, benchmarks, and phased plans.

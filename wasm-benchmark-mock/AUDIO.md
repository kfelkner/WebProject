# Wasm Audio Analysis Core

The audio core accepts one fixed-size PCM block at a time and returns normalized,
smoothed features for later shader control:

- RMS level;
- bass energy from 60-250 Hz;
- mid energy from 250-2000 Hz;
- treble energy from 2000-8000 Hz;
- onset strength from positive RMS rises.

The native implementation uses a Hann window and radix-2 FFT. The input buffer
is reused for every block, and the C API reports explicit errors for invalid
state or block sizes.

The browser creates 1024-sample blocks using the active `AudioContext` sample
rate and runs analysis on its own 30 Hz timer. RMS is scaled as
`min(1, rawRms * 2)`. FFT magnitudes are normalized by FFT size, accumulated
into the documented bands, scaled, and clamped to `0-1`. Onset is the positive
per-block RMS rise scaled by 16 and clamped. RMS and bands use 0.45 attack /
0.12 release smoothing; onset uses 0.65 attack / 0.45 release.

The radix-2 FFT is implemented in this project and does not use a third-party
FFT library. The repository has no root-level project license; the project's
own redistribution terms still need to be established.

Band values use an 8x stronger display gain than the initial calibration while
remaining clamped to `0-1`. Typical music may produce values around `0.02-0.2`,
with a dominant band sometimes reaching `0.1-0.4`. Exact values depend on
recording level, frequency content, and playback volume.

## Browser object animation

On `TestAsem`, audio-reactive animation is enabled by its checkbox and only
uses features while the selected track is playing. Pausing, ending, or
disabling audio reactivity removes the audio-driven offsets; face tracking can
continue independently. PCM analysis runs on its own 30 Hz timer rather than
being coupled to camera detection frames.

The current mappings are intentionally bounded in the Angular scene logic:

| Audio feature | Object response |
| --- | --- |
| Bass and onset | Thresholded onset plus bass drives the main curved pulse for scale, opacity, and an upward punch |
| Treble | High treble adds a secondary pulse capped at 45% of the full pulse range; it is max-combined so it cannot weaken a beat pulse |
| Mid | Horizontal sway: sinusoidal movement capped at `0.06` normalized screen width |
| Treble | Vertical float capped at `0.05` normalized screen height; also increases depth lighting |
| Playback | During quiet playback the object shrinks and dims but stays visible; when paused it returns to its base appearance |
| Combined bands and onset | Shader brightness increase capped at 30% |

Depth lighting is the manually selected depth strength plus `treble * 1.5`
and `onset * 0.5`, clamped to `0-1`. The face tracker supplies the base
position and scale when enabled; the audio offsets are layered on top. These
gains are tuning values rather than physical units, so they can be adjusted
for stronger or calmer movement without changing the FFT feature definitions.
Near-silent frames suppress band and onset responses without hiding the object.
The bass pulse gain is calibrated to avoid saturating on loud captures, leaving
onset peaks room to create distinct accents.

## Native validation

```powershell
cmake -S .\wasm-benchmark-mock -B .\wasm-benchmark-mock\build-core -G "Visual Studio 17 2022" -A x64
cmake --build .\wasm-benchmark-mock\build-core --config Release --target audio_core_smoke_test audio_wasm_api_smoke_test
ctest --test-dir .\wasm-benchmark-mock\build-core -C Release --output-on-failure
```

The tests cover invalid lifecycle calls, silence, buffer bounds, a deterministic
low-frequency sine signal, and decay of onset strength during a steady tone.
Browser track playback and numeric feature CSV capture are integrated in the
`TestAsem` page.

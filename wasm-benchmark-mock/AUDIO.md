# Wasm Audio Analysis Core

The audio core accepts one fixed-size PCM block at a time and returns normalized,
smoothed features for later shader control:

- RMS level;
- bass energy from 60-250 Hz;
- mid energy from 250-2000 Hz;
- treble energy from 2000-8000 Hz;
- spectral-flux onset strength.

The native implementation uses a Hann window and radix-2 FFT. The input buffer
is reused for every block, and the C API reports explicit errors for invalid
state or block sizes.

Band values use an 8x stronger display gain than the initial calibration while
remaining clamped to `0-1`. Typical music may produce values around `0.02-0.2`,
with a dominant band sometimes reaching `0.1-0.4`. Exact values depend on
recording level, frequency content, and playback volume.

## Native validation

```powershell
cmake -S .\wasm-benchmark-mock -B .\wasm-benchmark-mock\build-core -G "Visual Studio 17 2022" -A x64
cmake --build .\wasm-benchmark-mock\build-core --config Release --target audio_core_smoke_test audio_wasm_api_smoke_test
ctest --test-dir .\wasm-benchmark-mock\build-core -C Release --output-on-failure
```

The tests cover invalid lifecycle calls, silence, buffer bounds, and a
deterministic low-frequency sine signal. Track playback and browser audio
capture are intentionally part of the next milestone.

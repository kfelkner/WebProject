param(
  [string]$BuildDirectory = "build-wasm"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command emcmake -ErrorAction SilentlyContinue)) {
  throw "Emscripten is not active. Run emsdk_env.ps1 first, then rerun this script."
}

emcmake cmake -S $PSScriptRoot -B (Join-Path $PSScriptRoot $BuildDirectory) -G Ninja `
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS="-msimd128"
cmake --build (Join-Path $PSScriptRoot $BuildDirectory) --target pico_wasm

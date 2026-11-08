#include "audio_wasm_api.h"

#include "audio_core.h"

#include <exception>
#include <memory>
#include <string>

namespace {
std::unique_ptr<audio_analysis::AudioAnalyzer> analyzer;
std::string lastError;

void setError(const char* message) {
  lastError = message == nullptr ? "Unknown audio error" : message;
}
}

extern "C" int audio_init(int sampleRate, int fftSize) {
  try {
    analyzer = std::make_unique<audio_analysis::AudioAnalyzer>(sampleRate, fftSize);
    lastError.clear();
    return 0;
  } catch (const std::exception& error) {
    setError(error.what());
    return -1;
  }
}

extern "C" void audio_shutdown() {
  analyzer.reset();
  lastError.clear();
}

extern "C" float* audio_input_buffer() {
  return analyzer ? analyzer->inputBuffer() : nullptr;
}

extern "C" int audio_input_buffer_size() {
  return analyzer ? static_cast<int>(analyzer->inputSize()) : 0;
}

extern "C" int audio_process(int sampleCount, AudioWasmFeatures* output) {
  try {
    if (!analyzer || output == nullptr) {
      setError("Audio analyzer is not initialized");
      return -1;
    }
    const audio_analysis::AudioFeatures features = analyzer->process(
        static_cast<std::size_t>(sampleCount));
    output->rms = features.rms;
    output->bass = features.bass;
    output->mid = features.mid;
    output->treble = features.treble;
    output->onset = features.onset;
    lastError.clear();
    return 0;
  } catch (const std::exception& error) {
    setError(error.what());
    return -1;
  }
}

extern "C" void audio_reset() {
  if (analyzer) {
    analyzer->reset();
  }
}

extern "C" const char* audio_last_error() {
  return lastError.c_str();
}

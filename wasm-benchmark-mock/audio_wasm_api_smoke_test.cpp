#include "audio_wasm_api.h"

#include <algorithm>
#include <stdexcept>

namespace {
void require(bool condition, const char* message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}
}

int main() {
  AudioWasmFeatures output{};
  require(audio_process(1024, &output) == -1, "process before init should fail");
  require(audio_init(48000, 1024) == 0, "audio init failed");
  require(audio_input_buffer() != nullptr, "audio buffer missing");
  require(audio_input_buffer_size() == 1024, "audio buffer size mismatch");
  std::fill_n(audio_input_buffer(), 1024, 0.0f);
  require(audio_process(1024, &output) == 0, "audio processing failed");
  require(output.rms == 0.0f, "silence RMS was not zero");
  require(audio_process(1025, &output) == -1, "invalid size was accepted");
  audio_shutdown();
  require(audio_input_buffer() == nullptr, "audio buffer was not released");
  return 0;
}

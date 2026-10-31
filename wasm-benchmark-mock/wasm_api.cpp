#include "wasm_api.h"

#include "pico_core.h"

#include <algorithm>
#include <cstddef>
#include <exception>
#include <memory>
#include <string>
#include <vector>

namespace {

std::unique_ptr<pico_filter::PicoProcessor> processor;
std::vector<std::uint8_t> frameBuffer;
int frameWidth = 0;
int frameHeight = 0;
int faceCount = 0;
std::string lastError;

void setError(const char* message) {
  lastError = message == nullptr ? "Unknown Wasm error" : message;
}

void clearError() {
  lastError.clear();
}

}  // namespace

extern "C" int wasm_init(const std::uint8_t* cascade, int cascadeSize, int width, int height) {
  try {
    if (cascade == nullptr || cascadeSize <= 0 || width <= 0 || height <= 0) {
      setError("Invalid cascade or frame dimensions");
      return -1;
    }

    auto nextProcessor = std::make_unique<pico_filter::PicoProcessor>(
        cascade, static_cast<std::size_t>(cascadeSize));
    std::vector<std::uint8_t> nextFrame(
        static_cast<std::size_t>(width) * static_cast<std::size_t>(height));

    processor = std::move(nextProcessor);
    frameBuffer = std::move(nextFrame);
    frameWidth = width;
    frameHeight = height;
    faceCount = 0;
    clearError();
    return 0;
  } catch (const std::exception& error) {
    setError(error.what());
    return -1;
  }
}

extern "C" void wasm_shutdown() {
  processor.reset();
  frameBuffer.clear();
  frameWidth = 0;
  frameHeight = 0;
  faceCount = 0;
  clearError();
}

extern "C" std::uint8_t* wasm_frame_buffer() {
  return frameBuffer.empty() ? nullptr : frameBuffer.data();
}

extern "C" int wasm_frame_buffer_size() {
  return static_cast<int>(frameBuffer.size());
}

extern "C" int wasm_process_frame() {
  try {
    if (!processor || frameBuffer.empty() || frameWidth <= 0 || frameHeight <= 0) {
      setError("Wasm module is not initialized");
      return -1;
    }

    const pico_filter::ProcessResult result =
        processor->process({frameBuffer.data(), frameWidth, frameHeight, frameWidth});
    faceCount = result.faceCount;
    clearError();
    return faceCount;
  } catch (const std::exception& error) {
    setError(error.what());
    return -1;
  }
}

extern "C" int wasm_face_count() {
  return faceCount;
}

extern "C" int wasm_get_face(int index, WasmFace* output) {
  try {
    if (output == nullptr || !processor || index < 0 || index >= faceCount) {
      setError("Invalid face request");
      return -1;
    }
    const pico_filter::Face& face = processor->face(index);
    output->centerY = face.centerY;
    output->centerX = face.centerX;
    output->size = face.size;
    output->confidence = face.confidence;
    clearError();
    return 0;
  } catch (const std::exception& error) {
    setError(error.what());
    return -1;
  }
}

extern "C" const char* wasm_last_error() {
  return lastError.c_str();
}

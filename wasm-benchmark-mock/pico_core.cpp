#include "pico_core.h"

extern "C" {
#include "picornt.h"
}

#include <algorithm>
#include <stdexcept>

namespace pico_filter {

PicoProcessor::PicoProcessor(const std::uint8_t* cascade, std::size_t cascadeSize) {
  if (cascade == nullptr || cascadeSize == 0) {
    throw std::invalid_argument("Pico cascade must not be empty");
  }
  cascade_.assign(cascade, cascade + cascadeSize);
}

ProcessResult PicoProcessor::process(FrameView frame) {
  if (frame.pixels == nullptr || frame.width <= 0 || frame.height <= 0 ||
      frame.stride < frame.width) {
    throw std::invalid_argument("Invalid grayscale frame");
  }

  const int rawFaceCount = find_objects(
      detections_, kMaxFaces, cascade_.data(), 0.0f, frame.pixels, frame.height,
      frame.width, frame.stride, 1.1f, 0.1f, 64.0f,
      static_cast<float>(std::min(frame.width, frame.height)));
  const int faceCount =
      rawFaceCount > 0 ? cluster_detections(detections_, rawFaceCount) : 0;
  const int boundedFaceCount = std::min(faceCount, kMaxFaces);
  std::uint64_t checksum = 0;

  for (int index = 0; index < boundedFaceCount; ++index) {
    faces_[index] = {
        detections_[index * 4],
        detections_[index * 4 + 1],
        detections_[index * 4 + 2],
        detections_[index * 4 + 3],
    };

    const int left = std::max(0, static_cast<int>(faces_[index].centerX - faces_[index].size / 2));
    const int top = std::max(0, static_cast<int>(faces_[index].centerY - faces_[index].size / 2));
    const int right = std::min(
        frame.width, static_cast<int>(faces_[index].centerX + faces_[index].size / 2));
    const int bottom = std::min(
        frame.height, static_cast<int>(faces_[index].centerY + faces_[index].size / 2));

    for (int y = top; y < bottom; ++y) {
      for (int x = left; x < right; ++x) {
        std::uint8_t& pixel = frame.pixels[y * frame.stride + x];
        pixel = static_cast<std::uint8_t>(255 - pixel);
        checksum += pixel;
      }
    }
  }

  return {boundedFaceCount, checksum};
}

const Face& PicoProcessor::face(int index) const {
  if (index < 0 || index >= kMaxFaces) {
    throw std::out_of_range("Pico face index out of range");
  }
  return faces_[index];
}

}  // namespace pico_filter

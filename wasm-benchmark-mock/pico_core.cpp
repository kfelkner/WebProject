#include "pico_core.h"

extern "C" {
#include "picornt.h"
}

#include <algorithm>
#include <stdexcept>

namespace pico_filter {

namespace {
constexpr float kMinimumDetectionQuality = 10.0f;
}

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
  int boundedFaceCount = 0;
  for (int index = 0; index < faceCount && boundedFaceCount < kMaxFaces; ++index) {
    if (detections_[index * 4 + 3] < kMinimumDetectionQuality) {
      continue;
    }
    detections_[boundedFaceCount * 4] = detections_[index * 4];
    detections_[boundedFaceCount * 4 + 1] = detections_[index * 4 + 1];
    detections_[boundedFaceCount * 4 + 2] = detections_[index * 4 + 2];
    detections_[boundedFaceCount * 4 + 3] = detections_[index * 4 + 3];
    ++boundedFaceCount;
  }

  for (int index = 0; index < boundedFaceCount; ++index) {
    faces_[index] = {
        detections_[index * 4],
        detections_[index * 4 + 1],
        detections_[index * 4 + 2],
        detections_[index * 4 + 3],
    };
  }

  return {boundedFaceCount, 0};
}

const Face& PicoProcessor::face(int index) const {
  if (index < 0 || index >= kMaxFaces) {
    throw std::out_of_range("Pico face index out of range");
  }
  return faces_[index];
}

}  // namespace pico_filter

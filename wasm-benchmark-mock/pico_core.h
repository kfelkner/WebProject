#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace pico_filter {

struct FrameView {
  std::uint8_t* pixels;
  int width;
  int height;
  int stride;
};

struct Face {
  float centerY;
  float centerX;
  float size;
  float confidence;
};

struct ProcessResult {
  int faceCount;
  std::uint64_t filterChecksum;
};

class PicoProcessor {
 public:
  static constexpr int kMaxFaces = 32;

  PicoProcessor(const std::uint8_t* cascade, std::size_t cascadeSize);

  ProcessResult process(FrameView frame);
  const Face& face(int index) const;

 private:
  std::vector<std::uint8_t> cascade_;
  Face faces_[kMaxFaces]{};
  float detections_[kMaxFaces * 4]{};
};

}  // namespace pico_filter

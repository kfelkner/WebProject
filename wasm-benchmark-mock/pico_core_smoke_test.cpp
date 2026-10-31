#include "pico_core.h"

#include <cassert>
#include <cstdint>
#include <fstream>
#include <iterator>
#include <stdexcept>
#include <vector>

namespace {

std::vector<std::uint8_t> loadCascade(const char* path) {
  std::ifstream input(path, std::ios::binary);
  if (!input) throw std::runtime_error("cascade not found");
  return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}

}  // namespace

int main() {
  const std::vector<std::uint8_t> cascade = loadCascade("facefinder");
  std::vector<std::uint8_t> frame(640 * 480, 35);
  pico_filter::PicoProcessor processor(cascade.data(), cascade.size());

  const pico_filter::ProcessResult result =
      processor.process({frame.data(), 640, 480, 640});
  assert(result.faceCount >= 0);

  bool rejectedInvalidFrame = false;
  try {
    processor.process({nullptr, 640, 480, 640});
  } catch (const std::invalid_argument&) {
    rejectedInvalidFrame = true;
  }
  assert(rejectedInvalidFrame);
  return 0;
}

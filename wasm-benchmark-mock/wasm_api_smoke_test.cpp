#include "wasm_api.h"

#include <algorithm>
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
  assert(wasm_process_frame() == -1);
  assert(wasm_init(nullptr, 0, 640, 480) == -1);

  const std::vector<std::uint8_t> cascade = loadCascade("facefinder");
  assert(wasm_init(cascade.data(), static_cast<int>(cascade.size()), 640, 480) == 0);
  assert(wasm_frame_buffer() != nullptr);
  assert(wasm_frame_buffer_size() == 640 * 480);

  std::fill_n(wasm_frame_buffer(), wasm_frame_buffer_size(), static_cast<std::uint8_t>(35));
  assert(wasm_process_frame() >= 0);
  assert(wasm_face_count() >= 0);
  assert(wasm_get_face(0, nullptr) == -1);

  wasm_shutdown();
  assert(wasm_frame_buffer() == nullptr);
  return 0;
}

#pragma once

#include <cstdint>

extern "C" {

struct WasmFace {
  float centerY;
  float centerX;
  float size;
  float confidence;
};

int wasm_init(const std::uint8_t* cascade, int cascadeSize, int width, int height);
void wasm_shutdown();
std::uint8_t* wasm_frame_buffer();
int wasm_frame_buffer_size();
int wasm_process_frame();
int wasm_face_count();
int wasm_get_face(int index, WasmFace* output);
const char* wasm_last_error();

}

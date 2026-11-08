#pragma once

#include <cstdint>

extern "C" {

struct AudioWasmFeatures {
  float rms;
  float bass;
  float mid;
  float treble;
  float onset;
};

int audio_init(int sampleRate, int fftSize);
void audio_shutdown();
float* audio_input_buffer();
int audio_input_buffer_size();
int audio_process(int sampleCount, AudioWasmFeatures* output);
void audio_reset();
const char* audio_last_error();

}

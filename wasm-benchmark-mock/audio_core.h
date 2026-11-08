#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace audio_analysis {

struct AudioFeatures {
  float rms;
  float bass;
  float mid;
  float treble;
  float onset;
};

class AudioAnalyzer {
 public:
  AudioAnalyzer(int sampleRate, int fftSize);

  float* inputBuffer();
  std::size_t inputSize() const;
  AudioFeatures process(std::size_t sampleCount);
  void reset();

 private:
  int sampleRate_;
  int fftSize_;
  std::vector<float> window_;
  std::vector<float> real_;
  std::vector<float> imaginary_;
  std::vector<float> previousMagnitude_;
  AudioFeatures features_{};
};

}  // namespace audio_analysis

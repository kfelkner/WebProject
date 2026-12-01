#include "audio_core.h"

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <vector>

namespace audio_analysis {
namespace {
constexpr float kPi = 3.14159265358979323846f;
constexpr float kAttack = 0.45f;
constexpr float kRelease = 0.12f;
constexpr float kOnsetAttack = 0.65f;
constexpr float kOnsetRelease = 0.45f;

float smooth(float current, float target) {
  const float factor = target > current ? kAttack : kRelease;
  return current + (target - current) * factor;
}

float smoothOnset(float current, float target) {
  const float factor = target > current ? kOnsetAttack : kOnsetRelease;
  return current + (target - current) * factor;
}
}  // namespace

AudioAnalyzer::AudioAnalyzer(int sampleRate, int fftSize)
    : sampleRate_(sampleRate), fftSize_(fftSize),
      window_(static_cast<std::size_t>(fftSize)),
      real_(static_cast<std::size_t>(fftSize)),
      imaginary_(static_cast<std::size_t>(fftSize)) {
  if (sampleRate <= 0 || fftSize < 2 || (fftSize & (fftSize - 1)) != 0) {
    throw std::invalid_argument("Audio analyzer requires a positive rate and power-of-two FFT size");
  }
  for (int index = 0; index < fftSize_; ++index) {
    window_[static_cast<std::size_t>(index)] =
        0.5f - 0.5f * std::cos(2.0f * kPi * index / (fftSize_ - 1));
  }
}

float* AudioAnalyzer::inputBuffer() {
  return real_.data();
}

std::size_t AudioAnalyzer::inputSize() const {
  return static_cast<std::size_t>(fftSize_);
}

AudioFeatures AudioAnalyzer::process(std::size_t sampleCount) {
  if (sampleCount == 0 || sampleCount > inputSize()) {
    throw std::invalid_argument("Invalid audio sample count");
  }

  float sumSquares = 0.0f;
  for (int index = 0; index < fftSize_; ++index) {
    const float sample = index < static_cast<int>(sampleCount) ? real_[index] : 0.0f;
    sumSquares += sample * sample;
    real_[index] = sample * window_[static_cast<std::size_t>(index)];
    imaginary_[index] = 0.0f;
  }

  for (int index = 1, reversed = 0; index < fftSize_; ++index) {
    int bit = fftSize_ >> 1;
    for (; reversed & bit; bit >>= 1) {
      reversed ^= bit;
    }
    reversed ^= bit;
    if (index < reversed) {
      std::swap(real_[index], real_[reversed]);
      std::swap(imaginary_[index], imaginary_[reversed]);
    }
  }

  for (int length = 2; length <= fftSize_; length *= 2) {
    const float angle = -2.0f * kPi / length;
    for (int start = 0; start < fftSize_; start += length) {
      for (int offset = 0; offset < length / 2; ++offset) {
        const float cosine = std::cos(angle * offset);
        const float sine = std::sin(angle * offset);
        const int even = start + offset;
        const int odd = even + length / 2;
        const float oddReal = real_[odd] * cosine - imaginary_[odd] * sine;
        const float oddImaginary = real_[odd] * sine + imaginary_[odd] * cosine;
        real_[odd] = real_[even] - oddReal;
        imaginary_[odd] = imaginary_[even] - oddImaginary;
        real_[even] += oddReal;
        imaginary_[even] += oddImaginary;
      }
    }
  }

  const int halfSize = fftSize_ / 2;
  float bassEnergy = 0.0f;
  float midEnergy = 0.0f;
  float trebleEnergy = 0.0f;
  for (int bin = 1; bin < halfSize; ++bin) {
    const float frequency = static_cast<float>(bin * sampleRate_) / fftSize_;
    const float magnitude = std::sqrt(
        real_[bin] * real_[bin] + imaginary_[bin] * imaginary_[bin]);
    const float normalized = magnitude / fftSize_;
    if (frequency >= 60.0f && frequency < 250.0f) {
      bassEnergy += normalized;
    } else if (frequency < 2000.0f) {
      midEnergy += normalized;
    } else if (frequency < 8000.0f) {
      trebleEnergy += normalized;
    }
  }

  const float scale = 64.0f / halfSize;
  const float rawRms = std::sqrt(sumSquares / sampleCount);
  const float normalizedRms = std::min(1.0f, rawRms * 2.0f);
  const float rmsRise = std::max(0.0f, rawRms - previousRms_);
  previousRms_ = rawRms;
  features_.rms = smooth(features_.rms, normalizedRms);
  features_.bass = smooth(features_.bass, std::min(1.0f, bassEnergy * scale));
  features_.mid = smooth(features_.mid, std::min(1.0f, midEnergy * scale));
  features_.treble = smooth(features_.treble, std::min(1.0f, trebleEnergy * scale));
  features_.onset = smoothOnset(
      features_.onset,
      std::min(1.0f, rmsRise * 16.0f));
  return features_;
}

void AudioAnalyzer::reset() {
  std::fill(real_.begin(), real_.end(), 0.0f);
  std::fill(imaginary_.begin(), imaginary_.end(), 0.0f);
  previousRms_ = 0.0f;
  features_ = {};
}

}  // namespace audio_analysis

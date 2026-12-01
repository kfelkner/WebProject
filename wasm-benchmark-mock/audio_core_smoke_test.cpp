#include "audio_core.h"

#include <cassert>
#include <cmath>
#include <stdexcept>
#include <algorithm>

int main() {
  audio_analysis::AudioAnalyzer analyzer(48000, 1024);
  assert(analyzer.inputBuffer() != nullptr);
  assert(analyzer.inputSize() == 1024);
  bool rejected = false;
  try {
    analyzer.process(0);
  } catch (const std::invalid_argument&) {
    rejected = true;
  }
  assert(rejected);
  std::fill_n(analyzer.inputBuffer(), analyzer.inputSize(), 0.0f);
  const auto features = analyzer.process(analyzer.inputSize());
  assert(features.rms == 0.0f);
  for (std::size_t index = 0; index < analyzer.inputSize(); ++index) {
    analyzer.inputBuffer()[index] = std::sin(
        2.0 * 3.141592653589793 * 100.0 * index / 48000.0);
  }
  const auto bassFeatures = analyzer.process(analyzer.inputSize());
  if (!(bassFeatures.bass > bassFeatures.treble && bassFeatures.rms > 0.0f)) {
    throw std::runtime_error("bass signal did not activate bass features");
  }
  if (!(bassFeatures.onset > 0.0f && bassFeatures.onset < 1.0f)) {
    throw std::runtime_error("onset did not produce a dynamic attack value");
  }
  for (std::size_t index = 0; index < analyzer.inputSize(); ++index) {
    analyzer.inputBuffer()[index] = std::sin(
        2.0 * 3.141592653589793 * 100.0 * index / 48000.0);
  }
  const auto steadyFeatures = analyzer.process(analyzer.inputSize());
  if (!(steadyFeatures.onset < bassFeatures.onset)) {
    throw std::runtime_error("onset did not decay during a steady tone");
  }
  return 0;
}

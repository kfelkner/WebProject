extern "C" {
#include "picornt.h"
}

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

struct Configuration {
  int width = 1280;
  int height = 720;
  int measuredFrames = 300;
  int warmupFrames = 30;
  std::string cascadePath = "facefinder";
};

struct Timings {
  std::vector<double> detection;
  std::vector<double> filter;
  std::vector<double> total;
};

Configuration parseArguments(int argc, char** argv) {
  Configuration configuration;
  if (argc > 1) configuration.width = std::stoi(argv[1]);
  if (argc > 2) configuration.height = std::stoi(argv[2]);
  if (argc > 3) configuration.measuredFrames = std::stoi(argv[3]);
  if (argc > 4) configuration.warmupFrames = std::stoi(argv[4]);
  if (argc > 5) configuration.cascadePath = argv[5];

  if (configuration.width < 64 || configuration.height < 64 ||
      configuration.measuredFrames <= 0 || configuration.warmupFrames < 0) {
    throw std::invalid_argument(
        "width and height must be at least 64; measured frames must be positive");
  }
  return configuration;
}

std::vector<std::uint8_t> loadCascade(const std::string& path) {
  std::ifstream input(path, std::ios::binary | std::ios::ate);
  if (!input) throw std::runtime_error("Cannot open Pico cascade: " + path);
  const std::streamsize size = input.tellg();
  if (size <= 0) throw std::runtime_error("Pico cascade is empty: " + path);

  std::vector<std::uint8_t> cascade(static_cast<std::size_t>(size));
  input.seekg(0);
  if (!input.read(reinterpret_cast<char*>(cascade.data()), size)) {
    throw std::runtime_error("Cannot read Pico cascade: " + path);
  }
  return cascade;
}

std::vector<std::uint8_t> makeSyntheticFrame(const Configuration& configuration) {
  const std::size_t pixels =
      static_cast<std::size_t>(configuration.width) * configuration.height;
  std::vector<std::uint8_t> frame(pixels);
  for (std::size_t index = 0; index < pixels; ++index) {
    frame[index] = static_cast<std::uint8_t>((index * 17 + index / configuration.width) % 256);
  }
  return frame;
}

int detect(void* cascade, std::vector<float>& detections, const Configuration& configuration,
           const std::vector<std::uint8_t>& frame) {
  const int maximumDetections = static_cast<int>(detections.size() / 4);
  const int count = find_objects(
      detections.data(), maximumDetections, cascade, 0.0f,
      const_cast<std::uint8_t*>(frame.data()), configuration.height, configuration.width,
      configuration.width, 1.1f, 0.1f, 64.0f,
      static_cast<float>(std::min(configuration.width, configuration.height)));
  return count > 0 ? cluster_detections(detections.data(), count) : 0;
}

std::uint64_t filterFirstFace(std::vector<std::uint8_t>& frame,
                              const std::vector<float>& detections, int detectionCount,
                              const Configuration& configuration) {
  if (detectionCount == 0) return 0;
  const int centerY = static_cast<int>(detections[0]);
  const int centerX = static_cast<int>(detections[1]);
  const int size = static_cast<int>(detections[2]);
  const int left = std::max(0, centerX - size / 2);
  const int top = std::max(0, centerY - size / 2);
  const int right = std::min(configuration.width, centerX + size / 2);
  const int bottom = std::min(configuration.height, centerY + size / 2);
  std::uint64_t checksum = 0;

  for (int y = top; y < bottom; ++y) {
    for (int x = left; x < right; ++x) {
      const std::size_t offset = static_cast<std::size_t>(y) * configuration.width + x;
      frame[offset] = static_cast<std::uint8_t>(255 - frame[offset]);
      checksum += frame[offset];
    }
  }
  return checksum;
}

double percentile(std::vector<double> values, double fraction) {
  std::sort(values.begin(), values.end());
  const std::size_t index =
      static_cast<std::size_t>(fraction * static_cast<double>(values.size() - 1));
  return values[index];
}

void printUsage(const char* executable) {
  std::cerr << "Usage: " << executable
            << " [width] [height] [measured_frames] [warmup_frames] [cascade_path]\n";
}

}  // namespace

int main(int argc, char** argv) {
  try {
    const Configuration configuration = parseArguments(argc, argv);
    std::vector<std::uint8_t> cascade = loadCascade(configuration.cascadePath);
    std::vector<std::uint8_t> frame = makeSyntheticFrame(configuration);
    std::vector<float> detections(4 * 2048);

    for (int frameNumber = 0; frameNumber < configuration.warmupFrames; ++frameNumber) {
      const int count = detect(cascade.data(), detections, configuration, frame);
      filterFirstFace(frame, detections, count, configuration);
    }

    Timings timings;
    timings.detection.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    timings.filter.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    timings.total.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    std::uint64_t checksum = 0;
    int totalDetections = 0;
    const auto benchmarkStart = std::chrono::steady_clock::now();

    for (int frameNumber = 0; frameNumber < configuration.measuredFrames; ++frameNumber) {
      const auto totalStart = std::chrono::steady_clock::now();
      const auto detectionStart = std::chrono::steady_clock::now();
      const int count = detect(cascade.data(), detections, configuration, frame);
      const auto detectionEnd = std::chrono::steady_clock::now();
      const auto filterStart = detectionEnd;
      checksum += filterFirstFace(frame, detections, count, configuration);
      const auto filterEnd = std::chrono::steady_clock::now();

      totalDetections += count;
      timings.detection.push_back(
          std::chrono::duration<double, std::milli>(detectionEnd - detectionStart).count());
      timings.filter.push_back(
          std::chrono::duration<double, std::milli>(filterEnd - filterStart).count());
      timings.total.push_back(
          std::chrono::duration<double, std::milli>(filterEnd - totalStart).count());
    }

    const auto benchmarkEnd = std::chrono::steady_clock::now();
    const double totalMilliseconds =
        std::chrono::duration<double, std::milli>(benchmarkEnd - benchmarkStart).count();
    const double totalP95 = percentile(timings.total, 0.95);

    std::cout << std::fixed << std::setprecision(2);
    std::cout << "Native Pico face-detector benchmark\n";
    std::cout << "resolution: " << configuration.width << "x" << configuration.height << "\n";
    std::cout << "measured frames: " << configuration.measuredFrames
              << ", warm-up frames: " << configuration.warmupFrames << "\n";
    std::cout << "cascade bytes: " << cascade.size() << "\n";
    std::cout << "average detections per frame: "
              << (static_cast<double>(totalDetections) / configuration.measuredFrames) << "\n";
    std::cout << "detection p50/p95/max: " << percentile(timings.detection, 0.50) << " / "
              << percentile(timings.detection, 0.95) << " / "
              << *std::max_element(timings.detection.begin(), timings.detection.end())
              << " ms\n";
    std::cout << "filter p50/p95/max: " << percentile(timings.filter, 0.50) << " / "
              << percentile(timings.filter, 0.95) << " / "
              << *std::max_element(timings.filter.begin(), timings.filter.end()) << " ms\n";
    std::cout << "total p50/p95/max: " << percentile(timings.total, 0.50) << " / "
              << totalP95 << " / " << *std::max_element(timings.total.begin(), timings.total.end())
              << " ms\n";
    std::cout << "effective FPS: "
              << (configuration.measuredFrames / (totalMilliseconds / 1000.0)) << "\n";
    std::cout << "30 FPS budget: " << (totalP95 <= 33.3 ? "PASS" : "MISS") << "\n";
    std::cout << "60 FPS budget: " << (totalP95 <= 16.7 ? "PASS" : "MISS") << "\n";
    std::cout << "checksum: " << checksum << "\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "Benchmark configuration error: " << error.what() << "\n";
    printUsage(argv[0]);
    return 2;
  }
}

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <exception>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

struct Configuration {
  int width = 1280;
  int height = 720;
  int measuredFrames = 300;
  int warmupFrames = 30;
};

struct FaceRegion {
  int left;
  int top;
  int right;
  int bottom;
};

Configuration parseArguments(int argc, char** argv) {
  Configuration configuration;
  if (argc > 1) configuration.width = std::stoi(argv[1]);
  if (argc > 2) configuration.height = std::stoi(argv[2]);
  if (argc > 3) configuration.measuredFrames = std::stoi(argv[3]);
  if (argc > 4) configuration.warmupFrames = std::stoi(argv[4]);

  if (configuration.width <= 0 || configuration.height <= 0 ||
      configuration.measuredFrames <= 0 || configuration.warmupFrames < 0) {
    throw std::invalid_argument(
        "width, height, measured frames must be positive; warm-up frames cannot be negative");
  }
  return configuration;
}

std::vector<std::uint8_t> makeFrame(const Configuration& configuration) {
  const std::size_t pixelCount =
      static_cast<std::size_t>(configuration.width) * configuration.height;
  std::vector<std::uint8_t> frame(pixelCount * 4);

  for (std::size_t index = 0; index < pixelCount; ++index) {
    frame[index * 4] = static_cast<std::uint8_t>((index * 13) % 255);
    frame[index * 4 + 1] = static_cast<std::uint8_t>((index * 7) % 255);
    frame[index * 4 + 2] = static_cast<std::uint8_t>((index * 3) % 255);
    frame[index * 4 + 3] = 255;
  }
  return frame;
}

FaceRegion simulatedFace(const Configuration& configuration, int frameNumber) {
  const int faceWidth = std::max(32, configuration.width / 5);
  const int faceHeight = std::max(32, configuration.height / 4);
  const int horizontalRange = std::max(1, configuration.width - faceWidth);
  const int verticalRange = std::max(1, configuration.height - faceHeight);

  return {
      (frameNumber * 3) % horizontalRange,
      verticalRange / 3,
      std::min(configuration.width, faceWidth + (frameNumber * 3) % horizontalRange),
      std::min(configuration.height, verticalRange / 3 + faceHeight),
  };
}

std::uint64_t processFrame(std::vector<std::uint8_t>& frame,
                           const Configuration& configuration,
                           int frameNumber) {
  const FaceRegion face = simulatedFace(configuration, frameNumber);
  std::uint64_t checksum = 0;

  for (int y = 0; y < configuration.height; ++y) {
    for (int x = 0; x < configuration.width; ++x) {
      const std::size_t offset =
          (static_cast<std::size_t>(y) * configuration.width + x) * 4;
      const std::uint8_t gray = static_cast<std::uint8_t>(
          (static_cast<unsigned int>(frame[offset]) * 77 +
           static_cast<unsigned int>(frame[offset + 1]) * 150 +
           static_cast<unsigned int>(frame[offset + 2]) * 29) /
          256);
      frame[offset] = gray;
      frame[offset + 1] = gray;
      frame[offset + 2] = gray;
      checksum += gray;
    }
  }

  constexpr int blockSize = 8;
  for (int y = face.top; y < face.bottom; y += blockSize) {
    for (int x = face.left; x < face.right; x += blockSize) {
      const std::size_t sourceOffset =
          (static_cast<std::size_t>(y) * configuration.width + x) * 4;
      const std::uint8_t blockValue = frame[sourceOffset];
      for (int blockY = y; blockY < std::min(y + blockSize, face.bottom); ++blockY) {
        for (int blockX = x; blockX < std::min(x + blockSize, face.right); ++blockX) {
          const std::size_t offset =
              (static_cast<std::size_t>(blockY) * configuration.width + blockX) * 4;
          frame[offset] = blockValue;
          frame[offset + 1] = blockValue;
          frame[offset + 2] = blockValue;
          checksum += blockValue;
        }
      }
    }
  }

  return checksum;
}

double percentile(std::vector<double> values, double fraction) {
  const std::size_t index = static_cast<std::size_t>(
      fraction * static_cast<double>(values.size() - 1));
  std::sort(values.begin(), values.end());
  return values[index];
}

void printUsage(const char* executable) {
  std::cerr << "Usage: " << executable
            << " [width] [height] [measured_frames] [warmup_frames]\n";
}

}  // namespace

int main(int argc, char** argv) {
  try {
    const Configuration configuration = parseArguments(argc, argv);
    std::vector<std::uint8_t> frame = makeFrame(configuration);

    for (int frameNumber = 0; frameNumber < configuration.warmupFrames; ++frameNumber) {
      processFrame(frame, configuration, frameNumber);
    }

    std::vector<double> durations;
    durations.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    std::uint64_t checksum = 0;
    const auto start = std::chrono::steady_clock::now();

    for (int frameNumber = 0; frameNumber < configuration.measuredFrames; ++frameNumber) {
      const auto frameStart = std::chrono::steady_clock::now();
      checksum ^= processFrame(frame, configuration, frameNumber);
      const auto frameEnd = std::chrono::steady_clock::now();
      durations.push_back(
          std::chrono::duration<double, std::milli>(frameEnd - frameStart).count());
    }

    const auto end = std::chrono::steady_clock::now();
    const double totalMilliseconds =
        std::chrono::duration<double, std::milli>(end - start).count();
    const double p50 = percentile(durations, 0.50);
    const double p95 = percentile(durations, 0.95);
    const double maximum = *std::max_element(durations.begin(), durations.end());
    const double effectiveFps =
        static_cast<double>(configuration.measuredFrames) /
        (totalMilliseconds / 1000.0);

    std::cout << std::fixed << std::setprecision(2);
    std::cout << "Native mock frame benchmark\n";
    std::cout << "resolution: " << configuration.width << "x" << configuration.height << "\n";
    std::cout << "measured frames: " << configuration.measuredFrames
              << ", warm-up frames: " << configuration.warmupFrames << "\n";
    std::cout << "one RGBA buffer: "
              << (frame.size() / (1024.0 * 1024.0)) << " MiB\n";
    std::cout << "p50 frame time: " << p50 << " ms\n";
    std::cout << "p95 frame time: " << p95 << " ms\n";
    std::cout << "max frame time: " << maximum << " ms\n";
    std::cout << "effective FPS: " << effectiveFps << "\n";
    std::cout << "30 FPS budget: " << (p95 <= 33.3 ? "PASS" : "MISS") << "\n";
    std::cout << "60 FPS budget: " << (p95 <= 16.7 ? "PASS" : "MISS") << "\n";
    std::cout << "checksum: " << checksum << "\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "Benchmark configuration error: " << error.what() << "\n";
    printUsage(argv[0]);
    return 2;
  }
}

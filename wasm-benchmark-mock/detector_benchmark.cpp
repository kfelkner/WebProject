#include <algorithm>
#include <chrono>
#include <cstdint>
#include <exception>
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
};

struct FaceRegion {
  int left = 0;
  int top = 0;
  int right = 0;
  int bottom = 0;
  int score = 0;
};

struct Frame {
  int width;
  int height;
  std::vector<std::uint8_t> grayscale;
};

Configuration parseArguments(int argc, char** argv) {
  Configuration configuration;
  if (argc > 1) configuration.width = std::stoi(argv[1]);
  if (argc > 2) configuration.height = std::stoi(argv[2]);
  if (argc > 3) configuration.measuredFrames = std::stoi(argv[3]);
  if (argc > 4) configuration.warmupFrames = std::stoi(argv[4]);

  if (configuration.width < 64 || configuration.height < 64 ||
      configuration.measuredFrames <= 0 || configuration.warmupFrames < 0) {
    throw std::invalid_argument(
        "width and height must be at least 64; measured frames must be positive");
  }
  return configuration;
}

Frame makeSyntheticFaceFrame(const Configuration& configuration) {
  Frame frame{configuration.width, configuration.height,
              std::vector<std::uint8_t>(
                  static_cast<std::size_t>(configuration.width) * configuration.height, 35)};

  const int faceWidth = configuration.width / 5;
  const int faceHeight = configuration.height / 3;
  const int left = (configuration.width - faceWidth) / 2;
  const int top = (configuration.height - faceHeight) / 3;

  for (int y = top; y < top + faceHeight; ++y) {
    for (int x = left; x < left + faceWidth; ++x) {
      const int distanceX = x - (left + faceWidth / 2);
      const int distanceY = y - (top + faceHeight / 2);
      const int radius =
          (distanceX * distanceX * 100) / (faceWidth * faceWidth) +
          (distanceY * distanceY * 100) / (faceHeight * faceHeight);
      if (radius < 25) {
        frame.grayscale[static_cast<std::size_t>(y) * frame.width + x] =
            static_cast<std::uint8_t>(135 + (radius % 35));
      }
    }
  }
  return frame;
}

std::vector<std::uint32_t> makeIntegralImage(const Frame& frame) {
  const int integralWidth = frame.width + 1;
  std::vector<std::uint32_t> integral(
      static_cast<std::size_t>(integralWidth) * (frame.height + 1));

  for (int y = 1; y <= frame.height; ++y) {
    std::uint32_t rowSum = 0;
    for (int x = 1; x <= frame.width; ++x) {
      rowSum += frame.grayscale[static_cast<std::size_t>(y - 1) * frame.width + x - 1];
      integral[static_cast<std::size_t>(y) * integralWidth + x] =
          integral[static_cast<std::size_t>(y - 1) * integralWidth + x] + rowSum;
    }
  }
  return integral;
}

std::uint32_t rectangleSum(const std::vector<std::uint32_t>& integral, int integralWidth,
                           int left, int top, int right, int bottom) {
  const std::uint32_t bottomRight =
      integral[static_cast<std::size_t>(bottom) * integralWidth + right];
  const std::uint32_t topRight =
      integral[static_cast<std::size_t>(top) * integralWidth + right];
  const std::uint32_t bottomLeft =
      integral[static_cast<std::size_t>(bottom) * integralWidth + left];
  const std::uint32_t topLeft =
      integral[static_cast<std::size_t>(top) * integralWidth + left];
  return bottomRight - topRight - bottomLeft + topLeft;
}

FaceRegion detectFace(const Frame& frame) {
  const int windowWidth = std::max(32, frame.width / 5);
  const int windowHeight = std::max(32, frame.height / 3);
  const int step = std::max(8, windowWidth / 12);
  const int integralWidth = frame.width + 1;
  const std::vector<std::uint32_t> integral = makeIntegralImage(frame);
  FaceRegion best;

  for (int top = 0; top + windowHeight <= frame.height; top += step) {
    for (int left = 0; left + windowWidth <= frame.width; left += step) {
      const int centerLeft = left + windowWidth / 4;
      const int centerRight = left + (windowWidth * 3) / 4;
      const int centerTop = top + windowHeight / 4;
      const int centerBottom = top + (windowHeight * 3) / 4;
      const int centerPixels = static_cast<int>(
          rectangleSum(integral, integralWidth, centerLeft, centerTop, centerRight, centerBottom));
      const int borderPixels = static_cast<int>(
          rectangleSum(integral, integralWidth, left, top, left + windowWidth, top + windowHeight)) -
          centerPixels;
      const int centerArea = (centerRight - centerLeft) * (centerBottom - centerTop);
      const int borderArea = windowWidth * windowHeight - centerArea;
      const int score = centerPixels / centerArea - borderPixels / borderArea;
      if (score > best.score) {
        best = {left, top, left + windowWidth, top + windowHeight, score};
      }
    }
  }
  return best;
}

std::uint64_t filterFace(Frame& frame, const FaceRegion& face) {
  std::uint64_t checksum = 0;
  if (face.score <= 0) return checksum;

  constexpr int blockSize = 8;
  for (int y = face.top; y < face.bottom; y += blockSize) {
    for (int x = face.left; x < face.right; x += blockSize) {
      const std::uint8_t value =
          frame.grayscale[static_cast<std::size_t>(y) * frame.width + x];
      for (int blockY = y; blockY < std::min(y + blockSize, face.bottom); ++blockY) {
        for (int blockX = x; blockX < std::min(x + blockSize, face.right); ++blockX) {
          frame.grayscale[static_cast<std::size_t>(blockY) * frame.width + blockX] = value;
          checksum += value;
        }
      }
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
            << " [width] [height] [measured_frames] [warmup_frames]\n";
}

}  // namespace

int main(int argc, char** argv) {
  try {
    const Configuration configuration = parseArguments(argc, argv);
    Frame frame = makeSyntheticFaceFrame(configuration);

    for (int frameNumber = 0; frameNumber < configuration.warmupFrames; ++frameNumber) {
      const FaceRegion face = detectFace(frame);
      filterFace(frame, face);
    }

    std::vector<double> detectionTimes;
    std::vector<double> filterTimes;
    std::vector<double> totalTimes;
    detectionTimes.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    filterTimes.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    totalTimes.reserve(static_cast<std::size_t>(configuration.measuredFrames));
    std::uint64_t checksum = 0;
    int detectedFrames = 0;

    const auto benchmarkStart = std::chrono::steady_clock::now();
    for (int frameNumber = 0; frameNumber < configuration.measuredFrames; ++frameNumber) {
      const auto totalStart = std::chrono::steady_clock::now();
      const auto detectionStart = std::chrono::steady_clock::now();
      const FaceRegion face = detectFace(frame);
      const auto detectionEnd = std::chrono::steady_clock::now();
      const auto filterStart = detectionEnd;
      checksum += filterFace(frame, face);
      const auto filterEnd = std::chrono::steady_clock::now();

      if (face.score > 0) ++detectedFrames;
      detectionTimes.push_back(
          std::chrono::duration<double, std::milli>(detectionEnd - detectionStart).count());
      filterTimes.push_back(
          std::chrono::duration<double, std::milli>(filterEnd - filterStart).count());
      totalTimes.push_back(
          std::chrono::duration<double, std::milli>(filterEnd - totalStart).count());
    }
    const auto benchmarkEnd = std::chrono::steady_clock::now();

    const double totalMilliseconds =
        std::chrono::duration<double, std::milli>(benchmarkEnd - benchmarkStart).count();
    const double totalP95 = percentile(totalTimes, 0.95);
    std::cout << std::fixed << std::setprecision(2);
    std::cout << "Native detector benchmark scaffold\n";
    std::cout << "detector: deterministic integral-window baseline (not a production detector)\n";
    std::cout << "resolution: " << configuration.width << "x" << configuration.height << "\n";
    std::cout << "measured frames: " << configuration.measuredFrames
              << ", warm-up frames: " << configuration.warmupFrames << "\n";
    std::cout << "detection hit rate: "
              << (100.0 * detectedFrames / configuration.measuredFrames) << "%\n";
    std::cout << "detection p50/p95/max: " << percentile(detectionTimes, 0.50) << " / "
              << percentile(detectionTimes, 0.95) << " / "
              << *std::max_element(detectionTimes.begin(), detectionTimes.end()) << " ms\n";
    std::cout << "filter p50/p95/max: " << percentile(filterTimes, 0.50) << " / "
              << percentile(filterTimes, 0.95) << " / "
              << *std::max_element(filterTimes.begin(), filterTimes.end()) << " ms\n";
    std::cout << "total p50/p95/max: " << percentile(totalTimes, 0.50) << " / "
              << totalP95 << " / " << *std::max_element(totalTimes.begin(), totalTimes.end())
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

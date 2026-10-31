#define STB_IMAGE_IMPLEMENTATION
#include "stb_image.h"

extern "C" {
#include "picornt.h"
}

#include <algorithm>
#include <chrono>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

namespace fs = std::filesystem;

struct Fixture {
  std::string category;
  fs::path path;
};

struct Result {
  std::string category;
  std::string name;
  bool decoded = false;
  int width = 0;
  int height = 0;
  int detections = 0;
  double milliseconds = 0.0;
  std::string error;
};

constexpr int kMaxDetectorWidth = 640;
constexpr int kMaxDetectorHeight = 480;

std::vector<Fixture> discoverFixtures(const fs::path& root) {
  std::vector<Fixture> fixtures;
  for (const std::string category : {"positive", "negative", "difficult"}) {
    const fs::path directory = root / category;
    if (!fs::exists(directory)) {
      throw std::runtime_error("Missing fixture directory: " + directory.string());
    }
    for (const fs::directory_entry& entry : fs::directory_iterator(directory)) {
      if (!entry.is_regular_file()) continue;
      const std::string extension = entry.path().extension().string();
      if (extension == ".jpg" || extension == ".jpeg" || extension == ".png") {
        fixtures.push_back({category, entry.path()});
      }
    }
  }
  std::sort(fixtures.begin(), fixtures.end(),
            [](const Fixture& left, const Fixture& right) { return left.path < right.path; });
  return fixtures;
}

std::vector<std::uint8_t> loadGrayscale(const fs::path& path, int& width, int& height) {
  int channels = 0;
  stbi_uc* decoded = stbi_load(path.string().c_str(), &width, &height, &channels, 1);
  if (decoded == nullptr) {
    throw std::runtime_error(stbi_failure_reason() == nullptr ? "unknown decode error"
                                                               : stbi_failure_reason());
  }
  std::vector<std::uint8_t> grayscale(decoded, decoded + width * height);
  stbi_image_free(decoded);
  return grayscale;
}

std::vector<std::uint8_t> resizeForDetector(const std::vector<std::uint8_t>& source,
                                             int sourceWidth, int sourceHeight, int& width,
                                             int& height) {
  const double scale = std::min(
      1.0, std::min(static_cast<double>(kMaxDetectorWidth) / sourceWidth,
                    static_cast<double>(kMaxDetectorHeight) / sourceHeight));
  width = std::max(1, static_cast<int>(sourceWidth * scale));
  height = std::max(1, static_cast<int>(sourceHeight * scale));
  if (width == sourceWidth && height == sourceHeight) return source;

  std::vector<std::uint8_t> resized(static_cast<std::size_t>(width) * height);
  for (int y = 0; y < height; ++y) {
    const int sourceY = std::min(sourceHeight - 1, y * sourceHeight / height);
    for (int x = 0; x < width; ++x) {
      const int sourceX = std::min(sourceWidth - 1, x * sourceWidth / width);
      resized[static_cast<std::size_t>(y) * width + x] =
          source[static_cast<std::size_t>(sourceY) * sourceWidth + sourceX];
    }
  }
  return resized;
}

std::vector<std::uint8_t> loadCascade(const fs::path& path) {
  std::ifstream input(path, std::ios::binary | std::ios::ate);
  if (!input) throw std::runtime_error("Cannot open cascade: " + path.string());
  const std::streamsize size = input.tellg();
  std::vector<std::uint8_t> cascade(static_cast<std::size_t>(size));
  input.seekg(0);
  if (!input.read(reinterpret_cast<char*>(cascade.data()), size)) {
    throw std::runtime_error("Cannot read cascade: " + path.string());
  }
  return cascade;
}

int detect(void* cascade, const std::vector<std::uint8_t>& image, int width, int height,
           std::vector<float>& detections) {
  const int count = find_objects(
      detections.data(), static_cast<int>(detections.size() / 4), cascade, 0.0f,
      const_cast<std::uint8_t*>(image.data()), height, width, width, 1.1f, 0.1f, 64.0f,
      static_cast<float>(std::min(width, height)));
  return count > 0 ? cluster_detections(detections.data(), count) : 0;
}

void printSummary(const std::vector<Result>& results) {
  int positiveTotal = 0;
  int positiveDetected = 0;
  int negativeTotal = 0;
  int negativeFalsePositive = 0;
  int difficultTotal = 0;
  int difficultDetected = 0;
  double totalMilliseconds = 0.0;

  std::cout << std::fixed << std::setprecision(2);
  for (const Result& result : results) {
    std::cout << result.category << "/" << result.name << ": ";
    if (!result.decoded) {
      std::cout << "ERROR (" << result.error << ")\n";
      continue;
    }
    std::cout << result.width << "x" << result.height << ", detections="
              << result.detections << ", time=" << result.milliseconds << " ms\n";
    totalMilliseconds += result.milliseconds;
    if (result.category == "positive") {
      ++positiveTotal;
      if (result.detections > 0) ++positiveDetected;
    } else if (result.category == "negative") {
      ++negativeTotal;
      if (result.detections > 0) ++negativeFalsePositive;
    } else {
      ++difficultTotal;
      if (result.detections > 0) ++difficultDetected;
    }
  }

  std::cout << "\nFixture summary\n";
  std::cout << "positive recall: " << positiveDetected << "/" << positiveTotal << " ("
            << (positiveTotal == 0 ? 0.0 : 100.0 * positiveDetected / positiveTotal) << "%)\n";
  std::cout << "negative false positives: " << negativeFalsePositive << "/" << negativeTotal
            << " (" << (negativeTotal == 0 ? 0.0 : 100.0 * negativeFalsePositive / negativeTotal)
            << "%)\n";
  std::cout << "difficult detections: " << difficultDetected << "/" << difficultTotal << " ("
            << (difficultTotal == 0 ? 0.0 : 100.0 * difficultDetected / difficultTotal) << "%)\n";
  std::cout << "average processing time: "
            << (results.empty() ? 0.0 : totalMilliseconds / results.size()) << " ms\n";
}

}  // namespace

int main(int argc, char** argv) {
  try {
    const fs::path fixtureRoot = argc > 1 ? argv[1] : "fixtures";
    const fs::path cascadePath = argc > 2 ? argv[2] : "facefinder";
    const std::vector<std::uint8_t> cascade = loadCascade(cascadePath);
    const std::vector<Fixture> fixtures = discoverFixtures(fixtureRoot);
    std::vector<Result> results;
    std::vector<float> detections(4 * 2048);

    for (const Fixture& fixture : fixtures) {
      Result result{fixture.category, fixture.path.filename().string()};
      int width = 0;
      int height = 0;
      try {
        const std::vector<std::uint8_t> source = loadGrayscale(fixture.path, width, height);
        const int sourceWidth = width;
        const int sourceHeight = height;
        const std::vector<std::uint8_t> image =
            resizeForDetector(source, sourceWidth, sourceHeight, width, height);
        const auto start = std::chrono::steady_clock::now();
        result.detections = detect(
            const_cast<std::uint8_t*>(cascade.data()), image, width, height, detections);
        const auto end = std::chrono::steady_clock::now();
        result.milliseconds =
            std::chrono::duration<double, std::milli>(end - start).count();
        result.decoded = true;
        result.width = width;
        result.height = height;
      } catch (const std::exception& error) {
        result.error = error.what();
      }
      results.push_back(result);
    }

    printSummary(results);
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "Fixture benchmark error: " << error.what() << "\n";
    std::cerr << "Usage: pico_fixture_benchmark [fixture_root] [cascade_path]\n";
    return 2;
  }
}

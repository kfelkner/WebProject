# Pico Fixture Detection Conclusion

## Dataset

- 12 positive images;
- 5 negative images;
- 5 difficult images;
- PNG, JPG, and JPEG inputs;
- one difficult JPEG could not be decoded by the current image loader.

The images are used for local testing only. Their reuse permissions should be documented before redistribution.

## Results

The fixture benchmark now resizes each image, preserving aspect ratio, so that the detector input is no larger than 640x480. This better represents the planned webcam detector path and prevents high-resolution photos from dominating the timing.

| Category | Decodable | Detected | Result |
|---|---:|---:|---:|
| Positive | 12 | 12 | 100% detection |
| Negative | 5 | 0 | 0% false positives |
| Difficult | 4 | 2 | 50% detection |

Average normalized detection time was 4.45 ms per decodable fixture.

Important individual observations:

- `negative2.jpeg` and `positive10.jpeg` were resized before detection, avoiding the approximately 500 ms full-resolution timings from the first run.
- `difficult3.jpg` could not be decoded by `stb_image`.

## Interpretation

The positive images show that Pico can detect the selected visible faces, but the dataset is too small to establish production-quality recall. Normalization removed the false positives observed in the first run, but the difficult-image result is only 50% among decodable files and should be investigated by image.

The normalized run is more representative of a webcam detector input, although it still measures individual images rather than a continuous camera stream.

## Decision

Proceed with Pico as the MVP detector, while documenting its limitations. Before browser integration:

1. fix or replace `difficult3.jpg`;
2. tune `minsize`, `maxsize`, `scalefactor`, and `stridefactor` only against the positive, negative, and difficult categories;
3. compare detection every frame versus every second or third frame;
4. continue to the Pico native core and document difficult-image limitations.

The current dataset is sufficient to continue detector evaluation, but it does not yet justify a production-readiness claim.

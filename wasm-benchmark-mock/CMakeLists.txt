cmake_minimum_required(VERSION 3.16)

project(wasm_frame_benchmark LANGUAGES C CXX)

include(CTest)

add_executable(frame_benchmark main.cpp)
target_compile_features(frame_benchmark PRIVATE cxx_std_17)

add_executable(detector_benchmark detector_benchmark.cpp)
target_compile_features(detector_benchmark PRIVATE cxx_std_17)

add_executable(pico_detector_benchmark
  pico_detector_benchmark.cpp
  third_party/pico/rnt/picornt.c
)
target_include_directories(pico_detector_benchmark PRIVATE third_party/pico/rnt)
target_compile_features(pico_detector_benchmark PRIVATE cxx_std_17)
configure_file(
  ${CMAKE_CURRENT_SOURCE_DIR}/third_party/pico/rnt/cascades/facefinder
  ${CMAKE_CURRENT_BINARY_DIR}/facefinder
  COPYONLY
)

add_executable(pico_fixture_benchmark
  pico_fixture_benchmark.cpp
  third_party/pico/rnt/picornt.c
)
target_include_directories(pico_fixture_benchmark PRIVATE third_party/pico/rnt third_party/stb)
target_compile_features(pico_fixture_benchmark PRIVATE cxx_std_17)

if (MSVC)
  target_compile_options(frame_benchmark PRIVATE /W4 /O2)
  target_compile_options(detector_benchmark PRIVATE /W4 /O2)
  target_compile_options(pico_detector_benchmark PRIVATE /W4 /O2)
  target_compile_options(pico_fixture_benchmark PRIVATE /W4 /O2)
else()
  target_compile_options(frame_benchmark PRIVATE -Wall -Wextra -Wpedantic -O3)
  target_compile_options(detector_benchmark PRIVATE -Wall -Wextra -Wpedantic -O3)
  target_compile_options(pico_detector_benchmark PRIVATE -Wall -Wextra -Wpedantic -O3)
  target_compile_options(pico_fixture_benchmark PRIVATE -Wall -Wextra -Wpedantic -O3)
endif()

add_library(pico_core STATIC
  pico_core.cpp
  third_party/pico/rnt/picornt.c
)
target_include_directories(pico_core PUBLIC third_party/pico/rnt ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_features(pico_core PUBLIC cxx_std_17)

add_executable(pico_core_smoke_test pico_core_smoke_test.cpp)
target_link_libraries(pico_core_smoke_test PRIVATE pico_core)
configure_file(
  ${CMAKE_CURRENT_SOURCE_DIR}/third_party/pico/rnt/cascades/facefinder
  ${CMAKE_CURRENT_BINARY_DIR}/facefinder
  COPYONLY
)
add_test(
  NAME pico_core_smoke_test
  COMMAND $<TARGET_FILE:pico_core_smoke_test>
  WORKING_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR}
)

add_executable(wasm_api_smoke_test wasm_api_smoke_test.cpp wasm_api.cpp)
target_link_libraries(wasm_api_smoke_test PRIVATE pico_core)
target_include_directories(wasm_api_smoke_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
add_test(
  NAME wasm_api_smoke_test
  COMMAND $<TARGET_FILE:wasm_api_smoke_test>
  WORKING_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR}
)

add_library(audio_core STATIC audio_core.cpp)
target_include_directories(audio_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_features(audio_core PUBLIC cxx_std_17)

add_executable(audio_core_smoke_test audio_core_smoke_test.cpp)
target_link_libraries(audio_core_smoke_test PRIVATE audio_core)
add_test(
  NAME audio_core_smoke_test
  COMMAND $<TARGET_FILE:audio_core_smoke_test>
)

add_executable(audio_wasm_api_smoke_test audio_wasm_api_smoke_test.cpp audio_wasm_api.cpp)
target_link_libraries(audio_wasm_api_smoke_test PRIVATE audio_core)
target_include_directories(audio_wasm_api_smoke_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
add_test(
  NAME audio_wasm_api_smoke_test
  COMMAND $<TARGET_FILE:audio_wasm_api_smoke_test>
)

if (EMSCRIPTEN)
  add_executable(pico_wasm wasm_api.cpp)
  target_link_libraries(pico_wasm PRIVATE pico_core)
  target_include_directories(pico_wasm PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
  target_link_options(pico_wasm PRIVATE
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"
    "-sENVIRONMENT=web"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sEXPORTED_FUNCTIONS=['_malloc','_free','_wasm_init','_wasm_shutdown','_wasm_frame_buffer','_wasm_frame_buffer_size','_wasm_process_frame','_wasm_face_count','_wasm_get_face','_wasm_last_error']"
    "-sEXPORTED_RUNTIME_METHODS=['HEAPU8']"
  )
  add_executable(audio_wasm audio_wasm_api.cpp audio_core.cpp)
  target_include_directories(audio_wasm PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
  target_compile_features(audio_wasm PRIVATE cxx_std_17)
  target_link_options(audio_wasm PRIVATE
    "-sMODULARIZE=1"
    "-sEXPORT_ES6=1"
    "-sENVIRONMENT=web"
    "-sALLOW_MEMORY_GROWTH=1"
    "-sEXPORTED_FUNCTIONS=['_malloc','_free','_audio_init','_audio_shutdown','_audio_input_buffer','_audio_input_buffer_size','_audio_process','_audio_reset','_audio_last_error']"
    "-sEXPORTED_RUNTIME_METHODS=['HEAPF32']"
  )
endif()

if (MSVC)
  target_compile_options(pico_core PRIVATE /W4 /O2)
  target_compile_options(audio_core PRIVATE /W4 /O2)
else()
  target_compile_options(pico_core PRIVATE -Wall -Wextra -Wpedantic -O3)
  target_compile_options(audio_core PRIVATE -Wall -Wextra -Wpedantic -O3)
endif()

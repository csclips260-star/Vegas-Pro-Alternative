cmake_minimum_required(VERSION 3.16)
project(vegacut_plugin_host LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

option(VEGACUT_ENABLE_OFX_SDK "Compile with official OpenFX C SDK headers" OFF)
option(VEGACUT_ENABLE_VST3_SDK "Compile with official Steinberg VST3 SDK headers" OFF)

set(OFX_SDK_DIR "" CACHE PATH "Path to OpenFX SDK Include directory (contains ofxCore.h)")
set(VST3_SDK_DIR "" CACHE PATH "Path to Steinberg VST3 SDK root directory (contains pluginterfaces/)")

add_executable(vegacut-plugin-host src/main.cpp)

if(VEGACUT_ENABLE_OFX_SDK AND OFX_SDK_DIR AND EXISTS "${OFX_SDK_DIR}/ofxCore.h")
  target_include_directories(vegacut-plugin-host PRIVATE "${OFX_SDK_DIR}")
  target_compile_definitions(vegacut-plugin-host PRIVATE VEGACUT_HAS_OFX_SDK=1)
  message(STATUS "VegaCut Native Host: OpenFX SDK enabled (${OFX_SDK_DIR})")
elseif(VEGACUT_ENABLE_OFX_SDK)
  message(WARNING "VegaCut Native Host: OFX_SDK_DIR missing or ofxCore.h not found; building without OFX SDK headers.")
endif()

if(VEGACUT_ENABLE_VST3_SDK AND VST3_SDK_DIR AND EXISTS "${VST3_SDK_DIR}/pluginterfaces/base/ipluginbase.h")
  target_include_directories(vegacut-plugin-host PRIVATE "${VST3_SDK_DIR}")
  target_compile_definitions(vegacut-plugin-host PRIVATE VEGACUT_HAS_VST3_SDK=1)
  if(EXISTS "${VST3_SDK_DIR}/pluginterfaces/base/coreiids.cpp" AND EXISTS "${VST3_SDK_DIR}/pluginterfaces/base/funknown.cpp" AND EXISTS "${VST3_SDK_DIR}/public.sdk/source/vst/vstinitiids.cpp")
    target_sources(vegacut-plugin-host PRIVATE
      "${VST3_SDK_DIR}/pluginterfaces/base/coreiids.cpp"
      "${VST3_SDK_DIR}/pluginterfaces/base/funknown.cpp"
      "${VST3_SDK_DIR}/public.sdk/source/vst/vstinitiids.cpp"
    )
    target_compile_definitions(vegacut-plugin-host PRIVATE VEGACUT_HAS_VST3_IIDS=1)
    message(STATUS "VegaCut Native Host: VST3 full IComponent/IAudioProcessor/IPlugView enabled")
  endif()
  message(STATUS "VegaCut Native Host: VST3 SDK enabled (${VST3_SDK_DIR})")
elseif(VEGACUT_ENABLE_VST3_SDK)
  message(WARNING "VegaCut Native Host: VST3_SDK_DIR missing or ipluginbase.h not found; building without VST3 SDK headers.")
endif()

if(WIN32)
  target_compile_definitions(vegacut-plugin-host PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX)
  target_link_libraries(vegacut-plugin-host PRIVATE user32 kernel32 ole32)
else()
  target_link_libraries(vegacut-plugin-host PRIVATE dl)
endif()


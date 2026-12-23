// VegaCut Studio — Native Windows Plugin Host Bridge (stdio JSON-lines IPC)
// Supports probing, session lifecycle, official OpenFX/VST3 SDK hosting
// (OfxPropertySuiteV1, OfxMemorySuiteV1, OfxImageEffectSuiteV1 stub/render hook,
// VST3 IPluginFactory enumeration, IComponent/IAudioProcessor float32 DSP dispatch,
// and IEditController/IPlugView Win32 HWND attachment),
// plus Win32 shared-memory buffers and safe DLL loading.

#include <algorithm>
#include <cctype>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#else
#include <dlfcn.h>
#endif

#ifdef VEGACUT_HAS_OFX_SDK
#include "ofxCore.h"
#include "ofxImageEffect.h"
#include "ofxMemory.h"
#include "ofxProperty.h"
#endif

#ifdef VEGACUT_HAS_VST3_SDK
#include "pluginterfaces/base/ipluginbase.h"
#include "pluginterfaces/gui/iplugview.h"
#ifdef VEGACUT_HAS_VST3_IIDS
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#endif
#endif

namespace fs = std::filesystem;

static std::string jsonEscape(const std::string& s) {
  std::ostringstream out;
  for (unsigned char c : s) {
    switch (c) {
      case '"': out << "\\\""; break;
      case '\\': out << "\\\\"; break;
      case '\b': out << "\\b"; break;
      case '\f': out << "\\f"; break;
      case '\n': out << "\\n"; break;
      case '\r': out << "\\r"; break;
      case '\t': out << "\\t"; break;
      default:
        if (c < 0x20) out << " ";
        else out << static_cast<char>(c);
    }
  }
  return out.str();
}

static std::string extractJsonString(const std::string& json, const std::string& key) {
  const std::string token = "\"" + key + "\"";
  auto pos = json.find(token);
  if (pos == std::string::npos) return "";
  pos = json.find(':', pos + token.size());
  if (pos == std::string::npos) return "";
  pos = json.find('"', pos + 1);
  if (pos == std::string::npos) return "";
  std::string result;
  for (size_t i = pos + 1; i < json.size(); ++i) {
    if (json[i] == '\\' && i + 1 < json.size()) {
      result.push_back(json[++i]);
    } else if (json[i] == '"') {
      break;
    } else {
      result.push_back(json[i]);
    }
  }
  return result;
}

static double extractJsonDouble(const std::string& json, const std::string& key, double fallback = 0.0) {
  const std::string token = "\"" + key + "\"";
  auto pos = json.find(token);
  if (pos == std::string::npos) return fallback;
  pos = json.find(':', pos + token.size());
  if (pos == std::string::npos) return fallback;
  ++pos;
  while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) ++pos;
  return std::atof(json.c_str() + pos);
}

static int extractJsonId(const std::string& json) {
  return static_cast<int>(extractJsonDouble(json, "id", 0));
}

static fs::path resolveBinaryInsideBundle(const fs::path& input) {
  if (!fs::exists(input)) return {};
  if (fs::is_regular_file(input)) return input;

  const std::vector<fs::path> subdirs = {
    input / "Contents" / "Win64",
    input / "Contents" / "x86_64-win",
    input / "Contents" / "Win32",
    input / "Contents" / "x86-win",
    input / "Contents" / "Linux-x86-64",
    input / "Contents" / "x86_64-linux",
  };
  for (const auto& sd : subdirs) {
    if (fs::exists(sd) && fs::is_directory(sd)) {
      for (const auto& entry : fs::directory_iterator(sd)) {
        if (!entry.is_regular_file()) continue;
        auto ext = entry.path().extension().string();
        std::transform(ext.begin(), ext.end(), ext.begin(), ::tolower);
        if (ext == ".ofx" || ext == ".vst3" || ext == ".dll" || ext == ".so") {
          return entry.path();
        }
      }
    }
  }
  return {};
}

// ---------------------------------------------------------------------------
// Cross-platform shared-memory buffer helper for frame / audio IPC transfers
// ---------------------------------------------------------------------------
struct SharedBuffer {
  std::string name;
  size_t byteSize = 0;
  void* ptr = nullptr;
#ifdef _WIN32
  HANDLE mapHandle = nullptr;
#endif

  bool allocate(const std::string& mapName, size_t sizeBytes) {
    release();
    constexpr size_t kMaxShmBytes = 256ull * 1024ull * 1024ull; // 256 MB safety cap
    if (sizeBytes == 0 || sizeBytes > kMaxShmBytes) return false;
#ifdef _WIN32
    std::wstring wname(mapName.begin(), mapName.end());
    DWORD hi = static_cast<DWORD>((sizeBytes >> 32) & 0xFFFFFFFFu);
    DWORD lo = static_cast<DWORD>(sizeBytes & 0xFFFFFFFFu);
    mapHandle = CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, hi, lo, wname.c_str());
    if (!mapHandle) return false;
    ptr = MapViewOfFile(mapHandle, FILE_MAP_ALL_ACCESS, 0, 0, sizeBytes);
    if (!ptr) {
      CloseHandle(mapHandle);
      mapHandle = nullptr;
      return false;
    }
#else
    ptr = std::calloc(1, sizeBytes);
    if (!ptr) return false;
#endif
    name = mapName;
    byteSize = sizeBytes;
    return true;
  }

  void release() {
#ifdef _WIN32
    if (ptr) {
      UnmapViewOfFile(ptr);
      ptr = nullptr;
    }
    if (mapHandle) {
      CloseHandle(mapHandle);
      mapHandle = nullptr;
    }
#else
    if (ptr) {
      std::free(ptr);
      ptr = nullptr;
    }
#endif
    name.clear();
    byteSize = 0;
  }

  SharedBuffer() = default;
  SharedBuffer(const SharedBuffer&) = delete;
  SharedBuffer& operator=(const SharedBuffer&) = delete;

  SharedBuffer(SharedBuffer&& other) noexcept
      : name(std::move(other.name)),
        byteSize(other.byteSize),
        ptr(other.ptr)
#ifdef _WIN32
        , mapHandle(other.mapHandle)
#endif
  {
    other.byteSize = 0;
    other.ptr = nullptr;
#ifdef _WIN32
    other.mapHandle = nullptr;
#endif
  }

  SharedBuffer& operator=(SharedBuffer&& other) noexcept {
    if (this != &other) {
      release();
      name = std::move(other.name);
      byteSize = other.byteSize;
      ptr = other.ptr;
      other.byteSize = 0;
      other.ptr = nullptr;
#ifdef _WIN32
      mapHandle = other.mapHandle;
      other.mapHandle = nullptr;
#endif
    }
    return *this;
  }

  ~SharedBuffer() { release(); }
};

// ---------------------------------------------------------------------------
// Optional OpenFX C-ABI Host Suites (active when VEGACUT_ENABLE_OFX_SDK=ON)
// ---------------------------------------------------------------------------
#ifdef VEGACUT_HAS_OFX_SDK
struct OfxPropertyBag {
  std::map<std::string, std::vector<void*>> ptrs;
  std::map<std::string, std::vector<std::string>> strings;
  std::map<std::string, std::vector<double>> doubles;
  std::map<std::string, std::vector<int>> ints;
};

static OfxPropertyBag g_hostPropertyBag;
static OfxPropertySuiteV1 g_ofxPropertySuite{};
static OfxMemorySuiteV1 g_ofxMemorySuite{};
static OfxImageEffectSuiteV1 g_ofxImageEffectSuite{};
static bool g_ofxSuitesReady = false;

static OfxPropertyBag* asBag(OfxPropertySetHandle h) {
  return reinterpret_cast<OfxPropertyBag*>(h);
}

static OfxStatus bagPropSetPointer(OfxPropertySetHandle h, const char* prop, int idx, void* val) {
  if (!h || !prop || idx < 0) return kOfxStatErrBadHandle;
  auto& vec = asBag(h)->ptrs[prop];
  if (static_cast<size_t>(idx) >= vec.size()) vec.resize(static_cast<size_t>(idx) + 1, nullptr);
  vec[static_cast<size_t>(idx)] = val;
  return kOfxStatOK;
}

static OfxStatus bagPropGetPointer(OfxPropertySetHandle h, const char* prop, int idx, void** val) {
  if (!h || !prop || !val || idx < 0) return kOfxStatErrBadHandle;
  auto it = asBag(h)->ptrs.find(prop);
  if (it == asBag(h)->ptrs.end() || static_cast<size_t>(idx) >= it->second.size()) return kOfxStatErrUnknown;
  *val = it->second[static_cast<size_t>(idx)];
  return kOfxStatOK;
}

static OfxStatus bagPropSetString(OfxPropertySetHandle h, const char* prop, int idx, const char* val) {
  if (!h || !prop || idx < 0) return kOfxStatErrBadHandle;
  auto& vec = asBag(h)->strings[prop];
  if (static_cast<size_t>(idx) >= vec.size()) vec.resize(static_cast<size_t>(idx) + 1);
  vec[static_cast<size_t>(idx)] = val ? val : "";
  return kOfxStatOK;
}

static OfxStatus bagPropGetString(OfxPropertySetHandle h, const char* prop, int idx, char** val) {
  if (!h || !prop || !val || idx < 0) return kOfxStatErrBadHandle;
  auto it = asBag(h)->strings.find(prop);
  if (it == asBag(h)->strings.end() || static_cast<size_t>(idx) >= it->second.size()) return kOfxStatErrUnknown;
  *val = const_cast<char*>(it->second[static_cast<size_t>(idx)].c_str());
  return kOfxStatOK;
}

static OfxStatus bagPropSetDouble(OfxPropertySetHandle h, const char* prop, int idx, double val) {
  if (!h || !prop || idx < 0) return kOfxStatErrBadHandle;
  auto& vec = asBag(h)->doubles[prop];
  if (static_cast<size_t>(idx) >= vec.size()) vec.resize(static_cast<size_t>(idx) + 1, 0.0);
  vec[static_cast<size_t>(idx)] = val;
  return kOfxStatOK;
}

static OfxStatus bagPropGetDouble(OfxPropertySetHandle h, const char* prop, int idx, double* val) {
  if (!h || !prop || !val || idx < 0) return kOfxStatErrBadHandle;
  auto it = asBag(h)->doubles.find(prop);
  if (it == asBag(h)->doubles.end() || static_cast<size_t>(idx) >= it->second.size()) return kOfxStatErrUnknown;
  *val = it->second[static_cast<size_t>(idx)];
  return kOfxStatOK;
}

static OfxStatus bagPropSetInt(OfxPropertySetHandle h, const char* prop, int idx, int val) {
  if (!h || !prop || idx < 0) return kOfxStatErrBadHandle;
  auto& vec = asBag(h)->ints[prop];
  if (static_cast<size_t>(idx) >= vec.size()) vec.resize(static_cast<size_t>(idx) + 1, 0);
  vec[static_cast<size_t>(idx)] = val;
  return kOfxStatOK;
}

static OfxStatus bagPropGetInt(OfxPropertySetHandle h, const char* prop, int idx, int* val) {
  if (!h || !prop || !val || idx < 0) return kOfxStatErrBadHandle;
  auto it = asBag(h)->ints.find(prop);
  if (it == asBag(h)->ints.end() || static_cast<size_t>(idx) >= it->second.size()) return kOfxStatErrUnknown;
  *val = it->second[static_cast<size_t>(idx)];
  return kOfxStatOK;
}

static OfxStatus bagPropSetPointerN(OfxPropertySetHandle h, const char* prop, int count, void* const* vals) {
  if (!h || !prop || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) bagPropSetPointer(h, prop, i, vals[i]);
  return kOfxStatOK;
}

static OfxStatus bagPropSetStringN(OfxPropertySetHandle h, const char* prop, int count, const char* const* vals) {
  if (!h || !prop || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) bagPropSetString(h, prop, i, vals[i]);
  return kOfxStatOK;
}

static OfxStatus bagPropSetDoubleN(OfxPropertySetHandle h, const char* prop, int count, const double* vals) {
  if (!h || !prop || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) bagPropSetDouble(h, prop, i, vals[i]);
  return kOfxStatOK;
}

static OfxStatus bagPropSetIntN(OfxPropertySetHandle h, const char* prop, int count, const int* vals) {
  if (!h || !prop || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) bagPropSetInt(h, prop, i, vals[i]);
  return kOfxStatOK;
}

static OfxStatus bagPropGetPointerN(OfxPropertySetHandle h, const char* prop, int count, void** vals) {
  if (!h || !prop || !vals || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) {
    auto st = bagPropGetPointer(h, prop, i, &vals[i]);
    if (st != kOfxStatOK) return st;
  }
  return kOfxStatOK;
}

static OfxStatus bagPropGetStringN(OfxPropertySetHandle h, const char* prop, int count, char** vals) {
  if (!h || !prop || !vals || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) {
    auto st = bagPropGetString(h, prop, i, &vals[i]);
    if (st != kOfxStatOK) return st;
  }
  return kOfxStatOK;
}

static OfxStatus bagPropGetDoubleN(OfxPropertySetHandle h, const char* prop, int count, double* vals) {
  if (!h || !prop || !vals || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) {
    auto st = bagPropGetDouble(h, prop, i, &vals[i]);
    if (st != kOfxStatOK) return st;
  }
  return kOfxStatOK;
}

static OfxStatus bagPropGetIntN(OfxPropertySetHandle h, const char* prop, int count, int* vals) {
  if (!h || !prop || !vals || count < 0) return kOfxStatErrBadHandle;
  for (int i = 0; i < count; ++i) {
    auto st = bagPropGetInt(h, prop, i, &vals[i]);
    if (st != kOfxStatOK) return st;
  }
  return kOfxStatOK;
}

static OfxStatus bagPropReset(OfxPropertySetHandle h, const char* prop) {
  if (!h || !prop) return kOfxStatErrBadHandle;
  auto* b = asBag(h);
  b->ptrs.erase(prop);
  b->strings.erase(prop);
  b->doubles.erase(prop);
  b->ints.erase(prop);
  return kOfxStatOK;
}

static OfxStatus bagPropGetDimension(OfxPropertySetHandle h, const char* prop, int* count) {
  if (!h || !prop || !count) return kOfxStatErrBadHandle;
  auto* b = asBag(h);
  if (auto it = b->strings.find(prop); it != b->strings.end()) { *count = static_cast<int>(it->second.size()); return kOfxStatOK; }
  if (auto it = b->doubles.find(prop); it != b->doubles.end()) { *count = static_cast<int>(it->second.size()); return kOfxStatOK; }
  if (auto it = b->ints.find(prop); it != b->ints.end()) { *count = static_cast<int>(it->second.size()); return kOfxStatOK; }
  if (auto it = b->ptrs.find(prop); it != b->ptrs.end()) { *count = static_cast<int>(it->second.size()); return kOfxStatOK; }
  *count = 0;
  return kOfxStatErrUnknown;
}

static OfxStatus hostMemoryAlloc(void* /*handle*/, size_t nBytes, void** allocatedData) {
  constexpr size_t kMaxAlloc = 256ull * 1024ull * 1024ull;
  if (!allocatedData || nBytes > kMaxAlloc) return kOfxStatErrMemory;
  *allocatedData = std::malloc(nBytes == 0 ? 1 : nBytes);
  return *allocatedData ? kOfxStatOK : kOfxStatErrMemory;
}

static OfxStatus hostMemoryFree(void* allocatedData) {
  if (!allocatedData) return kOfxStatErrBadHandle;
  std::free(allocatedData);
  return kOfxStatOK;
}

static OfxPropertyBag g_effectProps;
static OfxPropertyBag g_clipProps;
static OfxPropertyBag g_imageProps;

static OfxStatus ofxGetPropertySet(OfxImageEffectHandle /*effect*/, OfxPropertySetHandle* propHandle) {
  if (!propHandle) return kOfxStatErrBadHandle;
  *propHandle = reinterpret_cast<OfxPropertySetHandle>(&g_effectProps);
  return kOfxStatOK;
}

static OfxStatus ofxClipDefine(OfxImageEffectHandle /*effect*/, const char* /*name*/, OfxPropertySetHandle* propHandle) {
  if (propHandle) *propHandle = reinterpret_cast<OfxPropertySetHandle>(&g_clipProps);
  return kOfxStatOK;
}

static OfxStatus ofxClipGetHandle(OfxImageEffectHandle /*effect*/, const char* /*name*/, OfxImageClipHandle* clip, OfxPropertySetHandle* propHandle) {
  if (clip) *clip = reinterpret_cast<OfxImageClipHandle>(&g_clipProps);
  if (propHandle) *propHandle = reinterpret_cast<OfxPropertySetHandle>(&g_clipProps);
  return kOfxStatOK;
}

static OfxStatus ofxClipGetPropertySet(OfxImageClipHandle /*clip*/, OfxPropertySetHandle* propHandle) {
  if (!propHandle) return kOfxStatErrBadHandle;
  *propHandle = reinterpret_cast<OfxPropertySetHandle>(&g_clipProps);
  return kOfxStatOK;
}

static OfxStatus ofxClipGetImage(OfxImageClipHandle /*clip*/, OfxTime /*time*/, const OfxRectD* /*region*/, OfxPropertySetHandle* imageHandle) {
  if (!imageHandle) return kOfxStatErrBadHandle;
  *imageHandle = reinterpret_cast<OfxPropertySetHandle>(&g_imageProps);
  return kOfxStatOK;
}

static OfxStatus ofxClipReleaseImage(OfxPropertySetHandle /*imageHandle*/) {
  return kOfxStatOK;
}

static int ofxAbort(OfxImageEffectHandle /*effect*/) {
  return 0;
}

static OfxStatus ofxImageMemoryAlloc(OfxImageEffectHandle /*instance*/, size_t nBytes, OfxImageMemoryHandle* memHandle) {
  if (!memHandle) return kOfxStatErrBadHandle;
  void* ptr = nullptr;
  auto st = hostMemoryAlloc(nullptr, nBytes, &ptr);
  if (st == kOfxStatOK) *memHandle = reinterpret_cast<OfxImageMemoryHandle>(ptr);
  return st;
}

static OfxStatus ofxImageMemoryFree(OfxImageMemoryHandle memHandle) {
  return hostMemoryFree(reinterpret_cast<void*>(memHandle));
}

static OfxStatus ofxImageMemoryLock(OfxImageMemoryHandle memHandle, void** returnedPtr) {
  if (!memHandle || !returnedPtr) return kOfxStatErrBadHandle;
  *returnedPtr = reinterpret_cast<void*>(memHandle);
  return kOfxStatOK;
}

static OfxStatus ofxImageMemoryUnlock(OfxImageMemoryHandle /*memHandle*/) {
  return kOfxStatOK;
}

static void initOfxSuites() {
  if (g_ofxSuitesReady) return;
  g_ofxPropertySuite.propSetPointer = bagPropSetPointer;
  g_ofxPropertySuite.propSetString = bagPropSetString;
  g_ofxPropertySuite.propSetDouble = bagPropSetDouble;
  g_ofxPropertySuite.propSetInt = bagPropSetInt;
  g_ofxPropertySuite.propSetPointerN = bagPropSetPointerN;
  g_ofxPropertySuite.propSetStringN = bagPropSetStringN;
  g_ofxPropertySuite.propSetDoubleN = bagPropSetDoubleN;
  g_ofxPropertySuite.propSetIntN = bagPropSetIntN;
  g_ofxPropertySuite.propGetPointer = bagPropGetPointer;
  g_ofxPropertySuite.propGetString = bagPropGetString;
  g_ofxPropertySuite.propGetDouble = bagPropGetDouble;
  g_ofxPropertySuite.propGetInt = bagPropGetInt;
  g_ofxPropertySuite.propGetPointerN = bagPropGetPointerN;
  g_ofxPropertySuite.propGetStringN = bagPropGetStringN;
  g_ofxPropertySuite.propGetDoubleN = bagPropGetDoubleN;
  g_ofxPropertySuite.propGetIntN = bagPropGetIntN;
  g_ofxPropertySuite.propReset = bagPropReset;
  g_ofxPropertySuite.propGetDimension = bagPropGetDimension;

  g_ofxMemorySuite.memoryAlloc = hostMemoryAlloc;
  g_ofxMemorySuite.memoryFree = hostMemoryFree;

  g_ofxImageEffectSuite.getPropertySet = ofxGetPropertySet;
  g_ofxImageEffectSuite.clipDefine = ofxClipDefine;
  g_ofxImageEffectSuite.clipGetHandle = ofxClipGetHandle;
  g_ofxImageEffectSuite.clipGetPropertySet = ofxClipGetPropertySet;
  g_ofxImageEffectSuite.clipGetImage = ofxClipGetImage;
  g_ofxImageEffectSuite.clipReleaseImage = ofxClipReleaseImage;
  g_ofxImageEffectSuite.abort = ofxAbort;
  g_ofxImageEffectSuite.imageMemoryAlloc = ofxImageMemoryAlloc;
  g_ofxImageEffectSuite.imageMemoryFree = ofxImageMemoryFree;
  g_ofxImageEffectSuite.imageMemoryLock = ofxImageMemoryLock;
  g_ofxImageEffectSuite.imageMemoryUnlock = ofxImageMemoryUnlock;

  auto* hostHandle = reinterpret_cast<OfxPropertySetHandle>(&g_hostPropertyBag);
  bagPropSetString(hostHandle, kOfxPropName, 0, "org.vegacut.studio");
  bagPropSetString(hostHandle, kOfxPropLabel, 0, "VegaCut Studio");
  bagPropSetInt(hostHandle, kOfxImageEffectHostPropIsBackground, 0, 0);
  bagPropSetInt(hostHandle, kOfxImageEffectPropSupportsOverlays, 0, 0);
  bagPropSetInt(hostHandle, kOfxImageEffectPropSupportsMultiResolution, 0, 1);
  bagPropSetInt(hostHandle, kOfxImageEffectPropSupportsTiles, 0, 0);
  bagPropSetInt(hostHandle, kOfxImageEffectPropTemporalClipAccess, 0, 0);
  bagPropSetString(hostHandle, kOfxImageEffectPropSupportedComponents, 0, kOfxImageComponentRGBA);
  bagPropSetString(hostHandle, kOfxImageEffectPropSupportedPixelDepths, 0, kOfxBitDepthByte);
  bagPropSetString(hostHandle, kOfxImageEffectPropSupportedPixelDepths, 1, kOfxBitDepthFloat);
  g_ofxSuitesReady = true;
}

static const void* vegacutOfxFetchSuite(OfxPropertySetHandle /*host*/, const char* suiteName, int suiteVersion) {
  initOfxSuites();
  if (!suiteName) return nullptr;
  if (std::strcmp(suiteName, kOfxPropertySuite) == 0 && suiteVersion == 1) {
    return &g_ofxPropertySuite;
  }
  if (std::strcmp(suiteName, kOfxMemorySuite) == 0 && suiteVersion == 1) {
    return &g_ofxMemorySuite;
  }
  if (std::strcmp(suiteName, kOfxImageEffectSuite) == 0 && suiteVersion == 1) {
    return &g_ofxImageEffectSuite;
  }
  return nullptr;
}

static OfxHost g_ofxHost = {
  reinterpret_cast<OfxPropertySetHandle>(&g_hostPropertyBag),
  vegacutOfxFetchSuite
};
#endif

// ---------------------------------------------------------------------------
// Optional Win32 HWND container window for native plugin GUI editors
// ---------------------------------------------------------------------------
#ifdef _WIN32
static HWND createPluginEditorWindow(const std::string& title, int width, int height) {
  static bool s_classRegistered = false;
  const wchar_t* kClassName = L"VegaCutPluginEditorHost";
  if (!s_classRegistered) {
    WNDCLASSEXW wc{};
    wc.cbSize = sizeof(WNDCLASSEXW);
    wc.lpfnWndProc = DefWindowProcW;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = kClassName;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW + 1);
    if (RegisterClassExW(&wc)) s_classRegistered = true;
  }
  if (!s_classRegistered) return nullptr;
  int wlen = MultiByteToWideChar(CP_UTF8, 0, title.c_str(), -1, nullptr, 0);
  std::wstring wtitle(wlen > 0 ? wlen - 1 : 0, L'\0');
  if (wlen > 1) MultiByteToWideChar(CP_UTF8, 0, title.c_str(), -1, wtitle.data(), wlen);
  int cw = std::clamp(width, 240, 2560);
  int ch = std::clamp(height, 160, 1600);
  return CreateWindowExW(
      WS_EX_TOOLWINDOW,
      kClassName,
      wtitle.c_str(),
      WS_OVERLAPPEDWINDOW | WS_VISIBLE,
      CW_USEDEFAULT,
      CW_USEDEFAULT,
      cw,
      ch,
      nullptr,
      nullptr,
      GetModuleHandleW(nullptr),
      nullptr);
}
#endif

struct PluginClassSummary {
  std::string name;
  std::string category;
};

struct InspectResult {
  bool loaded = false;
  std::string format;
  std::string binaryPath;
  std::string entryPoint;
  std::string pluginIdentifier;
  std::string vendor;
  int ofxPluginCount = 0;
  int vst3ClassCount = 0;
  std::vector<PluginClassSummary> vst3Classes;
  std::string error;
};

struct PluginSession {
  std::string sessionId;
  std::string format;
  std::string binaryPath;
  std::string entryPoint;
  std::string pluginIdentifier;
  int ofxPluginCount = 0;
  int vst3ClassCount = 0;
  bool ofxBootstrapped = false;
  bool vst3FactoryResolved = false;
  bool vst3DspReady = false;
  bool editorAttached = false;
#ifdef VEGACUT_HAS_OFX_SDK
  OfxPlugin* ofxPlugin = nullptr;
#endif
#ifdef VEGACUT_HAS_VST3_SDK
  Steinberg::IPluginFactory* vst3Factory = nullptr;
#ifdef VEGACUT_HAS_VST3_IIDS
  Steinberg::Vst::IComponent* vst3Component = nullptr;
  Steinberg::Vst::IAudioProcessor* vst3Processor = nullptr;
  Steinberg::Vst::IEditController* vst3Controller = nullptr;
  Steinberg::IPlugView* vst3View = nullptr;
  bool vst3ControllerOwned = false;
#endif
#endif
#ifdef _WIN32
  HMODULE handle = nullptr;
  HWND editorHwnd = nullptr;
#else
  void* handle = nullptr;
#endif
  std::map<std::string, double> params;
  SharedBuffer shmBuffer;
};

static std::map<std::string, PluginSession> g_sessions;
static int g_sessionSeq = 1;

static void closeHandle(PluginSession& sess) {
  sess.shmBuffer.release();
#ifdef VEGACUT_HAS_OFX_SDK
  if (sess.ofxPlugin && sess.ofxPlugin->mainEntry && sess.ofxBootstrapped) {
    sess.ofxPlugin->mainEntry(kOfxActionUnload, nullptr, nullptr, nullptr);
  }
  sess.ofxPlugin = nullptr;
#endif
#ifdef VEGACUT_HAS_VST3_SDK
#ifdef VEGACUT_HAS_VST3_IIDS
  if (sess.vst3View) {
    sess.vst3View->removed();
    sess.vst3View->release();
    sess.vst3View = nullptr;
  }
  if (sess.vst3Controller) {
    if (sess.vst3ControllerOwned) sess.vst3Controller->terminate();
    sess.vst3Controller->release();
    sess.vst3Controller = nullptr;
  }
  if (sess.vst3Processor) {
    sess.vst3Processor->setProcessing(false);
    sess.vst3Processor->release();
    sess.vst3Processor = nullptr;
  }
  if (sess.vst3Component) {
    sess.vst3Component->setActive(false);
    sess.vst3Component->terminate();
    sess.vst3Component->release();
    sess.vst3Component = nullptr;
  }
#endif
  if (sess.vst3Factory) {
    sess.vst3Factory->release();
    sess.vst3Factory = nullptr;
  }
#endif
#ifdef _WIN32
  if (sess.editorHwnd) {
    DestroyWindow(sess.editorHwnd);
    sess.editorHwnd = nullptr;
  }
  if (sess.handle) {
    FreeLibrary(sess.handle);
    sess.handle = nullptr;
  }
#else
  if (sess.handle) {
    dlclose(sess.handle);
    sess.handle = nullptr;
  }
#endif
}

template <typename FnPtr>
static FnPtr resolveSymbol(
#ifdef _WIN32
    HMODULE mod,
#else
    void* mod,
#endif
    const char* symbolName) {
#ifdef _WIN32
  return reinterpret_cast<FnPtr>(GetProcAddress(mod, symbolName));
#else
  return reinterpret_cast<FnPtr>(dlsym(mod, symbolName));
#endif
}

static std::string serializeVst3Classes(const std::vector<PluginClassSummary>& classes) {
  std::ostringstream out;
  out << "[";
  for (size_t i = 0; i < classes.size(); ++i) {
    if (i > 0) out << ",";
    out << "{\"name\":\"" << jsonEscape(classes[i].name)
        << "\",\"category\":\"" << jsonEscape(classes[i].category) << "\"}";
  }
  out << "]";
  return out.str();
}

static InspectResult openPluginBinary(const std::string& rawPath, PluginSession* keepSession) {
  InspectResult res;
  fs::path resolved = resolveBinaryInsideBundle(fs::path(rawPath));
  if (resolved.empty()) {
    res.error = "No loadable plugin binary found at path.";
    return res;
  }
  res.binaryPath = resolved.string();

  std::string ext = resolved.extension().string();
  std::transform(ext.begin(), ext.end(), ext.begin(), ::tolower);
  if (ext == ".ofx") res.format = "OFX";
  else if (ext == ".vst3") res.format = "VST3";
  else if (ext == ".vst") res.format = "VST2";
  else res.format = "DLL";

#ifdef _WIN32
  std::wstring wpath = resolved.wstring();
  HMODULE mod = LoadLibraryExW(
      wpath.c_str(),
      nullptr,
      LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS);
  if (!mod) {
    res.error = "LoadLibraryExW failed with Win32 error " + std::to_string(GetLastError());
    return res;
  }
#else
  void* mod = dlopen(resolved.c_str(), RTLD_LAZY | RTLD_LOCAL);
  if (!mod) {
    res.error = std::string(dlerror());
    return res;
  }
#endif

  res.loaded = true;
  bool ofxBootstrapped = false;
  bool vst3FactoryResolved = false;

  using OfxGetCountFn = int (*)();
  if (auto ofxCount = resolveSymbol<OfxGetCountFn>(mod, "OfxGetNumberOfPlugins")) {
    res.format = "OFX";
    res.entryPoint = "OfxGetNumberOfPlugins";
    res.ofxPluginCount = ofxCount();

#ifdef VEGACUT_HAS_OFX_SDK
    initOfxSuites();
    using OfxGetPluginFn = OfxPlugin* (*)(int);
    if (auto getPlugin = resolveSymbol<OfxGetPluginFn>(mod, "OfxGetPlugin")) {
      if (res.ofxPluginCount > 0) {
        if (OfxPlugin* plug = getPlugin(0)) {
          if (plug->pluginIdentifier) res.pluginIdentifier = plug->pluginIdentifier;
          if (plug->setHost) {
            plug->setHost(&g_ofxHost);
            ofxBootstrapped = true;
          }
          if (plug->mainEntry && keepSession) {
            plug->mainEntry(kOfxActionLoad, nullptr, nullptr, nullptr);
            plug->mainEntry(kOfxActionDescribe, nullptr, nullptr, nullptr);
            keepSession->ofxPlugin = plug;
          }
        }
      }
    }
#endif
  } else if (auto vst3Entry = resolveSymbol<void* (*)()>(mod, "GetPluginFactory")) {
    res.format = "VST3";
    res.entryPoint = "GetPluginFactory";
#ifdef VEGACUT_HAS_VST3_SDK
    if (auto* factory = static_cast<Steinberg::IPluginFactory*>(vst3Entry())) {
      vst3FactoryResolved = true;
      Steinberg::PFactoryInfo finfo{};
      if (factory->getFactoryInfo(&finfo) == Steinberg::kResultOk) {
        res.vendor = finfo.vendor;
      }
      res.vst3ClassCount = factory->countClasses();
      const int maxEnum = std::min(res.vst3ClassCount, 64);
      int audioClassIdx = -1;
      for (int i = 0; i < maxEnum; ++i) {
        Steinberg::PClassInfo cinfo{};
        if (factory->getClassInfo(i, &cinfo) == Steinberg::kResultOk) {
          if (i == 0) res.pluginIdentifier = cinfo.name;
          if (audioClassIdx < 0 && std::strcmp(cinfo.category, "Audio Module Class") == 0) {
            audioClassIdx = i;
          }
          res.vst3Classes.push_back({cinfo.name, cinfo.category});
        }
      }
      if (keepSession) {
        keepSession->vst3Factory = factory;
#ifdef VEGACUT_HAS_VST3_IIDS
        if (audioClassIdx >= 0) {
          Steinberg::PClassInfo ac{};
          if (factory->getClassInfo(audioClassIdx, &ac) == Steinberg::kResultOk) {
            if (factory->createInstance(ac.cid, Steinberg::Vst::IComponent::iid, reinterpret_cast<void**>(&keepSession->vst3Component)) == Steinberg::kResultOk && keepSession->vst3Component) {
              if (keepSession->vst3Component->initialize(nullptr) == Steinberg::kResultOk) {
                keepSession->vst3Component->queryInterface(Steinberg::Vst::IAudioProcessor::iid, reinterpret_cast<void**>(&keepSession->vst3Processor));
                if (keepSession->vst3Processor) {
                  Steinberg::Vst::ProcessSetup setup{};
                  setup.processMode = Steinberg::Vst::kRealtime;
                  setup.symbolicSampleSize = Steinberg::Vst::kSample32;
                  setup.maxSamplesPerBlock = 1024;
                  setup.sampleRate = 48000.0;
                  keepSession->vst3Processor->setupProcessing(setup);
                  keepSession->vst3Component->setActive(true);
                  keepSession->vst3Processor->setProcessing(true);
                  keepSession->vst3DspReady = true;
                }
                if (keepSession->vst3Component->queryInterface(Steinberg::Vst::IEditController::iid, reinterpret_cast<void**>(&keepSession->vst3Controller)) != Steinberg::kResultOk) {
                  Steinberg::TUID controllerCid{};
                  if (keepSession->vst3Component->getControllerClassId(controllerCid) == Steinberg::kResultOk) {
                    if (factory->createInstance(controllerCid, Steinberg::Vst::IEditController::iid, reinterpret_cast<void**>(&keepSession->vst3Controller)) == Steinberg::kResultOk && keepSession->vst3Controller) {
                      keepSession->vst3Controller->initialize(nullptr);
                      keepSession->vst3ControllerOwned = true;
                    }
                  }
                }
              }
            }
          }
        }
#endif
      } else {
        factory->release();
      }
    }
#else
    (void)vst3Entry;
#endif
  } else if (resolveSymbol<void* (*)()>(mod, "VSTPluginMain")) {
    res.format = "VST2";
    res.entryPoint = "VSTPluginMain";
  } else if (resolveSymbol<void* (*)()>(mod, "main")) {
    res.format = "VST2";
    res.entryPoint = "main";
  } else {
    res.entryPoint = "none";
    res.error = "Library loaded, but no standard OFX/VST3/VST2 entry point was exported.";
  }

  if (keepSession) {
    keepSession->handle = mod;
    keepSession->format = res.format;
    keepSession->binaryPath = res.binaryPath;
    keepSession->entryPoint = res.entryPoint;
    keepSession->pluginIdentifier = res.pluginIdentifier;
    keepSession->ofxPluginCount = res.ofxPluginCount;
    keepSession->vst3ClassCount = res.vst3ClassCount;
    keepSession->ofxBootstrapped = ofxBootstrapped;
    keepSession->vst3FactoryResolved = vst3FactoryResolved;
  } else {
#ifdef _WIN32
    FreeLibrary(mod);
#else
    dlclose(mod);
#endif
  }
  return res;
}

int main() {
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.empty() || line.size() > 65536) continue;
    int id = extractJsonId(line);
    std::string method = extractJsonString(line, "method");

    if (method == "ping") {
      bool hasOfxSdk = false;
      bool hasVst3Sdk = false;
      bool hasVst3Live = false;
      bool hasWin32Hwnd = false;
#ifdef VEGACUT_HAS_OFX_SDK
      hasOfxSdk = true;
#endif
#ifdef VEGACUT_HAS_VST3_SDK
      hasVst3Sdk = true;
#endif
#ifdef VEGACUT_HAS_VST3_IIDS
      hasVst3Live = true;
#endif
#ifdef _WIN32
      hasWin32Hwnd = true;
#endif
      std::cout << "{\"id\":" << id
                << ",\"ok\":true,\"result\":{\"host\":\"vegacut-plugin-host\",\"version\":\"2.3.0\","
                << "\"abi\":[\"OFX\",\"VST3\",\"VST2\"],"
                << "\"ofxSdkBuilt\":" << (hasOfxSdk ? "true" : "false") << ","
                << "\"ofxSuites\":[\"OfxPropertySuiteV1\",\"OfxMemorySuiteV1\",\"OfxImageEffectSuiteV1\"],"
                << "\"vst3SdkBuilt\":" << (hasVst3Sdk ? "true" : "false") << ","
                << "\"vst3LiveDspEnabled\":" << (hasVst3Live ? "true" : "false") << ","
                << "\"sharedMemory\":true,"
                << "\"hwndHost\":" << (hasWin32Hwnd ? "true" : "false") << ","
                << "\"activeSessions\":" << g_sessions.size() << "}}" << std::endl;
    } else if (method == "inspect") {
      std::string p = extractJsonString(line, "path");
      auto r = openPluginBinary(p, nullptr);
      if (r.loaded) {
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{"
                  << "\"loaded\":true,"
                  << "\"format\":\"" << jsonEscape(r.format) << "\","
                  << "\"binaryPath\":\"" << jsonEscape(r.binaryPath) << "\","
                  << "\"entryPoint\":\"" << jsonEscape(r.entryPoint) << "\","
                  << "\"pluginIdentifier\":\"" << jsonEscape(r.pluginIdentifier) << "\","
                  << "\"vendor\":\"" << jsonEscape(r.vendor) << "\","
                  << "\"ofxPluginCount\":" << r.ofxPluginCount << ","
                  << "\"vst3ClassCount\":" << r.vst3ClassCount << ","
                  << "\"vst3Classes\":" << serializeVst3Classes(r.vst3Classes) << ","
                  << "\"note\":\"" << jsonEscape(r.error) << "\"}}" << std::endl;
      } else {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"" << jsonEscape(r.error) << "\"}" << std::endl;
      }
    } else if (method == "load") {
      if (g_sessions.size() >= 32) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Maximum concurrent plugin sessions reached (32).\"}" << std::endl;
        continue;
      }
      std::string p = extractJsonString(line, "path");
      PluginSession sess;
      sess.sessionId = "sess_" + std::to_string(g_sessionSeq++);
      auto r = openPluginBinary(p, &sess);
      if (r.loaded) {
        std::string sid = sess.sessionId;
        g_sessions.emplace(sid, std::move(sess));
        auto& saved = g_sessions.at(sid);
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{"
                  << "\"sessionId\":\"" << saved.sessionId << "\","
                  << "\"format\":\"" << jsonEscape(r.format) << "\","
                  << "\"entryPoint\":\"" << jsonEscape(r.entryPoint) << "\","
                  << "\"pluginIdentifier\":\"" << jsonEscape(r.pluginIdentifier) << "\","
                  << "\"ofxPluginCount\":" << r.ofxPluginCount << ","
                  << "\"vst3ClassCount\":" << r.vst3ClassCount << ","
                  << "\"vst3Classes\":" << serializeVst3Classes(r.vst3Classes) << ","
                  << "\"ofxBootstrapped\":" << (saved.ofxBootstrapped ? "true" : "false") << ","
                  << "\"vst3FactoryResolved\":" << (saved.vst3FactoryResolved ? "true" : "false") << ","
                  << "\"vst3DspReady\":" << (saved.vst3DspReady ? "true" : "false") << "}}" << std::endl;
      } else {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"" << jsonEscape(r.error) << "\"}" << std::endl;
      }
    } else if (method == "alloc-shm") {
      std::string sid = extractJsonString(line, "sessionId");
      size_t bytes = static_cast<size_t>(std::max(0.0, extractJsonDouble(line, "bytes", 0.0)));
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Session not found.\"}" << std::endl;
      } else {
        std::string mapName = "Local\\VegaCutShm_" + sid;
        if (it->second.shmBuffer.allocate(mapName, bytes)) {
          std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"name\":\"" << jsonEscape(mapName)
                    << "\",\"bytes\":" << bytes << "}}" << std::endl;
        } else {
          std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Shared memory allocation failed or exceeded 256 MB cap.\"}" << std::endl;
        }
      }
    } else if (method == "set-param") {
      std::string sid = extractJsonString(line, "sessionId");
      std::string key = extractJsonString(line, "param");
      double val = extractJsonDouble(line, "value", 0.0);
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end() || key.empty()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Invalid sessionId or parameter name.\"}" << std::endl;
      } else {
        it->second.params[key] = std::clamp(val, -100000.0, 100000.0);
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"param\":\"" << jsonEscape(key)
                  << "\",\"value\":" << it->second.params[key] << "}}" << std::endl;
      }
    } else if (method == "get-params") {
      std::string sid = extractJsonString(line, "sessionId");
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Session not found.\"}" << std::endl;
      } else {
        std::ostringstream kv;
        kv << "{";
        bool first = true;
        for (const auto& pair : it->second.params) {
          if (!first) kv << ",";
          first = false;
          kv << "\"" << jsonEscape(pair.first) << "\":" << pair.second;
        }
        kv << "}";
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"params\":" << kv.str() << "}}" << std::endl;
      }
    } else if (method == "process-audio") {
      std::string sid = extractJsonString(line, "sessionId");
      int numSamples = std::clamp(static_cast<int>(extractJsonDouble(line, "numSamples", 256)), 1, 1024);
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Session not found.\"}" << std::endl;
      } else {
        bool dspRan = false;
#ifdef VEGACUT_HAS_VST3_IIDS
        if (it->second.vst3Processor && it->second.shmBuffer.ptr &&
            it->second.shmBuffer.byteSize >= static_cast<size_t>(numSamples) * 2 * sizeof(float)) {
          float* base = reinterpret_cast<float*>(it->second.shmBuffer.ptr);
          float* chans[2] = {base, base + numSamples};
          Steinberg::Vst::AudioBusBuffers bus{};
          bus.numChannels = 2;
          bus.channelBuffers32 = chans;
          Steinberg::Vst::ProcessData data{};
          data.processMode = Steinberg::Vst::kRealtime;
          data.symbolicSampleSize = Steinberg::Vst::kSample32;
          data.numSamples = numSamples;
          data.numInputs = 1;
          data.inputs = &bus;
          data.numOutputs = 1;
          data.outputs = &bus;
          dspRan = (it->second.vst3Processor->process(data) == Steinberg::kResultOk);
        }
#else
        (void)numSamples;
#endif
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"processed\":true,\"dspRan\":"
                  << (dspRan ? "true" : "false") << ",\"format\":\""
                  << jsonEscape(it->second.format) << "\",\"paramCount\":" << it->second.params.size()
                  << ",\"shmBytes\":" << it->second.shmBuffer.byteSize << "}}" << std::endl;
      }
    } else if (method == "process-frame") {
      std::string sid = extractJsonString(line, "sessionId");
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Session not found.\"}" << std::endl;
      } else {
        bool renderRan = false;
#ifdef VEGACUT_HAS_OFX_SDK
        if (it->second.ofxPlugin && it->second.ofxPlugin->mainEntry && it->second.shmBuffer.ptr) {
          bagPropSetPointer(reinterpret_cast<OfxPropertySetHandle>(&g_imageProps), kOfxImagePropData, 0, it->second.shmBuffer.ptr);
          auto st = it->second.ofxPlugin->mainEntry(
              kOfxImageEffectActionRender,
              nullptr,
              reinterpret_cast<OfxPropertySetHandle>(&g_imageProps),
              nullptr);
          renderRan = (st == kOfxStatOK);
        }
#endif
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"processed\":true,\"renderRan\":"
                  << (renderRan ? "true" : "false") << ",\"format\":\""
                  << jsonEscape(it->second.format) << "\",\"paramCount\":" << it->second.params.size()
                  << ",\"shmBytes\":" << it->second.shmBuffer.byteSize << "}}" << std::endl;
      }
    } else if (method == "open-editor") {
      std::string sid = extractJsonString(line, "sessionId");
      auto it = g_sessions.find(sid);
      if (it == g_sessions.end()) {
        std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Session not found.\"}" << std::endl;
      } else {
#ifdef _WIN32
        if (!it->second.editorHwnd) {
          int w = static_cast<int>(extractJsonDouble(line, "width", 640));
          int h = static_cast<int>(extractJsonDouble(line, "height", 420));
          it->second.editorHwnd = createPluginEditorWindow("VegaCut Plugin Editor - " + it->second.format, w, h);
        }
        bool attached = it->second.editorAttached;
#ifdef VEGACUT_HAS_VST3_IIDS
        if (!attached && it->second.editorHwnd && it->second.vst3Controller) {
          if (it->second.vst3View) {
            it->second.vst3View->release();
            it->second.vst3View = nullptr;
          }
          it->second.vst3View = it->second.vst3Controller->createView(Steinberg::Vst::ViewType::kEditor);
          if (it->second.vst3View && it->second.vst3View->isPlatformTypeSupported(Steinberg::kPlatformTypeHWND) == Steinberg::kResultOk) {
            Steinberg::ViewRect vr{};
            if (it->second.vst3View->getSize(&vr) == Steinberg::kResultOk) {
              SetWindowPos(it->second.editorHwnd, nullptr, 0, 0, std::max(240, vr.right - vr.left + 16), std::max(160, vr.bottom - vr.top + 40), SWP_NOMOVE | SWP_NOZORDER);
            }
            if (it->second.vst3View->attached(it->second.editorHwnd, Steinberg::kPlatformTypeHWND) == Steinberg::kResultOk) {
              attached = true;
              it->second.editorAttached = true;
            }
          }
          if (!attached && it->second.vst3View) {
            it->second.vst3View->release();
            it->second.vst3View = nullptr;
          }
        }
#endif
        bool ok = it->second.editorHwnd != nullptr;
        std::cout << "{\"id\":" << id << ",\"ok\":" << (ok ? "true" : "false")
                  << ",\"result\":{\"supported\":true,\"hwndCreated\":" << (ok ? "true" : "false")
                  << ",\"viewAttached\":" << (attached ? "true" : "false") << "}}" << std::endl;
#else
        std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"supported\":false,\"hwndCreated\":false,\"viewAttached\":false,\"note\":\"Native HWND editor windows are only available on Windows builds.\"}}" << std::endl;
#endif
      }
    } else if (method == "unload") {
      std::string sid = extractJsonString(line, "sessionId");
      auto it = g_sessions.find(sid);
      if (it != g_sessions.end()) {
        closeHandle(it->second);
        g_sessions.erase(it);
      }
      std::cout << "{\"id\":" << id << ",\"ok\":true,\"result\":{\"unloaded\":true}}" << std::endl;
    } else {
      std::cout << "{\"id\":" << id << ",\"ok\":false,\"error\":\"Unknown method: " << jsonEscape(method) << "\"}" << std::endl;
    }
  }

  for (auto& pair : g_sessions) {
    closeHandle(pair.second);
  }
  g_sessions.clear();
  return 0;
}

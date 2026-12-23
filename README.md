# Quick note before the rest of the read me

I have no clue how ts works I vibe coded the entire thing so that's why it's open source and explains all the preprocess. Have fun and enjoy and free open source alternative to Sony Vegas Pro!

# VegaCut Studio

**VegaCut Studio** is a free, open-source (**Apache-2.0**), offline-first multi-track non-linear video editor modeled on classic **Sony / MAGIX VEGAS Pro** workflows.

It is designed around **zero cloud dependency, zero AI features, zero accounts, and zero telemetry**: all media decoding, timeline compositing, audio DSP, project storage, and rendering happen strictly on your own machine.

---

## Table of Contents

1. [How the Architecture Works](#1-how-the-architecture-works)
2. [Complete Feature Reference](#2-complete-feature-reference)
3. [How `.veg` Import Works (Full Transparency)](#3-how-veg-import-works-full-transparency)
4. [How the Native C++17 Plugin Host Works (Full Transparency)](#4-how-the-native-c17-plugin-host-works-full-transparency)
5. [How to Install & Compile for Windows](#5-how-to-install--compile-for-windows)
   - [Option A: Build Automatically via GitHub Actions (Easiest)](#option-a-build-automatically-via-github-actions-easiest)
   - [Option B: One-Click Local Windows Build (`build-windows.bat` / `.ps1`)](#option-b-one-click-local-windows-build)
   - [Option C: Manual Step-by-Step Build](#option-c-manual-step-by-step-build)
   - [Option D: Run in a Web Browser / PWA Mode](#option-d-run-in-a-web-browser--pwa-mode)
6. [Exact Transparency: Everything the Installer & Build Scripts Do](#6-exact-transparency-everything-the-installer--build-scripts-do)
7. [Security & Privacy Model](#7-security--privacy-model)
8. [Known Limitations & Honest Disclosures](#8-known-limitations--honest-disclosures)
9. [Project Directory Structure](#9-project-directory-structure)
10. [License](#10-license)

---

## 1. How the Architecture Works

VegaCut Studio combines four cleanly separated layers so it can run both as a standalone offline browser/PWA app and as a full **Windows Desktop `.exe`** packaged via Electron:

```
┌───────────────────────────────────────────────────────────────────┐
│  React 19 + TypeScript + Tailwind UI  (src/components, src/App)   │
│  • Classic dark NLE layout, menus, timeline, dock panels, modals  │
│  • Project state saved locally in IndexedDB (vegacut_studio_db)   │
└───────────────┬───────────────────────────────────┬───────────────┘
                │                                   │
                ▼                                   ▼
┌───────────────────────────────┐   ┌───────────────────────────────┐
│  Local Web Media Engines      │   │  window.vegacutDesktop Bridge │
│  • Canvas 2D Compositor       │   │  (electron/preload.cjs)       │
│  • Web Audio API DSP + Mixer  │   │  Strict allowlist of 9 IPC    │
│  • MediaRecorder / Offline    │   │  methods + getPathForFile     │
│    WAV (Stereo & 5.1) Export  │   └───────────────┬───────────────┘
└───────────────────────────────┘                   │
                                                    ▼
                                ┌───────────────────────────────────┐
                                │  Hardened Electron Main Process   │
                                │  (electron/main.cjs)              │
                                │  • shell: false, sandbox: true    │
                                │  • Path & preset validation       │
                                └─────────┬───────────────┬─────────┘
                                          │               │
                        ┌─────────────────┘               └──────────────────┐
                        ▼                                                    ▼
        ┌───────────────────────────────┐                 ┌─────────────────────────────────┐
        │  FFmpeg & FFprobe Sidecar     │                 │  vegacut-plugin-host.exe v2.3.0 │
        │  resources/bin/ffmpeg.exe     │                 │  (native-host/src/main.cpp)     │
        │  resources/bin/ffprobe.exe    │                 │  • Separate C++17 process       │
        │  • Media probing & proxies    │                 │  • stdio JSON-lines IPC         │
        │  • Multi-track filter_complex │                 │  • LoadLibraryExW safe loading  │
        │    master rendering           │                 │  • OpenFX & VST3 SDK hooks      │
        └───────────────────────────────┘                 └─────────────────────────────────┘
```

### Runtime Flow
- **In a Browser (PWA)**: Media stays in memory / local Object URLs, project metadata saves locally in **IndexedDB** (`vegacut_studio_db`), video playback uses the HTML5 Canvas compositor (`src/engine/compositor.ts`), audio plays through the Web Audio API (`src/engine/audioEngine.ts`), and exports use `MediaRecorder` + `OfflineAudioContext` directly in the browser.
- **In the Windows Desktop App (`.exe`)**: Vite compiles the UI into `dist/` using `base: './'` so it loads completely offline from `file://` via Electron (`electron/main.cjs`). When native rendering or plugin scanning is requested, the renderer calls typed methods on `window.vegacutDesktop`, which safely invokes `ffmpeg.exe`, `ffprobe.exe`, or `vegacut-plugin-host.exe` inside Electron's main process.

---

## 2. Complete Feature Reference

### Timeline & Editing
- Multi-track **Video**, **Audio**, **Adjustment**, and **Submix Audio Bus** tracks
- Undo / Redo history (`Ctrl+Z` / `Ctrl+Y`)
- Split at playhead (`S`), Delete (`Del`), Ripple Delete (`Shift+Del`)
- Snapping (`F8`) and Auto Ripple mode
- Event Grouping (`G`) & Ungrouping (`U`)
- Timeline Markers (`M`), Loop Regions, Text / Title Events, and Fit Timeline (`Shift+F`)
- Playback speed control, reverse playback, clip opacity, and optional **Optical Flow** frame interpolation on native FFmpeg renders (uses FFmpeg `minterpolate` when `speed < 0.99`)
- **Trimmer**, **Event Inspector**, **Project Media**, **Media Generators**, and customizable **Keyboard Shortcuts**
- **Multicam Live Switcher Grid** & **Waveform Auto-Sync** (`src/components/MulticamModal.tsx`)
- **Scripting & Timeline Macros** (`src/components/ScriptRunnerModal.tsx`): Close Timeline Gaps, Normalize Clip Audio Gain (0 dB), Insert Scene Markers (Every 4s), Apply Cinema Contrast Look, Reset Fades, and Export Bundle

### Color Grading, Scopes & LUTs
- **3-Way Color Wheels** (Lift, Gamma, Gain with RGB + master), Exposure, Contrast, Saturation, Temperature, Tint, Highlights, and Shadows
- **Color Curves Editor** (`src/components/ColorCurvesEditor.tsx`)
- **7 Built-in LUT Presets**: None (Bypass), Cinema Teal & Orange, Bleach Bypass, Kodak Warm Print, Noir Monochrome, 1970s Fade, Broadcast Rec.709 Punch
- **4 Real-time Video Scopes** (`src/components/VideoScopesPanel.tsx`): RGB Parade, Waveform, Histogram, Vectorscope

### Built-in Video FX Catalog (20 Effects)
| Category | Effects |
| --- | --- |
| **Color** | Brightness & Contrast, HSL Adjust, Sepia Tone, Black & White, Deflicker, Broadcast Safe Limiter (Rec.709 16–235 clamp) |
| **Blur & Sharpen** | Gaussian Blur, Unsharp Mask, Directional Motion Blur |
| **Stylize** | Soft Glow, Invert Colors, Pixelate, Film Grain, Mirror, Chromatic Aberration (RGB Split) |
| **Keying & Framing** | Vignette, Cinema Letterbox, Chroma Keyer, Lens Distortion, Video Stabilize |

### Built-in Transitions Catalog (14 Transitions)
- **Dissolves**: Cut (None), Crossfade, Film Dissolve, Additive Dissolve
- **Pushes**: Push Left, Push Right, Push Up, Push Down
- **Wipes**: Linear Wipe Left, Linear Wipe Right, Iris Circle
- **Creative**: Zoom Reveal, White Flash, Dip to Black

### Audio Engine, Metering & Built-in Audio FX (8 Effects)
- **Web Audio Mixing Engine** (`src/engine/audioEngine.ts`) with track volume/pan/mute, submix routing, playback-rate-aware scheduling, and offline fade/envelope rendering
- **ITU-R BS.1770 K-Weighted Loudness Metering** (`src/components/MasterMixer.tsx`):
  - Two-stage K-weighting pre-filter (high-shelf + RLB high-pass)
  - Live **Momentary LUFS (`M`)**, **Integrated LUFS (`I`)** with `-70 LUFS` absolute gating (click to reset), L/R peak meters, and True Peak dB readout
- **5.1 Surround Panner** (`src/components/SurroundPanner.tsx`) & true **6-channel (L, R, C, LFE, Ls, Rs) offline WAV export**
- **8 Built-in Audio FX**:
  1. Track EQ (3-Band: 120 Hz, 1 kHz, 6 kHz)
  2. Track Compressor (threshold, ratio, attack, release)
  3. High-Pass Filter
  4. Low-Pass Filter
  5. Stereo Delay / Echo
  6. Warm Saturation (harmonic waveshaper drive)
  7. De-Noise (Rumble & Hiss: offline high-pass, low-pass, and gentle dynamics)
  8. De-Reverb & Clarity (420 Hz room mud cut, 5 kHz air boost, tightness)

### Import & Export Formats

**Browser / Built-in Formats (`src/utils/mediaFormats.ts`)**
- **Video Exports**: WebM (VP9 / Opus), WebM (VP8 / Vorbis), MP4 (H.264 / AAC — when supported by the browser/Electron encoder; falls back to WebM otherwise)
- **Audio Exports**: Wave PCM stereo (`.wav`), 5.1 Surround 6-channel WAV (`.wav`)
- **Image & Interchange Exports**: PNG Frame Snapshot (`.png`), SubRip Subtitles (`.srt`), CMX 3600 EDL (`.edl`), Final Cut / DaVinci XML (`.fcpxml`), VegaCut Project File (`.ovp`), Disc Chapter Markers (`FFMETADATA1` `.txt`)
- **Resolution Templates**: UHD 4K (29.97 / 60 fps), QHD 1440p, HD 1080p (23.976 / 30 / 60 fps), HD 720p, Vertical 9:16 (1080×1920), Square 1:1 (1080×1080), plus custom dimensions and **Batch Render Queue**
- **Timeline Interchange Imports**: `.ovp`, `.json`, `.edl`, `.srt`, `.xml`, `.fcpxml`, and `.veg` (see Section 3)

**Native Windows FFmpeg Export Presets (12 Allowlisted Presets in `electron/main.cjs`)**
| Preset ID | Format | FFmpeg Video Encoder | FFmpeg Audio Encoder |
| --- | --- | --- | --- |
| `prores-422-hq` | `.mov` | `prores_ks` (profile 3, `yuv422p10le`) | `pcm_s24le` |
| `prores-4444` | `.mov` | `prores_ks` (profile 4, `yuva444p10le`) | `pcm_s24le` |
| `dnxhr-sq` | `.mov` | `dnxhd` (`dnxhr_sq`, `yuv422p`) | `pcm_s24le` |
| `h264-nvenc` | `.mp4` | `h264_nvenc` (GPU, VBR, `p5`) | `aac` 256k |
| `h264-x264` | `.mp4` | `libx264` (CRF 18, `medium`) | `aac` 256k |
| `hevc-nvenc` | `.mp4` | `hevc_nvenc` (GPU, `p5`) | `aac` 256k |
| `hevc-x265` | `.mp4` | `libx265` (CRF 20, `medium`) | `aac` 256k |
| `av1-svt` | `.mkv` | `libsvtav1` (CRF 26, preset 6) | `libopus` 192k |
| `mpeg2-dvd` | `.mpg` | `-target ntsc-dvd` (`yuv420p`) | `ac3` 192k / 48 kHz |
| `bluray-h264` | `.m2ts` | `libx264` (`-bluray-compat 1`, CRF 18) | `ac3` 448k / 48 kHz |
| `flac-lossless` | `.flac` | Audio only (`-vn`) | `flac` (`s32`) |
| `bwf-wav` | `.wav` | Audio only (`-vn`) | `pcm_s24le` |

*(For `mpeg2-dvd`, conflicting `-vf scale` and `-r` flags are automatically skipped so FFmpeg's `ntsc-dvd` target rules are respected. Multi-clip audio mixes append `apad=whole_dur=...` so the audio track always matches the timeline duration.)*

---

## 3. How `.veg` Import Works (Full Transparency)

Sony/MAGIX VEGAS `.veg` files use a proprietary, unpublished binary schema wrapped in Microsoft's **OLE2 Compound File Binary Format (CFBF)**. Because MAGIX does not publish the internal layout of timeline cuts, keyframes, or FX parameters, VegaCut Studio handles `.veg` files transparently in `src/utils/vegParser.ts`:

1. **Verifies the OLE2 CFBF signature** (`D0 CF 11 E0 A1 B1 1A E1`), reads the header version (`majorVersion`, `minorVersion`) and sector size.
2. **Walks the FAT & Directory Entry table** (cycle-guarded, up to 128 directory entries) to list internal storages and streams (`Root Entry`, stream names, byte sizes).
3. **Scans up to 32 MB** of the file for printable UTF-16LE and ASCII strings containing:
   - Windows/UNC media file paths matching common video/audio/image extensions (up to 200 unique refs)
   - Readable SMPTE timecodes (`HH:MM:SS:FF` / `HH:MM:SS;FF`, up to 64 unique values)
4. **Creates offline relinkable media placeholders** in the Project Media bin and displays the parsed version, stream count, and timecodes found.

It **does not** reconstruct exact proprietary cut positions, speed envelopes, keyframes, or plugin parameter blobs from `.veg` binaries. For exact round-trip timeline cuts, export your project as **`.edl` (CMX 3600)** or **`.fcpxml` / `.xml`**.

---

## 4. How the Native C++17 Plugin Host Works (Full Transparency)

`vegacut-plugin-host.exe` (**v2.3.0**, source in `native-host/src/main.cpp` and `native-host/CMakeLists.txt`) runs as a **separate C++17 child process** so a buggy third-party plugin DLL cannot crash the main editor UI.

- **IPC Protocol**: Line-delimited JSON over `stdin` / `stdout` (max line length `65,536` bytes).
- **Supported RPC Methods** (10 total):
  - `ping` — Reports host version (`2.3.0`), ABIs (`OFX`, `VST3`, `VST2`), SDK build flags (`ofxSdkBuilt`, `vst3SdkBuilt`, `vst3LiveDspEnabled`), shared-memory & Win32 HWND availability, and active session count
  - `inspect` — Safely loads and probes plugin entry points (`OfxGetNumberOfPlugins`, `GetPluginFactory`, `VSTPluginMain`)
  - `load` / `unload` — Manages plugin sessions (capped at 32 simultaneous sessions)
  - `alloc-shm` — Allocates cross-platform shared-memory buffers (Win32 `CreateFileMappingW` / `MapViewOfFile`, capped at 256 MB)
  - `set-param` / `get-params` — Reads and updates clamped parameter maps
  - `process-audio` — Dispatches float32 stereo audio DSP calls (VST3 `IComponent` / `IAudioProcessor` when built with full SDK IIDs)
  - `process-frame` — Invokes the OpenFX render hook (`kOfxImageEffectActionRender`)
  - `open-editor` — Creates a Win32 `HWND` container using UTF-8-to-UTF-16 (`MultiByteToWideChar`) title conversion and attaches VST3 `IEditController` / `IPlugView` (releasing `IPlugView*` cleanly if attach fails or recreates)
- **OpenFX Suites Implemented**: `OfxPropertySuiteV1`, `OfxMemorySuiteV1`, and `OfxImageEffectSuiteV1` in-memory suites covering `kOfxActionLoad`, `kOfxActionDescribe`, `kOfxImageEffectActionRender`, and `kOfxActionUnload`.
- **Optional CMake SDK Flags**:
  - `-DVEGACUT_ENABLE_OFX_SDK=ON -DOFX_SDK_DIR=<path-to-openfx/include>` (defines `VEGACUT_HAS_OFX_SDK=1`)
  - `-DVEGACUT_ENABLE_VST3_SDK=ON -DVST3_SDK_DIR=<path-to-vst3sdk>` (defines `VEGACUT_HAS_VST3_SDK=1`, and automatically compiles `coreiids.cpp`, `funknown.cpp`, and `vstinitiids.cpp` defining `VEGACUT_HAS_VST3_IIDS=1` when those files are present)
- **Windows DLL Loading**: Uses `LoadLibraryExW` with `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS` and links `user32`, `kernel32`, and `ole32` on Windows (`dl` on POSIX).
- **Default Scanned Plugin Folders (Windows)**:
  - `C:\Program Files\Common Files\OFX\Plugins`
  - `C:\Program Files\Common Files\VST3`
  - `C:\Program Files\VSTPlugins`
  - `C:\Program Files\Steinberg\VSTPlugins`
  - Equivalent `Program Files (x86)` paths
  - Plus any custom folders you explicitly approve through the in-app folder picker

---

## 5. How to Install & Compile for Windows

### Option A: Build Automatically via GitHub Actions (Easiest — No Local Tools Needed)

This repository includes `.github/workflows/build-windows.yml`, which builds on GitHub's `windows-latest` runner:

1. Push this project to a GitHub repository.
2. Open the repository on GitHub and click the **Actions** tab.
3. Select **Build Windows EXE** (triggers automatically on pushes to `main` / `master`, or click **Run workflow** manually).
4. Wait for the build to finish with a green checkmark.
5. Open the completed run, scroll to **Artifacts**, and download **`VegaCut-Studio-Windows-x64`** — it contains the compiled installer and portable `.exe` from `release/*.exe`.

---

### Option B: One-Click Local Windows Build

#### Prerequisites (Windows 10 / 11 x64)
Open **PowerShell** and install:
```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Kitware.CMake
winget install Microsoft.VisualStudio.2022.BuildTools
```
During the **Visual Studio 2022 Build Tools** installation (or via the Visual Studio Installer afterward), select **"Desktop development with C++"**. Close and reopen your terminal afterward so the tools are on your `PATH`.

*(You do **not** need to install FFmpeg or download the OpenFX / VST3 SDKs manually unless you want to — the build scripts handle them automatically.)*

#### Run the Build Script
Inside the project folder:
- **Command Prompt / Explorer**: double-click or run `build-windows.bat`
- **PowerShell**:
  ```powershell
  .\build-windows.ps1
  ```
  If Windows execution policy blocks PowerShell scripts:
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\build-windows.ps1
  ```

When finished, look in **`release\`** for:
- **NSIS Installer** (`.exe`, custom install directory, desktop shortcut enabled)
- **Portable Executable** (`.exe`, runs directly without installing)

---

### Option C: Manual Step-by-Step Build

If you prefer to run every command yourself without using the wrapper scripts:

```powershell
# 1. Install dependencies & Electron packaging tools
npm install
npm install -D electron electron-builder

# 2. Place FFmpeg & FFprobe in resources\bin\
#    (Install via `winget install Gyan.FFmpeg` and copy ffmpeg.exe + ffprobe.exe here,
#     or download the official Gyan.dev static zip listed in Section 6.)
New-Item -ItemType Directory -Force -Path "resources\bin"

# 3. (Optional) Clone official OpenFX & VST3 SDK headers
New-Item -ItemType Directory -Force -Path "native-host\third_party"
git clone --depth 1 https://github.com/AcademySoftwareFoundation/openfx.git native-host\third_party\openfx
git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/steinbergmedia/vst3sdk.git native-host\third_party\vst3sdk

# 4. Configure and compile the native C++17 plugin host
$ofxDir = (Resolve-Path "native-host\third_party\openfx\include").Path
$vstDir = (Resolve-Path "native-host\third_party\vst3sdk").Path
cmake -S native-host -B native-host\build -DVEGACUT_ENABLE_OFX_SDK=ON "-DOFX_SDK_DIR=$ofxDir" -DVEGACUT_ENABLE_VST3_SDK=ON "-DVST3_SDK_DIR=$vstDir"
cmake --build native-host\build --config Release
Copy-Item -Force "native-host\build\Release\vegacut-plugin-host.exe" "resources\bin\vegacut-plugin-host.exe"

# 5. Build the Vite frontend (into dist/) and package Windows .exe (into release/)
npm run electron:build
```

To launch the app in desktop development mode without packaging an installer:
```powershell
npm run build
npm run electron:dev
```

---

### Option D: Run in a Web Browser / PWA Mode

```bash
npm install
npm run dev       # Local dev server on port 3000
npm run build     # Production static build in dist/
npm run preview   # Preview the production build locally
```

*(Browser mode does not have access to local FFmpeg/FFprobe binaries or Windows `.ofx`/`.vst3`/`.dll` plugins.)*

---

## 6. Exact Transparency: Everything the Installer & Build Scripts Do

Nothing is hidden or obfuscated during setup. Here is the exact action performed at every step of **`build-windows.bat`**, **`build-windows.ps1`**, and **`.github/workflows/build-windows.yml`**:

| Step | Exact Action | Source / External URL | Destination on Your PC |
| --- | --- | --- | --- |
| **1. `npm install`** | Installs the JavaScript/TypeScript packages declared in `package.json` (React 19, Vite 8, Tailwind 4, Lucide icons, TypeScript, etc.) | Standard npm registry (`registry.npmjs.org`) | `./node_modules/` |
| **2. Electron tools** | Runs `npm install -D electron electron-builder` so the Windows runtime and NSIS/portable packager are available (not bundled in `package.json` to keep web installs light) | Standard npm registry (`registry.npmjs.org`) | `./node_modules/` |
| **3. FFmpeg & FFprobe** | First checks if `resources\bin\ffmpeg.exe` and `ffprobe.exe` already exist. If not, copies them from your system `PATH` (`where ffmpeg` / `where ffprobe`). If still missing, downloads the static Windows essentials archive, extracts **only** `ffmpeg.exe` and `ffprobe.exe`, then deletes the temp zip & extract folder. | `https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip` | `./resources/bin/ffmpeg.exe` and `./resources/bin/ffprobe.exe` |
| **4. Plugin SDK headers** | If `git` is installed and you have not set `OFX_SDK_DIR` / `VST3_SDK_DIR`, performs shallow (`--depth 1`) clones of the official open-source SDK repositories. Skipped gracefully if `git` is missing or folders already exist. | `https://github.com/AcademySoftwareFoundation/openfx.git` and `https://github.com/steinbergmedia/vst3sdk.git` | `./native-host/third_party/openfx/` and `./native-host/third_party/vst3sdk/` |
| **5. Native Host compile** | If `cmake` is available, compiles `native-host/src/main.cpp` (plus VST3 IID sources if present) in `Release` mode using MSVC (`user32`, `kernel32`, `ole32`). Copies the compiled executable next to FFmpeg. Skipped with a warning if CMake is missing. | Local compiler (zero network calls) | `./native-host/build/Release/vegacut-plugin-host.exe` → copied to `./resources/bin/vegacut-plugin-host.exe` |
| **6. App bundle & EXE** | Runs `npm run electron:build` (`npm run build && electron-builder --win`). Vite outputs static HTML/JS/CSS into `dist/`. `electron-builder` packages `dist/`, `electron/main.cjs`, `electron/preload.cjs`, and `package.json` into the app archive, copies `resources/bin/**/*` into the app's `resources/bin/` directory (`extraResources`), and generates both **NSIS installer** and **portable `.exe`** for Windows `x64`. | Local Electron binary cache (downloaded once by `electron-builder` if not cached) | `./release/` |

### Building 100% Offline (Air-Gapped Build)
If you want the build scripts to make **zero** downloads for FFmpeg or SDKs:
1. Pre-place `ffmpeg.exe` and `ffprobe.exe` inside `resources\bin\`.
2. Either pre-populate `native-host\third_party\openfx` and `native-host\third_party\vst3sdk`, **or** point environment variables `OFX_SDK_DIR` and `VST3_SDK_DIR` to existing local copies.

### What the Generated NSIS Installer Does on End-User PCs
Per `electron-builder.json`:
- **App ID**: `org.vegacut.studio`
- **Product Name**: `VegaCut Studio`
- **Installer Mode**: `oneClick: false` (shows the setup wizard so you can review and control installation)
- **Install Directory**: `allowToChangeInstallationDirectory: true`
- **Shortcut**: `createDesktopShortcut: true`
- **Bundled Binaries**: Places `ffmpeg.exe`, `ffprobe.exe`, and `vegacut-plugin-host.exe` inside the app's `resources\bin\` folder (no system `PATH` edits, no registry drivers, no background services, no auto-updaters).
- **App User Data at Runtime**: Proxies generated by FFmpeg are written to Electron's standard `userData\proxies` folder (`%APPDATA%\VegaCut Studio\proxies` on Windows). Timeline projects saved in the UI are stored locally in IndexedDB (`vegacut_studio_db`) or wherever you explicitly export `.ovp` files.

### Note on `package.json` Dependency `@google/genai`
`@google/genai` appears in `package.json` only because of the starter web environment template; VegaCut Studio does **not** import or call any AI, LLM, or cloud APIs anywhere in the app source code.

---

## 7. Security & Privacy Model

- **Renderer Isolation (`electron/main.cjs`)**:
  - `contextIsolation: true`
  - `nodeIntegration: false`
  - `sandbox: true`
  - `webSecurity: true`
  - External popup requests via `setWindowOpenHandler` are always denied inside the app (`action: 'deny'`), and only `https://` links are forwarded to your system browser.
- **Minimal Preload Bridge (`electron/preload.cjs`)**: Exposes **only** `window.vegacutDesktop` with `getPathForFile` and 9 explicit `ipcRenderer.invoke` handlers (`desktop:get-status`, `desktop:pick-plugin-folder`, `desktop:scan-plugins`, `desktop:inspect-plugin`, `desktop:pick-media-file`, `desktop:probe-media`, `desktop:transcode-proxy`, `desktop:ffmpeg-export`, `desktop:ffmpeg-render-timeline`). Zero raw `fs`, `path`, or `child_process` access is exposed to the UI.
- **No Shell Injection**: Every FFmpeg, FFprobe, and native host call uses `child_process.spawn(binary, args, { shell: false, windowsHide: true })` with strict argument arrays, numeric clamping, and allowlisted codec preset IDs (`ALLOWED_CODEC_PRESETS`).
- **Path Safety**: Rejects relative paths, NUL bytes, and flag-prefixed paths (`-`). Native plugin scanning and inspection enforce case-insensitive Windows root checks (`isInsideApprovedRoots`) against approved plugin directories only.
- **Safe Native DLL Loading**: Uses `LoadLibraryExW` with `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS`.
- **Offline HTML Entry**: `index.html` uses relative `./` asset paths and zero external Google Fonts CDN links.
- **Error Handling**: `pluginHostProc.stdin` attaches an error listener and wraps writes in `try/catch` to avoid `EPIPE` crashes if the plugin host exits early; `fs.statSync` checks are guarded in `try/catch`.

---

## 8. Known Limitations & Honest Disclosures

1. **Windows MSVC Compile Not Executed in Linux**: The source code, TypeScript checks (`tsc --noEmit`), Vite production build, Electron JS syntax checks, `.veg` OLE2 parser test, and C++17 native host AddressSanitizer / UBSan builds (`-Wall -Wextra -Werror`) were verified on Linux. Actual **MSVC compilation and live Windows runtime testing** against real third-party `.ofx` / `.vst3` binaries happen when you run `build-windows.bat`, `build-windows.ps1`, or the GitHub Actions workflow on Windows. Minor Windows SDK header tweaks are possible on the first MSVC compile.
2. **Third-Party Plugin UI/DSP Reality**: The native host includes full OpenFX suite hooks, VST3 factory enumeration, `IComponent`/`IAudioProcessor` dispatch, shared-memory buffers, and Win32 `HWND` hosting with `IPlugView` attachment, **but** individual commercial plugins vary widely in SDK quirks and have not been live-tested inside a Windows environment yet.
3. **No Proprietary `.veg` Cut-Timing Decoding**: As detailed in Section 3, `.veg` import extracts OLE2 structure, media references (as offline placeholders), and readable timecodes — not MAGIX's unpublished internal binary cuts, envelopes, or FX keyframes.
4. **No Proprietary Bundled Suites**: Paid third-party suites (Boris FX, NewBlue, Sapphire, etc.) are not included.
5. **No Direct Optical Disc Burning**: DVD (`mpeg2-dvd`) and Blu-ray (`bluray-h264`) compliant video/audio streams plus `FFMETADATA1` chapter marker lists (`.txt`) can be exported for external authoring tools, but physical disc burning/menu authoring is not built in.
6. **Zero AI / Cloud Features**: Intentionally excluded.
7. **Minor Asset Path Note**: `src/components/MenuBar.tsx` renders `<img src="/icon.svg" ... />` (root-relative), whereas `index.html` uses `./icon.svg`. Under Electron `file://` packaging, the small brand icon in the top-left menu bar may not display unless changed to `./icon.svg`. (All app bundles, scripts, styles, and functionality are unaffected.)

---

## 9. Project Directory Structure

```text
.
├── .github/workflows/
│   └── build-windows.yml        # Automated GitHub Actions Windows x64 EXE build
├── build-windows.bat            # One-click Windows Command Prompt build script
├── build-windows.ps1            # One-click Windows PowerShell build script
├── electron/
│   ├── main.cjs                 # Hardened Electron main process & FFmpeg/host IPC
│   ├── preload.cjs              # Strict contextBridge allowlist (window.vegacutDesktop)
│   └── README-WINDOWS.md        # Concise Windows packaging quick-reference
├── electron-builder.json        # NSIS installer & portable x64 packaging config
├── native-host/
│   ├── CMakeLists.txt           # C++17 build config with optional OFX & VST3 SDK flags
│   └── src/main.cpp             # vegacut-plugin-host v2.3.0 (stdio JSON-lines IPC)
├── public/                      # App icons (SVG, PNGs) and PWA assets
├── resources/bin/               # Target folder for ffmpeg.exe, ffprobe.exe & plugin host
├── src/
│   ├── App.tsx                  # Main editor layout, state, keyboard shortcuts & imports
│   ├── components/              # UI panels (MenuBar, Timeline, Preview, RenderDialog,
│   │                            # ColorGrading, Curves, Scopes, Mixer, SurroundPanner,
│   │                            # MulticamModal, NativeDesktopModal, ScriptRunner, etc.)
│   ├── engine/
│   │   ├── audioEngine.ts       # Web Audio DSP, offline WAV/5.1 mixdown & BS.1770 LUFS
│   │   ├── compositor.ts        # Real-time Canvas 2D video/FX/transition/scope renderer
│   │   ├── demoProject.ts       # Starter sample project
│   │   ├── desktopBridge.ts     # Typed renderer wrapper & native FFmpeg preset catalog
│   │   ├── exporter.ts          # WebM/MP4, .ovp, .edl, .srt, .fcpxml & chapter export
│   │   └── mediaLoader.ts       # Safe local media loader with ObjectURL cleanup
│   ├── hooks/                   # PWA install prompt hook
│   ├── types/                   # TypeScript editor & project interfaces
│   └── utils/
│       ├── colorTools.ts        # Color math & grading helpers
│       ├── fxPresets.ts         # 20 Video FX, 8 Audio FX, 14 Transitions, 7 LUTs
│       ├── idb.ts               # IndexedDB persistence (vegacut_studio_db)
│       ├── mediaFormats.ts      # Resolution presets, render formats & compatibility matrix
│       ├── timecode.ts          # SMPTE timecode formatting & ID helpers
│       └── vegParser.ts         # OLE2 CFBF .veg metadata/media-path/timecode extractor
├── index.html                   # Offline-safe HTML entry (relative ./ paths, no CDN)
├── package.json                 # Dependencies and npm scripts
└── vite.config.ts               # Vite config (base: './') + PWA manifest/workbox setup
```

---

## 10. License

VegaCut Studio is licensed under the **Apache License 2.0** (`package.json`). External binaries downloaded during your own build (FFmpeg from Gyan.dev, OpenFX headers, Steinberg VST3 SDK, Electron) remain governed by their respective upstream open-source licenses.

# VegaCut Studio — Windows Desktop Build Guide

This repository wraps **VegaCut Studio** in a hardened **Electron Desktop Shell** with a **FFmpeg / FFprobe bridge** and a **native C++17 `.ofx` / `.vst3` / `.vst` / `.dll` plugin host** (`vegacut-plugin-host.exe`).

## 1. Prerequisites (Windows 10 / 11 x64)
- **Node.js 20+**
- **Visual Studio 2022 Build Tools** (Desktop development with C++ workload)
- **CMake 3.16+**
- **FFmpeg & FFprobe** (either run `winget install Gyan.FFmpeg` or copy `ffmpeg.exe` and `ffprobe.exe` into `resources/bin/`)

## 2. Install Desktop Packaging Tools
```powershell
npm install
npm install -D electron electron-builder
```

## 3. Build the Native C++17 Plugin Host
```powershell
npm run native-host:build
copy native-host\build\Release\vegacut-plugin-host.exe resources\bin\
```

## 4. Launch in Desktop Mode
```powershell
npm run build
npm run electron:dev
```

## 5. Package Windows Installer (.exe) & Portable Build
```powershell
npm run electron:build
```
Built Windows binaries appear in `release/`:
- `VegaCut Studio Setup.exe` (NSIS installer)
- `VegaCut Studio.exe` (Portable x64 executable)

## What Works in the Windows Desktop Build
- **Proprietary Codec Probing & Proxies**: Inspect and transcode ProRes, DNxHR, XAVC, BRAW, R3D, AVI, MKV, HEVC, MOV, FLAC, and Broadcast WAV locally via FFmpeg/FFprobe.
- **Native FFmpeg Master Exports**: ProRes 422 HQ, ProRes 4444 (Alpha), Avid DNxHR SQ, H.264/HEVC NVENC hardware encoding, x264/x265, SVT-AV1, FLAC, and 24-bit Broadcast WAV.
- **Native Windows Plugin Scanning & DLL Probing**: Scans standard Windows OpenFX, VST3, and VST2 folders (plus custom user-selected folders) and probes entry points (`OfxGetNumberOfPlugins`, `GetPluginFactory`, `VSTPluginMain`) via `LoadLibraryExW` in a separate native helper process.

## Architecture Safeguards
- Electron renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`.
- `preload.cjs` exposes only explicit, typed IPC functions with no generic filesystem or shell access.
- FFmpeg/FFprobe commands use strict argument arrays (`shell: false`) with allowlisted codec presets.
- The native plugin host loads binaries exclusively from user-approved plugin directories using `LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS`.

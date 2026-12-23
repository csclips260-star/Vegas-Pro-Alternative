# VegaCut Studio - One-Click Windows PowerShell Build Script
$ErrorActionPreference = "Stop"

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "  VegaCut Studio - Windows Desktop EXE Builder" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js 20+ is required. Install from https://nodejs.org/"
}

Write-Host "[1/6] Installing npm dependencies..." -ForegroundColor Yellow
npm install

Write-Host "[2/6] Ensuring Electron and electron-builder are installed..." -ForegroundColor Yellow
npm install -D electron electron-builder

New-Item -ItemType Directory -Force -Path "resources/bin" | Out-Null

Write-Host "[3/6] Ensuring bundled ffmpeg.exe and ffprobe.exe in resources/bin/..." -ForegroundColor Yellow
if (-not (Test-Path "resources/bin/ffmpeg.exe")) {
    $sysFf = Get-Command ffmpeg -ErrorAction SilentlyContinue
    if ($sysFf) { Copy-Item -Force $sysFf.Source "resources/bin/ffmpeg.exe" }
}
if (-not (Test-Path "resources/bin/ffprobe.exe")) {
    $sysFp = Get-Command ffprobe -ErrorAction SilentlyContinue
    if ($sysFp) { Copy-Item -Force $sysFp.Source "resources/bin/ffprobe.exe" }
}
if (-not (Test-Path "resources/bin/ffmpeg.exe") -or -not (Test-Path "resources/bin/ffprobe.exe")) {
    Write-Host "    Downloading official Windows static FFmpeg release (Gyan.dev)..." -ForegroundColor Cyan
    $zip = Join-Path $env:TEMP "vegacut-ffmpeg.zip"
    $ext = Join-Path $env:TEMP "vegacut-ffmpeg-extract"
    Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $zip -UseBasicParsing
    if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }
    Expand-Archive -Path $zip -DestinationPath $ext -Force
    $ff = Get-ChildItem -Path $ext -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1
    $fp = Get-ChildItem -Path $ext -Recurse -Filter "ffprobe.exe" | Select-Object -First 1
    if ($ff) { Copy-Item -Force $ff.FullName "resources/bin/ffmpeg.exe" }
    if ($fp) { Copy-Item -Force $fp.FullName "resources/bin/ffprobe.exe" }
    Remove-Item -Force $zip -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $ext -ErrorAction SilentlyContinue
}
if ((Test-Path "resources/bin/ffmpeg.exe") -and (Test-Path "resources/bin/ffprobe.exe")) {
    Write-Host "    Bundled ffmpeg.exe & ffprobe.exe -> resources/bin/" -ForegroundColor Green
} else {
    Write-Warning "Could not bundle FFmpeg/FFprobe automatically. Install via 'winget install Gyan.FFmpeg' or copy into resources/bin/."
}

Write-Host "[4/6] Checking official OpenFX and VST3 SDK headers..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path "native-host/third_party" | Out-Null
if (Get-Command git -ErrorAction SilentlyContinue) {
    if (-not $env:OFX_SDK_DIR) {
        $ofxHeader = "native-host/third_party/openfx/include/ofxCore.h"
        if (-not (Test-Path $ofxHeader)) {
            Write-Host "    Cloning official OpenFX SDK headers..." -ForegroundColor Cyan
            git clone --depth 1 https://github.com/AcademySoftwareFoundation/openfx.git native-host/third_party/openfx
        }
        if (Test-Path $ofxHeader) {
            $env:OFX_SDK_DIR = (Resolve-Path "native-host/third_party/openfx/include").Path
        }
    }
    if (-not $env:VST3_SDK_DIR) {
        $vstHeader = "native-host/third_party/vst3sdk/pluginterfaces/base/ipluginbase.h"
        if (-not (Test-Path $vstHeader)) {
            Write-Host "    Cloning official Steinberg VST3 SDK headers..." -ForegroundColor Cyan
            git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/steinbergmedia/vst3sdk.git native-host/third_party/vst3sdk
        }
        if (Test-Path $vstHeader) {
            $env:VST3_SDK_DIR = (Resolve-Path "native-host/third_party/vst3sdk").Path
        }
    }
} else {
    Write-Warning "Git not found. Skipping automatic SDK header download."
}

if (Get-Command cmake -ErrorAction SilentlyContinue) {
    Write-Host "[5/6] Compiling native C++17 OFX/VST3 plugin host..." -ForegroundColor Yellow
    $cmakeArgs = @("-S", "native-host", "-B", "native-host/build")
    if ($env:OFX_SDK_DIR) {
        $cmakeArgs += @("-DVEGACUT_ENABLE_OFX_SDK=ON", "-DOFX_SDK_DIR=$($env:OFX_SDK_DIR)")
        Write-Host "    Enabling OpenFX SDK from $($env:OFX_SDK_DIR)" -ForegroundColor Cyan
    }
    if ($env:VST3_SDK_DIR) {
        $cmakeArgs += @("-DVEGACUT_ENABLE_VST3_SDK=ON", "-DVST3_SDK_DIR=$($env:VST3_SDK_DIR)")
        Write-Host "    Enabling VST3 SDK from $($env:VST3_SDK_DIR)" -ForegroundColor Cyan
    }
    & cmake @cmakeArgs
    cmake --build native-host/build --config Release
    $hostExe = "native-host/build/Release/vegacut-plugin-host.exe"
    if (Test-Path $hostExe) {
        Copy-Item -Force $hostExe "resources/bin/vegacut-plugin-host.exe"
        Write-Host "    Copied vegacut-plugin-host.exe -> resources/bin/" -ForegroundColor Green
    }
} else {
    Write-Warning "CMake not found. Skipping native plugin host compile."
}

Write-Host "[6/6] Building UI bundle and packaging Windows .exe..." -ForegroundColor Yellow
npm run electron:build

Write-Host "`n[DONE] Windows installer & portable .exe generated in ./release/" -ForegroundColor Green

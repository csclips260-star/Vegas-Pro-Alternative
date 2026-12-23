@echo off
setlocal enabledelayedexpansion
echo ====================================================
echo   VegaCut Studio - One-Click Windows EXE Builder
echo ====================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ is required. Download from https://nodejs.org/
  exit /b 1
)

echo [1/6] Installing npm dependencies...
call npm install
if errorlevel 1 exit /b 1

echo [2/6] Ensuring Electron and electron-builder are installed...
call npm install -D electron electron-builder
if errorlevel 1 exit /b 1

if not exist resources\bin mkdir resources\bin

echo [3/6] Ensuring bundled ffmpeg.exe and ffprobe.exe in resources\bin\...
if not exist resources\bin\ffmpeg.exe (
  set "FOUND_FF="
  for /f "delims=" %%F in ('where ffmpeg 2^>nul') do (
    if not defined FOUND_FF (
      set "FOUND_FF=%%F"
      copy /Y "%%F" resources\bin\ffmpeg.exe >nul
    )
  )
)
if not exist resources\bin\ffprobe.exe (
  set "FOUND_FP="
  for /f "delims=" %%F in ('where ffprobe 2^>nul') do (
    if not defined FOUND_FP (
      set "FOUND_FP=%%F"
      copy /Y "%%F" resources\bin\ffprobe.exe >nul
    )
  )
)
if not exist resources\bin\ffmpeg.exe (
  echo     Downloading official Windows static FFmpeg release ^(Gyan.dev^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$zip='$env:TEMP\vegacut-ffmpeg.zip'; $ext='$env:TEMP\vegacut-ffmpeg-extract'; Invoke-WebRequest -Uri 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile $zip -UseBasicParsing; if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }; Expand-Archive -Path $zip -DestinationPath $ext -Force; $ff = Get-ChildItem -Path $ext -Recurse -Filter ffmpeg.exe | Select-Object -First 1; $fp = Get-ChildItem -Path $ext -Recurse -Filter ffprobe.exe | Select-Object -First 1; if ($ff) { Copy-Item -Force $ff.FullName 'resources\bin\ffmpeg.exe' }; if ($fp) { Copy-Item -Force $fp.FullName 'resources\bin\ffprobe.exe' }; Remove-Item -Force $zip; Remove-Item -Recurse -Force $ext"
)
if exist resources\bin\ffmpeg.exe (
  echo     Bundled resources\bin\ffmpeg.exe
) else (
  echo [WARN] Could not bundle ffmpeg.exe automatically. Install via: winget install Gyan.FFmpeg
)
if exist resources\bin\ffprobe.exe (
  echo     Bundled resources\bin\ffprobe.exe
)

echo [4/6] Checking official OpenFX and VST3 SDK headers...
if not exist native-host\third_party mkdir native-host\third_party
where git >nul 2>nul
if not errorlevel 1 (
  if not defined OFX_SDK_DIR (
    if not exist native-host\third_party\openfx\include\ofxCore.h (
      echo     Cloning official OpenFX SDK headers...
      git clone --depth 1 https://github.com/AcademySoftwareFoundation/openfx.git native-host\third_party\openfx
    )
    if exist native-host\third_party\openfx\include\ofxCore.h (
      set "OFX_SDK_DIR=%CD%\native-host\third_party\openfx\include"
    )
  )
  if not defined VST3_SDK_DIR (
    if not exist native-host\third_party\vst3sdk\pluginterfaces\base\ipluginbase.h (
      echo     Cloning official Steinberg VST3 SDK headers...
      git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/steinbergmedia/vst3sdk.git native-host\third_party\vst3sdk
    )
    if exist native-host\third_party\vst3sdk\pluginterfaces\base\ipluginbase.h (
      set "VST3_SDK_DIR=%CD%\native-host\third_party\vst3sdk"
    )
  )
) else (
  echo     Git not found - skipping automatic SDK header download.
)

where cmake >nul 2>nul
if errorlevel 1 goto :skip_cmake
echo [5/6] Building native C++17 plugin host ^(vegacut-plugin-host.exe^)...
set "OFX_ARGS="
if defined OFX_SDK_DIR (
  echo     Enabling OpenFX SDK from "%OFX_SDK_DIR%"
  set "OFX_ARGS=-DVEGACUT_ENABLE_OFX_SDK=ON "-DOFX_SDK_DIR=%OFX_SDK_DIR%""
)
set "VST_ARGS="
if defined VST3_SDK_DIR (
  echo     Enabling VST3 SDK from "%VST3_SDK_DIR%"
  set "VST_ARGS=-DVEGACUT_ENABLE_VST3_SDK=ON "-DVST3_SDK_DIR=%VST3_SDK_DIR%""
)
cmake -S native-host -B native-host\build %OFX_ARGS% %VST_ARGS%
cmake --build native-host\build --config Release
if exist native-host\build\Release\vegacut-plugin-host.exe (
  copy /Y native-host\build\Release\vegacut-plugin-host.exe resources\bin\ >nul
  echo     Copied vegacut-plugin-host.exe to resources\bin\
)
goto :after_cmake
:skip_cmake
echo [5/6] CMake not found - skipping native plugin host compile.
echo       Install CMake + VS 2022 Build Tools to compile vegacut-plugin-host.exe.
:after_cmake

echo [6/6] Building React UI and packaging Windows .exe...
call npm run electron:build
if errorlevel 1 exit /b 1

echo.
echo [DONE] Windows installer and portable EXE are in the release\ folder.
endlocal

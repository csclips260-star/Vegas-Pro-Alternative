export interface DesktopStatus {
  isDesktop: boolean;
  platform: string;
  arch: string;
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  ffprobeAvailable: boolean;
  hwEncoders: string[];
  pluginHostAvailable: boolean;
  pluginHostReady: boolean;
  pluginDirs: string[];
  supportedExportPresets: string[];
}

export interface DiscoveredNativePlugin {
  id: string;
  name: string;
  fileName: string;
  path: string;
  format: 'OFX' | 'VST3' | 'VST2' | 'DLL';
  kind: 'video' | 'audio';
  isBundle: boolean;
  size?: number;
  status: 'discovered' | 'verified' | 'error';
  entryPoint?: string;
  ofxPluginCount?: number;
  note?: string;
}

export interface PluginInspectResult {
  loaded: boolean;
  format: string;
  binaryPath: string;
  entryPoint: string;
  ofxPluginCount: number;
  note?: string;
}

export interface FfmpegExportRequest {
  presetId: string;
  inputPath: string;
  fileName: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrateMbps?: number;
}

export interface FfmpegTimelineClipInput {
  path: string;
  type: 'video' | 'audio';
  start: number;
  duration: number;
  sourceStart: number;
  volumeDb: number;
  muted: boolean;
  speed?: number;
  reversed?: boolean;
  opticalFlow?: boolean;
  opacity?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}

export interface FfmpegTimelineRenderRequest {
  presetId: string;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  bitrateMbps?: number;
  duration: number;
  clips: FfmpegTimelineClipInput[];
}

interface VegacutDesktopAPI {
  isDesktop: boolean;
  getPathForFile?: (file: File) => string;
  getStatus: () => Promise<DesktopStatus>;
  pickPluginFolder: () => Promise<string | null>;
  scanPlugins: (extraDirs?: string[]) => Promise<DiscoveredNativePlugin[]>;
  inspectPlugin: (pluginPath: string) => Promise<PluginInspectResult>;
  pickMediaFile: () => Promise<string | null>;
  probeMedia: (filePath: string) => Promise<Record<string, unknown>>;
  transcodeProxy: (inputPath: string) => Promise<{outputPath: string}>;
  ffmpegExport: (req: FfmpegExportRequest) => Promise<{canceled: boolean; outputPath?: string}>;
  ffmpegRenderTimeline: (req: FfmpegTimelineRenderRequest) => Promise<{canceled: boolean; outputPath?: string}>;
}

declare global {
  interface Window {
    vegacutDesktop?: VegacutDesktopAPI;
  }
}

export const NATIVE_FFMPEG_PRESETS = [
  {id: 'prores-422-hq', label: 'Apple ProRes 422 HQ (.mov)', ext: 'mov', desc: '10-bit 4:2:2 mastering mezzanine codec'},
  {id: 'prores-4444', label: 'Apple ProRes 4444 (.mov)', ext: 'mov', desc: '10-bit alpha-channel VFX export'},
  {id: 'dnxhr-sq', label: 'Avid DNxHR SQ (.mov)', ext: 'mov', desc: 'Broadcast post-production editing codec'},
  {id: 'h264-nvenc', label: 'H.264 NVIDIA NVENC (.mp4)', ext: 'mp4', desc: 'Hardware GPU accelerated delivery'},
  {id: 'h264-x264', label: 'H.264 Software x264 (.mp4)', ext: 'mp4', desc: 'High-quality universal MP4 export'},
  {id: 'hevc-nvenc', label: 'H.265 / HEVC NVENC (.mp4)', ext: 'mp4', desc: '4K HDR-ready GPU hardware encode'},
  {id: 'hevc-x265', label: 'H.265 / HEVC x265 (.mp4)', ext: 'mp4', desc: 'Compact archival H.265 encode'},
  {id: 'av1-svt', label: 'AV1 SVT-AV1 (.mkv)', ext: 'mkv', desc: 'Open royalty-free next-gen codec'},
  {id: 'mpeg2-dvd', label: 'DVD NTSC MPEG-2 (.mpg)', ext: 'mpg', desc: 'DVD-authoring compliant MPEG-2 + AC-3 stream'},
  {id: 'bluray-h264', label: 'Blu-ray H.264 / AC-3 (.m2ts)', ext: 'm2ts', desc: 'Blu-ray-compatible stream for disc authoring'},
  {id: 'flac-lossless', label: 'FLAC Lossless Audio (.flac)', ext: 'flac', desc: 'Bit-perfect compressed audio stem'},
  {id: 'bwf-wav', label: 'Broadcast WAV 24-bit (.wav)', ext: 'wav', desc: 'Studio mastering PCM audio'},
];

export function isDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && !!window.vegacutDesktop?.isDesktop;
}

export function getDesktopApi(): VegacutDesktopAPI | null {
  return typeof window !== 'undefined' ? window.vegacutDesktop ?? null : null;
}

export const BROWSER_FALLBACK_STATUS: DesktopStatus = {
  isDesktop: false,
  platform: 'web',
  arch: 'wasm',
  ffmpegAvailable: false,
  ffmpegVersion: '',
  ffprobeAvailable: false,
  hwEncoders: [],
  pluginHostAvailable: false,
  pluginHostReady: false,
  pluginDirs: [
    'C:\\Program Files\\Common Files\\OFX\\Plugins',
    'C:\\Program Files\\Common Files\\VST3',
    'C:\\Program Files\\VSTPlugins',
    'C:\\Program Files\\Steinberg\\VSTPlugins',
  ],
  supportedExportPresets: NATIVE_FFMPEG_PRESETS.map((p) => p.id),
};

export const WINDOWS_BUILD_GUIDE = `# VegaCut Studio — Windows Desktop Build Guide

This repository includes a complete **Electron Desktop Shell**, **FFmpeg / FFprobe Bridge**, and **Native C++17 OFX / VST3 / VST2 Plugin Host** (\`vegacut-plugin-host.exe\`).

## 1. Prerequisites (Windows 10 / 11 x64)
- **Node.js 20+**
- **Visual Studio 2022 Build Tools** (Desktop development with C++ workload) + **CMake 3.16+**
- **FFmpeg** (either installed on PATH via \`winget install Gyan.FFmpeg\` or drop \`ffmpeg.exe\` and \`ffprobe.exe\` into \`resources/bin/\`)

## 2. Install Dependencies
\`\`\`powershell
npm install
npm install -D electron electron-builder
\`\`\`

## 3. Build the Native Windows Plugin Host (\`.ofx\` / \`.vst3\` / \`.dll\`)
\`\`\`powershell
npm run native-host:build
copy native-host\\build\\Release\\vegacut-plugin-host.exe resources\\bin\\
\`\`\`

## 4. Run in Desktop Mode
\`\`\`powershell
npm run build
npm run electron:dev
\`\`\`

## 5. Package Windows Installer (.exe) & Portable Build
\`\`\`powershell
npm run electron:build
\`\`\`
Your installer and portable EXE will appear in the \`release/\` folder.

## Security & Sandbox Notes
- Electron runs with \`contextIsolation: true\`, \`nodeIntegration: false\`, and \`sandbox: true\`.
- FFmpeg is invoked via argument arrays (\`shell: false\`) with allowlisted codec presets.
- The native plugin host loads binaries using \`LoadLibraryExW\` with \`LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS\` inside user-approved plugin directories.
`;

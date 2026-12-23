import {ProjectSettings} from '../types/editor';

export interface ResolutionPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  fps: number;
}

export const RESOLUTION_PRESETS: ResolutionPreset[] = [
  {id: 'uhd-4k-30', label: 'UHD 4K (3840 × 2160, 29.97 fps)', width: 3840, height: 2160, fps: 29.97},
  {id: 'uhd-4k-60', label: 'UHD 4K (3840 × 2160, 60 fps)', width: 3840, height: 2160, fps: 60},
  {id: 'qhd-1440', label: 'QHD 1440p (2560 × 1440, 30 fps)', width: 2560, height: 1440, fps: 30},
  {id: 'hd-1080-24', label: 'HD 1080p Cinema (1920 × 1080, 23.976 fps)', width: 1920, height: 1080, fps: 23.976},
  {id: 'hd-1080-30', label: 'HD 1080p (1920 × 1080, 30 fps)', width: 1920, height: 1080, fps: 30},
  {id: 'hd-1080-60', label: 'HD 1080p (1920 × 1080, 60 fps)', width: 1920, height: 1080, fps: 60},
  {id: 'hd-720-30', label: 'HD 720p (1280 × 720, 30 fps)', width: 1280, height: 720, fps: 30},
  {id: 'vertical-1080', label: 'Vertical 9:16 (1080 × 1920, 30 fps)', width: 1080, height: 1920, fps: 30},
  {id: 'square-1080', label: 'Square 1:1 (1080 × 1080, 30 fps)', width: 1080, height: 1080, fps: 30},
];

export interface RenderFormatDef {
  id: string;
  group: 'Video' | 'Audio' | 'Image & Project';
  name: string;
  extension: string;
  mimeCandidates: string[];
  description: string;
  defaultBitrateMbps: number;
  isVideo: boolean;
  isAudioOnly?: boolean;
}

export const RENDER_FORMATS: RenderFormatDef[] = [
  {
    id: 'webm-vp9',
    group: 'Video',
    name: 'WebM (VP9 / Opus)',
    extension: 'webm',
    mimeCandidates: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm'],
    description: 'Open royalty-free high-efficiency video with alpha & crisp gradients.',
    defaultBitrateMbps: 8,
    isVideo: true,
  },
  {
    id: 'webm-vp8',
    group: 'Video',
    name: 'WebM (VP8 / Vorbis)',
    extension: 'webm',
    mimeCandidates: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm'],
    description: 'Wide browser compatibility for fast local exports.',
    defaultBitrateMbps: 6,
    isVideo: true,
  },
  {
    id: 'mp4-avc',
    group: 'Video',
    name: 'MP4 (H.264 / AAC)',
    extension: 'mp4',
    mimeCandidates: [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=h264,aac',
      'video/mp4',
    ],
    description: 'Universal delivery format (uses native browser MP4 encoder when available).',
    defaultBitrateMbps: 10,
    isVideo: true,
  },
  {
    id: 'wav-pcm',
    group: 'Audio',
    name: 'Wave PCM (Uncompressed)',
    extension: 'wav',
    mimeCandidates: ['audio/wav'],
    description: 'Lossless stereo studio mixdown ready for mastering.',
    defaultBitrateMbps: 1.5,
    isVideo: false,
    isAudioOnly: true,
  },
  {
    id: 'wav-51',
    group: 'Audio',
    name: '5.1 Surround WAV (6-Ch)',
    extension: 'wav',
    mimeCandidates: ['audio/wav'],
    description: 'True 6-channel (L, R, C, LFE, Ls, Rs) surround mixdown from panner coordinates.',
    defaultBitrateMbps: 4.6,
    isVideo: false,
    isAudioOnly: true,
  },
  {
    id: 'png-frame',
    group: 'Image & Project',
    name: 'PNG Frame Snapshot',
    extension: 'png',
    mimeCandidates: ['image/png'],
    description: 'Exports the exact current playhead frame with FX & color grading.',
    defaultBitrateMbps: 0,
    isVideo: false,
  },
  {
    id: 'srt-subtitles',
    group: 'Image & Project',
    name: 'SubRip Subtitles (.srt)',
    extension: 'srt',
    mimeCandidates: ['text/plain'],
    description: 'Exports all Text & Title events as timecoded SRT captions.',
    defaultBitrateMbps: 0,
    isVideo: false,
  },
  {
    id: 'edl-cmx3600',
    group: 'Image & Project',
    name: 'CMX 3600 Edit Decision List (.edl)',
    extension: 'edl',
    mimeCandidates: ['text/plain'],
    description: 'Interchange timeline cut list compatible with external colorists.',
    defaultBitrateMbps: 0,
    isVideo: false,
  },
  {
    id: 'fcpxml',
    group: 'Image & Project',
    name: 'Final Cut / DaVinci XML (.fcpxml)',
    extension: 'fcpxml',
    mimeCandidates: ['application/xml'],
    description: 'Round-trip timeline XML with clips, timing, lanes, and transitions.',
    defaultBitrateMbps: 0,
    isVideo: false,
  },
  {
    id: 'ovp-project',
    group: 'Image & Project',
    name: 'VegaCut Project File (.ovp)',
    extension: 'ovp',
    mimeCandidates: ['application/json'],
    description: 'Complete editable timeline JSON with FX, tracks, markers, and settings.',
    defaultBitrateMbps: 0,
    isVideo: false,
  },
];

export function pickSupportedMime(candidates: string[]): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const m of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {
      // ignore unsupported query
    }
  }
  return null;
}

export function createDefaultSettings(): ProjectSettings {
  return {
    name: 'Untitled Project',
    width: 1920,
    height: 1080,
    fps: 30,
    sampleRate: 48000,
    bitDepth: 24,
    backgroundColor: '#000000',
    pixelAspectRatio: 1,
    deinterlace: 'none',
  };
}

export const SUPPORTED_IMPORT_ACCEPT =
  'video/*,audio/*,image/*,.mp4,.mov,.webm,.mkv,.avi,.m4v,.ogv,.mp3,.wav,.ogg,.flac,.aac,.m4a,.opus,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg,.ovp,.json';

export const COMPATIBILITY_MATRIX = [
  {
    category: 'Video Containers & Codecs',
    supportedNow: 'MP4 (H.264/HEVC*), WebM (VP8/VP9/AV1), MOV (codec-dependent), OGV, M4V, MKV (browser-dependent)',
    desktopBridge: 'ProRes, DNxHR, XAVC, R3D RAW, BRAW, AVI MJPEG, WMV via FFmpeg in desktop shell',
  },
  {
    category: 'Audio Formats',
    supportedNow: 'WAV (PCM), MP3, AAC/M4A, OGG Vorbis, Opus, FLAC',
    desktopBridge: 'ASIO low-latency I/O, Broadcast Wave metadata, Dolby/DTS multichannel stems',
  },
  {
    category: 'Still Images',
    supportedNow: 'PNG, JPEG, WebP, GIF, BMP, SVG, AVIF',
    desktopBridge: 'EXR, DPX, TIFF 16-bit, PSD layered import',
  },
  {
    category: 'Video Plugins & FX',
    supportedNow: '14 Built-in real-time OFX-style GPU/Canvas FX, 3-Way Color Grading, LUT presets, Custom OFX-JSON presets',
    desktopBridge: 'Native Windows OpenFX (.ofx) DLL hosting via Electron/Tauri C++ bridge',
  },
  {
    category: 'Audio Plugins',
    supportedNow: '6 Built-in Web Audio DSP effects (3-Band EQ, Compressor, Filters, Delay, Saturation) & VST-JSON presets',
    desktopBridge: 'Native VST3 / VST2 / DirectX Windows DLL plugin scanning & processing',
  },
  {
    category: 'Export & Interchange',
    supportedNow: 'WebM (VP9/VP8), MP4 (H.264 where supported), PCM WAV Mixdown, PNG Frame, SRT Captions, CMX 3600 EDL, .ovp Project',
    desktopBridge: 'NVENC/QSV/AMF hardware encoding, ProRes, AAF, XML, VEGAS .veg conversion',
  },
];

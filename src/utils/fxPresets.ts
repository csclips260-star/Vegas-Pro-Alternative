import {
  AudioFxInstance,
  AudioFxType,
  ColorGrade,
  TransitionType,
  VideoFxInstance,
  VideoFxType,
} from '../types/editor';
import {uid} from './timecode';

export function createDefaultColorGrade(): ColorGrade {
  return {
    enabled: false,
    exposure: 0,
    contrast: 0,
    saturation: 1,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    lift: {r: 0, g: 0, b: 0, master: 0},
    gamma: {r: 0, g: 0, b: 0, master: 0},
    gain: {r: 0, g: 0, b: 0, master: 0},
    lutPreset: 'none',
  };
}

export interface LutPresetDef {
  id: string;
  name: string;
  description: string;
  apply: Partial<ColorGrade>;
}

export const LUT_PRESETS: LutPresetDef[] = [
  {id: 'none', name: 'None (Bypass)', description: 'Original untouched signal', apply: {}},
  {
    id: 'teal-orange',
    name: 'Cinema Teal & Orange',
    description: 'Cool shadows with warm highlights',
    apply: {
      enabled: true,
      contrast: 0.18,
      saturation: 1.12,
      temperature: 0.08,
      lift: {r: -0.08, g: 0.01, b: 0.09, master: -0.02},
      gamma: {r: 0.02, g: 0.0, b: -0.02, master: 0},
      gain: {r: 0.12, g: 0.03, b: -0.08, master: 0.02},
    },
  },
  {
    id: 'bleach-bypass',
    name: 'Bleach Bypass',
    description: 'Gritty desaturated high contrast',
    apply: {
      enabled: true,
      exposure: -0.05,
      contrast: 0.36,
      saturation: 0.52,
      temperature: -0.06,
      lift: {r: -0.02, g: -0.01, b: 0.02, master: -0.05},
    },
  },
  {
    id: 'warm-film',
    name: 'Kodak Warm Print',
    description: 'Soft sunlit film warmth',
    apply: {
      enabled: true,
      exposure: 0.06,
      contrast: 0.1,
      saturation: 1.08,
      temperature: 0.24,
      tint: 0.05,
      shadows: 0.1,
      gain: {r: 0.06, g: 0.02, b: -0.05, master: 0.02},
    },
  },
  {
    id: 'cool-noir',
    name: 'Noir Monochrome',
    description: 'Deep contrast silver gelatin B&W',
    apply: {
      enabled: true,
      contrast: 0.42,
      saturation: 0,
      highlights: 0.12,
      shadows: -0.15,
      lift: {r: 0, g: 0, b: 0, master: -0.04},
    },
  },
  {
    id: 'vintage-70s',
    name: '1970s Fade',
    description: 'Lifted shadows and amber roll-off',
    apply: {
      enabled: true,
      contrast: -0.08,
      saturation: 0.85,
      temperature: 0.18,
      lift: {r: 0.06, g: 0.04, b: -0.02, master: 0.08},
      gain: {r: 0.04, g: 0.01, b: -0.06, master: -0.04},
    },
  },
  {
    id: 'clean-broadcast',
    name: 'Broadcast Rec.709 Punch',
    description: 'Crisp balanced exposure and saturation',
    apply: {
      enabled: true,
      exposure: 0.08,
      contrast: 0.14,
      saturation: 1.15,
      highlights: -0.05,
      shadows: 0.08,
    },
  },
];

export interface VideoFxCatalogItem {
  type: VideoFxType;
  name: string;
  category: 'Color' | 'Blur & Sharpen' | 'Stylize' | 'Keying & Framing';
  description: string;
  defaultParams: Record<string, number | string | boolean>;
  controls: Array<{
    key: string;
    label: string;
    kind: 'range' | 'color' | 'boolean';
    min?: number;
    max?: number;
    step?: number;
    unit?: string;
  }>;
}

export const VIDEO_FX_CATALOG: VideoFxCatalogItem[] = [
  {
    type: 'brightness-contrast',
    name: 'Brightness & Contrast',
    category: 'Color',
    description: 'Adjust overall luminance offset and tonal contrast.',
    defaultParams: {brightness: 0, contrast: 0},
    controls: [
      {key: 'brightness', label: 'Brightness', kind: 'range', min: -1, max: 1, step: 0.02},
      {key: 'contrast', label: 'Contrast', kind: 'range', min: -1, max: 1, step: 0.02},
    ],
  },
  {
    type: 'hue-saturation',
    name: 'HSL Adjust',
    category: 'Color',
    description: 'Rotate hue angle and scale global color saturation.',
    defaultParams: {hue: 0, saturation: 1, lightness: 1},
    controls: [
      {key: 'hue', label: 'Hue Shift', kind: 'range', min: -180, max: 180, step: 1, unit: '°'},
      {key: 'saturation', label: 'Saturation', kind: 'range', min: 0, max: 3, step: 0.05},
      {key: 'lightness', label: 'Lightness', kind: 'range', min: 0.2, max: 2, step: 0.05},
    ],
  },
  {
    type: 'gaussian-blur',
    name: 'Gaussian Blur',
    category: 'Blur & Sharpen',
    description: 'Smooth radial defocus blur across the frame.',
    defaultParams: {radius: 8},
    controls: [{key: 'radius', label: 'Radius', kind: 'range', min: 0, max: 40, step: 0.5, unit: 'px'}],
  },
  {
    type: 'sharpen',
    name: 'Unsharp Mask',
    category: 'Blur & Sharpen',
    description: 'Enhance micro-contrast and edge clarity.',
    defaultParams: {amount: 0.6},
    controls: [{key: 'amount', label: 'Amount', kind: 'range', min: 0, max: 2, step: 0.05}],
  },
  {
    type: 'glow',
    name: 'Soft Glow',
    category: 'Stylize',
    description: 'Additive optical bloom over bright highlights.',
    defaultParams: {intensity: 0.45, radius: 14},
    controls: [
      {key: 'intensity', label: 'Intensity', kind: 'range', min: 0, max: 1.5, step: 0.05},
      {key: 'radius', label: 'Spread', kind: 'range', min: 2, max: 40, step: 1, unit: 'px'},
    ],
  },
  {
    type: 'vignette',
    name: 'Vignette',
    category: 'Keying & Framing',
    description: 'Darken frame corners to focus viewer attention.',
    defaultParams: {strength: 0.55, softness: 0.6},
    controls: [
      {key: 'strength', label: 'Strength', kind: 'range', min: 0, max: 1, step: 0.02},
      {key: 'softness', label: 'Softness', kind: 'range', min: 0.1, max: 1, step: 0.02},
    ],
  },
  {
    type: 'sepia',
    name: 'Sepia Tone',
    category: 'Color',
    description: 'Classic warm archival monochrome wash.',
    defaultParams: {amount: 0.85},
    controls: [{key: 'amount', label: 'Amount', kind: 'range', min: 0, max: 1, step: 0.02}],
  },
  {
    type: 'black-white',
    name: 'Black & White',
    category: 'Color',
    description: 'Clean desaturation with optional contrast punch.',
    defaultParams: {contrast: 1.15},
    controls: [{key: 'contrast', label: 'Contrast', kind: 'range', min: 0.5, max: 2, step: 0.05}],
  },
  {
    type: 'invert',
    name: 'Invert Colors',
    category: 'Stylize',
    description: 'Photographic negative inversion.',
    defaultParams: {amount: 1},
    controls: [{key: 'amount', label: 'Mix', kind: 'range', min: 0, max: 1, step: 0.05}],
  },
  {
    type: 'pixelate',
    name: 'Pixelate',
    category: 'Stylize',
    description: 'Mosaic block quantization for censor or retro looks.',
    defaultParams: {size: 16},
    controls: [{key: 'size', label: 'Block Size', kind: 'range', min: 2, max: 64, step: 1, unit: 'px'}],
  },
  {
    type: 'letterbox',
    name: 'Cinema Letterbox',
    category: 'Keying & Framing',
    description: 'Widescreen matte bars (2.39:1 scope or custom).',
    defaultParams: {amount: 0.12, color: '#000000'},
    controls: [
      {key: 'amount', label: 'Bar Height', kind: 'range', min: 0, max: 0.35, step: 0.01},
      {key: 'color', label: 'Matte Color', kind: 'color'},
    ],
  },
  {
    type: 'film-grain',
    name: 'Film Grain',
    category: 'Stylize',
    description: 'Animated organic silver halide texture overlay.',
    defaultParams: {amount: 0.18},
    controls: [{key: 'amount', label: 'Intensity', kind: 'range', min: 0, max: 0.6, step: 0.02}],
  },
  {
    type: 'chroma-key',
    name: 'Chroma Keyer',
    category: 'Keying & Framing',
    description: 'Remove green/blue screen background by color distance.',
    defaultParams: {keyColor: '#00b140', threshold: 0.32, softness: 0.12},
    controls: [
      {key: 'keyColor', label: 'Key Color', kind: 'color'},
      {key: 'threshold', label: 'Threshold', kind: 'range', min: 0.05, max: 0.8, step: 0.01},
      {key: 'softness', label: 'Softness', kind: 'range', min: 0.01, max: 0.4, step: 0.01},
    ],
  },
  {
    type: 'mirror',
    name: 'Mirror',
    category: 'Stylize',
    description: 'Reflect left half horizontally onto right half.',
    defaultParams: {horizontal: true},
    controls: [{key: 'horizontal', label: 'Horizontal Flip Half', kind: 'boolean'}],
  },
  {
    type: 'lens-distortion',
    name: 'Lens Distortion',
    category: 'Keying & Framing',
    description: 'Correct wide-angle barrel or pincushion lens warp.',
    defaultParams: {strength: -0.2},
    controls: [{key: 'strength', label: 'Curvature', kind: 'range', min: -1, max: 1, step: 0.02}],
  },
  {
    type: 'deflicker',
    name: 'Deflicker',
    category: 'Color',
    description: 'Smooth subtle exposure flicker and banding.',
    defaultParams: {amount: 0.35},
    controls: [{key: 'amount', label: 'Smoothing', kind: 'range', min: 0, max: 1, step: 0.05}],
  },
  {
    type: 'stabilize',
    name: 'Video Stabilize',
    category: 'Keying & Framing',
    description: 'Applies subtle edge crop and motion damping transform.',
    defaultParams: {zoom: 1.08, damping: 0.5},
    controls: [
      {key: 'zoom', label: 'Crop Zoom', kind: 'range', min: 1.0, max: 1.35, step: 0.01},
      {key: 'damping', label: 'Damping', kind: 'range', min: 0, max: 1, step: 0.05},
    ],
  },
  {
    type: 'chromatic-aberration',
    name: 'Chromatic Aberration (RGB Split)',
    category: 'Stylize',
    description: 'Open-source optical lens fringing & RGB split effect.',
    defaultParams: {shift: 6, opacity: 0.55},
    controls: [
      {key: 'shift', label: 'Channel Offset', min: 0, max: 32, step: 1, kind: 'range', unit: 'px'},
      {key: 'opacity', label: 'Blend', min: 0, max: 1, step: 0.05, kind: 'range'},
    ],
  },
  {
    type: 'motion-blur',
    name: 'Directional Motion Blur',
    category: 'Blur & Sharpen',
    description: 'Multi-tap horizontal/angled shutter trail blur.',
    defaultParams: {distance: 14, angle: 0},
    controls: [
      {key: 'distance', label: 'Streak Length', min: 0, max: 48, step: 1, kind: 'range', unit: 'px'},
      {key: 'angle', label: 'Direction', min: -180, max: 180, step: 5, kind: 'range', unit: '°'},
    ],
  },
  {
    type: 'broadcast-safe',
    name: 'Broadcast Safe Limiter',
    category: 'Color',
    description: 'Clamps highlights & shadows to legal Rec.709 (16–235) range.',
    defaultParams: {low: 16, high: 235},
    controls: [
      {key: 'low', label: 'Black Legal', min: 0, max: 32, step: 1, kind: 'range'},
      {key: 'high', label: 'White Legal', min: 220, max: 255, step: 1, kind: 'range'},
    ],
  },
];

export function createVideoFx(type: VideoFxType, pluginSource = 'Built-in OFX'): VideoFxInstance {
  const def = VIDEO_FX_CATALOG.find((c) => c.type === type)!;
  return {
    id: uid('vfx'),
    type,
    name: def.name,
    enabled: true,
    pluginSource,
    params: {...def.defaultParams},
  };
}

export interface AudioFxCatalogItem {
  type: AudioFxType;
  name: string;
  description: string;
  defaultParams: Record<string, number | boolean>;
  controls: Array<{
    key: string;
    label: string;
    min: number;
    max: number;
    step: number;
    unit: string;
  }>;
}

export const AUDIO_FX_CATALOG: AudioFxCatalogItem[] = [
  {
    type: 'eq',
    name: 'Track EQ (3-Band)',
    description: 'Low shelf, mid peaking, and high shelf equalizer.',
    defaultParams: {lowGain: 0, midGain: 0, highGain: 0},
    controls: [
      {key: 'lowGain', label: 'Low (120 Hz)', min: -18, max: 18, step: 0.5, unit: 'dB'},
      {key: 'midGain', label: 'Mid (1 kHz)', min: -18, max: 18, step: 0.5, unit: 'dB'},
      {key: 'highGain', label: 'High (6 kHz)', min: -18, max: 18, step: 0.5, unit: 'dB'},
    ],
  },
  {
    type: 'compressor',
    name: 'Track Compressor',
    description: 'Smooth dynamic range control for voice & mixes.',
    defaultParams: {threshold: -18, ratio: 4, attack: 0.01, release: 0.25},
    controls: [
      {key: 'threshold', label: 'Threshold', min: -50, max: 0, step: 1, unit: 'dB'},
      {key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, unit: ':1'},
      {key: 'attack', label: 'Attack', min: 0.001, max: 0.2, step: 0.005, unit: 's'},
      {key: 'release', label: 'Release', min: 0.05, max: 1, step: 0.05, unit: 's'},
    ],
  },
  {
    type: 'highpass',
    name: 'High-Pass Filter',
    description: 'Cut low-frequency rumble below cutoff.',
    defaultParams: {frequency: 120},
    controls: [{key: 'frequency', label: 'Cutoff', min: 20, max: 2000, step: 10, unit: 'Hz'}],
  },
  {
    type: 'lowpass',
    name: 'Low-Pass Filter',
    description: 'Roll off high frequencies for muffled or warm tone.',
    defaultParams: {frequency: 4500},
    controls: [{key: 'frequency', label: 'Cutoff', min: 200, max: 18000, step: 50, unit: 'Hz'}],
  },
  {
    type: 'delay',
    name: 'Stereo Delay / Echo',
    description: 'Timed feedback echo line.',
    defaultParams: {time: 0.28, mix: 0.35},
    controls: [
      {key: 'time', label: 'Time', min: 0.05, max: 1.0, step: 0.01, unit: 's'},
      {key: 'mix', label: 'Wet Mix', min: 0, max: 1, step: 0.02, unit: ''},
    ],
  },
  {
    type: 'distortion',
    name: 'Warm Saturation',
    description: 'Harmonic waveshaper drive.',
    defaultParams: {drive: 20},
    controls: [{key: 'drive', label: 'Drive', min: 0, max: 100, step: 1, unit: '%'}],
  },
  {
    type: 'denoise',
    name: 'De-Noise (Rumble & Hiss)',
    description: 'Offline spectral cleanup: sub-rumble high-pass, hiss low-pass, and gentle dynamics.',
    defaultParams: {rumbleHz: 85, hissHz: 11500, reduction: 0.45},
    controls: [
      {key: 'rumbleHz', label: 'Rumble Cut', min: 30, max: 300, step: 5, unit: 'Hz'},
      {key: 'hissHz', label: 'Hiss Tame', min: 4000, max: 18000, step: 250, unit: 'Hz'},
      {key: 'reduction', label: 'Reduction', min: 0, max: 1, step: 0.05, unit: ''},
    ],
  },
  {
    type: 'dereverb',
    name: 'De-Reverb & Clarity',
    description: 'Reduces roomy mud and tightens vocal transients offline.',
    defaultParams: {roomCutDb: -4.5, clarityDb: 2.5, tightness: 0.5},
    controls: [
      {key: 'roomCutDb', label: 'Room Mud (420 Hz)', min: -14, max: 0, step: 0.5, unit: 'dB'},
      {key: 'clarityDb', label: 'Air (5 kHz)', min: -4, max: 10, step: 0.5, unit: 'dB'},
      {key: 'tightness', label: 'Tightness', min: 0, max: 1, step: 0.05, unit: ''},
    ],
  },
];

export function createAudioFx(type: AudioFxType, pluginSource = 'Built-in VST'): AudioFxInstance {
  const def = AUDIO_FX_CATALOG.find((c) => c.type === type)!;
  return {
    id: uid('afx'),
    type,
    name: def.name,
    enabled: true,
    pluginSource,
    params: {...def.defaultParams},
  };
}

export interface TransitionCatalogItem {
  type: TransitionType;
  name: string;
  category: 'Dissolves' | 'Pushes' | 'Wipes' | 'Creative';
  description: string;
}

export const TRANSITION_CATALOG: TransitionCatalogItem[] = [
  {type: 'none', name: 'Cut (None)', category: 'Dissolves', description: 'Hard cut with no transition.'},
  {type: 'crossfade', name: 'Crossfade', category: 'Dissolves', description: 'Smooth linear opacity fade.'},
  {type: 'dissolve', name: 'Film Dissolve', category: 'Dissolves', description: 'Ease-in-out cinematic dissolve.'},
  {type: 'additive', name: 'Additive Dissolve', category: 'Dissolves', description: 'Bright optical exposure bloom fade.'},
  {type: 'push-left', name: 'Push Left', category: 'Pushes', description: 'Slides event in from the right edge.'},
  {type: 'push-right', name: 'Push Right', category: 'Pushes', description: 'Slides event in from the left edge.'},
  {type: 'push-up', name: 'Push Up', category: 'Pushes', description: 'Slides event in from bottom edge.'},
  {type: 'push-down', name: 'Push Down', category: 'Pushes', description: 'Slides event in from top edge.'},
  {type: 'wipe-left', name: 'Linear Wipe Left', category: 'Wipes', description: 'Clean vertical edge reveal left-to-right.'},
  {type: 'wipe-right', name: 'Linear Wipe Right', category: 'Wipes', description: 'Clean vertical edge reveal right-to-left.'},
  {type: 'iris-circle', name: 'Iris Circle', category: 'Wipes', description: 'Expanding circular reveal from center.'},
  {type: 'zoom-in', name: 'Zoom Reveal', category: 'Creative', description: 'Dynamic scale punch entrance.'},
  {type: 'flash-white', name: 'White Flash', category: 'Creative', description: 'Shutter flash into white luminance.'},
  {type: 'flash-black', name: 'Dip to Black', category: 'Creative', description: 'Smooth dip through pure black.'},
];

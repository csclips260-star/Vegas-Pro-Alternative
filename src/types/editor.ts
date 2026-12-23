export type MediaType = 'video' | 'audio' | 'image' | 'generated' | 'sequence';

export type GeneratedKind =
  | 'solid'
  | 'gradient'
  | 'text'
  | 'lower-third'
  | 'color-bars'
  | 'timecode-slate';

export type CompositeMode =
  | 'source-over'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'lighter'
  | 'difference'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'hard-light';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'dissolve'
  | 'additive'
  | 'push-left'
  | 'push-right'
  | 'push-up'
  | 'push-down'
  | 'wipe-left'
  | 'wipe-right'
  | 'iris-circle'
  | 'zoom-in'
  | 'flash-white'
  | 'flash-black';

export type FadeCurve = 'linear' | 'smooth' | 'fast' | 'slow';

export type PreviewQuality = 'draft' | 'preview' | 'good' | 'best';

export type DockTab =
  | 'media'
  | 'transitions'
  | 'videofx'
  | 'audiofx'
  | 'generators'
  | 'color'
  | 'scopes'
  | 'trimmer'
  | 'inspector';

export type ToolMode = 'select' | 'slip' | 'split' | 'pan-crop' | 'mask';

export type EnvelopeKind = 'none' | 'volume' | 'pan' | 'opacity' | 'velocity';

export type SafeGuideMode = 'none' | 'safe-areas' | 'thirds' | 'crosshair';

export interface ColorWheelValues {
  r: number; // -1 to 1
  g: number; // -1 to 1
  b: number; // -1 to 1
  master: number; // -1 to 1
}

export interface CurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface ColorCurves {
  enabled: boolean;
  master: CurvePoint[];
  red: CurvePoint[];
  green: CurvePoint[];
  blue: CurvePoint[];
}

export interface HslSecondary {
  enabled: boolean;
  hueCenter: number; // 0..360
  hueWidth: number; // 5..120
  minSat: number; // 0..1
  minLuma: number; // 0..1
  shiftHue: number; // -180..180
  shiftSat: number; // 0..2
  shiftLuma: number; // -0.5..0.5
  showMask: boolean;
}

export interface CubeLutData {
  title: string;
  size: number;
  data: number[]; // flattened RGB floats [0..1] of length size^3 * 3
}

export interface ColorGrade {
  enabled: boolean;
  exposure: number; // -2 to 2
  contrast: number; // -1 to 1
  saturation: number; // 0 to 2
  temperature: number; // -1 to 1
  tint: number; // -1 to 1
  highlights: number; // -1 to 1
  shadows: number; // -1 to 1
  lift: ColorWheelValues;
  gamma: ColorWheelValues;
  gain: ColorWheelValues;
  lutPreset: string;
  curves?: ColorCurves;
  hslSecondary?: HslSecondary;
  cubeLut?: CubeLutData;
}

export type VideoFxType =
  | 'brightness-contrast'
  | 'hue-saturation'
  | 'gaussian-blur'
  | 'sharpen'
  | 'vignette'
  | 'glow'
  | 'sepia'
  | 'black-white'
  | 'invert'
  | 'pixelate'
  | 'letterbox'
  | 'film-grain'
  | 'chroma-key'
  | 'mirror'
  | 'lens-distortion'
  | 'deflicker'
  | 'stabilize'
  | 'chromatic-aberration'
  | 'motion-blur'
  | 'broadcast-safe';

export interface VideoFxInstance {
  id: string;
  type: VideoFxType;
  name: string;
  enabled: boolean;
  pluginSource?: string;
  params: Record<string, number | string | boolean>;
}

export type AudioFxType =
  | 'eq'
  | 'compressor'
  | 'delay'
  | 'highpass'
  | 'lowpass'
  | 'distortion'
  | 'denoise'
  | 'dereverb';

export interface AudioFxInstance {
  id: string;
  type: AudioFxType;
  name: string;
  enabled: boolean;
  pluginSource?: string;
  params: Record<string, number | boolean>;
}

export interface CustomPluginManifest {
  id: string;
  name: string;
  format: 'OFX-JSON' | 'VST-JSON' | 'LUT-JSON' | 'Preset';
  category: 'video' | 'audio';
  vendor: string;
  version: string;
  description: string;
  baseFxType: VideoFxType | AudioFxType;
  defaultParams: Record<string, number | string | boolean>;
}

export interface TransformKeyframe {
  id: string;
  timeOffset: number; // seconds relative to clip start
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export interface EnvelopePoint {
  id: string;
  timeOffset: number; // seconds relative to clip start
  value: number; // normalized depending on kind: volume(0..2), pan(-1..1), opacity(0..1), velocity(0.25..4)
}

export interface ClipEnvelopes {
  volume: EnvelopePoint[];
  pan: EnvelopePoint[];
  opacity: EnvelopePoint[];
  velocity: EnvelopePoint[];
}

export interface MaskPoint {
  x: number; // 0..1 normalized frame
  y: number; // 0..1 normalized frame
}

export interface MaskConfig {
  enabled: boolean;
  shape: 'rect' | 'ellipse' | 'polygon';
  mode: 'positive' | 'negative';
  feather: number; // 0..40 px
  inverted: boolean;
  curved?: boolean; // smooth quadratic Bezier spline interpolation
  points: MaskPoint[];
}

export interface SurroundPan {
  x: number; // -1 (left) .. 1 (right)
  y: number; // -1 (rear) .. 1 (front)
  center: number; // 0..1
  lfe: number; // 0..1
}

export interface TextConfig {
  text: string;
  subText: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '600' | '700';
  color: string;
  accentColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  align: 'left' | 'center' | 'right';
  positionY: number;
  shadow: boolean;
  letterSpacing: number;
}

export interface GeneratedConfig {
  kind: GeneratedKind;
  primaryColor: string;
  secondaryColor: string;
  angle: number;
  textConfig?: TextConfig;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  sampleRate?: number;
  channels?: number;
  hasAudio?: boolean;
  objectUrl?: string;
  localFilePath?: string; // populated in Electron desktop runtime for native FFmpeg timeline rendering
  thumbnailUrl?: string;
  waveformPeaks?: number[];
  generated?: GeneratedConfig;
  nestedSequenceId?: string;
  fileHandleName?: string;
  isProcedural?: boolean;
  addedAt: number;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: string;
  groupId?: string;
  nestedSequenceId?: string;
  name: string;
  type: MediaType;
  start: number;
  duration: number;
  sourceStart: number;
  speed: number;
  reversed: boolean;
  opticalFlow?: boolean;
  muted: boolean;
  locked: boolean;
  opacity: number;
  volumeDb: number;
  pan: number;
  surround?: SurroundPan;
  fadeIn: number;
  fadeOut: number;
  fadeInCurve: FadeCurve;
  fadeOutCurve: FadeCurve;
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionInDuration: number;
  transitionOutDuration: number;
  color: string;
  transform: {
    x: number;
    y: number;
    scale: number;
    rotation: number;
    flipH: boolean;
    flipV: boolean;
    keyframes: TransformKeyframe[];
  };
  mask?: MaskConfig;
  envelopes?: ClipEnvelopes;
  colorGrade: ColorGrade;
  videoFx: VideoFxInstance[];
  audioFx: AudioFxInstance[];
  generatedOverride?: GeneratedConfig;
}

export type TrackKind = 'video' | 'audio' | 'adjustment' | 'submix';

export interface Track {
  id: string;
  name: string;
  type: TrackKind;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  isChild?: boolean; // parent-child compositing indent
  busTarget?: string; // 'master' or submix track ID
  height: number;
  opacity: number;
  volumeDb: number;
  pan: number;
  compositeMode: CompositeMode;
  expanded: boolean;
  videoFx: VideoFxInstance[];
  audioFx: AudioFxInstance[];
  colorGrade?: ColorGrade;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface TimelineSequence {
  id: string;
  name: string;
  tracks: Track[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
  loopIn: number;
  loopOut: number;
  loopEnabled: boolean;
}

export interface ProjectSettings {
  name: string;
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  bitDepth: 16 | 24 | 32;
  backgroundColor: string;
  pixelAspectRatio: number;
  deinterlace: 'none' | 'blend' | 'interpolate';
  colorSpace?: 'rec709' | 'hdr10' | 'aces-cg';
}

export interface EditorProject {
  id: string;
  version: string;
  settings: ProjectSettings;
  tracks: Track[];
  clips: TimelineClip[];
  assets: MediaAsset[];
  markers: TimelineMarker[];
  sequences?: TimelineSequence[];
  activeSequenceId?: string;
  customPlugins: CustomPluginManifest[];
  loopIn: number;
  loopOut: number;
  loopEnabled: boolean;
  masterVolumeDb: number;
  masterMuted: boolean;
  updatedAt: number;
}

export interface RenderOptions {
  formatId: string;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  videoBitrateMbps: number;
  audioBitrateKbps: number;
  sampleRate: number;
  rangeMode: 'full' | 'loop';
  includeAudio: boolean;
}

export interface BatchRenderJob {
  id: string;
  formatId: string;
  fileName: string;
  width: number;
  height: number;
  fps: number;
  rangeMode: 'full' | 'loop';
  bitrateMbps: number;
  status: 'queued' | 'rendering' | 'done' | 'error';
  message?: string;
}

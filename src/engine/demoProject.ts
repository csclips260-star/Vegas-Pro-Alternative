import {EditorProject, MediaAsset, TimelineClip, Track} from '../types/editor';
import {createDefaultColorGrade} from '../utils/fxPresets';
import {createDefaultSettings} from '../utils/mediaFormats';
import {uid} from '../utils/timecode';

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function synthesizeAmbientWavBlob(durationSec = 14, sampleRate = 22050): {
  blob: Blob;
  url: string;
  peaks: number[];
} {
  const numChannels = 2;
  const numFrames = Math.floor(durationSec * sampleRate);
  const dataSize = numFrames * numChannels * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Subtle cinematic studio pad chord progression (Am7 -> Fmaj7 -> Cmaj7 -> G6)
  const chords = [
    [220.0, 261.63, 329.63, 392.0],
    [174.61, 220.0, 261.63, 329.63],
    [196.0, 246.94, 293.66, 392.0],
    [164.81, 246.94, 329.63, 392.0],
  ];

  const peakBuckets = 160;
  const peaks: number[] = new Array(peakBuckets).fill(0);
  const samplesPerBucket = Math.max(1, Math.floor(numFrames / peakBuckets));

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.min(chords.length - 1, Math.floor((t / durationSec) * chords.length));
    const chord = chords[chordIdx];
    const chordLocal = (t / (durationSec / chords.length)) % 1;
    const env = Math.sin(Math.PI * Math.min(1, chordLocal * 1.05)) * 0.65 + 0.35;
    const masterEnv =
      (t < 0.8 ? t / 0.8 : 1) * (t > durationSec - 1.4 ? Math.max(0, (durationSec - t) / 1.4) : 1);

    // Subtle rhythmic pulse
    const pulse = 0.88 + 0.12 * Math.sin(2 * Math.PI * 1.0 * t);

    let left = 0;
    let right = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = chord[c];
      const detune = c % 2 === 0 ? 1.0018 : 0.9982;
      const wL = Math.sin(2 * Math.PI * f * t) + 0.18 * Math.sin(2 * Math.PI * f * 2 * t);
      const wR = Math.sin(2 * Math.PI * f * detune * t) + 0.18 * Math.sin(2 * Math.PI * f * 2 * detune * t);
      left += wL * (c === 0 ? 0.28 : 0.16);
      right += wR * (c === 0 ? 0.28 : 0.16);
    }

    // Soft bass foundation
    const bassFreq = chord[0] / 2;
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * 0.22;
    left = (left + bass) * env * masterEnv * pulse * 0.42;
    right = (right + bass) * env * masterEnv * pulse * 0.42;

    const lSample = Math.max(-1, Math.min(1, left));
    const rSample = Math.max(-1, Math.min(1, right));

    const bIdx = Math.min(peakBuckets - 1, Math.floor(i / samplesPerBucket));
    const amp = Math.max(Math.abs(lSample), Math.abs(rSample));
    if (amp > peaks[bIdx]) peaks[bIdx] = Math.min(1, amp * 1.8);

    view.setInt16(offset, Math.round(lSample * 32767), true);
    view.setInt16(offset + 2, Math.round(rSample * 32767), true);
    offset += 4;
  }

  const blob = new Blob([buffer], {type: 'audio/wav'});
  const url = URL.createObjectURL(blob);
  return {blob, url, peaks};
}

export function createBlankProject(name = 'Untitled Project'): EditorProject {
  const v1: Track = {
    id: uid('trk'),
    name: 'Video Track 1',
    type: 'video',
    muted: false,
    solo: false,
    locked: false,
    height: 76,
    opacity: 1,
    volumeDb: 0,
    pan: 0,
    compositeMode: 'source-over',
    expanded: true,
    videoFx: [],
    audioFx: [],
  };
  const v2: Track = {
    id: uid('trk'),
    name: 'Overlay / Title Track',
    type: 'video',
    muted: false,
    solo: false,
    locked: false,
    height: 68,
    opacity: 1,
    volumeDb: 0,
    pan: 0,
    compositeMode: 'source-over',
    expanded: true,
    videoFx: [],
    audioFx: [],
  };
  const a1: Track = {
    id: uid('trk'),
    name: 'Audio Track 1',
    type: 'audio',
    muted: false,
    solo: false,
    locked: false,
    height: 64,
    opacity: 1,
    volumeDb: 0,
    pan: 0,
    compositeMode: 'source-over',
    expanded: true,
    videoFx: [],
    audioFx: [],
  };
  return {
    id: uid('proj'),
    version: '1.0.0',
    settings: {...createDefaultSettings(), name},
    tracks: [v2, v1, a1],
    clips: [],
    assets: [],
    markers: [],
    customPlugins: [],
    loopIn: 0,
    loopOut: 10,
    loopEnabled: false,
    masterVolumeDb: 0,
    masterMuted: false,
    updatedAt: Date.now(),
  };
}

export function createStarterDemoProject(): EditorProject {
  const project = createBlankProject('Welcome Edit');
  const titleTrack = project.tracks[0];
  const videoTrack = project.tracks[1];
  const audioTrack = project.tracks[2];

  const {blob, url, peaks} = synthesizeAmbientWavBlob(14, 22050);

  const slateAsset: MediaAsset = {
    id: 'demo_slate',
    name: 'Broadcast Timecode Slate',
    type: 'generated',
    mimeType: 'application/x-generated',
    size: 0,
    duration: 5,
    width: 1920,
    height: 1080,
    generated: {
      kind: 'timecode-slate',
      primaryColor: '#1a2029',
      secondaryColor: '#2b82d9',
      angle: 135,
      textConfig: {
        text: 'VEGACUT STUDIO',
        subText: 'OFFLINE MASTER · 1920×1080 · 30 FPS',
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 72,
        fontWeight: '700',
        color: '#eaecef',
        accentColor: '#2b82d9',
        backgroundColor: '#14171d',
        backgroundOpacity: 0.72,
        align: 'center',
        positionY: 0.5,
        shadow: true,
        letterSpacing: 4,
      },
    },
    isProcedural: true,
    addedAt: Date.now(),
  };

  const barsAsset: MediaAsset = {
    id: 'demo_bars',
    name: 'SMPTE Color Bars (75%)',
    type: 'generated',
    mimeType: 'application/x-generated',
    size: 0,
    duration: 4.5,
    width: 1920,
    height: 1080,
    generated: {
      kind: 'color-bars',
      primaryColor: '#141517',
      secondaryColor: '#2b82d9',
      angle: 0,
    },
    isProcedural: true,
    addedAt: Date.now(),
  };

  const gradientAsset: MediaAsset = {
    id: 'demo_gradient',
    name: 'Cinema Dusk Backdrop',
    type: 'generated',
    mimeType: 'application/x-generated',
    size: 0,
    duration: 5.5,
    width: 1920,
    height: 1080,
    generated: {
      kind: 'gradient',
      primaryColor: '#0f2035',
      secondaryColor: '#1f4e5f',
      angle: 135,
    },
    isProcedural: true,
    addedAt: Date.now(),
  };

  const lowerThirdAsset: MediaAsset = {
    id: 'demo_lower_third',
    name: 'Lower Third Title',
    type: 'generated',
    mimeType: 'application/x-generated',
    size: 0,
    duration: 6,
    width: 1920,
    height: 1080,
    generated: {
      kind: 'lower-third',
      primaryColor: 'transparent',
      secondaryColor: '#2b82d9',
      angle: 0,
      textConfig: {
        text: 'Open Multi-Track Timeline',
        subText: 'Press Space to play · S to split · Import local video or audio to start',
        fontFamily: 'Plus Jakarta Sans',
        fontSize: 42,
        fontWeight: '600',
        color: '#ffffff',
        accentColor: '#2b82d9',
        backgroundColor: '#101318',
        backgroundOpacity: 0.82,
        align: 'left',
        positionY: 0.82,
        shadow: true,
        letterSpacing: 0,
      },
    },
    isProcedural: true,
    addedAt: Date.now(),
  };

  const audioAsset: MediaAsset = {
    id: 'demo_audio_pad',
    name: 'Studio Ambient Pad.wav',
    type: 'audio',
    mimeType: 'audio/wav',
    size: blob.size,
    duration: 14,
    sampleRate: 22050,
    channels: 2,
    hasAudio: true,
    objectUrl: url,
    waveformPeaks: peaks,
    isProcedural: true,
    addedAt: Date.now(),
  };

  const makeClip = (
    asset: MediaAsset,
    trackId: string,
    start: number,
    duration: number,
    color: string,
    extra: Partial<TimelineClip> = {}
  ): TimelineClip => ({
    id: uid('clip'),
    assetId: asset.id,
    trackId,
    name: asset.name,
    type: asset.type,
    start,
    duration,
    sourceStart: 0,
    speed: 1,
    reversed: false,
    muted: false,
    locked: false,
    opacity: 1,
    volumeDb: 0,
    pan: 0,
    fadeIn: 0,
    fadeOut: 0,
    fadeInCurve: 'smooth',
    fadeOutCurve: 'smooth',
    transitionIn: 'none',
    transitionOut: 'none',
    transitionInDuration: 0.75,
    transitionOutDuration: 0.75,
    color,
    transform: {
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      flipH: false,
      flipV: false,
      keyframes: [],
    },
    colorGrade: createDefaultColorGrade(),
    videoFx: [],
    audioFx: [],
    generatedOverride: asset.generated ? structuredClone(asset.generated) : undefined,
    ...extra,
  });

  project.assets = [slateAsset, gradientAsset, barsAsset, lowerThirdAsset, audioAsset];
  project.clips = [
    makeClip(slateAsset, videoTrack.id, 0, 4.5, '#3b73a8', {
      fadeIn: 0.6,
      transitionOut: 'dissolve',
      transitionOutDuration: 0.8,
    }),
    makeClip(gradientAsset, videoTrack.id, 4.0, 5.5, '#2d6e7e', {
      transitionIn: 'crossfade',
      transitionInDuration: 0.8,
      transitionOut: 'push-left',
      transitionOutDuration: 0.65,
      videoFx: [
        {
          id: uid('vfx'),
          type: 'vignette',
          name: 'Vignette',
          enabled: true,
          pluginSource: 'Built-in OFX',
          params: {strength: 0.45, softness: 0.65},
        },
      ],
    }),
    makeClip(barsAsset, videoTrack.id, 9.5, 4.5, '#4b6587', {
      transitionIn: 'push-left',
      transitionInDuration: 0.65,
      fadeOut: 0.8,
    }),
    makeClip(lowerThirdAsset, titleTrack.id, 4.3, 4.8, '#b88232', {
      fadeIn: 0.5,
      fadeOut: 0.5,
    }),
    makeClip(audioAsset, audioTrack.id, 0, 14, '#2b8a78', {
      fadeIn: 0.8,
      fadeOut: 1.4,
      volumeDb: -3,
    }),
  ];
  project.markers = [
    {id: uid('mkr'), time: 0, label: 'Intro Slate', color: '#2b82d9'},
    {id: uid('mkr'), time: 4.3, label: 'Lower Third', color: '#e6a13c'},
    {id: uid('mkr'), time: 9.5, label: 'Color Bars Check', color: '#4db8a8'},
  ];
  project.loopIn = 0;
  project.loopOut = 14;

  return project;
}

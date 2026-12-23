import {
  ColorCurves,
  CubeLutData,
  CurvePoint,
  EnvelopePoint,
  HslSecondary,
  MaskConfig,
  TimelineClip,
} from '../types/editor';
import {clamp, uid} from './timecode';

export function createDefaultCurves(): ColorCurves {
  return {
    enabled: false,
    master: [{x: 0, y: 0}, {x: 1, y: 1}],
    red: [{x: 0, y: 0}, {x: 1, y: 1}],
    green: [{x: 0, y: 0}, {x: 1, y: 1}],
    blue: [{x: 0, y: 0}, {x: 1, y: 1}],
  };
}

export function createDefaultHslSecondary(): HslSecondary {
  return {
    enabled: false,
    hueCenter: 28, // warm skin-tone default
    hueWidth: 36,
    minSat: 0.12,
    minLuma: 0.08,
    shiftHue: 0,
    shiftSat: 1,
    shiftLuma: 0,
    showMask: false,
  };
}

export function createDefaultMask(shape: MaskConfig['shape'] = 'rect'): MaskConfig {
  if (shape === 'ellipse') {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pts.push({x: 0.5 + Math.cos(a) * 0.34, y: 0.5 + Math.sin(a) * 0.34});
    }
    return {enabled: true, shape: 'ellipse', mode: 'positive', feather: 6, inverted: false, points: pts};
  }
  return {
    enabled: true,
    shape,
    mode: 'positive',
    feather: 0,
    inverted: false,
    points: [
      {x: 0.15, y: 0.15},
      {x: 0.85, y: 0.15},
      {x: 0.85, y: 0.85},
      {x: 0.15, y: 0.85},
    ],
  };
}

// Build a 256-entry lookup table from piecewise-smooth curve control points
export function buildCurveLut(points: CurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (sorted.length < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= sorted[0].x) {
      lut[i] = Math.round(clamp(sorted[0].y, 0, 1) * 255);
      continue;
    }
    if (x >= sorted[sorted.length - 1].x) {
      lut[i] = Math.round(clamp(sorted[sorted.length - 1].y, 0, 1) * 255);
      continue;
    }
    let idx = 0;
    for (let j = 0; j < sorted.length - 1; j++) {
      if (x >= sorted[j].x && x <= sorted[j + 1].x) {
        idx = j;
        break;
      }
    }
    const p0 = sorted[Math.max(0, idx - 1)];
    const p1 = sorted[idx];
    const p2 = sorted[idx + 1];
    const p3 = sorted[Math.min(sorted.length - 1, idx + 2)];
    const span = Math.max(0.0001, p2.x - p1.x);
    const t = (x - p1.x) / span;
    // Catmull-Rom smooth interpolation
    const t2 = t * t;
    const t3 = t2 * t;
    const y =
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
    lut[i] = Math.round(clamp(y, 0, 1) * 255);
  }
  return lut;
}

// Parse standard DaVinci / VEGAS .cube 3D LUT files completely offline
export function parseCubeLut(text: string, fallbackName = 'Custom LUT'): CubeLutData {
  const lines = text.split(/\r?\n/);
  let title = fallbackName;
  let size = 0;
  const data: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '') || fallbackName;
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = parseInt(line.split(/\s+/)[1] || '0', 10);
      continue;
    }
    if (/^(DOMAIN_MIN|DOMAIN_MAX|LUT_1D_SIZE)/.test(line)) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        data.push(clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1));
      }
    }
  }

  if (!size || data.length < size * size * size * 3) {
    throw new Error('Invalid .cube 3D LUT file (expected LUT_3D_SIZE and RGB triplets).');
  }

  return {title, size, data};
}

export function sampleCubeLut(lut: CubeLutData, r: number, g: number, b: number): [number, number, number] {
  const s = lut.size;
  const maxIdx = s - 1;
  const rf = clamp(r, 0, 1) * maxIdx;
  const gf = clamp(g, 0, 1) * maxIdx;
  const bf = clamp(b, 0, 1) * maxIdx;

  const r0 = Math.floor(rf);
  const g0 = Math.floor(gf);
  const b0 = Math.floor(bf);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);

  const rd = rf - r0;
  const gd = gf - g0;
  const bd = bf - b0;

  const at = (ri: number, gi: number, bi: number) => ((bi * s + gi) * s + ri) * 3;
  const d = lut.data;

  const i000 = at(r0, g0, b0);
  const i100 = at(r1, g0, b0);
  const i010 = at(r0, g1, b0);
  const i110 = at(r1, g1, b0);
  const i001 = at(r0, g0, b1);
  const i101 = at(r1, g0, b1);
  const i011 = at(r0, g1, b1);
  const i111 = at(r1, g1, b1);

  const lerp = (a: number, bVal: number, t: number) => a + (bVal - a) * t;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c00 = lerp(d[i000 + c], d[i100 + c], rd);
    const c10 = lerp(d[i010 + c], d[i110 + c], rd);
    const c01 = lerp(d[i001 + c], d[i101 + c], rd);
    const c11 = lerp(d[i011 + c], d[i111 + c], rd);
    const c0 = lerp(c00, c10, gd);
    const c1 = lerp(c01, c11, gd);
    out[c] = lerp(c0, c1, bd);
  }
  return out;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

export function evaluateEnvelope(points: EnvelopePoint[] | undefined, localTime: number, fallback: number): number {
  if (!points || points.length === 0) return fallback;
  const sorted = [...points].sort((a, b) => a.timeOffset - b.timeOffset);
  if (localTime <= sorted[0].timeOffset) return sorted[0].value;
  if (localTime >= sorted[sorted.length - 1].timeOffset) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.timeOffset && localTime <= b.timeOffset) {
      const t = (localTime - a.timeOffset) / Math.max(0.0001, b.timeOffset - a.timeOffset);
      return a.value + (b.value - a.value) * t;
    }
  }
  return fallback;
}

// Offline Multicam Waveform Auto-Sync using normalized cross-correlation
export function computeWaveformLag(refPeaks: number[], targetPeaks: number[]): number {
  const maxLag = Math.min(80, Math.floor(Math.min(refPeaks.length, targetPeaks.length) * 0.5));
  let bestLag = 0;
  let bestScore = -Infinity;

  for (let lag = -maxLag; lag <= maxLag; lag++) {
    let score = 0;
    let count = 0;
    for (let i = 0; i < targetPeaks.length; i++) {
      const j = i + lag;
      if (j < 0 || j >= refPeaks.length) continue;
      score += targetPeaks[i] * refPeaks[j];
      count++;
    }
    const norm = count > 0 ? score / count : 0;
    if (norm > bestScore) {
      bestScore = norm;
      bestLag = lag;
    }
  }
  return bestLag;
}

// Parse SRT subtitles into title event definitions
export interface ParsedSrtCue {
  start: number;
  end: number;
  text: string;
}

function parseSrtTimestamp(ts: string): number {
  const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
}

export function parseSrtFile(content: string): ParsedSrtCue[] {
  const blocks = content.replace(/\r\n/g, '\n').split(/\n\n+/);
  const cues: ParsedSrtCue[] = [];
  for (const b of blocks) {
    const lines = b.trim().split('\n');
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;
    const [a, bStr] = lines[timeLineIdx].split('-->');
    const start = parseSrtTimestamp(a);
    const end = parseSrtTimestamp(bStr);
    const text = lines.slice(timeLineIdx + 1).join(' ').trim();
    if (end > start && text) cues.push({start, end, text});
  }
  return cues;
}

// Parse CMX 3600 EDL cut list
export interface ParsedEdlEvent {
  name: string;
  start: number;
  duration: number;
  sourceStart: number;
  type: 'video' | 'audio';
}

function smpteToSec(tc: string, fps = 30): number {
  const parts = tc.trim().split(/[:;]/).map((n) => parseInt(n, 10) || 0);
  if (parts.length < 4) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2] + parts[3] / Math.max(1, fps);
}

export function parseEdlFile(content: string, fps = 30): ParsedEdlEvent[] {
  const lines = content.split(/\r?\n/);
  const events: ParsedEdlEvent[] = [];
  let current: ParsedEdlEvent | null = null;
  for (const line of lines) {
    const m = line.match(/^\d+\s+\S+\s+(V|A)\s+\S+\s+([\d:;]+)\s+([\d:;]+)\s+([\d:;]+)\s+([\d:;]+)/);
    if (m) {
      const srcIn = smpteToSec(m[2], fps);
      const recIn = smpteToSec(m[4], fps);
      const recOut = smpteToSec(m[5], fps);
      current = {
        name: `EDL Cut ${events.length + 1}`,
        start: recIn,
        duration: Math.max(0.25, recOut - recIn),
        sourceStart: srcIn,
        type: m[1] === 'A' ? 'audio' : 'video',
      };
      events.push(current);
      continue;
    }
    const nameMatch = line.match(/FROM CLIP NAME:\s*(.+)/i);
    if (nameMatch && current) {
      current.name = nameMatch[1].trim();
    }
  }
  return events;
}

// Parse FCPXML / Premiere XML clip items safely using DOMParser
export function parseXmlTimeline(content: string): ParsedEdlEvent[] {
  const doc = new DOMParser().parseFromString(content, 'application/xml');
  const events: ParsedEdlEvent[] = [];
  const clipItems = Array.from(doc.querySelectorAll('clipitem, asset-clip'));
  let running = 0;
  for (const el of clipItems) {
    const name = el.querySelector('name')?.textContent?.trim() || el.getAttribute('name') || `XML Clip ${events.length + 1}`;
    const durAttr = el.getAttribute('duration');
    let dur = 4;
    if (durAttr) {
      const frac = durAttr.match(/(\d+)\/(\d+)s/);
      if (frac) dur = Number(frac[1]) / Math.max(1, Number(frac[2]));
      else dur = parseFloat(durAttr) || 4;
    } else {
      const sNode = el.querySelector('start')?.textContent;
      const eNode = el.querySelector('end')?.textContent;
      if (sNode && eNode) {
        const diff = (parseFloat(eNode) - parseFloat(sNode)) / 30;
        if (diff > 0.1) dur = diff;
      }
    }
    events.push({
      name,
      start: running,
      duration: clamp(dur, 0.25, 3600),
      sourceStart: 0,
      type: 'video',
    });
    running += clamp(dur, 0.25, 3600);
  }
  return events;
}

// Build a clean motion-tracked keyframe series using simple luminance block matching
export function trackFeatureAcrossCanvas(
  renderAtTime: (t: number) => HTMLCanvasElement | null,
  clip: TimelineClip,
  targetXNorm: number,
  targetYNorm: number,
  steps = 8
): Array<{id: string; timeOffset: number; x: number; y: number; scale: number; rotation: number; opacity: number}> {
  const kfs = [];
  const patchR = 10;
  const searchR = 20;

  let curX = targetXNorm;
  let curY = targetYNorm;
  let refPatch: Float32Array | null = null;

  for (let s = 0; s <= steps; s++) {
    const localT = (s / steps) * clip.duration;
    const canvas = renderAtTime(clip.start + localT);
    if (!canvas || canvas.width < 40 || canvas.height < 40) continue;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) continue;

    const cx = Math.round(clamp(curX, 0.08, 0.92) * canvas.width);
    const cy = Math.round(clamp(curY, 0.08, 0.92) * canvas.height);

    const samplePatch = (px: number, py: number) => {
      const size = patchR * 2 + 1;
      const sx = clamp(px - patchR, 0, canvas.width - size);
      const sy = clamp(py - patchR, 0, canvas.height - size);
      const img = ctx.getImageData(sx, sy, size, size).data;
      const arr = new Float32Array(size * size);
      for (let i = 0; i < arr.length; i++) {
        arr[i] = 0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2];
      }
      return arr;
    };

    if (!refPatch) {
      refPatch = samplePatch(cx, cy);
    } else {
      let bestSad = Infinity;
      let bestX = cx;
      let bestY = cy;
      for (let dy = -searchR; dy <= searchR; dy += 4) {
        for (let dx = -searchR; dx <= searchR; dx += 4) {
          const cand = samplePatch(cx + dx, cy + dy);
          let sad = 0;
          for (let k = 0; k < cand.length; k += 2) sad += Math.abs(cand[k] - refPatch[k]);
          if (sad < bestSad) {
            bestSad = sad;
            bestX = cx + dx;
            bestY = cy + dy;
          }
        }
      }
      curX = bestX / canvas.width;
      curY = bestY / canvas.height;
      refPatch = samplePatch(bestX, bestY);
    }

    kfs.push({
      id: uid('kf'),
      timeOffset: localT,
      x: (targetXNorm - curX) * 0.65,
      y: (targetYNorm - curY) * 0.65,
      scale: clip.transform.scale,
      rotation: clip.transform.rotation,
      opacity: clip.opacity,
    });
  }

  return kfs;
}

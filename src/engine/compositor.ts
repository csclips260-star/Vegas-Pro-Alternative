import {
  ColorGrade,
  EditorProject,
  GeneratedConfig,
  MaskConfig,
  MediaAsset,
  SafeGuideMode,
  TimelineClip,
  Track,
  VideoFxInstance,
} from '../types/editor';
import {
  buildCurveLut,
  evaluateEnvelope,
  hslToRgb,
  rgbToHsl,
  sampleCubeLut,
} from '../utils/colorTools';
import {clamp, evaluateFadeCurve, formatTimecode, getFadeMultiplier} from '../utils/timecode';

export interface MediaElementCache {
  videos: Map<string, HTMLVideoElement>;
  images: Map<string, HTMLImageElement>;
}

export function createMediaElementCache(): MediaElementCache {
  return {
    videos: new Map(),
    images: new Map(),
  };
}

export function getOrCreateVideoEl(cache: MediaElementCache, asset: MediaAsset): HTMLVideoElement | null {
  if (!asset.objectUrl) return null;
  let el = cache.videos.get(asset.id);
  if (!el) {
    el = document.createElement('video');
    el.src = asset.objectUrl;
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    cache.videos.set(asset.id, el);
  } else if (el.src !== asset.objectUrl) {
    el.src = asset.objectUrl;
  }
  return el;
}

export function getOrCreateImageEl(cache: MediaElementCache, asset: MediaAsset): HTMLImageElement | null {
  if (!asset.objectUrl) return null;
  let el = cache.images.get(asset.id);
  if (!el) {
    el = new Image();
    el.src = asset.objectUrl;
    cache.images.set(asset.id, el);
  } else if (el.src !== asset.objectUrl) {
    el.src = asset.objectUrl;
  }
  return el;
}

export function disposeMediaCache(cache: MediaElementCache) {
  cache.videos.forEach((v) => {
    v.pause();
    v.removeAttribute('src');
    v.load();
  });
  cache.videos.clear();
  cache.images.clear();
}

export function getVisibleTracks(tracks: Track[]): Track[] {
  const visualTracks = tracks.filter((t) => t.type === 'video' || t.type === 'adjustment');
  const anySolo = visualTracks.some((t) => t.solo);
  return [...visualTracks].reverse().filter((t) => (anySolo ? t.solo : !t.muted));
}

export function interpolateTransform(clip: TimelineClip, localTime: number) {
  const kfs = clip.transform.keyframes;
  if (!kfs || kfs.length === 0) {
    return {
      x: clip.transform.x,
      y: clip.transform.y,
      scale: clip.transform.scale,
      rotation: clip.transform.rotation,
      opacity: clip.opacity,
    };
  }
  const sorted = [...kfs].sort((a, b) => a.timeOffset - b.timeOffset);
  if (localTime <= sorted[0].timeOffset) return sorted[0];
  if (localTime >= sorted[sorted.length - 1].timeOffset) return sorted[sorted.length - 1];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.timeOffset && localTime <= b.timeOffset) {
      const t = (localTime - a.timeOffset) / Math.max(0.0001, b.timeOffset - a.timeOffset);
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        scale: a.scale + (b.scale - a.scale) * t,
        rotation: a.rotation + (b.rotation - a.rotation) * t,
        opacity: a.opacity + (b.opacity - a.opacity) * t,
      };
    }
  }
  return {
    x: clip.transform.x,
    y: clip.transform.y,
    scale: clip.transform.scale,
    rotation: clip.transform.rotation,
    opacity: clip.opacity,
  };
}

function drawColorBars(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const topColors = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0'];
  const bw = w / topColors.length;
  for (let i = 0; i < topColors.length; i++) {
    ctx.fillStyle = topColors[i];
    ctx.fillRect(i * bw, 0, Math.ceil(bw), h * 0.67);
  }
  const midColors = ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0'];
  for (let i = 0; i < midColors.length; i++) {
    ctx.fillStyle = midColors[i];
    ctx.fillRect(i * bw, h * 0.67, Math.ceil(bw), h * 0.08);
  }
  const botY = h * 0.75;
  const botH = h * 0.25;
  ctx.fillStyle = '#00214c';
  ctx.fillRect(0, botY, w * 0.178, botH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(w * 0.178, botY, w * 0.178, botH);
  ctx.fillStyle = '#32006a';
  ctx.fillRect(w * 0.356, botY, w * 0.178, botH);
  ctx.fillStyle = '#131313';
  ctx.fillRect(w * 0.534, botY, w * 0.178, botH);
  ctx.fillStyle = '#090909';
  ctx.fillRect(w * 0.712, botY, w * 0.048, botH);
  ctx.fillStyle = '#131313';
  ctx.fillRect(w * 0.76, botY, w * 0.048, botH);
  ctx.fillStyle = '#1d1d1d';
  ctx.fillRect(w * 0.808, botY, w * 0.048, botH);
  ctx.fillStyle = '#131313';
  ctx.fillRect(w * 0.856, botY, w * 0.144, botH);
}

function drawGeneratedMedia(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cfg: GeneratedConfig,
  timelineTime: number,
  fps: number
) {
  const scaleFactor = h / 1080;

  if (cfg.kind === 'solid') {
    ctx.fillStyle = cfg.primaryColor || '#141517';
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (cfg.kind === 'color-bars') {
    drawColorBars(ctx, w, h);
    return;
  }

  if (cfg.kind === 'gradient') {
    const rad = ((cfg.angle + Math.sin(timelineTime * 0.35) * 14) * Math.PI) / 180;
    const dx = Math.cos(rad) * w * 0.6;
    const dy = Math.sin(rad) * h * 0.6;
    const grad = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
    grad.addColorStop(0, cfg.primaryColor || '#0f2035');
    grad.addColorStop(1, cfg.secondaryColor || '#1f4e5f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const orbX = w * (0.3 + 0.35 * (0.5 + 0.5 * Math.sin(timelineTime * 0.5)));
    const orbY = h * (0.42 + 0.1 * Math.cos(timelineTime * 0.4));
    const rg = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, w * 0.45);
    rg.addColorStop(0, 'rgba(92, 178, 224, 0.28)');
    rg.addColorStop(0.5, 'rgba(43, 130, 217, 0.08)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, scaleFactor * 2);
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.5);
    ctx.lineTo(w * 0.92, h * 0.5);
    ctx.stroke();
    return;
  }

  if (cfg.kind === 'timecode-slate') {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, cfg.primaryColor || '#14171d');
    grad.addColorStop(1, '#0b0d10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = Math.max(1, scaleFactor * 1.5);
    const step = 120 * scaleFactor;
    for (let x = step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const pad = 72 * scaleFactor;
    ctx.strokeStyle = 'rgba(43, 130, 217, 0.55)';
    ctx.lineWidth = Math.max(1.5, scaleFactor * 3);
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    const tc = cfg.textConfig;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tc?.color || '#eaecef';
    ctx.font = `700 ${Math.round((tc?.fontSize || 76) * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(tc?.text || 'VEGACUT STUDIO', w / 2, h * 0.41);

    ctx.fillStyle = '#9aa3b0';
    ctx.font = `500 ${Math.round(24 * scaleFactor)}px "IBM Plex Mono", monospace`;
    ctx.fillText(tc?.subText || 'OFFLINE MASTER', w / 2, h * 0.51);

    const smpte = formatTimecode(timelineTime, fps, 'smpte');
    ctx.fillStyle = '#1b212a';
    const bw = 420 * scaleFactor;
    const bh = 86 * scaleFactor;
    ctx.fillRect(w / 2 - bw / 2, h * 0.60 - bh / 2, bw, bh);
    ctx.strokeStyle = cfg.secondaryColor || '#2b82d9';
    ctx.lineWidth = Math.max(1, scaleFactor * 2);
    ctx.strokeRect(w / 2 - bw / 2, h * 0.60 - bh / 2, bw, bh);
    ctx.fillStyle = '#e6ecf5';
    ctx.font = `600 ${Math.round(48 * scaleFactor)}px "IBM Plex Mono", monospace`;
    ctx.fillText(smpte, w / 2, h * 0.602);
    return;
  }

  if (cfg.kind === 'lower-third' && cfg.textConfig) {
    const tc = cfg.textConfig;
    const barW = Math.min(w * 0.72, Math.max(w * 0.36, 980 * scaleFactor));
    const barH = 148 * scaleFactor;
    const x = tc.align === 'center' ? (w - barW) / 2 : tc.align === 'right' ? w - barW - 88 * scaleFactor : 88 * scaleFactor;
    const y = h * tc.positionY - barH / 2;

    if (tc.backgroundOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = tc.backgroundOpacity;
      ctx.fillStyle = tc.backgroundColor || '#101318';
      ctx.fillRect(x, y, barW, barH);
      ctx.restore();
    }
    ctx.fillStyle = tc.accentColor || '#2b82d9';
    ctx.fillRect(x, y, 8 * scaleFactor, barH);

    const textX = tc.align === 'center' ? x + barW / 2 : tc.align === 'right' ? x + barW - 30 * scaleFactor : x + 36 * scaleFactor;
    ctx.textAlign = tc.align;
    ctx.textBaseline = 'middle';
    if (tc.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 10 * scaleFactor;
      ctx.shadowOffsetY = 2 * scaleFactor;
    }
    ctx.fillStyle = tc.color || '#ffffff';
    ctx.font = `${tc.fontWeight} ${Math.round(tc.fontSize * scaleFactor)}px "${tc.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;
    ctx.fillText(tc.text, textX, y + barH * 0.38);

    if (tc.subText) {
      ctx.fillStyle = '#c8d0dc';
      ctx.font = `400 ${Math.round(tc.fontSize * 0.56 * scaleFactor)}px "${tc.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;
      ctx.fillText(tc.subText, textX, y + barH * 0.72);
    }
    ctx.shadowBlur = 0;
    return;
  }

  if (cfg.kind === 'text' && cfg.textConfig) {
    const tc = cfg.textConfig;
    const textX = tc.align === 'center' ? w / 2 : tc.align === 'right' ? w * 0.9 : w * 0.1;
    const textY = h * tc.positionY;

    ctx.textAlign = tc.align;
    ctx.textBaseline = 'middle';
    const fontPx = Math.round(tc.fontSize * scaleFactor);
    ctx.font = `${tc.fontWeight} ${fontPx}px "${tc.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;

    if (tc.backgroundOpacity > 0.01) {
      const m = ctx.measureText(tc.text || ' ');
      const padX = 32 * scaleFactor;
      const padY = 18 * scaleFactor;
      const bx =
        tc.align === 'center'
          ? textX - m.width / 2 - padX
          : tc.align === 'right'
            ? textX - m.width - padX
            : textX - padX;
      ctx.save();
      ctx.globalAlpha = tc.backgroundOpacity;
      ctx.fillStyle = tc.backgroundColor || '#000000';
      ctx.fillRect(bx, textY - fontPx * 0.6 - padY, m.width + padX * 2, fontPx * 1.2 + padY * 2);
      ctx.restore();
    }

    if (tc.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 14 * scaleFactor;
      ctx.shadowOffsetY = 3 * scaleFactor;
    }
    ctx.fillStyle = tc.color || '#ffffff';
    ctx.fillText(tc.text, textX, textY);
    if (tc.subText) {
      ctx.font = `400 ${Math.round(fontPx * 0.5)}px "${tc.fontFamily || 'Plus Jakarta Sans'}", sans-serif`;
      ctx.fillStyle = '#d3dae5';
      ctx.fillText(tc.subText, textX, textY + fontPx * 0.92);
    }
    ctx.shadowBlur = 0;
  }
}

function buildCssFilter(fxList: VideoFxInstance[], grade: ColorGrade): string {
  const parts: string[] = [];

  if (grade.enabled) {
    const expMul = Math.pow(2, grade.exposure * 0.65);
    const conMul = Math.max(0.1, 1 + grade.contrast * 0.85);
    const satMul = clamp(grade.saturation, 0, 3);
    if (Math.abs(expMul - 1) > 0.01) parts.push(`brightness(${expMul.toFixed(3)})`);
    if (Math.abs(conMul - 1) > 0.01) parts.push(`contrast(${conMul.toFixed(3)})`);
    if (Math.abs(satMul - 1) > 0.01) parts.push(`saturate(${satMul.toFixed(3)})`);
    if (grade.temperature > 0.02) parts.push(`sepia(${(grade.temperature * 0.35).toFixed(3)})`);
    if (grade.temperature < -0.02) parts.push(`hue-rotate(${(grade.temperature * 22).toFixed(1)}deg)`);
  }

  for (const fx of fxList) {
    if (!fx.enabled) continue;
    const p = fx.params;
    switch (fx.type) {
      case 'brightness-contrast': {
        const b = 1 + Number(p.brightness || 0) * 0.7;
        const c = 1 + Number(p.contrast || 0) * 0.8;
        parts.push(`brightness(${clamp(b, 0.1, 3).toFixed(3)}) contrast(${clamp(c, 0.1, 3).toFixed(3)})`);
        break;
      }
      case 'hue-saturation':
        parts.push(
          `hue-rotate(${Number(p.hue || 0)}deg) saturate(${Number(p.saturation ?? 1)}) brightness(${Number(p.lightness ?? 1)})`
        );
        break;
      case 'gaussian-blur': {
        const r = Number(p.radius || 0);
        if (r > 0) parts.push(`blur(${r}px)`);
        break;
      }
      case 'sepia':
        parts.push(`sepia(${clamp(Number(p.amount ?? 0.85), 0, 1)})`);
        break;
      case 'black-white':
        parts.push(`grayscale(1) contrast(${clamp(Number(p.contrast ?? 1.1), 0.3, 3)})`);
        break;
      case 'invert':
        parts.push(`invert(${clamp(Number(p.amount ?? 1), 0, 1)})`);
        break;
      case 'deflicker': {
        const amt = clamp(Number(p.amount ?? 0.3), 0, 1);
        if (amt > 0.02) parts.push(`contrast(${(1 - amt * 0.06).toFixed(3)}) brightness(${(1 + amt * 0.03).toFixed(3)})`);
        break;
      }
      default:
        break;
    }
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function applyPixelFx(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fxList: VideoFxInstance[],
  grade: ColorGrade
) {
  const hasWheels =
    grade.enabled &&
    Math.abs(grade.lift.r) +
      Math.abs(grade.lift.g) +
      Math.abs(grade.lift.b) +
      Math.abs(grade.lift.master) +
      Math.abs(grade.gamma.r) +
      Math.abs(grade.gamma.g) +
      Math.abs(grade.gamma.b) +
      Math.abs(grade.gamma.master) +
      Math.abs(grade.gain.r) +
      Math.abs(grade.gain.g) +
      Math.abs(grade.gain.b) +
      Math.abs(grade.gain.master) +
      Math.abs(grade.tint) +
      Math.abs(grade.shadows) +
      Math.abs(grade.highlights) >
      0.01;

  const hasCurves = !!grade.curves?.enabled;
  const hasHsl = !!grade.hslSecondary?.enabled;
  const hasCube = !!grade.cubeLut;
  const chromaFx = fxList.find((f) => f.enabled && f.type === 'chroma-key');
  const sharpenFx = fxList.find((f) => f.enabled && f.type === 'sharpen');
  const lensFx = fxList.find((f) => f.enabled && f.type === 'lens-distortion');

  if (!hasWheels && !hasCurves && !hasHsl && !hasCube && !chromaFx && !sharpenFx && !lensFx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const mLut = hasCurves && grade.curves ? buildCurveLut(grade.curves.master) : null;
  const rLut = hasCurves && grade.curves ? buildCurveLut(grade.curves.red) : null;
  const gLut = hasCurves && grade.curves ? buildCurveLut(grade.curves.green) : null;
  const bLut = hasCurves && grade.curves ? buildCurveLut(grade.curves.blue) : null;

  if (hasWheels || hasCurves || hasHsl || hasCube || chromaFx) {
    const keyRgb = chromaFx ? hexToRgb(String(chromaFx.params.keyColor || '#00b140')) : [0, 177, 64];
    const threshold = chromaFx ? Number(chromaFx.params.threshold ?? 0.32) * 442 : 0;
    const softness = chromaFx ? Number(chromaFx.params.softness ?? 0.12) * 442 : 1;

    const lR = grade.lift.r + grade.lift.master + grade.shadows * 0.25;
    const lG = grade.lift.g + grade.lift.master + grade.shadows * 0.25;
    const lB = grade.lift.b + grade.lift.master + grade.shadows * 0.25;
    const gmR = Math.max(0.25, 1 - (grade.gamma.r + grade.gamma.master) * 0.55);
    const gmG = Math.max(0.25, 1 - (grade.gamma.g + grade.gamma.master + grade.tint * 0.18) * 0.55);
    const gmB = Math.max(0.25, 1 - (grade.gamma.b + grade.gamma.master) * 0.55);
    const gnR = Math.max(0.1, 1 + (grade.gain.r + grade.gain.master + grade.highlights * 0.25) * 0.65);
    const gnG = Math.max(0.1, 1 + (grade.gain.g + grade.gain.master + grade.highlights * 0.25) * 0.65);
    const gnB = Math.max(0.1, 1 + (grade.gain.b + grade.gain.master + grade.highlights * 0.25) * 0.65);

    const hsl = grade.hslSecondary;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i];
      let g = d[i + 1];
      let b = d[i + 2];

      if (chromaFx) {
        const dist = Math.hypot(r - keyRgb[0], g - keyRgb[1], b - keyRgb[2]);
        if (dist < threshold) {
          d[i + 3] = 0;
          continue;
        } else if (dist < threshold + softness) {
          d[i + 3] = Math.round(d[i + 3] * ((dist - threshold) / softness));
        }
      }

      if (hasWheels) {
        let nr = r / 255;
        let ng = g / 255;
        let nb = b / 255;
        nr = Math.pow(clamp(nr + lR * 0.25 * (1 - nr), 0, 1), gmR) * gnR;
        ng = Math.pow(clamp(ng + lG * 0.25 * (1 - ng), 0, 1), gmG) * gnG;
        nb = Math.pow(clamp(nb + lB * 0.25 * (1 - nb), 0, 1), gmB) * gnB;
        r = clamp(nr * 255, 0, 255);
        g = clamp(ng * 255, 0, 255);
        b = clamp(nb * 255, 0, 255);
      }

      if (mLut && rLut && gLut && bLut) {
        r = rLut[mLut[r | 0]];
        g = gLut[mLut[g | 0]];
        b = bLut[mLut[b | 0]];
      }

      if (hasCube && grade.cubeLut) {
        const [lr, lg, lb] = sampleCubeLut(grade.cubeLut, r / 255, g / 255, b / 255);
        r = clamp(lr * 255, 0, 255);
        g = clamp(lg * 255, 0, 255);
        b = clamp(lb * 255, 0, 255);
      }

      if (hsl && hsl.enabled) {
        const [hh, hs, hl] = rgbToHsl(r / 255, g / 255, b / 255);
        let hDiff = Math.abs(hh - hsl.hueCenter);
        if (hDiff > 180) hDiff = 360 - hDiff;
        const match = hDiff <= hsl.hueWidth && hs >= hsl.minSat && hl >= hsl.minLuma;
        if (hsl.showMask) {
          const mv = match ? 255 : 18;
          r = mv;
          g = mv;
          b = mv;
        } else if (match) {
          const weight = clamp(1 - hDiff / Math.max(1, hsl.hueWidth), 0, 1);
          const [nr, ng, nb] = hslToRgb(
            hh + hsl.shiftHue * weight,
            clamp(hs * (1 + (hsl.shiftSat - 1) * weight), 0, 1),
            clamp(hl + hsl.shiftLuma * weight, 0, 1)
          );
          r = clamp(nr * 255, 0, 255);
          g = clamp(ng * 255, 0, 255);
          b = clamp(nb * 255, 0, 255);
        }
      }

      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
    }
  }

  if (sharpenFx && w * h <= 960 * 540) {
    const amt = Number(sharpenFx.params.amount || 0.5) * 0.5;
    if (amt > 0.02) {
      const copy = new Uint8ClampedArray(d);
      const stride = w * 4;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = y * stride + x * 4;
          for (let c = 0; c < 3; c++) {
            const center = copy[idx + c];
            const sum = copy[idx + c - 4] + copy[idx + c + 4] + copy[idx + c - stride] + copy[idx + c + stride];
            d[idx + c] = clamp(center + amt * (4 * center - sum), 0, 255);
          }
        }
      }
    }
  }

  if (lensFx && w * h <= 960 * 540) {
    const k = Number(lensFx.params.strength || 0) * 0.45;
    if (Math.abs(k) > 0.01) {
      const copy = new Uint8ClampedArray(d);
      const cx = w / 2;
      const cy = h / 2;
      const norm = Math.hypot(cx, cy);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = (x - cx) / norm;
          const dy = (y - cy) / norm;
          const r2 = dx * dx + dy * dy;
          const scale = 1 + k * r2;
          const sx = Math.round(cx + dx * norm * scale);
          const sy = Math.round(cy + dy * norm * scale);
          const di = (y * w + x) * 4;
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const si = (sy * w + sx) * 4;
            d[di] = copy[si];
            d[di + 1] = copy[si + 1];
            d[di + 2] = copy[si + 2];
            d[di + 3] = copy[si + 3];
          } else {
            d[di] = 0;
            d[di + 1] = 0;
            d[di + 2] = 0;
            d[di + 3] = 255;
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function applyMaskToCanvas(ctx: CanvasRenderingContext2D, w: number, h: number, mask?: MaskConfig) {
  if (!mask || !mask.enabled || !mask.points || mask.points.length < 3) return;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = w;
  maskCanvas.height = h;
  const mctx = maskCanvas.getContext('2d');
  if (!mctx) return;

  if (mask.feather > 0) {
    mctx.filter = `blur(${mask.feather}px)`;
  }

  const drawPath = () => {
    const pts = mask.points;
    mctx.beginPath();
    if ((mask.curved || mask.shape === 'ellipse') && pts.length >= 3) {
      const n = pts.length;
      const startX = ((pts[n - 1].x + pts[0].x) / 2) * w;
      const startY = ((pts[n - 1].y + pts[0].y) / 2) * h;
      mctx.moveTo(startX, startY);
      for (let i = 0; i < n; i++) {
        const cur = pts[i];
        const next = pts[(i + 1) % n];
        const midX = ((cur.x + next.x) / 2) * w;
        const midY = ((cur.y + next.y) / 2) * h;
        mctx.quadraticCurveTo(cur.x * w, cur.y * h, midX, midY);
      }
    } else {
      mctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) {
        mctx.lineTo(pts[i].x * w, pts[i].y * h);
      }
    }
    mctx.closePath();
  };

  const subtract = (mask.mode === 'negative') !== mask.inverted;
  mctx.fillStyle = '#ffffff';
  if (subtract) {
    mctx.fillRect(0, 0, w, h);
    mctx.globalCompositeOperation = 'destination-out';
    drawPath();
    mctx.fill();
  } else {
    drawPath();
    mctx.fill();
  }

  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCanvas, 0, 0);
  ctx.restore();
}

function applyOverlayFx(
  ctx: CanvasRenderingContext2D,
  tempCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  fxList: VideoFxInstance[]
) {
  for (const fx of fxList) {
    if (!fx.enabled) continue;
    const p = fx.params;

    if (fx.type === 'glow') {
      const intensity = Number(p.intensity ?? 0.45);
      const radius = Number(p.radius ?? 14);
      if (intensity > 0.01) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp(intensity * 0.65, 0, 1);
        ctx.filter = `blur(${radius}px) brightness(1.15)`;
        ctx.drawImage(tempCanvas, 0, 0);
        ctx.restore();
      }
    }

    if (fx.type === 'pixelate') {
      const block = Math.max(2, Math.round(Number(p.size || 12)));
      const sw = Math.max(1, Math.floor(w / block));
      const sh = Math.max(1, Math.floor(h / block));
      const mini = document.createElement('canvas');
      mini.width = sw;
      mini.height = sh;
      const mctx = mini.getContext('2d');
      if (mctx) {
        mctx.drawImage(ctx.canvas, 0, 0, sw, sh);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(mini, 0, 0, w, h);
        ctx.restore();
      }
    }

    if (fx.type === 'mirror') {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(ctx.canvas, 0, 0, w / 2, h, 0, 0, w / 2, h);
      ctx.restore();
    }

    if (fx.type === 'vignette') {
      const strength = clamp(Number(p.strength ?? 0.55), 0, 1);
      const softness = clamp(Number(p.softness ?? 0.6), 0.1, 1);
      if (strength > 0.01) {
        const inner = Math.min(w, h) * (0.2 + (1 - softness) * 0.35);
        const outer = Math.hypot(w, h) * 0.55;
        const rg = ctx.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, outer);
        rg.addColorStop(0, 'rgba(0,0,0,0)');
        rg.addColorStop(1, `rgba(0,0,0,${(strength * 0.92).toFixed(3)})`);
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      }
    }

    if (fx.type === 'film-grain') {
      const amt = clamp(Number(p.amount ?? 0.16), 0, 0.7);
      if (amt > 0.01) {
        ctx.save();
        ctx.globalAlpha = amt * 0.45;
        const count = Math.min(1800, Math.round((w * h) / 600));
        for (let i = 0; i < count; i++) {
          const gx = Math.random() * w;
          const gy = Math.random() * h;
          const lum = Math.random() > 0.5 ? 255 : 0;
          ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
          ctx.fillRect(gx, gy, 2, 2);
        }
        ctx.restore();
      }
    }

    if (fx.type === 'letterbox') {
      const barH = clamp(Number(p.amount ?? 0.12), 0, 0.4) * h;
      if (barH > 0.5) {
        ctx.fillStyle = String(p.color || '#000000');
        ctx.fillRect(0, 0, w, barH);
        ctx.fillRect(0, h - barH, w, barH);
      }
    }

    if (fx.type === 'chromatic-aberration') {
      const shift = Math.round(clamp(Number(p.shift ?? 6), 0, 32));
      const blend = clamp(Number(p.opacity ?? 0.55), 0, 1);
      if (shift > 0 && blend > 0.01) {
        const snap = document.createElement('canvas');
        snap.width = w;
        snap.height = h;
        const sctx = snap.getContext('2d');
        if (sctx) {
          sctx.drawImage(ctx.canvas, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = blend * 0.45;
          ctx.filter = 'sepia(1) hue-rotate(-50deg) saturate(3)';
          ctx.drawImage(snap, -shift, 0);
          ctx.filter = 'sepia(1) hue-rotate(175deg) saturate(3)';
          ctx.drawImage(snap, shift, 0);
          ctx.filter = 'none';
          ctx.restore();
        }
      }
    }

    if (fx.type === 'motion-blur') {
      const dist = clamp(Number(p.distance ?? 14), 0, 48);
      const rad = (Number(p.angle ?? 0) * Math.PI) / 180;
      if (dist > 0.5) {
        const snap = document.createElement('canvas');
        snap.width = w;
        snap.height = h;
        const sctx = snap.getContext('2d');
        if (sctx) {
          sctx.drawImage(ctx.canvas, 0, 0);
          const taps = 6;
          ctx.save();
          ctx.globalAlpha = 1 / (taps + 1);
          const dx = Math.cos(rad) * (dist / taps);
          const dy = Math.sin(rad) * (dist / taps);
          for (let i = -taps / 2; i <= taps / 2; i++) {
            if (i === 0) continue;
            ctx.drawImage(snap, dx * i, dy * i);
          }
          ctx.restore();
        }
      }
    }

    if (fx.type === 'broadcast-safe') {
      const low = clamp(Number(p.low ?? 16), 0, 32);
      const high = clamp(Number(p.high ?? 235), 220, 255);
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] < low) d[i] = low;
        else if (d[i] > high) d[i] = high;
        if (d[i + 1] < low) d[i + 1] = low;
        else if (d[i + 1] > high) d[i + 1] = high;
        if (d[i + 2] < low) d[i + 2] = low;
        else if (d[i + 2] > high) d[i + 2] = high;
      }
      ctx.putImageData(img, 0, 0);
    }
  }
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  project: EditorProject,
  time: number,
  cache: MediaElementCache,
  options: {
    bypassFx?: boolean;
    safeGuides?: SafeGuideMode;
    isPlaying?: boolean;
    depth?: number;
  } = {}
) {
  const depth = options.depth || 0;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = project.settings.backgroundColor || '#000000';
  ctx.fillRect(0, 0, w, h);

  const visibleTracks = getVisibleTracks(project.tracks);
  const assetMap = new Map(project.assets.map((a) => [a.id, a]));

  const scratch = document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const sctx = scratch.getContext('2d', {willReadFrequently: true});

  for (const track of visibleTracks) {
    // Adjustment Track applies its FX & Color Grade to everything rendered beneath it!
    if (track.type === 'adjustment') {
      if (options.bypassFx || !sctx) continue;
      const grade = track.colorGrade || {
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
      if (track.videoFx.length === 0 && !grade.enabled) continue;
      sctx.save();
      sctx.clearRect(0, 0, w, h);
      sctx.filter = buildCssFilter(track.videoFx, grade);
      sctx.drawImage(ctx.canvas, 0, 0);
      sctx.restore();
      applyPixelFx(sctx, w, h, track.videoFx, grade);
      applyOverlayFx(sctx, scratch, w, h, track.videoFx);
      ctx.save();
      ctx.globalAlpha = clamp(track.opacity, 0, 1);
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();
      continue;
    }

    if (track.opacity <= 0.001) continue;
    const activeClips = project.clips
      .filter((c) => c.trackId === track.id && !c.muted && time >= c.start && time < c.start + c.duration)
      .sort((a, b) => a.start - b.start);

    for (const clip of activeClips) {
      const asset = assetMap.get(clip.assetId);
      if (!sctx) continue;

      const localTime = time - clip.start;
      const tr = interpolateTransform(clip, localTime);
      const envOpacity = evaluateEnvelope(clip.envelopes?.opacity, localTime, 1);
      let alpha = tr.opacity * track.opacity * envOpacity;
      alpha *= getFadeMultiplier(
        localTime,
        clip.duration,
        clip.fadeIn,
        clip.fadeOut,
        clip.fadeInCurve,
        clip.fadeOutCurve
      );

      let transOffsetX = 0;
      let transOffsetY = 0;
      let transScale = 1;
      let clipMaskW: number | null = null;
      let clipMaskX = 0;
      let irisRadius: number | null = null;
      let flashWhite = 0;
      let flashBlack = 0;
      let extraComposite: GlobalCompositeOperation | null = null;

      if (clip.transitionIn !== 'none' && clip.transitionInDuration > 0.01 && localTime < clip.transitionInDuration) {
        const p = evaluateFadeCurve(localTime / clip.transitionInDuration, 'smooth');
        switch (clip.transitionIn) {
          case 'crossfade':
          case 'dissolve':
            alpha *= p;
            break;
          case 'additive':
            alpha *= p;
            extraComposite = 'lighter';
            break;
          case 'push-left': transOffsetX += (1 - p) * w; break;
          case 'push-right': transOffsetX -= (1 - p) * w; break;
          case 'push-up': transOffsetY += (1 - p) * h; break;
          case 'push-down': transOffsetY -= (1 - p) * h; break;
          case 'wipe-left': clipMaskW = w * p; break;
          case 'wipe-right': clipMaskX = w * (1 - p); clipMaskW = w * p; break;
          case 'iris-circle': irisRadius = Math.hypot(w / 2, h / 2) * p; break;
          case 'zoom-in': transScale *= 1.35 - 0.35 * p; alpha *= p; break;
          case 'flash-white': flashWhite = Math.max(flashWhite, 1 - p); break;
          case 'flash-black': flashBlack = Math.max(flashBlack, 1 - p); break;
        }
      }

      const timeLeft = clip.duration - localTime;
      if (clip.transitionOut !== 'none' && clip.transitionOutDuration > 0.01 && timeLeft < clip.transitionOutDuration) {
        const p = evaluateFadeCurve(timeLeft / clip.transitionOutDuration, 'smooth');
        switch (clip.transitionOut) {
          case 'crossfade':
          case 'dissolve':
            alpha *= p;
            break;
          case 'additive':
            alpha *= p;
            extraComposite = 'lighter';
            break;
          case 'push-left': transOffsetX -= (1 - p) * w; break;
          case 'push-right': transOffsetX += (1 - p) * w; break;
          case 'push-up': transOffsetY -= (1 - p) * h; break;
          case 'push-down': transOffsetY += (1 - p) * h; break;
          case 'wipe-left': clipMaskW = w * p; break;
          case 'wipe-right': clipMaskX = w * (1 - p); clipMaskW = w * p; break;
          case 'iris-circle': irisRadius = Math.hypot(w / 2, h / 2) * p; break;
          case 'zoom-in': transScale *= 1 + (1 - p) * 0.35; alpha *= p; break;
          case 'flash-white': flashWhite = Math.max(flashWhite, 1 - p); break;
          case 'flash-black': flashBlack = Math.max(flashBlack, 1 - p); break;
        }
      }

      if (alpha <= 0.002) continue;

      const stabFx = clip.videoFx.find((f) => f.enabled && f.type === 'stabilize');
      const stabZoom = stabFx ? Number(stabFx.params.zoom || 1.08) : 1;

      sctx.save();
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, w, h);
      sctx.globalCompositeOperation = 'source-over';
      sctx.globalAlpha = 1;

      const combinedFx = options.bypassFx ? [] : [...clip.videoFx, ...track.videoFx];
      const grade = options.bypassFx ? {...clip.colorGrade, enabled: false} : clip.colorGrade;
      sctx.filter = buildCssFilter(combinedFx, grade);

      sctx.translate(w / 2 + tr.x * w + transOffsetX, h / 2 + tr.y * h + transOffsetY);
      sctx.rotate((tr.rotation * Math.PI) / 180);
      sctx.scale(
        tr.scale * transScale * stabZoom * (clip.transform.flipH ? -1 : 1),
        tr.scale * transScale * stabZoom * (clip.transform.flipV ? -1 : 1)
      );
      sctx.translate(-w / 2, -h / 2);

      // Nested Sequence rendering
      if (clip.nestedSequenceId && depth < 2) {
        const seq = project.sequences?.find((s) => s.id === clip.nestedSequenceId);
        if (seq) {
          const nestedProj: EditorProject = {
            ...project,
            tracks: seq.tracks,
            clips: seq.clips,
            markers: seq.markers,
          };
          const vel = evaluateEnvelope(clip.envelopes?.velocity, localTime, clip.speed);
          const nestedTime = clip.sourceStart + localTime * vel;
          renderFrame(sctx, w, h, nestedProj, nestedTime, cache, {
            bypassFx: options.bypassFx,
            isPlaying: options.isPlaying,
            depth: depth + 1,
          });
        }
      } else if (asset && asset.type === 'generated') {
        const gen = clip.generatedOverride || asset.generated;
        if (gen) drawGeneratedMedia(sctx, w, h, gen, time, project.settings.fps);
      } else if (asset && asset.type === 'image') {
        const img = getOrCreateImageEl(cache, asset);
        if (img && img.complete && img.naturalWidth > 0) {
          const ratio = Math.min(w / img.naturalWidth, h / img.naturalHeight);
          const dw = img.naturalWidth * ratio;
          const dh = img.naturalHeight * ratio;
          sctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        }
      } else if (asset && asset.type === 'video') {
        const video = getOrCreateVideoEl(cache, asset);
        if (video) {
          const srcDur = asset.duration || video.duration || 10;
          const vel = evaluateEnvelope(clip.envelopes?.velocity, localTime, clip.speed);
          let targetSrcTime = clip.sourceStart + localTime * vel;
          if (clip.reversed) {
            targetSrcTime = clip.sourceStart + Math.max(0, clip.duration - localTime) * vel;
          }
          targetSrcTime = clamp(targetSrcTime, 0, Math.max(0, srcDur - 0.04));
          const diff = Math.abs(video.currentTime - targetSrcTime);
          if (!options.isPlaying && diff > 0.03) {
            try { video.currentTime = targetSrcTime; } catch { /* ignore */ }
          } else if (options.isPlaying && (diff > 0.25 || clip.reversed)) {
            try { video.currentTime = targetSrcTime; } catch { /* ignore */ }
          }
          if (video.readyState >= 2 && video.videoWidth > 0) {
            const ratio = Math.min(w / video.videoWidth, h / video.videoHeight);
            const dw = video.videoWidth * ratio;
            const dh = video.videoHeight * ratio;
            sctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
          }
        }
      }
      sctx.restore();

      if (!options.bypassFx) {
        applyPixelFx(sctx, w, h, combinedFx, grade);
        applyOverlayFx(sctx, scratch, w, h, combinedFx);
      }

      if (clip.mask?.enabled) {
        applyMaskToCanvas(sctx, w, h, clip.mask);
      }

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.globalCompositeOperation = extraComposite || track.compositeMode || 'source-over';
      if (clipMaskW !== null) {
        ctx.beginPath();
        ctx.rect(clipMaskX, 0, Math.max(0, clipMaskW), h);
        ctx.clip();
      } else if (irisRadius !== null) {
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, Math.max(0, irisRadius), 0, Math.PI * 2);
        ctx.clip();
      }
      ctx.drawImage(scratch, 0, 0);
      ctx.restore();

      if (flashWhite > 0.01) {
        ctx.save();
        ctx.globalAlpha = clamp(flashWhite, 0, 1);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      if (flashBlack > 0.01) {
        ctx.save();
        ctx.globalAlpha = clamp(flashBlack, 0, 1);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }
  }

  if (options.safeGuides && options.safeGuides !== 'none') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(1, h / 720);
    if (options.safeGuides === 'safe-areas') {
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
      ctx.strokeStyle = 'rgba(59, 147, 234, 0.45)';
      ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
    } else if (options.safeGuides === 'thirds') {
      ctx.beginPath();
      ctx.moveTo(w / 3, 0); ctx.lineTo(w / 3, h);
      ctx.moveTo((w * 2) / 3, 0); ctx.lineTo((w * 2) / 3, h);
      ctx.moveTo(0, h / 3); ctx.lineTo(w, h / 3);
      ctx.moveTo(0, (h * 2) / 3); ctx.lineTo(w, (h * 2) / 3);
      ctx.stroke();
    } else if (options.safeGuides === 'crosshair') {
      ctx.beginPath();
      ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
      ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

export function drawVideoScope(
  sourceCanvas: HTMLCanvasElement,
  scopeCanvas: HTMLCanvasElement,
  mode: 'histogram' | 'waveform' | 'parade' | 'vectorscope'
) {
  const sw = 192;
  const sh = 108;
  const mini = document.createElement('canvas');
  mini.width = sw;
  mini.height = sh;
  const mctx = mini.getContext('2d', {willReadFrequently: true});
  if (!mctx) return;
  mctx.drawImage(sourceCanvas, 0, 0, sw, sh);
  const {data} = mctx.getImageData(0, 0, sw, sh);

  const ctx = scopeCanvas.getContext('2d');
  if (!ctx) return;
  const w = scopeCanvas.width;
  const h = scopeCanvas.height;

  ctx.fillStyle = '#0d0f12';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const gy = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
  }

  if (mode === 'histogram') {
    const binsR = new Uint32Array(256);
    const binsG = new Uint32Array(256);
    const binsB = new Uint32Array(256);
    const binsL = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      binsR[r]++; binsG[g]++; binsB[b]++;
      binsL[Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b))]++;
    }
    let maxV = 1;
    for (let i = 0; i < 256; i++) maxV = Math.max(maxV, binsR[i], binsG[i], binsB[i], binsL[i]);
    const drawCurve = (bins: Uint32Array, color: string) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * w, h - Math.sqrt(bins[i] / maxV) * (h - 6));
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.globalCompositeOperation = 'screen';
    drawCurve(binsR, 'rgba(229, 72, 77, 0.55)');
    drawCurve(binsG, 'rgba(70, 189, 118, 0.55)');
    drawCurve(binsB, 'rgba(59, 147, 234, 0.6)');
    ctx.globalCompositeOperation = 'source-over';
    return;
  }

  if (mode === 'waveform') {
    ctx.fillStyle = 'rgba(130, 224, 175, 0.22)';
    for (let x = 0; x < sw; x++) {
      const dx = (x / sw) * w;
      for (let y = 0; y < sh; y += 2) {
        const i = (y * sw + x) * 4;
        const luma = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        ctx.fillRect(dx, h - luma * (h - 4) - 2, 1.8, 1.5);
      }
    }
    return;
  }

  if (mode === 'parade') {
    const third = w / 3;
    const colors = ['rgba(235,85,85,0.28)', 'rgba(80,210,120,0.28)', 'rgba(75,160,245,0.32)'];
    for (let ch = 0; ch < 3; ch++) {
      ctx.fillStyle = colors[ch];
      for (let x = 0; x < sw; x += 2) {
        const dx = ch * third + (x / sw) * third;
        for (let y = 0; y < sh; y += 2) {
          const i = (y * sw + x) * 4;
          ctx.fillRect(dx, h - (data[i + ch] / 255) * (h - 4) - 2, 1.5, 1.4);
        }
      }
    }
    return;
  }

  const cx = w / 2;
  const cy = h / 2;
  const rad = Math.min(w, h) * 0.43;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, rad * 0.5, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(85, 225, 195, 0.35)';
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
    ctx.fillRect(cx + cb * rad * 1.9, cy - cr * rad * 1.9, 1.6, 1.6);
  }
}

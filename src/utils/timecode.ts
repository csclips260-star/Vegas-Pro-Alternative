export function formatTimecode(seconds: number, fps = 30, mode: 'smpte' | 'ms' = 'smpte'): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalSeconds = Math.floor(safe);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');

  if (mode === 'ms') {
    const ms = Math.floor((safe - totalSeconds) * 1000);
    return `${pad(hours)}:${pad(minutes)}:${pad(secs)}.${pad(ms, 3)}`;
  }

  const roundedFps = Math.max(1, Math.round(fps));
  const frames = Math.floor((safe - totalSeconds) * roundedFps) % roundedFps;
  const sep = Math.abs(fps - 29.97) < 0.05 || Math.abs(fps - 59.94) < 0.05 ? ';' : ':';
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${sep}${pad(frames)}`;
}

export function formatShortTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalSeconds = Math.floor(safe);
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const tenths = Math.floor((safe - totalSeconds) * 10);
  return `${minutes}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function dbToGain(db: number): number {
  if (db <= -59.5) return 0;
  return Math.pow(10, db / 20);
}

export function formatDb(db: number): string {
  if (db <= -59.5) return '-Inf dB';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function evaluateFadeCurve(t: number, curve: 'linear' | 'smooth' | 'fast' | 'slow'): number {
  const x = clamp(t, 0, 1);
  switch (curve) {
    case 'smooth':
      return x * x * (3 - 2 * x);
    case 'fast':
      return Math.pow(x, 0.45);
    case 'slow':
      return Math.pow(x, 2.2);
    default:
      return x;
  }
}

export function getFadeMultiplier(
  localTime: number,
  clipDuration: number,
  fadeIn: number,
  fadeOut: number,
  fadeInCurve: 'linear' | 'smooth' | 'fast' | 'slow',
  fadeOutCurve: 'linear' | 'smooth' | 'fast' | 'slow'
): number {
  let mult = 1;
  if (fadeIn > 0.001 && localTime < fadeIn) {
    mult *= evaluateFadeCurve(localTime / fadeIn, fadeInCurve);
  }
  const timeLeft = clipDuration - localTime;
  if (fadeOut > 0.001 && timeLeft < fadeOut) {
    mult *= evaluateFadeCurve(timeLeft / fadeOut, fadeOutCurve);
  }
  return clamp(mult, 0, 1);
}

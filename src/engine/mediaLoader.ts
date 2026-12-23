import {MediaAsset, MediaType} from '../types/editor';
import {uid} from '../utils/timecode';

const PEAK_COUNT = 160;

export function detectMediaType(file: File): MediaType {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'ogv'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'opus', 'wma'].includes(ext)) {
    return 'audio';
  }
  return 'image';
}

export async function extractWaveformPeaks(buffer: ArrayBuffer, buckets = PEAK_COUNT): Promise<{
  peaks: number[];
  duration: number;
  sampleRate: number;
  channels: number;
}> {
  const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    const channelData = decoded.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / buckets));
    const peaks: number[] = [];
    for (let i = 0; i < buckets; i++) {
      let max = 0;
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      const step = Math.max(1, Math.floor((end - start) / 64));
      for (let j = start; j < end; j += step) {
        const v = Math.abs(channelData[j]);
        if (v > max) max = v;
      }
      peaks.push(Math.min(1, max));
    }
    return {
      peaks,
      duration: decoded.duration,
      sampleRate: decoded.sampleRate,
      channels: decoded.numberOfChannels,
    };
  } finally {
    ctx.close().catch(() => {});
  }
}

export async function generateVideoThumbnail(url: string): Promise<{
  thumbnailUrl?: string;
  duration: number;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = url;

    let done = false;
    const finish = (res: {thumbnailUrl?: string; duration: number; width: number; height: number}) => {
      if (done) return;
      done = true;
      video.removeAttribute('src');
      video.load();
      resolve(res);
    };

    const timeout = window.setTimeout(() => {
      finish({
        duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
      });
    }, 5000);

    video.onloadedmetadata = () => {
      const target = Math.min(0.5, (video.duration || 1) * 0.15);
      video.currentTime = Number.isFinite(target) ? target : 0;
    };

    video.onseeked = () => {
      window.clearTimeout(timeout);
      try {
        const c = document.createElement('canvas');
        c.width = 240;
        c.height = 135;
        const ctx = c.getContext('2d');
        if (ctx && video.videoWidth > 0) {
          const ratio = Math.min(c.width / video.videoWidth, c.height / video.videoHeight);
          const dw = video.videoWidth * ratio;
          const dh = video.videoHeight * ratio;
          ctx.fillStyle = '#0e0f11';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(video, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          finish({
            thumbnailUrl: c.toDataURL('image/jpeg', 0.72),
            duration: Number.isFinite(video.duration) ? video.duration : 5,
            width: video.videoWidth,
            height: video.videoHeight,
          });
          return;
        }
      } catch {
        // ignore thumbnail errors
      }
      finish({
        duration: Number.isFinite(video.duration) ? video.duration : 5,
        width: video.videoWidth || 1920,
        height: video.videoHeight || 1080,
      });
    };

    video.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('Browser cannot decode this video format. Try MP4 (H.264) or WebM (VP8/VP9).'));
    };
  });
}

export async function generateImageInfo(url: string): Promise<{
  thumbnailUrl?: string;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let thumbnailUrl: string | undefined;
      try {
        const c = document.createElement('canvas');
        c.width = 240;
        c.height = 135;
        const ctx = c.getContext('2d');
        if (ctx) {
          const ratio = Math.min(c.width / img.naturalWidth, c.height / img.naturalHeight);
          const dw = img.naturalWidth * ratio;
          const dh = img.naturalHeight * ratio;
          ctx.fillStyle = '#0e0f11';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          thumbnailUrl = c.toDataURL('image/jpeg', 0.75);
        }
      } catch {
        // ignore
      }
      resolve({
        thumbnailUrl,
        width: img.naturalWidth || 1920,
        height: img.naturalHeight || 1080,
      });
    };
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = url;
  });
}

export async function loadLocalMediaFile(file: File): Promise<MediaAsset> {
  const type = detectMediaType(file);
  const objectUrl = URL.createObjectURL(file);
  const id = uid('asset');

  try {
    if (type === 'video') {
      const meta = await generateVideoThumbnail(objectUrl);
      let waveformPeaks: number[] | undefined;
      let hasAudio = false;
      let sampleRate: number | undefined;
      let channels: number | undefined;
      if (file.size < 80 * 1024 * 1024) {
        try {
          const ab = await file.arrayBuffer();
          const wf = await extractWaveformPeaks(ab);
          waveformPeaks = wf.peaks;
          sampleRate = wf.sampleRate;
          channels = wf.channels;
          hasAudio = true;
        } catch {
          hasAudio = false;
        }
      }
      return {
        id,
        name: file.name,
        type: 'video',
        mimeType: file.type || 'video/mp4',
        size: file.size,
        duration: Math.max(0.2, meta.duration),
        width: meta.width,
        height: meta.height,
        sampleRate,
        channels,
        hasAudio,
        objectUrl,
        thumbnailUrl: meta.thumbnailUrl,
        waveformPeaks,
        fileHandleName: file.name,
        addedAt: Date.now(),
      };
    }

    if (type === 'audio') {
      const ab = await file.arrayBuffer();
      const wf = await extractWaveformPeaks(ab);
      return {
        id,
        name: file.name,
        type: 'audio',
        mimeType: file.type || 'audio/wav',
        size: file.size,
        duration: Math.max(0.2, wf.duration),
        sampleRate: wf.sampleRate,
        channels: wf.channels,
        hasAudio: true,
        objectUrl,
        waveformPeaks: wf.peaks,
        fileHandleName: file.name,
        addedAt: Date.now(),
      };
    }

    const info = await generateImageInfo(objectUrl);
    return {
      id,
      name: file.name,
      type: 'image',
      mimeType: file.type || 'image/png',
      size: file.size,
      duration: 5,
      width: info.width,
      height: info.height,
      hasAudio: false,
      objectUrl,
      thumbnailUrl: info.thumbnailUrl,
      fileHandleName: file.name,
      addedAt: Date.now(),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

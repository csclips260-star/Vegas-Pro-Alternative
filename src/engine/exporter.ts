import {EditorProject, RenderOptions} from '../types/editor';
import {pickSupportedMime, RENDER_FORMATS} from '../utils/mediaFormats';
import {formatTimecode} from '../utils/timecode';
import {StudioAudioEngine} from './audioEngine';
import {createMediaElementCache, disposeMediaCache, renderFrame} from './compositor';

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function exportProjectJson(project: EditorProject, filename: string) {
  const sanitized = {
    ...project,
    assets: project.assets.map((a) => ({...a, objectUrl: undefined})),
    exportedAt: new Date().toISOString(),
    generator: 'VegaCut Studio',
  };
  const blob = new Blob([JSON.stringify(sanitized, null, 2)], {type: 'application/json'});
  downloadBlob(blob, filename.endsWith('.ovp') ? filename : `${filename}.ovp`);
}

function toSrtTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function exportSrtSubtitles(project: EditorProject, filename: string) {
  const assetMap = new Map(project.assets.map((a) => [a.id, a]));
  const textClips = project.clips
    .filter((c) => {
      const gen = c.generatedOverride || assetMap.get(c.assetId)?.generated;
      return gen && (gen.kind === 'text' || gen.kind === 'lower-third' || gen.kind === 'timecode-slate');
    })
    .sort((a, b) => a.start - b.start);

  const lines = textClips.map((c, idx) => {
    const gen = c.generatedOverride || assetMap.get(c.assetId)?.generated;
    const text = [gen?.textConfig?.text, gen?.textConfig?.subText].filter(Boolean).join('\n') || c.name;
    return `${idx + 1}\n${toSrtTime(c.start)} --> ${toSrtTime(c.start + c.duration)}\n${text}\n`;
  });

  const content = lines.length > 0 ? lines.join('\n') : '1\n00:00:00,000 --> 00:00:05,000\nNo text titles on timeline\n';
  downloadBlob(new Blob([content], {type: 'text/plain;charset=utf-8'}), filename.endsWith('.srt') ? filename : `${filename}.srt`);
}

export function exportEdl(project: EditorProject, filename: string) {
  const fps = project.settings.fps;
  const header = `TITLE: ${project.settings.name.toUpperCase()}\nFCM: NON-DROP FRAME\n\n`;
  const sorted = [...project.clips].sort((a, b) => a.start - b.start);
  const body = sorted
    .map((c, i) => {
      const eventNum = String(i + 1).padStart(3, '0');
      const kind = c.type === 'audio' ? 'A' : 'V';
      const srcIn = formatTimecode(c.sourceStart, fps, 'smpte');
      const srcOut = formatTimecode(c.sourceStart + c.duration * c.speed, fps, 'smpte');
      const recIn = formatTimecode(c.start, fps, 'smpte');
      const recOut = formatTimecode(c.start + c.duration, fps, 'smpte');
      return `${eventNum}  AX       ${kind}     C        ${srcIn} ${srcOut} ${recIn} ${recOut}\n* FROM CLIP NAME: ${c.name}\n`;
    })
    .join('\n');
  downloadBlob(new Blob([header + body], {type: 'text/plain;charset=utf-8'}), filename.endsWith('.edl') ? filename : `${filename}.edl`);
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function secToRational(sec: number, fps = 30): string {
  const num = Math.max(0, Math.round(sec * fps * 100));
  return `${num}/${Math.round(fps * 100)}s`;
}

export function exportFcpxml(project: EditorProject, filename: string) {
  const fps = Math.max(1, project.settings.fps);
  const w = project.settings.width;
  const h = project.settings.height;
  const totalDur = Math.max(1, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
  const sorted = [...project.clips].sort((a, b) => a.start - b.start);

  const assetLines = project.assets
    .map((a, idx) => {
      const id = `r${idx + 2}`;
      const dur = secToRational(Math.max(0.2, a.duration), fps);
      const src = xmlEscape(a.localFilePath ? `file:///${a.localFilePath.replace(/\\/g, '/')}` : a.name);
      return `    <asset id="${id}" name="${xmlEscape(a.name)}" start="0s" duration="${dur}" hasVideo="${a.type === 'audio' ? '0' : '1'}" hasAudio="${a.hasAudio ? '1' : '0'}" src="${src}"/>`;
    })
    .join('\n');

  const assetRefMap = new Map(project.assets.map((a, idx) => [a.id, `r${idx + 2}`]));

  const clipLines = sorted
    .map((c) => {
      const ref = assetRefMap.get(c.assetId) || 'r2';
      const offset = secToRational(c.start, fps);
      const start = secToRational(c.sourceStart, fps);
      const dur = secToRational(c.duration, fps);
      const lane = project.tracks.findIndex((t) => t.id === c.trackId);
      const trTag =
        c.transitionIn !== 'none'
          ? `\n              <transition name="${xmlEscape(c.transitionIn)}" duration="${secToRational(c.transitionInDuration, fps)}"/>`
          : '';
      return `            <asset-clip name="${xmlEscape(c.name)}" ref="${ref}" offset="${offset}" start="${start}" duration="${dur}" lane="${Math.max(0, lane)}">${trTag}</asset-clip>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat${h}p${Math.round(fps)}" frameDuration="${secToRational(1 / fps, fps)}" width="${w}" height="${h}"/>
${assetLines}
  </resources>
  <library>
    <event name="${xmlEscape(project.settings.name)}">
      <project name="${xmlEscape(project.settings.name)}">
        <sequence format="r1" duration="${secToRational(totalDur, fps)}" tcStart="0s" tcFormat="NDF">
          <spine>
${clipLines}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;

  downloadBlob(
    new Blob([xml], {type: 'application/xml;charset=utf-8'}),
    filename.endsWith('.fcpxml') ? filename : `${filename}.fcpxml`
  );
}

export function exportChapterMarkers(project: EditorProject, filename: string) {
  const markers = [...project.markers].sort((a, b) => a.time - b.time);
  const totalDur = Math.max(1, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
  const lines: string[] = [
    ';FFMETADATA1',
    `title=${project.settings.name}`,
    '',
  ];
  if (markers.length === 0) {
    lines.push('[CHAPTER]', 'TIMEBASE=1/1000', 'START=0', `END=${Math.round(totalDur * 1000)}`, 'title=Chapter 1', '');
  } else {
    markers.forEach((m, i) => {
      const startMs = Math.max(0, Math.round(m.time * 1000));
      const endMs =
        i + 1 < markers.length
          ? Math.max(startMs + 1, Math.round(markers[i + 1].time * 1000))
          : Math.max(startMs + 1, Math.round(totalDur * 1000));
      lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${startMs}`, `END=${endMs}`, `title=${m.label || `Chapter ${i + 1}`}`, '');
    });
  }
  const base = filename.replace(/\.(txt|ffmeta|chapters)$/i, '');
  downloadBlob(new Blob([lines.join('\n')], {type: 'text/plain;charset=utf-8'}), `${base}.chapters.txt`);
}

export async function renderVideoExport(
  project: EditorProject,
  options: RenderOptions,
  audioEngine: StudioAudioEngine,
  rangeStart: number,
  rangeEnd: number,
  onProgress: (progress: number, statusText: string) => void,
  signal: AbortSignal
): Promise<Blob> {
  const fmt = RENDER_FORMATS.find((f) => f.id === options.formatId) || RENDER_FORMATS[0];
  const chosenMime = pickSupportedMime(fmt.mimeCandidates) || 'video/webm';

  const offscreen = document.createElement('canvas');
  offscreen.width = options.width;
  offscreen.height = options.height;
  const ctx = offscreen.getContext('2d');
  if (!ctx) throw new Error('Could not initialize offscreen rendering canvas.');

  const cache = createMediaElementCache();
  const stream = offscreen.captureStream(options.fps);

  if (options.includeAudio) {
    try {
      const dest = audioEngine.getStreamDestination();
      const tracks = dest.stream.getAudioTracks();
      tracks.forEach((t) => stream.addTrack(t));
    } catch {
      // proceed video-only if audio stream unavailable
    }
  }

  const recorder = new MediaRecorder(stream, {
    mimeType: chosenMime,
    videoBitsPerSecond: Math.max(1, options.videoBitrateMbps) * 1_000_000,
    audioBitsPerSecond: Math.max(64, options.audioBitrateKbps) * 1000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const totalDur = Math.max(0.2, rangeEnd - rangeStart);
  const startWall = performance.now();

  return new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => {
      disposeMediaCache(cache);
      reject(new Error('MediaRecorder failed during export. Try WebM (VP8) or lower resolution.'));
    };
    recorder.onstop = () => {
      disposeMediaCache(cache);
      audioEngine.stopAll();
      if (signal.aborted) {
        reject(new Error('Render cancelled.'));
        return;
      }
      resolve(new Blob(chunks, {type: chosenMime}));
    };

    recorder.start(250);
    if (options.includeAudio) {
      audioEngine.startPlayback(project, rangeStart, 1);
    }

    const tick = () => {
      if (signal.aborted) {
        recorder.stop();
        return;
      }
      const elapsed = (performance.now() - startWall) / 1000;
      const t = Math.min(rangeEnd, rangeStart + elapsed);
      renderFrame(ctx, options.width, options.height, project, t, cache, {isPlaying: true});
      const pct = Math.min(1, elapsed / totalDur);
      onProgress(pct, `Rendering ${formatTimecode(t, options.fps)} / ${formatTimecode(rangeEnd, options.fps)}`);

      if (elapsed >= totalDur) {
        onProgress(1, 'Finalizing container...');
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 120);
        return;
      }
      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
  });
}

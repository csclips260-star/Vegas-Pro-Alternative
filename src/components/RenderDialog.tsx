import React, {useEffect, useRef, useState} from 'react';
import {Download, ListPlus, Play, Trash2, X} from 'lucide-react';
import {StudioAudioEngine} from '../engine/audioEngine';
import {
  downloadBlob,
  exportChapterMarkers,
  exportEdl,
  exportFcpxml,
  exportProjectJson,
  exportSrtSubtitles,
  renderVideoExport,
} from '../engine/exporter';
import {getDesktopApi, NATIVE_FFMPEG_PRESETS, isDesktopRuntime} from '../engine/desktopBridge';
import {BatchRenderJob, EditorProject, RenderOptions} from '../types/editor';
import {pickSupportedMime, RENDER_FORMATS, RESOLUTION_PRESETS} from '../utils/mediaFormats';
import {formatShortTime, uid} from '../utils/timecode';

interface RenderDialogProps {
  open: boolean;
  project: EditorProject;
  duration: number;
  audioEngine: StudioAudioEngine;
  onSnapshot: () => void;
  onOpenDesktopHost?: () => void;
  onClose: () => void;
}

export const RenderDialog: React.FC<RenderDialogProps> = ({
  open,
  project,
  duration,
  audioEngine,
  onSnapshot,
  onOpenDesktopHost,
  onClose,
}) => {
  const [formatId, setFormatId] = useState('webm-vp9');
  const [fileName, setFileName] = useState(
    project.settings.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'vegacut-export'
  );
  const [width, setWidth] = useState(project.settings.width);
  const [height, setHeight] = useState(project.settings.height);
  const [fps, setFps] = useState(project.settings.fps);
  const [bitrateMbps, setBitrateMbps] = useState(8);
  const [sampleRate, setSampleRate] = useState(project.settings.sampleRate);
  const [rangeMode, setRangeMode] = useState<'full' | 'loop'>('full');
  const [includeAudio, setIncludeAudio] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<BatchRenderJob[]>([]);
  const [selectedNativePreset, setSelectedNativePreset] = useState('prores-422-hq');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setWidth(project.settings.width);
      setHeight(project.settings.height);
      setFps(project.settings.fps);
      setSampleRate(project.settings.sampleRate);
      setFileName(project.settings.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'vegacut-export');
      setError('');
    }
  }, [open, project.settings]);

  if (!open) return null;

  const selectedFmt = RENDER_FORMATS.find((f) => f.id === formatId) || RENDER_FORMATS[0];
  const rangeStart = rangeMode === 'loop' && project.loopOut > project.loopIn ? project.loopIn : 0;
  const rangeEnd =
    rangeMode === 'loop' && project.loopOut > project.loopIn
      ? project.loopOut
      : Math.max(1, duration);
  const renderSec = Math.max(0.2, rangeEnd - rangeStart);
  const estMb = selectedFmt.isVideo
    ? ((bitrateMbps * renderSec) / 8).toFixed(1)
    : selectedFmt.isAudioOnly
      ? (((sampleRate * 4) * renderSec) / (1024 * 1024)).toFixed(1)
      : '< 0.5';

  const handleRender = async () => {
    setError('');
    const base = fileName.trim() || 'vegacut-export';

    if (formatId === 'png-frame') {
      onSnapshot();
      onClose();
      return;
    }
    if (formatId === 'ovp-project') {
      exportProjectJson(project, `${base}.ovp`);
      onClose();
      return;
    }
    if (formatId === 'srt-subtitles') {
      exportSrtSubtitles(project, `${base}.srt`);
      onClose();
      return;
    }
    if (formatId === 'edl-cmx3600') {
      exportEdl(project, `${base}.edl`);
      onClose();
      return;
    }
    if (formatId === 'fcpxml') {
      exportFcpxml(project, `${base}.fcpxml`);
      onClose();
      return;
    }

    if (formatId === 'wav-pcm' || formatId === 'wav-51') {
      setRendering(true);
      setProgress(0.35);
      setStatusText(
        formatId === 'wav-51'
          ? 'Mixing down 6-channel 5.1 Surround WAV offline...'
          : 'Mixing down stereo PCM WAV offline...'
      );
      try {
        const blob =
          formatId === 'wav-51'
            ? await audioEngine.renderOffline51Wav(project, rangeStart, rangeEnd, sampleRate)
            : await audioEngine.renderOfflineWav(project, rangeStart, rangeEnd, sampleRate);
        downloadBlob(blob, `${base}${formatId === 'wav-51' ? '-5.1' : ''}.wav`);
        setProgress(1);
        setStatusText('Export complete.');
        window.setTimeout(() => {
          setRendering(false);
          onClose();
        }, 400);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Audio mixdown failed.');
        setRendering(false);
      }
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    setRendering(true);
    setProgress(0);
    setStatusText('Initializing encoder...');
    try {
      const opts: RenderOptions = {
        formatId,
        fileName: base,
        width,
        height,
        fps,
        videoBitrateMbps: bitrateMbps,
        audioBitrateKbps: 192,
        sampleRate,
        rangeMode,
        includeAudio,
      };
      const blob = await renderVideoExport(
        project,
        opts,
        audioEngine,
        rangeStart,
        rangeEnd,
        (pct, msg) => {
          setProgress(pct);
          setStatusText(msg);
        },
        ac.signal
      );
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      downloadBlob(blob, `${base}.${ext}`);
      setStatusText('Render complete.');
      window.setTimeout(() => {
        setRendering(false);
        onClose();
      }, 450);
    } catch (err) {
      if (!ac.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Render failed.');
      }
      setRendering(false);
    }
  };

  const handleAddToQueue = () => {
    const job: BatchRenderJob = {
      id: uid('job'),
      formatId,
      fileName: fileName.trim() || `vegacut-job-${queue.length + 1}`,
      width,
      height,
      fps,
      rangeMode,
      bitrateMbps,
      status: 'queued',
    };
    setQueue((q) => [...q, job]);
  };

  const handleRunQueue = async () => {
    if (queue.length === 0 || rendering) return;
    setError('');
    setRendering(true);
    const ac = new AbortController();
    abortRef.current = ac;
    for (const job of queue) {
      if (ac.signal.aborted) break;
      if (job.status === 'done') continue;
      setQueue((prev) => prev.map((j) => (j.id === job.id ? {...j, status: 'rendering'} : j)));
      const jStart = job.rangeMode === 'loop' && project.loopOut > project.loopIn ? project.loopIn : 0;
      const jEnd = job.rangeMode === 'loop' && project.loopOut > project.loopIn ? project.loopOut : Math.max(1, duration);
      try {
        setStatusText(`Batch: ${job.fileName}`);
        if (job.formatId === 'wav-pcm') {
          const blob = await audioEngine.renderOfflineWav(project, jStart, jEnd, sampleRate);
          downloadBlob(blob, `${job.fileName}.wav`);
        } else if (job.formatId === 'wav-51') {
          const blob = await audioEngine.renderOffline51Wav(project, jStart, jEnd, sampleRate);
          downloadBlob(blob, `${job.fileName}-5.1.wav`);
        } else if (job.formatId === 'srt-subtitles') {
          exportSrtSubtitles(project, `${job.fileName}.srt`);
        } else if (job.formatId === 'edl-cmx3600') {
          exportEdl(project, `${job.fileName}.edl`);
        } else if (job.formatId === 'fcpxml') {
          exportFcpxml(project, `${job.fileName}.fcpxml`);
        } else if (job.formatId === 'ovp-project') {
          exportProjectJson(project, `${job.fileName}.ovp`);
        } else {
          const blob = await renderVideoExport(
            project,
            {
              formatId: job.formatId,
              fileName: job.fileName,
              width: job.width,
              height: job.height,
              fps: job.fps,
              videoBitrateMbps: job.bitrateMbps,
              audioBitrateKbps: 192,
              sampleRate,
              rangeMode: job.rangeMode,
              includeAudio,
            },
            audioEngine,
            jStart,
            jEnd,
            (pct, msg) => {
              setProgress(pct);
              setStatusText(`${job.fileName}: ${msg}`);
            },
            ac.signal
          );
          const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
          downloadBlob(blob, `${job.fileName}.${ext}`);
        }
        setQueue((prev) => prev.map((j) => (j.id === job.id ? {...j, status: 'done', message: 'Saved'} : j)));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed';
        setQueue((prev) => prev.map((j) => (j.id === job.id ? {...j, status: 'error', message} : j)));
      }
    }
    setRendering(false);
    setStatusText('Batch render complete.');
  };

  const handleNativeTimelineRender = async () => {
    const api = getDesktopApi();
    if (!api) {
      setError('Native FFmpeg timeline rendering requires the packaged Windows desktop app.');
      return;
    }
    const assetMap = new Map(project.assets.map((a) => [a.id, a]));
    const timelineClips = project.clips
      .map((c) => {
        const asset = assetMap.get(c.assetId);
        if (!asset?.localFilePath) return null;
        return {
          path: asset.localFilePath,
          type: (c.type === 'audio' ? 'audio' : 'video') as 'audio' | 'video',
          start: c.start,
          duration: c.duration,
          sourceStart: c.sourceStart,
          volumeDb: c.volumeDb,
          muted: c.muted,
          speed: c.speed,
          reversed: c.reversed,
          opticalFlow: Boolean(c.opticalFlow),
          opacity: c.opacity,
          brightness: c.colorGrade.enabled ? c.colorGrade.exposure * 0.25 : 0,
          contrast: c.colorGrade.enabled ? 1 + c.colorGrade.contrast * 0.5 : 1,
          saturation: c.colorGrade.enabled ? c.colorGrade.saturation : 1,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (timelineClips.length === 0) {
      setError('No local file paths found on timeline clips. Import media inside the Windows app first.');
      return;
    }

    setRendering(true);
    setError('');
    setStatusText(`Rendering multi-track timeline via FFmpeg (${selectedNativePreset})...`);
    setProgress(0.4);
    try {
      const res = await api.ffmpegRenderTimeline({
        presetId: selectedNativePreset,
        fileName: fileName.trim() || 'vegacut-master',
        width,
        height,
        fps,
        bitrateMbps,
        duration: renderSec,
        clips: timelineClips,
      });
      if (!res.canceled) {
        setProgress(1);
        setStatusText(`Saved: ${res.outputPath || ''}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Native FFmpeg timeline render failed.');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-[760px] rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <div>
            <h2 className="text-sm font-semibold text-white">Render As</h2>
            <p className="text-[11px] text-[#8d96a5]">
              Export locally with zero upload — VEGAS-style format &amp; template selector
            </p>
          </div>
          <button
            type="button"
            disabled={rendering}
            onClick={onClose}
            className="p-1 rounded text-[#9aa1ad] hover:bg-[#2f3540] hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden">
          {/* Left Format Tree */}
          <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-[#2d323b] overflow-y-auto studio-scroll p-3 space-y-3">
            {(['Video', 'Audio', 'Image & Project'] as const).map((grp) => (
              <div key={grp} className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7e8797] px-1">
                  {grp}
                </div>
                {RENDER_FORMATS.filter((f) => f.group === grp).map((fmt) => {
                  const active = fmt.id === formatId;
                  const supported = fmt.isVideo ? !!pickSupportedMime(fmt.mimeCandidates) : true;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={rendering}
                      onClick={() => {
                        setFormatId(fmt.id);
                        if (fmt.defaultBitrateMbps) setBitrateMbps(fmt.defaultBitrateMbps);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded-[3px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2b82d9] text-white'
                          : 'bg-[#17191d] hover:bg-[#242830] text-[#dce2eb]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[12px] font-medium">
                        <span className="truncate">{fmt.name}</span>
                        <span className="text-[10px] font-mono opacity-80">.{fmt.extension}</span>
                      </div>
                      {!supported && (
                        <div className="text-[10px] text-[#f0b465] mt-0.5">
                          Falls back to WebM in this browser
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Native Windows FFmpeg Masters */}
            <div className="space-y-1 pt-1 border-t border-[#2b3038]">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#7e8797]">
                  FFmpeg Desktop Masters
                </span>
                {onOpenDesktopHost && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDesktopHost();
                    }}
                    className="text-[10px] text-[#59a6f2] hover:underline cursor-pointer"
                  >
                    Host
                  </button>
                )}
              </div>
              {NATIVE_FFMPEG_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={
                    isDesktopRuntime()
                      ? p.desc
                      : 'Available when packaged via Electron + FFmpeg on Windows'
                  }
                  onClick={() => setSelectedNativePreset(p.id)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-[3px] border cursor-pointer ${
                    selectedNativePreset === p.id
                      ? 'bg-[#243244] text-[#b9ddff] border-[#2b82d9]/70'
                      : 'bg-[#14161a] text-[#8d96a5] border-[#262b33] hover:bg-[#1e2229]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="truncate">{p.label}</span>
                    <span className="text-[9px] font-mono">.{p.ext}</span>
                  </div>
                </button>
              ))}
              <button
                type="button"
                onClick={() => exportChapterMarkers(project, `${fileName.trim() || 'vegacut-master'}`)}
                className="w-full py-1 rounded-[3px] border border-[#2f3540] bg-[#1a1e24] hover:bg-[#232831] text-[10px] font-medium text-[#b9c4d6] cursor-pointer"
                title="Export timeline markers as FFMETADATA1 chapter list for DVD / Blu-ray / MKV authoring"
              >
                Export Disc Chapters (.txt)
              </button>
              <button
                type="button"
                disabled={!isDesktopRuntime() || rendering}
                onClick={handleNativeTimelineRender}
                title={
                  isDesktopRuntime()
                    ? 'Render full edited multi-track timeline using native FFmpeg filter_complex'
                    : 'Requires Windows desktop EXE (build-windows.bat)'
                }
                className="w-full mt-1.5 px-2.5 py-1.5 rounded-[3px] bg-[#2a3342] hover:bg-[#35445a] disabled:opacity-45 text-[11px] font-medium text-[#dce8f8] cursor-pointer"
              >
                Native FFmpeg Timeline Render
              </button>
            </div>
          </div>

          {/* Right Settings */}
          <div className="md:col-span-7 overflow-y-auto studio-scroll p-4 space-y-3.5 text-xs">
            <div className="p-2.5 rounded bg-[#14161a] border border-[#2a2e35]">
              <div className="font-semibold text-[#eaecef]">{selectedFmt.name}</div>
              <div className="text-[11px] text-[#8d96a5] mt-0.5">{selectedFmt.description}</div>
            </div>

            <div>
              <label className="block text-[11px] text-[#a0a7b5] mb-1">Output Filename</label>
              <div className="flex items-center bg-[#121417] border border-[#30353e] rounded overflow-hidden">
                <input
                  type="text"
                  value={fileName}
                  disabled={rendering}
                  onChange={(e) => setFileName(e.target.value)}
                  className="flex-1 bg-transparent px-2.5 py-1.5 text-white outline-none font-mono text-[12px]"
                />
                <span className="px-2.5 text-[11px] font-mono text-[#7c8492]">.{selectedFmt.extension}</span>
              </div>
            </div>

            {selectedFmt.isVideo && (
              <>
                <div>
                  <label className="block text-[11px] text-[#a0a7b5] mb-1">Resolution Template</label>
                  <select
                    disabled={rendering}
                    onChange={(e) => {
                      const p = RESOLUTION_PRESETS.find((r) => r.id === e.target.value);
                      if (p) {
                        setWidth(p.width);
                        setHeight(p.height);
                        setFps(p.fps);
                      }
                    }}
                    defaultValue=""
                    className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1.5 text-[#dce2eb] outline-none"
                  >
                    <option value="">Custom ({width}×{height} @ {fps} fps)</option>
                    {RESOLUTION_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#8d96a5] mb-1">Width</label>
                    <input
                      type="number"
                      value={width}
                      disabled={rendering}
                      onChange={(e) => setWidth(Math.max(160, parseInt(e.target.value, 10) || 1280))}
                      className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#8d96a5] mb-1">Height</label>
                    <input
                      type="number"
                      value={height}
                      disabled={rendering}
                      onChange={(e) => setHeight(Math.max(90, parseInt(e.target.value, 10) || 720))}
                      className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#8d96a5] mb-1">FPS</label>
                    <select
                      value={fps}
                      disabled={rendering}
                      onChange={(e) => setFps(parseFloat(e.target.value))}
                      className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
                    >
                      <option value={23.976}>23.976</option>
                      <option value={24}>24</option>
                      <option value={25}>25</option>
                      <option value={29.97}>29.97</option>
                      <option value={30}>30</option>
                      <option value={60}>60</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-[#a0a7b5]">Target Video Bitrate</span>
                    <span className="font-mono tabular-nums text-white">{bitrateMbps} Mbps</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={40}
                    step={1}
                    value={bitrateMbps}
                    disabled={rendering}
                    onChange={(e) => setBitrateMbps(parseInt(e.target.value, 10))}
                    className="studio-slider w-full"
                  />
                </div>

                <label className="flex items-center gap-2 text-[11px] text-[#dce2eb] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAudio}
                    disabled={rendering}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                  />
                  Include mixed stereo audio track
                </label>
              </>
            )}

            {(selectedFmt.isVideo || selectedFmt.isAudioOnly) && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[10px] text-[#8d96a5] mb-1">Render Range</label>
                  <select
                    value={rangeMode}
                    disabled={rendering}
                    onChange={(e) => setRangeMode(e.target.value as 'full' | 'loop')}
                    className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 text-[#dce2eb]"
                  >
                    <option value="full">Entire Project ({formatShortTime(duration)})</option>
                    <option value="loop">
                      Loop Region ({formatShortTime(project.loopIn)} - {formatShortTime(project.loopOut)})
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#8d96a5] mb-1">Audio Sample Rate</label>
                  <select
                    value={sampleRate}
                    disabled={rendering}
                    onChange={(e) => setSampleRate(parseInt(e.target.value, 10))}
                    className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-[#dce2eb]"
                  >
                    <option value={44100}>44,100 Hz</option>
                    <option value={48000}>48,000 Hz</option>
                  </select>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-[#8d96a5] font-mono tabular-nums pt-2 border-t border-[#292e36]">
              <span>Duration: {formatShortTime(renderSec)}</span>
              <span>Est. Size: ~{estMb} MB</span>
            </div>

            {rendering && (
              <div className="space-y-1.5 pt-1">
                <div className="h-2 w-full bg-[#111316] rounded overflow-hidden border border-[#2c313b]">
                  <div
                    className="h-full bg-[#2b82d9] transition-all duration-100"
                    style={{width: `${Math.round(progress * 100)}%`}}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#b5bcc7]">
                  <span>{statusText}</span>
                  <span>{Math.round(progress * 100)}%</span>
                </div>
              </div>
            )}

            {error && (
              <div className="p-2 rounded bg-[#d94646]/15 border border-[#d94646]/60 text-[11px] text-[#ff9c9c]">
                {error}
              </div>
            )}

            {/* Batch Render Queue */}
            <div className="pt-2 border-t border-[#292e36] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#dce2eb]">
                  Batch Render Queue ({queue.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={rendering}
                    onClick={handleAddToQueue}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#262c36] hover:bg-[#313846] text-[10px] text-[#dce2eb] cursor-pointer disabled:opacity-40"
                  >
                    <ListPlus className="w-3 h-3" />
                    Add to Queue
                  </button>
                  {queue.length > 0 && (
                    <button
                      type="button"
                      disabled={rendering}
                      onClick={handleRunQueue}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-[10px] font-medium text-white cursor-pointer disabled:opacity-40"
                    >
                      <Play className="w-2.5 h-2.5" />
                      Run Queue
                    </button>
                  )}
                </div>
              </div>
              {queue.length > 0 && (
                <div className="max-h-28 overflow-y-auto studio-scroll space-y-1 pr-0.5">
                  {queue.map((j) => (
                    <div
                      key={j.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#14161a] border border-[#282d36] text-[10px]"
                    >
                      <span className="truncate font-mono text-[#d0d7e3]">
                        {j.fileName} <span className="text-[#7e8797]">({j.formatId} · {j.width}×{j.height})</span>
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={
                            j.status === 'done'
                              ? 'text-[#58d68d]'
                              : j.status === 'error'
                                ? 'text-[#ff8585]'
                                : j.status === 'rendering'
                                  ? 'text-[#6cb6ff]'
                                  : 'text-[#8d96a5]'
                          }
                        >
                          {j.status}
                        </span>
                        {!rendering && (
                          <button
                            type="button"
                            onClick={() => setQueue((prev) => prev.filter((x) => x.id !== j.id))}
                            className="text-[#727a88] hover:text-[#ff8585] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          {rendering ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-4 py-1.5 rounded bg-[#2d333d] hover:bg-[#3b424f] text-xs font-medium text-white cursor-pointer"
            >
              Cancel Render
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded bg-[#2a2f38] hover:bg-[#353c47] text-xs font-medium text-[#d2d8e2] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleRender}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Render
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

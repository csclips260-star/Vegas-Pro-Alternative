import React, {useEffect, useRef, useState} from 'react';
import {
  Camera,
  EyeOff,
  Grid,
  Maximize2,
  Mic,
  Move,
  Pause,
  Pentagon,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
  StepBack,
  StepForward,
  Zap,
} from 'lucide-react';
import {MediaElementCache, renderFrame} from '../engine/compositor';
import {EditorProject, PreviewQuality, SafeGuideMode, TimelineClip, ToolMode} from '../types/editor';
import {clamp, formatTimecode} from '../utils/timecode';

interface PreviewPaneProps {
  project: EditorProject;
  selectedClip: TimelineClip | null;
  toolMode: ToolMode;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isRecording: boolean;
  playbackRate: number;
  previewQuality: PreviewQuality;
  safeGuides: SafeGuideMode;
  bypassFx: boolean;
  timecodeMode: 'smpte' | 'ms';
  mediaCache: MediaElementCache;
  ramCachedCount: number;
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  onPlayToggle: () => void;
  onStop: () => void;
  onSeek: (t: number) => void;
  onStepFrame: (delta: number) => void;
  onToggleLoop: () => void;
  onSetLoopIn: () => void;
  onSetLoopOut: () => void;
  onSetQuality: (q: PreviewQuality) => void;
  onSetGuides: (g: SafeGuideMode) => void;
  onToggleBypassFx: () => void;
  onToggleTimecodeMode: () => void;
  onSnapshot: () => void;
  onSetToolMode: (m: ToolMode) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, commit?: boolean) => void;
  onToggleRecordVoiceover: () => void;
  onBuildRamPreview: () => void;
}

const QUALITY_SCALE: Record<PreviewQuality, number> = {
  draft: 0.35,
  preview: 0.55,
  good: 0.78,
  best: 1.0,
};

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  project,
  selectedClip,
  toolMode,
  currentTime,
  duration,
  isPlaying,
  isRecording,
  playbackRate,
  previewQuality,
  safeGuides,
  bypassFx,
  timecodeMode,
  mediaCache,
  ramCachedCount,
  onCanvasReady,
  onPlayToggle,
  onStop,
  onSeek,
  onStepFrame,
  onToggleLoop,
  onSetLoopIn,
  onSetLoopOut,
  onSetQuality,
  onSetGuides,
  onToggleBypassFx,
  onToggleTimecodeMode,
  onSnapshot,
  onSetToolMode,
  onUpdateClip,
  onToggleRecordVoiceover,
  onBuildRamPreview,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const scale = QUALITY_SCALE[previewQuality];
  const renderW = Math.max(160, Math.round(Math.min(1280, project.settings.width) * scale));
  const aspect = project.settings.width / Math.max(1, project.settings.height);
  const renderH = Math.max(90, Math.round(renderW / aspect));

  useEffect(() => {
    onCanvasReady(canvasRef.current);
    return () => onCanvasReady(null);
  }, [onCanvasReady]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrame(ctx, renderW, renderH, project, currentTime, mediaCache, {
      bypassFx,
      safeGuides,
      isPlaying,
    });
  }, [project, currentTime, renderW, renderH, bypassFx, safeGuides, isPlaying, mediaCache]);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  useEffect(() => {
    const handleFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFs);
    return () => document.removeEventListener('fullscreenchange', handleFs);
  }, []);

  const cycleGuides = () => {
    const order: SafeGuideMode[] = ['none', 'safe-areas', 'thirds', 'crosshair'];
    const idx = order.indexOf(safeGuides);
    onSetGuides(order[(idx + 1) % order.length]);
  };

  // Interactive On-Canvas Transform Drag
  const startTransformDrag = (mode: 'move' | 'scale' | 'rotate', e: React.MouseEvent) => {
    if (!selectedClip || !overlayRef.current) return;
    e.stopPropagation();
    const rect = overlayRef.current.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = {...selectedClip.transform};

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / Math.max(1, rect.width);
      const dy = (ev.clientY - startY) / Math.max(1, rect.height);
      if (mode === 'move') {
        onUpdateClip(selectedClip.id, {transform: {...orig, x: clamp(orig.x + dx, -1, 1), y: clamp(orig.y + dy, -1, 1)}}, false);
      } else if (mode === 'scale') {
        const delta = (dx - dy) * 1.4;
        onUpdateClip(selectedClip.id, {transform: {...orig, scale: clamp(orig.scale + delta, 0.1, 3.5)}}, false);
      } else {
        const cx = rect.left + rect.width * (0.5 + orig.x);
        const cy = rect.top + rect.height * (0.5 + orig.y);
        const deg = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
        onUpdateClip(selectedClip.id, {transform: {...orig, rotation: Math.round(deg)}}, false);
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Interactive On-Canvas Mask Vertex Drag
  const startMaskVertexDrag = (idx: number, e: React.MouseEvent) => {
    if (!selectedClip || !selectedClip.mask || !overlayRef.current) return;
    e.stopPropagation();
    const rect = overlayRef.current.getBoundingClientRect();
    const origPts = selectedClip.mask.points;

    const onMove = (ev: MouseEvent) => {
      const nx = clamp((ev.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const ny = clamp((ev.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
      const nextPts = origPts.map((p, i) => (i === idx ? {x: nx, y: ny} : p));
      onUpdateClip(selectedClip.id, {mask: {...selectedClip.mask!, points: nextPts}}, false);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const showTransformOverlay = toolMode === 'pan-crop' && selectedClip && selectedClip.type !== 'audio';
  const showMaskOverlay = toolMode === 'mask' && selectedClip && selectedClip.mask?.enabled && selectedClip.type !== 'audio';

  return (
    <div ref={containerRef} className="flex flex-col h-full w-full bg-[#121316] min-h-0 min-w-0">
      {/* Preview Monitor Top Bar */}
      <div className="flex items-center justify-between h-7 px-2.5 bg-[#1c1e21] border-b border-[#2a2e35] shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-[#dce2eb] whitespace-nowrap">Video Preview</span>
          <span className="text-[11px] text-[#7a8290] font-mono tabular-nums truncate">
            {project.settings.width}×{project.settings.height} · {project.settings.fps} fps
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="On-Canvas Pan/Crop Transform Handles"
            onClick={() => onSetToolMode(toolMode === 'pan-crop' ? 'select' : 'pan-crop')}
            className={`p-1 rounded-[3px] transition-colors cursor-pointer ${
              toolMode === 'pan-crop' ? 'bg-[#2b82d9] text-white' : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="On-Canvas Polygon Mask Editor"
            onClick={() => onSetToolMode(toolMode === 'mask' ? 'select' : 'mask')}
            className={`p-1 rounded-[3px] transition-colors cursor-pointer ${
              toolMode === 'mask' ? 'bg-[#e6a13c] text-[#141517]' : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
            }`}
          >
            <Pentagon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={`Build RAM Preview Cache (${ramCachedCount} frames cached)`}
            onClick={onBuildRamPreview}
            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-[3px] text-[10px] text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <Zap className="w-3 h-3 text-[#e6a13c]" />
            {ramCachedCount > 0 ? ramCachedCount : 'RAM'}
          </button>

          <select
            aria-label="Preview quality"
            value={previewQuality}
            onChange={(e) => onSetQuality(e.target.value as PreviewQuality)}
            className="bg-[#23262b] border border-[#343942] rounded-[3px] px-1.5 py-0.5 text-[11px] text-[#d2d7e0] outline-none cursor-pointer"
          >
            <option value="draft">Draft</option>
            <option value="preview">Preview</option>
            <option value="good">Good</option>
            <option value="best">Best</option>
          </select>

          <button
            type="button"
            title={`Safe Guides: ${safeGuides}`}
            onClick={cycleGuides}
            className={`p-1 rounded-[3px] transition-colors cursor-pointer ${
              safeGuides !== 'none' ? 'bg-[#2b82d9]/25 text-[#7cc0ff]' : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Bypass Video FX & Color Grading"
            onClick={onToggleBypassFx}
            className={`p-1 rounded-[3px] transition-colors cursor-pointer ${
              bypassFx ? 'bg-[#d98a2b]/25 text-[#f0b465]' : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Save Frame Snapshot (PNG)"
            onClick={onSnapshot}
            className="p-1 rounded-[3px] text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Preview'}
            onClick={toggleFullscreen}
            className="p-1 rounded-[3px] text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport with On-Canvas Overlays */}
      <div className="flex-1 min-h-0 min-w-0 flex items-center justify-center p-2.5 bg-[#0c0d0f] relative overflow-hidden">
        <div className="relative max-w-full max-h-full flex items-center justify-center" style={{aspectRatio: `${aspect}`}}>
          <canvas
            ref={canvasRef}
            onClick={() => {
              if (toolMode === 'select') onPlayToggle();
            }}
            className="w-full h-full shadow-2xl border border-[#24272d] cursor-pointer object-contain"
          />

          {/* Interactive Transform & Mask Overlay Layer */}
          <div ref={overlayRef} className="absolute inset-0 pointer-events-none">
            {showTransformOverlay && selectedClip && (
              <div
                className="absolute border-2 border-[#4ea1f3] pointer-events-auto cursor-move"
                style={{
                  left: `${50 + selectedClip.transform.x * 100}%`,
                  top: `${50 + selectedClip.transform.y * 100}%`,
                  width: `${clamp(selectedClip.transform.scale * 100, 10, 220)}%`,
                  height: `${clamp(selectedClip.transform.scale * 100, 10, 220)}%`,
                  transform: `translate(-50%, -50%) rotate(${selectedClip.transform.rotation}deg)`,
                }}
                onMouseDown={(e) => startTransformDrag('move', e)}
              >
                {/* Rotation Handle */}
                <div
                  title="Drag to rotate"
                  onMouseDown={(e) => startTransformDrag('rotate', e)}
                  className="absolute -top-6 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#4ea1f3] border border-white cursor-grab"
                />
                {/* Corner Scale Handles */}
                {['top-0 left-0', 'top-0 right-0', 'bottom-0 left-0', 'bottom-0 right-0'].map((pos) => (
                  <div
                    key={pos}
                    title="Drag to scale"
                    onMouseDown={(e) => startTransformDrag('scale', e)}
                    className={`absolute ${pos} -m-1.5 w-3 h-3 bg-white border border-[#2b82d9] cursor-nwse-resize`}
                  />
                ))}
              </div>
            )}

            {showMaskOverlay && selectedClip?.mask && (
              <svg className="absolute inset-0 w-full h-full pointer-events-auto" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polygon
                  points={selectedClip.mask.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                  fill="rgba(230,161,60,0.16)"
                  stroke="#e6a13c"
                  strokeWidth="0.6"
                  strokeDasharray="2 1"
                />
                {selectedClip.mask.points.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x * 100}
                    cy={p.y * 100}
                    r={2.1}
                    fill="#ffffff"
                    stroke="#e6a13c"
                    strokeWidth="0.6"
                    className="cursor-move"
                    onMouseDown={(e) => startMaskVertexDrag(idx, e)}
                  />
                ))}
              </svg>
            )}
          </div>
        </div>

        {bypassFx && (
          <div className="absolute top-4 left-4 px-2 py-0.5 bg-black/75 border border-[#d98a2b]/60 rounded-[3px] text-[10px] font-medium text-[#f0b465] pointer-events-none">
            FX Bypassed
          </div>
        )}
      </div>

      {/* VEGAS Transport Controls Bar */}
      <div className="flex items-center justify-between h-10 px-3 bg-[#1a1c20] border-t border-[#2a2e35] shrink-0 gap-3">
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Go to Start (Home)"
            onClick={() => onSeek(0)}
            className="p-1.5 rounded-[3px] text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Previous Frame (Left Arrow)"
            onClick={() => onStepFrame(-1)}
            className="p-1.5 rounded-[3px] text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            onClick={onPlayToggle}
            className={`p-1.5 px-2.5 rounded-[3px] mx-0.5 transition-colors cursor-pointer ${
              isPlaying ? 'bg-[#2b82d9] text-white' : 'bg-[#282c33] text-white hover:bg-[#343942]'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            title="Stop & Return (Esc)"
            onClick={onStop}
            className="p-1.5 rounded-[3px] text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Next Frame (Right Arrow)"
            onClick={() => onStepFrame(1)}
            className="p-1.5 rounded-[3px] text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Go to End (End)"
            onClick={() => onSeek(duration)}
            className="p-1.5 rounded-[3px] text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={isRecording ? 'Stop Microphone Recording' : 'Record Voiceover to Audio Track'}
            onClick={onToggleRecordVoiceover}
            className={`ml-1 p-1.5 rounded-[3px] transition-colors cursor-pointer ${
              isRecording ? 'bg-[#d94646] text-white animate-pulse' : 'text-[#aeb5c2] hover:bg-[#2a2e36] hover:text-[#ff8f8f]'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[#2f343d] mx-1.5" />

          <button
            type="button"
            title="Toggle Loop Playback (Q)"
            onClick={onToggleLoop}
            className={`p-1.5 rounded-[3px] transition-colors cursor-pointer ${
              project.loopEnabled ? 'bg-[#2b82d9]/25 text-[#7cc0ff]' : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Set Loop In at Cursor (I)"
            onClick={onSetLoopIn}
            className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-mono text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            I
          </button>
          <button
            type="button"
            title="Set Loop Out at Cursor (O)"
            onClick={onSetLoopOut}
            className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-mono text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            O
          </button>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {playbackRate !== 1 && (
            <span className="text-[11px] font-mono tabular-nums text-[#7cc0ff]">{playbackRate.toFixed(1)}×</span>
          )}
          <button
            type="button"
            onClick={onToggleTimecodeMode}
            title="Click to switch between SMPTE frames and milliseconds"
            className="px-2.5 py-0.5 rounded-[3px] bg-[#0e1013] border border-[#2c313a] font-mono tabular-nums text-[15px] font-medium tracking-wider text-[#eaf0f8] hover:border-[#3e4652] cursor-pointer"
          >
            {formatTimecode(currentTime, project.settings.fps, timecodeMode)}
          </button>
          <span className="hidden lg:inline font-mono tabular-nums text-[11px] text-[#7c8492]">
            / {formatTimecode(duration, project.settings.fps, timecodeMode)}
          </span>
        </div>
      </div>
    </div>
  );
};

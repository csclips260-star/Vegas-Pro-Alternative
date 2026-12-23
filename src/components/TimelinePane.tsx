import React, {useEffect, useRef, useState} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Film,
  Lock,
  Minus,
  Plus,
  Trash2,
  Unlock,
  Volume2,
  Maximize,
  Flag,
  Link2,
  Unlink2,
  MoveHorizontal,
  Sliders,
  Sparkles,
  CornerDownRight,
  Layers,
  AudioLines,
} from 'lucide-react';
import {
  ClipEnvelopes,
  CompositeMode,
  EditorProject,
  EnvelopeKind,
  EnvelopePoint,
  MediaAsset,
  TimelineClip,
  TimelineSequence,
  ToolMode,
  Track,
} from '../types/editor';
import {clamp, formatDb, formatShortTime, formatTimecode, uid} from '../utils/timecode';

interface TimelinePaneProps {
  project: EditorProject;
  currentTime: number;
  selectedClipIds: string[];
  zoomPps: number; // pixels per second
  snapping: boolean;
  onSeek: (t: number) => void;
  onSelectClips: (ids: string[]) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, commitHistory?: boolean) => void;
  onCommitHistory: () => void;
  onDropAssetOnTrack: (assetId: string, trackId: string, time: number) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onMoveTrack: (trackId: string, dir: -1 | 1) => void;
  onDeleteTrack: (trackId: string) => void;
  onAddVideoTrack: () => void;
  onAddAudioTrack: () => void;
  onDeleteMarker: (markerId: string) => void;
  onSetZoom: (pps: number) => void;
  onFitTimeline: () => void;
  onSplitAtCursor: () => void;
  onDeleteSelected: () => void;
  onRippleDeleteSelected: () => void;
  onDuplicateSelected: () => void;
  onOpenInspector: () => void;
  duration: number;
  onAddMarkerAtCursor: () => void;
  sequences?: TimelineSequence[];
  activeSequenceId?: string;
  onSwitchSequence?: (seqId: string) => void;
  onCreateSequence?: () => void;
  onInsertSequenceAsClip?: (seqId: string) => void;
  envelopeKind?: EnvelopeKind;
  onSetEnvelopeKind?: (kind: EnvelopeKind) => void;
  toolMode?: ToolMode;
  onSetToolMode?: (mode: ToolMode) => void;
  onAddAdjustmentTrack?: () => void;
  onAddSubmixTrack?: () => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onMulticamSync?: () => void;
  audioLevelSnapshot?: {left: number; right: number};
}

interface DragState {
  mode: 'move' | 'slip' | 'trim-left' | 'trim-right' | 'fade-in' | 'fade-out' | 'scrub' | 'env-point';
  clipId?: string;
  envPointId?: string;
  envBounds?: {left: number; top: number; width: number; height: number};
  startX: number;
  startY?: number;
  origStart: number;
  origDuration: number;
  origSourceStart: number;
  origFadeIn: number;
  origFadeOut: number;
  origTrackId: string;
  groupOrigins?: Array<{id: string; origStart: number}>;
}

interface ContextMenuState {
  x: number;
  y: number;
  clipId: string;
}

const HEADER_W = 228;
const RULER_H = 28;

export const TimelinePane: React.FC<TimelinePaneProps> = ({
  project,
  currentTime,
  selectedClipIds,
  zoomPps,
  snapping,
  onSeek,
  onSelectClips,
  onUpdateClip,
  onCommitHistory,
  onDropAssetOnTrack,
  onUpdateTrack,
  onMoveTrack,
  onDeleteTrack,
  onAddVideoTrack,
  onAddAudioTrack,
  onDeleteMarker,
  onSetZoom,
  onFitTimeline,
  onSplitAtCursor,
  onDeleteSelected,
  onRippleDeleteSelected,
  onDuplicateSelected,
  onOpenInspector,
  duration,
  onAddMarkerAtCursor,
  sequences = [],
  activeSequenceId,
  onSwitchSequence,
  onCreateSequence,
  onInsertSequenceAsClip,
  envelopeKind = 'none',
  onSetEnvelopeKind,
  toolMode = 'select',
  onSetToolMode,
  onAddAdjustmentTrack,
  onAddSubmixTrack,
  onGroupSelected,
  onUngroupSelected,
  onMulticamSync,
  audioLevelSnapshot,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [dragOverTrack, setDragOverTrack] = useState<string | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);

  const assetMap = new Map<string, MediaAsset>(project.assets.map((a) => [a.id, a]));
  const totalSec = Math.max(30, Math.ceil(duration + 12));
  const timelineWidthPx = Math.max(900, Math.round(totalSec * zoomPps));

  // Snap helper
  const snapTime = (t: number, ignoreClipId?: string): number => {
    if (!snapping) return Math.max(0, t);
    const thresholdSec = 8 / Math.max(10, zoomPps);
    const candidates: number[] = [0, currentTime, project.loopIn, project.loopOut];
    project.markers.forEach((m) => candidates.push(m.time));
    project.clips.forEach((c) => {
      if (c.id === ignoreClipId) return;
      candidates.push(c.start, c.start + c.duration);
    });
    let best = t;
    let bestDist = thresholdSec;
    for (const c of candidates) {
      const d = Math.abs(c - t);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return Math.max(0, best);
  };

  useEffect(() => {
    const closeCtx = () => setCtxMenu(null);
    window.addEventListener('click', closeCtx);
    return () => window.removeEventListener('click', closeCtx);
  }, []);

  useEffect(() => {
    if (!drag) return;

    const handleMove = (e: MouseEvent) => {
      const dx = e.clientX - drag.startX;
      const dt = dx / zoomPps;

      if (drag.mode === 'scrub') {
        const scroller = scrollRef.current;
        if (!scroller) return;
        const rect = scroller.getBoundingClientRect();
        const xInContent = e.clientX - rect.left + scroller.scrollLeft;
        const t = Math.max(0, xInContent / zoomPps);
        onSeek(t);
        return;
      }

      if (!drag.clipId) return;
      const clip = project.clips.find((c) => c.id === drag.clipId);
      if (!clip || clip.locked) return;

      if (drag.mode === 'env-point' && drag.envPointId && drag.envBounds && envelopeKind !== 'none') {
        const {left, top, width, height} = drag.envBounds;
        const nx = clamp((e.clientX - left) / Math.max(1, width), 0, 1);
        const ny = clamp(1 - (e.clientY - top) / Math.max(1, height), 0, 1);
        const range = getEnvelopeRange(envelopeKind);
        const val = range.min + ny * (range.max - range.min);
        const envKey = envelopeKind;
        const currentEnv: ClipEnvelopes = clip.envelopes || {volume: [], pan: [], opacity: [], velocity: []};
        const updatedPts = currentEnv[envKey]
          .map((pt) => (pt.id === drag.envPointId ? {...pt, timeOffset: nx * clip.duration, value: val} : pt))
          .sort((a, b) => a.timeOffset - b.timeOffset);
        onUpdateClip(clip.id, {envelopes: {...currentEnv, [envKey]: updatedPts}}, false);
      } else if (drag.mode === 'slip') {
        const nextSrc = Math.max(0, drag.origSourceStart - dt * clip.speed);
        onUpdateClip(clip.id, {sourceStart: nextSrc}, false);
      } else if (drag.mode === 'move') {
        const rawStart = Math.max(0, drag.origStart + dt);
        const snapped = snapTime(rawStart, clip.id);
        const appliedDelta = snapped - drag.origStart;
        let newTrackId = drag.origTrackId;

        // Detect track row under pointer
        const lanes = document.querySelectorAll('[data-track-id]');
        lanes.forEach((el) => {
          const r = el.getBoundingClientRect();
          if (e.clientY >= r.top && e.clientY <= r.bottom) {
            const candidateId = el.getAttribute('data-track-id');
            const candidateTrack = project.tracks.find((t) => t.id === candidateId);
            if (candidateTrack) {
              const compatible =
                candidateTrack.type === 'audio' || candidateTrack.type === 'submix'
                  ? clip.type === 'audio'
                  : clip.type !== 'audio';
              if (compatible && !candidateTrack.locked) newTrackId = candidateTrack.id;
            }
          }
        });

        onUpdateClip(clip.id, {start: snapped, trackId: newTrackId}, false);
        if (drag.groupOrigins && drag.groupOrigins.length > 0) {
          for (const sib of drag.groupOrigins) {
            onUpdateClip(sib.id, {start: Math.max(0, sib.origStart + appliedDelta)}, false);
          }
        }
      } else if (drag.mode === 'trim-left') {
        const maxDelta = drag.origDuration - 0.15;
        const minDelta = -drag.origStart;
        const clampedDt = clamp(dt, minDelta, maxDelta);
        const nextStart = snapTime(drag.origStart + clampedDt, clip.id);
        const actualDt = nextStart - drag.origStart;
        const nextDur = Math.max(0.15, drag.origDuration - actualDt);
        const nextSrc = Math.max(0, drag.origSourceStart + actualDt * clip.speed);
        onUpdateClip(clip.id, {start: nextStart, duration: nextDur, sourceStart: nextSrc}, false);
      } else if (drag.mode === 'trim-right') {
        const nextEnd = snapTime(drag.origStart + drag.origDuration + dt, clip.id);
        const nextDur = Math.max(0.15, nextEnd - drag.origStart);
        onUpdateClip(clip.id, {duration: nextDur}, false);
      } else if (drag.mode === 'fade-in') {
        const nextFade = clamp(drag.origFadeIn + dt, 0, drag.origDuration * 0.85);
        onUpdateClip(clip.id, {fadeIn: nextFade}, false);
      } else if (drag.mode === 'fade-out') {
        const nextFade = clamp(drag.origFadeOut - dt, 0, drag.origDuration * 0.85);
        onUpdateClip(clip.id, {fadeOut: nextFade}, false);
      }
    };

    const handleUp = () => {
      if (drag.mode !== 'scrub') onCommitHistory();
      setDrag(null);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [drag, zoomPps, project.clips, project.tracks, onSeek, onUpdateClip, onCommitHistory]);

  const handleRulerMouseDown = (e: React.MouseEvent) => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const rect = scroller.getBoundingClientRect();
    const xInContent = e.clientX - rect.left + scroller.scrollLeft;
    onSeek(Math.max(0, xInContent / zoomPps));
    setDrag({
      mode: 'scrub',
      startX: e.clientX,
      origStart: 0,
      origDuration: 0,
      origSourceStart: 0,
      origFadeIn: 0,
      origFadeOut: 0,
      origTrackId: '',
    });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 0.85;
      onSetZoom(clamp(zoomPps * factor, 12, 320));
    }
  };

  // Ruler tick spacing
  const majorStep = zoomPps >= 140 ? 1 : zoomPps >= 70 ? 2 : zoomPps >= 32 ? 5 : 10;
  const minorDiv = majorStep === 1 ? 4 : majorStep === 2 ? 4 : 5;
  const ticks: Array<{t: number; major: boolean}> = [];
  for (let t = 0; t <= totalSec; t += majorStep / minorDiv) {
    const rounded = Math.round(t * 100) / 100;
    const isMajor = Math.abs(rounded % majorStep) < 0.01 || Math.abs((rounded % majorStep) - majorStep) < 0.01;
    ticks.push({t: rounded, major: isMajor});
  }

  const submixTracks = project.tracks.filter((t) => t.type === 'submix');

  return (
    <div className="flex flex-col flex-1 h-full min-h-0 min-w-0 bg-[#141517] select-none">
      {/* Sequence Tabs Bar (Nested Sequences) */}
      {sequences.length > 0 && (
        <div className="flex items-center gap-1 h-7 px-2 bg-[#16181c] border-b border-[#252930] overflow-x-auto shrink-0">
          <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#727a88] mr-1 shrink-0">
            <Layers className="w-3 h-3" />
            Sequences
          </span>
          {sequences.map((seq) => {
            const active = seq.id === activeSequenceId;
            return (
              <div key={seq.id} className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => onSwitchSequence?.(seq.id)}
                  className={`px-2.5 py-0.5 text-[11px] rounded-l-[3px] border border-r-0 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#2b82d9] border-[#2b82d9] text-white font-medium'
                      : 'bg-[#1f2329] border-[#30353e] text-[#a5aebc] hover:text-white'
                  }`}
                >
                  {seq.name}
                </button>
                {!active && onInsertSequenceAsClip && (
                  <button
                    type="button"
                    title={`Nest "${seq.name}" into current timeline`}
                    onClick={() => onInsertSequenceAsClip(seq.id)}
                    className="px-1.5 py-0.5 text-[10px] rounded-r-[3px] border border-[#30353e] bg-[#1b1e23] text-[#7cc0ff] hover:bg-[#2a3444] cursor-pointer"
                  >
                    +Nest
                  </button>
                )}
                {active && (
                  <span className="px-1 py-0.5 text-[10px] rounded-r-[3px] border border-l-0 border-[#2b82d9] bg-[#246fb9] text-white/75">
                    •
                  </span>
                )}
              </div>
            );
          })}
          {onCreateSequence && (
            <button
              type="button"
              onClick={onCreateSequence}
              className="flex items-center gap-0.5 px-2 py-0.5 rounded-[3px] bg-[#22262d] hover:bg-[#2d333d] border border-[#323842] text-[10px] text-[#cfd6e2] cursor-pointer whitespace-nowrap shrink-0 ml-1"
            >
              <Plus className="w-2.5 h-2.5" />
              New Seq
            </button>
          )}
        </div>
      )}

      {/* Timeline Top Toolbar */}
      <div className="flex items-center justify-between h-8 px-2.5 bg-[#1b1d21] border-b border-[#2a2e35] shrink-0 gap-2 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onAddVideoTrack}
            className="flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-[#24282f] hover:bg-[#2f343e] border border-[#343942] text-[11px] text-[#d6dce6] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3 text-[#4d9be6]" />
            Video Track
          </button>
          <button
            type="button"
            onClick={onAddAudioTrack}
            className="flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-[#24282f] hover:bg-[#2f343e] border border-[#343942] text-[11px] text-[#d6dce6] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3 h-3 text-[#4db8a8]" />
            Audio
          </button>
          {onAddAdjustmentTrack && (
            <button
              type="button"
              onClick={onAddAdjustmentTrack}
              title="Add Adjustment Track (applies Color Grade / FX to tracks below)"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[#24282f] hover:bg-[#2f343e] border border-[#343942] text-[11px] text-[#d6dce6] cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3 text-[#e2b04a]" />
              Adj
            </button>
          )}
          {onAddSubmixTrack && (
            <button
              type="button"
              onClick={onAddSubmixTrack}
              title="Add Submix Audio Bus"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[#24282f] hover:bg-[#2f343e] border border-[#343942] text-[11px] text-[#d6dce6] cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3 h-3 text-[#8e85e6]" />
              Bus
            </button>
          )}
          <button
            type="button"
            onClick={onAddMarkerAtCursor}
            title="Insert timeline marker at playhead (M)"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] hover:bg-[#2a2e36] text-[11px] text-[#adb4c0] hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Flag className="w-3 h-3 text-[#e6a13c]" />
          </button>

          <div className="w-px h-4 bg-[#2f343d] mx-1" />

          {/* Envelope Selector */}
          {onSetEnvelopeKind && (
            <select
              aria-label="Automation envelope mode"
              value={envelopeKind}
              onChange={(e) => onSetEnvelopeKind(e.target.value as EnvelopeKind)}
              className="bg-[#14171c] border border-[#343942] rounded-[3px] px-1.5 py-0.5 text-[10px] text-[#d0d7e3] outline-none"
            >
              <option value="none">Envelopes: Off</option>
              <option value="volume">Env: Volume</option>
              <option value="pan">Env: Pan</option>
              <option value="opacity">Env: Opacity</option>
              <option value="velocity">Env: Velocity</option>
            </select>
          )}

          {/* Slip Tool */}
          {onSetToolMode && (
            <button
              type="button"
              onClick={() => onSetToolMode(toolMode === 'slip' ? 'select' : 'slip')}
              title="Toggle Slip Edit Tool (drag clip body to shift source in-point)"
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] text-[10px] font-medium border cursor-pointer whitespace-nowrap ${
                toolMode === 'slip'
                  ? 'bg-[#2b82d9]/25 border-[#2b82d9]/70 text-[#7cc0ff]'
                  : 'bg-transparent border-transparent text-[#a8b0be] hover:bg-[#2a2e36] hover:text-white'
              }`}
            >
              <MoveHorizontal className="w-3 h-3" />
              Slip
            </button>
          )}

          {/* Group / Ungroup */}
          {onGroupSelected && (
            <button
              type="button"
              onClick={onGroupSelected}
              title="Group selected events (G)"
              className="p-1 rounded-[3px] text-[#a8b0be] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
            </button>
          )}
          {onUngroupSelected && (
            <button
              type="button"
              onClick={onUngroupSelected}
              title="Ungroup selected events (U)"
              className="p-1 rounded-[3px] text-[#a8b0be] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
            >
              <Unlink2 className="w-3 h-3" />
            </button>
          )}
          {onMulticamSync && (
            <button
              type="button"
              onClick={onMulticamSync}
              title="Offline Multicam Waveform Auto-Sync"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[#24282f] hover:bg-[#2f343e] border border-[#343942] text-[10px] text-[#d6dce6] cursor-pointer whitespace-nowrap"
            >
              <AudioLines className="w-3 h-3 text-[#54c6a8]" />
              Sync
            </button>
          )}
          <span className="hidden xl:inline text-[10px] text-[#707887] ml-1 font-mono tabular-nums">
            {project.clips.length} ev · {project.tracks.length} trk
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onFitTimeline}
            title="Fit timeline to window (Shift+F)"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] text-[11px] text-[#a0a6b0] hover:bg-[#2a2e36] hover:text-white cursor-pointer"
          >
            <Maximize className="w-3 h-3" />
            Fit
          </button>
          <button
            type="button"
            aria-label="Zoom out timeline"
            onClick={() => onSetZoom(clamp(zoomPps * 0.78, 12, 320))}
            className="p-0.5 rounded hover:bg-[#2a2e36] text-[#a0a6b0] hover:text-white cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={12}
            max={320}
            value={zoomPps}
            onChange={(e) => onSetZoom(Number(e.target.value))}
            className="studio-slider w-24"
          />
          <button
            type="button"
            aria-label="Zoom in timeline"
            onClick={() => onSetZoom(clamp(zoomPps * 1.28, 12, 320))}
            className="p-0.5 rounded hover:bg-[#2a2e36] text-[#a0a6b0] hover:text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono tabular-nums text-[10px] text-[#7a8290] w-11 text-right">
            {Math.round(zoomPps)}px/s
          </span>
        </div>
      </div>

      {/* Main Timeline Grid */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden" onWheel={handleWheel}>
        {/* Track Headers Column */}
        <div className="shrink-0 bg-[#191b1f] border-r border-[#2d3138] flex flex-col" style={{width: HEADER_W}}>
          {/* Top-left Ruler Spacer */}
          <div
            className="shrink-0 flex items-center justify-between px-2.5 bg-[#1d2025] border-b border-[#2d3138] font-mono tabular-nums text-[11px] text-[#8d96a5]"
            style={{height: RULER_H}}
          >
            <span>Tracks</span>
            <span>{formatTimecode(currentTime, project.settings.fps)}</span>
          </div>

          {/* Scroll-synced headers container */}
          <div className="flex-1 overflow-y-auto studio-scroll">
            {project.tracks.map((track, idx) => (
                <div
                  key={track.id}
                  className={`flex flex-col justify-between py-1.5 border-b border-[#282c33] transition-colors ${
                    track.isChild ? 'pl-5 pr-2' : 'px-2'
                  } ${
                    track.type === 'adjustment'
                      ? 'bg-[#211d16] hover:bg-[#28231a]'
                      : track.type === 'submix'
                        ? 'bg-[#1a1824] hover:bg-[#221f2e]'
                        : 'bg-[#1a1d22] hover:bg-[#1e2228]'
                  }`}
                  style={{height: track.height}}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      {track.type === 'video' ? (
                        <Film className="w-3 h-3 text-[#4d9be6] shrink-0" />
                      ) : track.type === 'adjustment' ? (
                        <Sparkles className="w-3 h-3 text-[#e2b04a] shrink-0" />
                      ) : track.type === 'submix' ? (
                        <Sliders className="w-3 h-3 text-[#9b8cf0] shrink-0" />
                      ) : (
                        <Volume2 className="w-3 h-3 text-[#4db8a8] shrink-0" />
                      )}
                    {editingTrackId === track.id ? (
                      <input
                        autoFocus
                        type="text"
                        value={track.name}
                        onChange={(e) => onUpdateTrack(track.id, {name: e.target.value})}
                        onBlur={() => setEditingTrackId(null)}
                        onKeyDown={(e) => e.key === 'Enter' && setEditingTrackId(null)}
                        className="w-full bg-[#101215] border border-[#2b82d9] rounded px-1 py-0 text-[11px] text-white outline-none"
                      />
                    ) : (
                      <span
                        onDoubleClick={() => setEditingTrackId(track.id)}
                        title="Double-click to rename track"
                        className="text-[11px] font-medium text-[#dde3ed] truncate cursor-text"
                      >
                        {track.name}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      title={track.muted ? 'Unmute track' : 'Mute track'}
                      onClick={() => onUpdateTrack(track.id, {muted: !track.muted})}
                      className={`w-5 h-5 rounded-[2px] text-[10px] font-semibold cursor-pointer ${
                        track.muted ? 'bg-[#d94646] text-white' : 'bg-[#262a32] text-[#a0a6b0] hover:text-white'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      title={track.solo ? 'Unsolo track' : 'Solo track'}
                      onClick={() => onUpdateTrack(track.id, {solo: !track.solo})}
                      className={`w-5 h-5 rounded-[2px] text-[10px] font-semibold cursor-pointer ${
                        track.solo ? 'bg-[#e6a13c] text-[#141517]' : 'bg-[#262a32] text-[#a0a6b0] hover:text-white'
                      }`}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      title={track.locked ? 'Unlock track' : 'Lock track'}
                      onClick={() => onUpdateTrack(track.id, {locked: !track.locked})}
                      className={`p-0.5 rounded-[2px] cursor-pointer ${
                        track.locked ? 'text-[#e6a13c]' : 'text-[#6e7685] hover:text-[#cbd2de]'
                      }`}
                    >
                      {track.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                {/* Track Controls Row */}
                <div className="flex items-center justify-between gap-1.5">
                  {track.type === 'video' || track.type === 'adjustment' ? (
                    <div className="flex items-center gap-1 flex-1 min-w-0">
                      <button
                        type="button"
                        title={track.isChild ? 'Promote out of parent-child group' : 'Indent as child compositing track'}
                        onClick={() => onUpdateTrack(track.id, {isChild: !track.isChild})}
                        className={`p-0.5 rounded-[2px] cursor-pointer shrink-0 ${
                          track.isChild ? 'bg-[#2b82d9]/30 text-[#7cc0ff]' : 'text-[#6e7685] hover:text-white'
                        }`}
                      >
                        <CornerDownRight className="w-2.5 h-2.5" />
                      </button>
                      <input
                        type="range"
                        aria-label={`${track.name} opacity`}
                        min={0}
                        max={1}
                        step={0.02}
                        value={track.opacity}
                        onChange={(e) => onUpdateTrack(track.id, {opacity: parseFloat(e.target.value)})}
                        className="studio-slider flex-1 min-w-0"
                      />
                      <select
                        aria-label={`${track.name} composite mode`}
                        value={track.compositeMode}
                        onChange={(e) => onUpdateTrack(track.id, {compositeMode: e.target.value as CompositeMode})}
                        className="bg-[#23262c] border border-[#313640] rounded-[2px] text-[9px] text-[#bfc6d2] px-1 py-0.5 outline-none max-w-[60px]"
                      >
                        <option value="source-over">Normal</option>
                        <option value="screen">Screen</option>
                        <option value="multiply">Multiply</option>
                        <option value="overlay">Overlay</option>
                        <option value="lighter">Add</option>
                        <option value="darken">Darken</option>
                        <option value="lighten">Lighten</option>
                        <option value="difference">Diff</option>
                      </select>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-0.5 flex-1 min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <input
                          type="range"
                          aria-label={`${track.name} volume`}
                          min={-60}
                          max={12}
                          step={0.5}
                          value={track.volumeDb}
                          onChange={(e) => onUpdateTrack(track.id, {volumeDb: parseFloat(e.target.value)})}
                          className="studio-slider flex-1 min-w-0"
                        />
                        <span className="font-mono tabular-nums text-[9px] text-[#9aa1ad] w-[36px] text-right shrink-0">
                          {formatDb(track.volumeDb)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 min-w-0">
                        {/* Per-track mini peak meter */}
                        <div className="flex-1 h-1.5 bg-[#0e1013] rounded-sm overflow-hidden border border-[#252a33]">
                          <div
                            className="h-full transition-all duration-75"
                            style={{
                              width: `${track.muted ? 0 : Math.min(100, Math.round(((audioLevelSnapshot?.left ?? 0) + (audioLevelSnapshot?.right ?? 0)) * 50 * Math.pow(10, track.volumeDb / 20)))}%`,
                              background: 'linear-gradient(90deg, #36b37e 0%, #e6a13c 75%, #ef5350 100%)',
                            }}
                          />
                        </div>
                        {track.type === 'audio' && submixTracks.length > 0 && (
                          <select
                            aria-label={`${track.name} bus routing`}
                            value={track.busTarget || 'master'}
                            onChange={(e) => onUpdateTrack(track.id, {busTarget: e.target.value})}
                            className="bg-[#23262c] border border-[#313640] rounded-[2px] text-[8px] text-[#c2c8d2] px-0.5 py-0 outline-none max-w-[54px]"
                          >
                            <option value="master">Master</option>
                            {submixTracks.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      title="Move Track Up"
                      onClick={() => onMoveTrack(track.id, -1)}
                      className="text-[#6e7685] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === project.tracks.length - 1}
                      title="Move Track Down"
                      onClick={() => onMoveTrack(track.id, 1)}
                      className="text-[#6e7685] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {project.tracks.length > 1 && (
                      <button
                        type="button"
                        title="Delete Track"
                        onClick={() => onDeleteTrack(track.id)}
                        className="text-[#6e7685] hover:text-[#ff7878] ml-0.5 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Scrollable Ruler + Track Lanes */}
        <div
          ref={scrollRef}
          className="flex-1 min-w-0 overflow-auto studio-scroll relative bg-[#121316]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onSelectClips([]);
          }}
        >
          <div style={{width: timelineWidthPx, minHeight: '100%'}} className="relative">
            {/* Time Ruler */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="sticky top-0 z-20 bg-[#1d2025] border-b border-[#32363f] cursor-col-resize"
              style={{height: RULER_H}}
            >
              {/* Loop Region highlight */}
              {project.loopOut > project.loopIn && (
                <div
                  className={`absolute top-0 h-[5px] pointer-events-none ${
                    project.loopEnabled ? 'bg-[#2b82d9]' : 'bg-[#2b82d9]/40'
                  }`}
                  style={{
                    left: project.loopIn * zoomPps,
                    width: (project.loopOut - project.loopIn) * zoomPps,
                  }}
                />
              )}

              {/* Ticks */}
              {ticks.map((tk) => (
                <div
                  key={tk.t}
                  className="absolute bottom-0 pointer-events-none"
                  style={{left: tk.t * zoomPps}}
                >
                  <div
                    className={tk.major ? 'w-px h-3.5 bg-[#6f7785]' : 'w-px h-2 bg-[#3c424c]'}
                  />
                  {tk.major && (
                    <span className="absolute left-1 bottom-2 text-[10px] font-mono tabular-nums text-[#a0a7b5] whitespace-nowrap">
                      {formatShortTime(tk.t)}
                    </span>
                  )}
                </div>
              ))}

              {/* Markers */}
              {project.markers.map((m) => (
                <div
                  key={m.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSeek(m.time);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onDeleteMarker(m.id);
                  }}
                  title={`${m.label} (${formatShortTime(m.time)}) — click to jump, double-click to remove`}
                  className="absolute top-0.5 z-30 flex items-center cursor-pointer group"
                  style={{left: m.time * zoomPps}}
                >
                  <div
                    className="w-2.5 h-3.5 rounded-b-[2px] border border-black/50"
                    style={{backgroundColor: m.color}}
                  />
                  <span
                    className="ml-0.5 px-1 text-[9px] font-medium bg-[#141517]/90 rounded-[2px] text-[#dce2eb] whitespace-nowrap pointer-events-none"
                  >
                    {m.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Track Lanes */}
            {project.tracks.map((track) => {
              const clips = project.clips.filter((c) => c.trackId === track.id);
              const isDropTarget = dragOverTrack === track.id;

              return (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverTrack(track.id);
                  }}
                  onDragLeave={() => setDragOverTrack((prev) => (prev === track.id ? null : prev))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverTrack(null);
                    const assetId = e.dataTransfer.getData('application/x-vegacut-asset');
                    if (assetId && scrollRef.current) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const dropTime = Math.max(0, (e.clientX - rect.left) / zoomPps);
                      onDropAssetOnTrack(assetId, track.id, snapTime(dropTime));
                    }
                  }}
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget) onSelectClips([]);
                  }}
                  className={`relative border-b border-[#23262c] transition-colors ${
                    isDropTarget ? 'bg-[#2b82d9]/12' : track.muted ? 'bg-[#121316]/60' : 'bg-[#16181c]'
                  }`}
                  style={{height: track.height}}
                >
                  {clips.map((clip) => {
                    const selected = selectedClipIds.includes(clip.id);
                    const asset = assetMap.get(clip.assetId);
                    const leftPx = clip.start * zoomPps;
                    const widthPx = Math.max(10, clip.duration * zoomPps);
                    const fadeInPx = Math.min(widthPx, clip.fadeIn * zoomPps);
                    const fadeOutPx = Math.min(widthPx, clip.fadeOut * zoomPps);
                    const peaks = asset?.waveformPeaks;

                    return (
                      <div
                        key={clip.id}
                        onMouseDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          if (e.shiftKey || e.ctrlKey || e.metaKey) {
                            onSelectClips(
                              selected
                                ? selectedClipIds.filter((id) => id !== clip.id)
                                : [...selectedClipIds, clip.id]
                            );
                          } else {
                            onSelectClips([clip.id]);
                          }
                          if (!clip.locked && !track.locked) {
                            const groupOrigins =
                              toolMode !== 'slip' && clip.groupId
                                ? project.clips
                                    .filter((other) => other.groupId === clip.groupId && other.id !== clip.id)
                                    .map((other) => ({id: other.id, origStart: other.start}))
                                : undefined;
                            setDrag({
                              mode: toolMode === 'slip' ? 'slip' : 'move',
                              clipId: clip.id,
                              startX: e.clientX,
                              origStart: clip.start,
                              origDuration: clip.duration,
                              origSourceStart: clip.sourceStart,
                              origFadeIn: clip.fadeIn,
                              origFadeOut: clip.fadeOut,
                              origTrackId: clip.trackId,
                              groupOrigins,
                            });
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          onSelectClips([clip.id]);
                          setCtxMenu({x: e.clientX, y: e.clientY, clipId: clip.id});
                        }}
                        className={`absolute top-[3px] bottom-[3px] rounded-[3px] overflow-hidden ${
                          toolMode === 'slip' ? 'cursor-ew-resize' : 'cursor-grab active:cursor-grabbing'
                        } group ${
                          selected
                            ? 'ring-2 ring-[#4ea1f3] z-10'
                            : 'ring-1 ring-black/60 hover:ring-[#586375]'
                        } ${clip.muted ? 'opacity-45' : ''}`}
                        style={{
                          left: leftPx,
                          width: widthPx,
                          backgroundColor: '#232831',
                        }}
                      >
                        {/* Top Color Header Bar */}
                        <div
                          className="h-[18px] px-1.5 flex items-center justify-between gap-1 text-[10px] font-medium text-white truncate pointer-events-none"
                          style={{backgroundColor: clip.color || '#3b73a8'}}
                        >
                          <span className="truncate">{clip.name}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            {clip.groupId && (
                              <span className="font-mono text-[8px] px-1 rounded-[2px] bg-black/35">G</span>
                            )}
                            {clip.reversed && (
                              <span className="font-mono text-[8px] px-1 rounded-[2px] bg-black/35">REV</span>
                            )}
                            {clip.speed !== 1 && (
                              <span className="font-mono text-[9px] opacity-85">
                                {clip.speed.toFixed(1)}×
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Body: Thumbnail & Waveform */}
                        <div className="relative flex-1 h-[calc(100%-18px)] overflow-hidden pointer-events-none flex items-center">
                          {asset?.thumbnailUrl && (
                            <div
                              className="absolute inset-0 opacity-45 bg-repeat-x bg-left"
                              style={{
                                backgroundImage: `url(${asset.thumbnailUrl})`,
                                backgroundSize: 'auto 100%',
                              }}
                            />
                          )}

                          {peaks && peaks.length > 0 && (
                            <svg
                              className="absolute inset-0 w-full h-full"
                              viewBox={`0 0 ${peaks.length} 40`}
                              preserveAspectRatio="none"
                            >
                              {peaks.map((pk, idx) => {
                                const h = Math.max(1.5, pk * 34);
                                return (
                                  <rect
                                    key={idx}
                                    x={idx}
                                    y={20 - h / 2}
                                    width={0.78}
                                    height={h}
                                    fill={clip.type === 'audio' ? '#65d6c3' : 'rgba(130, 210, 255, 0.72)'}
                                  />
                                );
                              })}
                            </svg>
                          )}

                          {/* FX indicator tags */}
                          {(clip.videoFx.length > 0 || clip.audioFx.length > 0 || clip.colorGrade.enabled) && (
                            <span className="absolute bottom-0.5 right-1 text-[9px] font-mono px-1 rounded-[2px] bg-black/70 text-[#7cc0ff]">
                              FX
                            </span>
                          )}

                          {/* Transition Badges */}
                          {clip.transitionIn !== 'none' && (
                            <div
                              className="absolute top-0 bottom-0 left-0 bg-[#2b82d9]/25 border-r border-[#4ea1f3]/70"
                              style={{width: Math.min(widthPx * 0.5, clip.transitionInDuration * zoomPps)}}
                            />
                          )}
                          {clip.transitionOut !== 'none' && (
                            <div
                              className="absolute top-0 bottom-0 right-0 bg-[#2b82d9]/25 border-l border-[#4ea1f3]/70"
                              style={{width: Math.min(widthPx * 0.5, clip.transitionOutDuration * zoomPps)}}
                            />
                          )}
                        </div>

                        {/* Fade In SVG overlay */}
                        {fadeInPx > 2 && (
                          <svg
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            preserveAspectRatio="none"
                            viewBox="0 0 100 100"
                          >
                            <polygon
                              points={`0,0 ${(fadeInPx / widthPx) * 100},0 0,100`}
                              fill="rgba(0,0,0,0.42)"
                            />
                            <line
                              x1="0"
                              y1="100"
                              x2={(fadeInPx / widthPx) * 100}
                              y2="0"
                              stroke="#dce8f8"
                              strokeWidth="1.5"
                            />
                          </svg>
                        )}
                        {/* Fade Out SVG overlay */}
                        {fadeOutPx > 2 && (
                          <svg
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            preserveAspectRatio="none"
                            viewBox="0 0 100 100"
                          >
                            <polygon
                              points={`${100 - (fadeOutPx / widthPx) * 100},0 100,0 100,100`}
                              fill="rgba(0,0,0,0.42)"
                            />
                            <line
                              x1={100 - (fadeOutPx / widthPx) * 100}
                              y1="0"
                              x2="100"
                              y2="100"
                              stroke="#dce8f8"
                              strokeWidth="1.5"
                            />
                          </svg>
                        )}

                        {/* Drawable SVG Automation Envelope Overlay */}
                        {envelopeKind !== 'none' &&
                          ((envelopeKind === 'volume' || envelopeKind === 'pan'
                            ? clip.type === 'audio' || clip.type === 'video'
                            : clip.type !== 'audio')) && (() => {
                            const range = getEnvelopeRange(envelopeKind);
                            const rawPts: EnvelopePoint[] = clip.envelopes?.[envelopeKind] || [];
                            const sorted = [...rawPts].sort((a, b) => a.timeOffset - b.timeOffset);
                            const color = ENVELOPE_COLORS[envelopeKind];
                            const toY = (v: number) =>
                              (1 - clamp((v - range.min) / (range.max - range.min), 0, 1)) * 100;
                            const fallbackY = toY(range.defaultVal);
                            const poly =
                              sorted.length > 0
                                ? [
                                    `0,${toY(sorted[0].value)}`,
                                    ...sorted.map((pt) => `${(pt.timeOffset / Math.max(0.01, clip.duration)) * 100},${toY(pt.value)}`),
                                    `100,${toY(sorted[sorted.length - 1].value)}`,
                                  ].join(' ')
                                : `0,${fallbackY} 100,${fallbackY}`;

                            return (
                              <svg
                                className="absolute inset-0 w-full h-full z-20 cursor-crosshair"
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                onMouseDown={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  const r = e.currentTarget.getBoundingClientRect();
                                  const nx = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
                                  const ny = clamp(1 - (e.clientY - r.top) / Math.max(1, r.height), 0, 1);
                                  const newPt: EnvelopePoint = {
                                    id: uid('env'),
                                    timeOffset: nx * clip.duration,
                                    value: range.min + ny * (range.max - range.min),
                                  };
                                  const curEnv: ClipEnvelopes = clip.envelopes || {
                                    volume: [],
                                    pan: [],
                                    opacity: [],
                                    velocity: [],
                                  };
                                  onUpdateClip(
                                    clip.id,
                                    {envelopes: {...curEnv, [envelopeKind]: [...curEnv[envelopeKind], newPt].sort((a, b) => a.timeOffset - b.timeOffset)}},
                                    true
                                  );
                                }}
                              >
                                <polyline points={poly} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                                {sorted.map((pt) => {
                                  const px = (pt.timeOffset / Math.max(0.01, clip.duration)) * 100;
                                  const py = toY(pt.value);
                                  return (
                                    <circle
                                      key={pt.id}
                                      cx={px}
                                      cy={py}
                                      r="4.5"
                                      vectorEffect="non-scaling-stroke"
                                      fill={color}
                                      stroke="#111316"
                                      strokeWidth="1.5"
                                      className="cursor-move"
                                      onMouseDown={(e) => {
                                        e.stopPropagation();
                                        const svg = e.currentTarget.ownerSVGElement;
                                        if (!svg) return;
                                        const r = svg.getBoundingClientRect();
                                        setDrag({
                                          mode: 'env-point',
                                          clipId: clip.id,
                                          envPointId: pt.id,
                                          envBounds: {left: r.left, top: r.top, width: r.width, height: r.height},
                                          startX: e.clientX,
                                          startY: e.clientY,
                                          origStart: clip.start,
                                          origDuration: clip.duration,
                                          origSourceStart: clip.sourceStart,
                                          origFadeIn: clip.fadeIn,
                                          origFadeOut: clip.fadeOut,
                                          origTrackId: clip.trackId,
                                        });
                                      }}
                                      onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const curEnv: ClipEnvelopes = clip.envelopes || {
                                          volume: [],
                                          pan: [],
                                          opacity: [],
                                          velocity: [],
                                        };
                                        onUpdateClip(
                                          clip.id,
                                          {envelopes: {...curEnv, [envelopeKind]: curEnv[envelopeKind].filter((x) => x.id !== pt.id)}},
                                          true
                                        );
                                      }}
                                    />
                                  );
                                })}
                              </svg>
                            );
                          })()}

                        {/* Draggable Fade In corner handle */}
                        <div
                          title="Drag to adjust Fade In"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              mode: 'fade-in',
                              clipId: clip.id,
                              startX: e.clientX,
                              origStart: clip.start,
                              origDuration: clip.duration,
                              origSourceStart: clip.sourceStart,
                              origFadeIn: clip.fadeIn,
                              origFadeOut: clip.fadeOut,
                              origTrackId: clip.trackId,
                            });
                          }}
                          className="absolute top-0 w-2.5 h-2.5 bg-white/80 hover:bg-[#4ea1f3] rounded-br cursor-ew-resize opacity-0 group-hover:opacity-100 transition-opacity"
                          style={{left: Math.max(0, fadeInPx - 2)}}
                        />
                        {/* Draggable Fade Out corner handle */}
                        <div
                          title="Drag to adjust Fade Out"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              mode: 'fade-out',
                              clipId: clip.id,
                              startX: e.clientX,
                              origStart: clip.start,
                              origDuration: clip.duration,
                              origSourceStart: clip.sourceStart,
                              origFadeIn: clip.fadeIn,
                              origFadeOut: clip.fadeOut,
                              origTrackId: clip.trackId,
                            });
                          }}
                          className="absolute top-0 w-2.5 h-2.5 bg-white/80 hover:bg-[#4ea1f3] rounded-bl cursor-ew-resize opacity-0 group-hover:opacity-100 transition-opacity"
                          style={{right: Math.max(0, fadeOutPx - 2)}}
                        />

                        {/* Left Trim Handle */}
                        <div
                          title="Drag to trim clip start"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              mode: 'trim-left',
                              clipId: clip.id,
                              startX: e.clientX,
                              origStart: clip.start,
                              origDuration: clip.duration,
                              origSourceStart: clip.sourceStart,
                              origFadeIn: clip.fadeIn,
                              origFadeOut: clip.fadeOut,
                              origTrackId: clip.trackId,
                            });
                          }}
                          className="absolute top-0 bottom-0 left-0 w-1.5 cursor-col-resize hover:bg-[#4ea1f3]/80"
                        />
                        {/* Right Trim Handle */}
                        <div
                          title="Drag to trim clip end"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({
                              mode: 'trim-right',
                              clipId: clip.id,
                              startX: e.clientX,
                              origStart: clip.start,
                              origDuration: clip.duration,
                              origSourceStart: clip.sourceStart,
                              origFadeIn: clip.fadeIn,
                              origFadeOut: clip.fadeOut,
                              origTrackId: clip.trackId,
                            });
                          }}
                          className="absolute top-0 bottom-0 right-0 w-1.5 cursor-col-resize hover:bg-[#4ea1f3]/80"
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead Cursor Line */}
            <div
              className="absolute top-0 bottom-0 w-px bg-[#4ea1f3] pointer-events-none z-30"
              style={{left: currentTime * zoomPps}}
            >
              <div className="w-3 h-3 -ml-[5.5px] bg-[#4ea1f3] rotate-45 -mt-1.5 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>

      {/* Right-click Clip Context Menu */}
      {ctxMenu && (
        <div
          className="fixed z-50 min-w-[190px] rounded bg-[#1f2228] border border-[#383e48] shadow-2xl py-1 text-[12px]"
          style={{left: Math.min(ctxMenu.x, window.innerWidth - 210), top: Math.min(ctxMenu.y, window.innerHeight - 260)}}
          onClick={(e) => e.stopPropagation()}
        >
          {[
            {label: 'Split at Playhead (S)', action: onSplitAtCursor},
            {label: 'Duplicate Event', action: onDuplicateSelected},
            {label: 'Open Event Inspector', action: onOpenInspector},
            {
              label: 'Toggle Mute',
              action: () => {
                const c = project.clips.find((x) => x.id === ctxMenu.clipId);
                if (c) onUpdateClip(c.id, {muted: !c.muted}, true);
              },
            },
            {
              label: 'Add Crossfade In/Out (0.6s)',
              action: () =>
                onUpdateClip(
                  ctxMenu.clipId,
                  {transitionIn: 'crossfade', transitionOut: 'crossfade', transitionInDuration: 0.6, transitionOutDuration: 0.6},
                  true
                ),
            },
            {
              label: 'Reset Fades & Transitions',
              action: () =>
                onUpdateClip(
                  ctxMenu.clipId,
                  {fadeIn: 0, fadeOut: 0, transitionIn: 'none', transitionOut: 'none'},
                  true
                ),
            },
            {label: 'Ripple Delete (Shift+Del)', action: onRippleDeleteSelected},
            {label: 'Delete Event (Del)', action: onDeleteSelected, danger: true},
          ].map((item, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                setCtxMenu(null);
                item.action();
              }}
              className={`w-full text-left px-3 py-1.5 hover:bg-[#2b82d9] hover:text-white cursor-pointer ${
                item.danger ? 'text-[#ff8585]' : 'text-[#dce2ec]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const ENVELOPE_COLORS: Record<Exclude<EnvelopeKind, 'none'>, string> = {
  volume: '#58d68d',
  pan: '#f0b44c',
  opacity: '#5fa8ff',
  velocity: '#d08aff',
};

function getEnvelopeRange(kind: Exclude<EnvelopeKind, 'none'>): {min: number; max: number; defaultVal: number} {
  if (kind === 'volume') return {min: 0, max: 2, defaultVal: 1};
  if (kind === 'pan') return {min: -1, max: 1, defaultVal: 0};
  if (kind === 'velocity') return {min: 0.25, max: 4, defaultVal: 1};
  return {min: 0, max: 1, defaultVal: 1};
}

import React, {useEffect, useRef, useState} from 'react';
import {Camera, Pause, Play, X} from 'lucide-react';
import {MediaElementCache, renderFrame} from '../engine/compositor';
import {EditorProject} from '../types/editor';
import {formatTimecode} from '../utils/timecode';

interface MulticamModalProps {
  open: boolean;
  project: EditorProject;
  currentTime: number;
  isPlaying: boolean;
  mediaCache: MediaElementCache;
  onPlayToggle: () => void;
  onSwitchAngle: (trackId: string, time: number) => void;
  onClose: () => void;
}

export const MulticamModal: React.FC<MulticamModalProps> = ({
  open,
  project,
  currentTime,
  isPlaying,
  mediaCache,
  onPlayToggle,
  onSwitchAngle,
  onClose,
}) => {
  const [activeAngleIdx, setActiveAngleIdx] = useState(0);
  const canvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const videoTracks = project.tracks.filter((t) => t.type === 'video').slice(0, 4);

  useEffect(() => {
    if (!open) return;
    videoTracks.forEach((track, idx) => {
      const c = canvasRefs.current[idx];
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      // Render isolated track project snapshot for this camera angle
      const soloProj: EditorProject = {
        ...project,
        tracks: [{...track, muted: false, solo: false}],
        clips: project.clips.filter((cl) => cl.trackId === track.id),
      };
      renderFrame(ctx, c.width, c.height, soloProj, currentTime, mediaCache, {isPlaying});
    });
  }, [open, project, currentTime, isPlaying, mediaCache, videoTracks]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= videoTracks.length) {
        e.preventDefault();
        setActiveAngleIdx(n - 1);
        onSwitchAngle(videoTracks[n - 1].id, currentTime);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, videoTracks, currentTime, onSwitchAngle]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-[820px] rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#54c6a8]" />
            <div>
              <h2 className="text-sm font-semibold text-white">Multicam Live Switcher</h2>
              <p className="text-[11px] text-[#8d96a5]">
                Click an angle or press keys 1–{Math.max(1, videoTracks.length)} during playback to cut live at the playhead
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-xs text-[#b5bcc7]">
              {formatTimecode(currentTime, project.settings.fps)}
            </span>
            <button
              type="button"
              onClick={onPlayToggle}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-white text-[11px] font-medium cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded text-[#9aa1ad] hover:bg-[#2f3540] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-3 bg-[#111316]">
          {videoTracks.length === 0 ? (
            <div className="py-16 text-center text-xs text-[#7d8594]">
              Add video tracks to use the live multicam angle switcher.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {videoTracks.map((track, idx) => {
                const active = idx === activeAngleIdx;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      setActiveAngleIdx(idx);
                      onSwitchAngle(track.id, currentTime);
                    }}
                    className={`relative rounded overflow-hidden border-2 transition-colors text-left cursor-pointer ${
                      active ? 'border-[#ef5350]' : 'border-[#2c313a] hover:border-[#4ea1f3]'
                    }`}
                  >
                    <canvas
                      ref={(el) => {
                        canvasRefs.current[idx] = el;
                      }}
                      width={384}
                      height={216}
                      className="w-full aspect-video bg-black block"
                    />
                    <div className="flex items-center justify-between px-2 py-1 bg-[#181b20]/95 text-[11px]">
                      <span className="font-medium text-[#eaecef] truncate">
                        Cam {idx + 1}: {track.name}
                      </span>
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                          active ? 'bg-[#ef5350] text-white' : 'bg-[#2a2f38] text-[#9aa1ad]'
                        }`}
                      >
                        {active ? 'ON AIR' : `Key ${idx + 1}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

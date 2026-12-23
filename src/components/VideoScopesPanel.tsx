import React, {useEffect, useRef, useState} from 'react';
import {drawVideoScope} from '../engine/compositor';

interface VideoScopesPanelProps {
  previewCanvas: HTMLCanvasElement | null;
  currentTime: number;
  isPlaying: boolean;
}

type ScopeMode = 'histogram' | 'waveform' | 'parade' | 'vectorscope';

export const VideoScopesPanel: React.FC<VideoScopesPanelProps> = ({
  previewCanvas,
  currentTime,
  isPlaying,
}) => {
  const [mode, setMode] = useState<ScopeMode>('parade');
  const scopeRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope || !previewCanvas || previewCanvas.width === 0) return;
    const raf = requestAnimationFrame(() => {
      try {
        drawVideoScope(previewCanvas, scope, mode);
      } catch {
        // ignore
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [previewCanvas, currentTime, isPlaying, mode]);

  return (
    <div className="flex flex-col h-full p-3 gap-2.5 bg-[#181a1e]">
      <div className="flex items-center gap-1 bg-[#121417] p-0.5 rounded border border-[#2a2e35]">
        {(
          [
            {id: 'parade', label: 'RGB Parade'},
            {id: 'waveform', label: 'Waveform'},
            {id: 'histogram', label: 'Histogram'},
            {id: 'vectorscope', label: 'Vectorscope'},
          ] as Array<{id: ScopeMode; label: string}>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            className={`flex-1 py-1 text-[10px] font-medium rounded-[2px] transition-colors cursor-pointer whitespace-nowrap ${
              mode === m.id ? 'bg-[#2b82d9] text-white' : 'text-[#9aa1ad] hover:text-white'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-[140px] bg-[#0d0f12] border border-[#2a2e35] rounded overflow-hidden flex items-center justify-center">
        <canvas ref={scopeRef} width={440} height={240} className="w-full h-full object-fill" />
      </div>

      <div className="flex items-center justify-between text-[10px] text-[#7c8492] font-mono tabular-nums">
        <span>Rec.709 Live Signal</span>
        <span>0 — 100 IRE</span>
      </div>
    </div>
  );
};

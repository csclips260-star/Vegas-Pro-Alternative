import React, {useRef} from 'react';
import {SurroundPan} from '../types/editor';
import {clamp} from '../utils/timecode';

interface SurroundPannerProps {
  value: SurroundPan;
  onChange: (next: SurroundPan) => void;
}

export const SurroundPanner: React.FC<SurroundPannerProps> = ({value, onChange}) => {
  const padRef = useRef<HTMLDivElement>(null);

  const updateFromEvent = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = clamp(((clientX - r.left) / r.width) * 2 - 1, -1, 1);
    const y = clamp(1 - ((clientY - r.top) / r.height) * 2, -1, 1);
    onChange({...value, x, y});
  };

  const handleDown = (e: React.MouseEvent) => {
    updateFromEvent(e.clientX, e.clientY);
    const onMove = (ev: MouseEvent) => updateFromEvent(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[#dce2eb]">5.1 Surround Panner</span>
        <button
          type="button"
          onClick={() => onChange({x: 0, y: 0.6, center: 0.5, lfe: 0})}
          className="text-[10px] text-[#59a6f2] hover:underline cursor-pointer"
        >
          Center
        </button>
      </div>
      <div className="flex items-center gap-3">
        <div
          ref={padRef}
          onMouseDown={handleDown}
          className="relative w-24 h-24 rounded bg-[#101216] border border-[#2f3540] cursor-crosshair shrink-0"
        >
          <span className="absolute top-1 left-1 text-[8px] font-mono text-[#7c8492]">L</span>
          <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[8px] font-mono text-[#7c8492]">C</span>
          <span className="absolute top-1 right-1 text-[8px] font-mono text-[#7c8492]">R</span>
          <span className="absolute bottom-1 left-1 text-[8px] font-mono text-[#7c8492]">Ls</span>
          <span className="absolute bottom-1 right-1 text-[8px] font-mono text-[#7c8492]">Rs</span>
          <div className="absolute inset-x-0 top-1/2 h-px bg-[#252a32]" />
          <div className="absolute inset-y-0 left-1/2 w-px bg-[#252a32]" />
          <div
            className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full bg-[#2b82d9] border border-white shadow"
            style={{
              left: `${((value.x + 1) / 2) * 100}%`,
              top: `${((1 - value.y) / 2) * 100}%`,
            }}
          />
        </div>
        <div className="flex-1 space-y-2 text-[10px]">
          <div className="flex items-center gap-2">
            <span className="w-8 text-[#9aa1ad]">C</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={value.center}
              onChange={(e) => onChange({...value, center: parseFloat(e.target.value)})}
              className="studio-slider flex-1"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-8 text-[#9aa1ad]">LFE</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={value.lfe}
              onChange={(e) => onChange({...value, lfe: parseFloat(e.target.value)})}
              className="studio-slider flex-1"
            />
          </div>
          <div className="font-mono text-[9px] text-[#7c8492] tabular-nums">
            X:{value.x.toFixed(2)} Y:{value.y.toFixed(2)}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, {useRef} from 'react';
import {RotateCcw} from 'lucide-react';
import {ColorGrade, ColorWheelValues, TimelineClip} from '../types/editor';
import {createDefaultColorGrade, LUT_PRESETS} from '../utils/fxPresets';
import {clamp} from '../utils/timecode';
import {ColorCurvesEditor} from './ColorCurvesEditor';

interface ColorGradingPanelProps {
  clip: TimelineClip | null;
  onChangeGrade: (grade: ColorGrade) => void;
  onNotify?: (msg: string) => void;
}

const ColorWheel: React.FC<{
  label: string;
  value: ColorWheelValues;
  onChange: (v: ColorWheelValues) => void;
}> = ({label, value, onChange}) => {
  const padRef = useRef<HTMLDivElement>(null);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rad = rect.width / 2;
    let dx = (clientX - cx) / rad;
    let dy = (clientY - cy) / rad;
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }
    // Map wheel angle to RGB push
    const r = clamp(dx * 0.65 - dy * 0.35, -1, 1);
    const g = clamp(-dx * 0.35 - dy * 0.55, -1, 1);
    const b = clamp(-dx * 0.35 + dy * 0.65, -1, 1);
    onChange({...value, r, g, b});
  };

  const handleDown = (e: React.MouseEvent) => {
    updateFromPointer(e.clientX, e.clientY);
    const onMove = (ev: MouseEvent) => updateFromPointer(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Inverse puck position from RGB
  const px = clamp((value.r - (value.g + value.b) * 0.5) * 0.65, -0.95, 0.95);
  const py = clamp((value.b - (value.r + value.g) * 0.5) * 0.65, -0.95, 0.95);

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-center justify-between w-full px-1">
        <span className="text-[10px] font-medium text-[#c5cbd6]">{label}</span>
        <button
          type="button"
          title={`Reset ${label}`}
          onClick={() => onChange({r: 0, g: 0, b: 0, master: 0})}
          className="text-[#727a88] hover:text-white cursor-pointer"
        >
          <RotateCcw className="w-2.5 h-2.5" />
        </button>
      </div>
      <div
        ref={padRef}
        onMouseDown={handleDown}
        className="relative w-20 h-20 rounded-full border border-[#3a404a] cursor-crosshair shadow-inner"
        style={{
          background:
            'radial-gradient(circle, rgba(160,165,175,0.22) 0%, rgba(40,44,52,0.5) 70%), conic-gradient(from 0deg, #4b8fe2, #54c6a8, #c6c854, #e2784b, #c854a8, #4b8fe2)',
        }}
      >
        <div
          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-white border border-black shadow"
          style={{left: `${50 + px * 42}%`, top: `${50 + py * 42}%`}}
        />
      </div>
      <input
        type="range"
        aria-label={`${label} master level`}
        min={-0.6}
        max={0.6}
        step={0.02}
        value={value.master}
        onChange={(e) => onChange({...value, master: parseFloat(e.target.value)})}
        className="studio-slider w-20"
      />
    </div>
  );
};

export const ColorGradingPanel: React.FC<ColorGradingPanelProps> = ({clip, onChangeGrade, onNotify}) => {
  if (!clip) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-4 text-xs text-[#7d8594]">
        Select a video or generated event on the timeline to grade its colors.
      </div>
    );
  }

  const grade = clip.colorGrade;
  const update = (patch: Partial<ColorGrade>) => onChangeGrade({...grade, enabled: true, ...patch});

  return (
    <div className="h-full overflow-y-auto studio-scroll p-3 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#2a2e35]">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-[#eaecef] truncate">{clip.name}</div>
          <div className="text-[10px] text-[#7c8492]">3-Way Color Corrector</div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeGrade({...grade, enabled: !grade.enabled})}
            className={`px-2 py-0.5 rounded-[3px] text-[10px] font-medium cursor-pointer ${
              grade.enabled
                ? 'bg-[#2b82d9] text-white'
                : 'bg-[#282c34] text-[#9ea6b4] hover:text-white'
            }`}
          >
            {grade.enabled ? 'On' : 'Bypass'}
          </button>
          <button
            type="button"
            onClick={() => onChangeGrade(createDefaultColorGrade())}
            title="Reset all color grading"
            className="p-1 rounded bg-[#282c34] text-[#9ea6b4] hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* LUT / Look Preset */}
      <div>
        <label className="block text-[10px] text-[#949ca9] mb-1">Look / LUT Preset</label>
        <select
          value={grade.lutPreset}
          onChange={(e) => {
            const preset = LUT_PRESETS.find((p) => p.id === e.target.value);
            if (!preset || preset.id === 'none') {
              onChangeGrade({...createDefaultColorGrade(), lutPreset: 'none'});
            } else {
              onChangeGrade({...createDefaultColorGrade(), ...preset.apply, enabled: true, lutPreset: preset.id});
            }
          }}
          className="w-full bg-[#22262c] border border-[#343942] rounded-[3px] px-2 py-1 text-[11px] text-[#dce2eb] outline-none"
        >
          {LUT_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* 3-Way Wheels */}
      <div className="flex items-center justify-around py-2 bg-[#16181c] border border-[#282c33] rounded">
        <ColorWheel label="Lift" value={grade.lift} onChange={(lift) => update({lift})} />
        <ColorWheel label="Gamma" value={grade.gamma} onChange={(gamma) => update({gamma})} />
        <ColorWheel label="Gain" value={grade.gain} onChange={(gain) => update({gain})} />
      </div>

      {/* Primary Sliders */}
      <div className="space-y-2">
        {[
          {key: 'exposure', label: 'Exposure', min: -2, max: 2, step: 0.05},
          {key: 'contrast', label: 'Contrast', min: -1, max: 1, step: 0.02},
          {key: 'saturation', label: 'Saturation', min: 0, max: 2, step: 0.02},
          {key: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.02},
          {key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.02},
          {key: 'highlights', label: 'Highlights', min: -1, max: 1, step: 0.02},
          {key: 'shadows', label: 'Shadows', min: -1, max: 1, step: 0.02},
        ].map((ctrl) => (
          <div key={ctrl.key} className="flex items-center gap-2">
            <span className="w-20 text-[11px] text-[#b4bcc9] shrink-0">{ctrl.label}</span>
            <input
              type="range"
              min={ctrl.min}
              max={ctrl.max}
              step={ctrl.step}
              value={grade[ctrl.key as keyof ColorGrade] as number}
              onChange={(e) => update({[ctrl.key]: parseFloat(e.target.value)} as Partial<ColorGrade>)}
              className="studio-slider flex-1 min-w-0"
            />
            <span className="w-10 text-right font-mono tabular-nums text-[10px] text-[#8d96a5]">
              {(grade[ctrl.key as keyof ColorGrade] as number).toFixed(2)}
            </span>
          </div>
        ))}
      </div>

      {/* RGB Curves, .cube 3D LUT Importer, and HSL Secondary Qualifier */}
      <ColorCurvesEditor grade={grade} onChangeGrade={onChangeGrade} onNotify={onNotify} />
    </div>
  );
};

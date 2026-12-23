import React, {useRef, useState} from 'react';
import {RotateCcw, Upload} from 'lucide-react';
import {ColorCurves, ColorGrade, CurvePoint, HslSecondary} from '../types/editor';
import {buildCurveLut, createDefaultCurves, createDefaultHslSecondary, parseCubeLut} from '../utils/colorTools';
import {clamp} from '../utils/timecode';

interface ColorCurvesEditorProps {
  grade: ColorGrade;
  onChangeGrade: (grade: ColorGrade) => void;
  onNotify?: (msg: string) => void;
}

type CurveChannel = 'master' | 'red' | 'green' | 'blue';

const CHANNEL_COLORS: Record<CurveChannel, string> = {
  master: '#e5e9f0',
  red: '#ef6464',
  green: '#5ad18a',
  blue: '#58a6ff',
};

export const ColorCurvesEditor: React.FC<ColorCurvesEditorProps> = ({grade, onChangeGrade, onNotify}) => {
  const [channel, setChannel] = useState<CurveChannel>('master');
  const svgRef = useRef<SVGSVGElement>(null);
  const lutFileRef = useRef<HTMLInputElement>(null);

  const curves: ColorCurves = grade.curves || createDefaultCurves();
  const hsl: HslSecondary = grade.hslSecondary || createDefaultHslSecondary();
  const pts = curves[channel];

  const updatePoints = (nextPts: CurvePoint[]) => {
    const sorted = [...nextPts].sort((a, b) => a.x - b.x);
    onChangeGrade({
      ...grade,
      enabled: true,
      curves: {...curves, enabled: true, [channel]: sorted},
    });
  };

  const toNorm = (clientX: number, clientY: number) => {
    const el = svgRef.current;
    if (!el) return {x: 0.5, y: 0.5};
    const r = el.getBoundingClientRect();
    return {
      x: clamp((clientX - r.left) / r.width, 0, 1),
      y: clamp(1 - (clientY - r.top) / r.height, 0, 1),
    };
  };

  const startDragPoint = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const onMove = (ev: MouseEvent) => {
      const p = toNorm(ev.clientX, ev.clientY);
      const copy = [...pts];
      copy[idx] = {
        x: idx === 0 ? 0 : idx === copy.length - 1 ? 1 : clamp(p.x, 0.02, 0.98),
        y: p.y,
      };
      updatePoints(copy);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleSvgDoubleClick = (e: React.MouseEvent) => {
    const p = toNorm(e.clientX, e.clientY);
    if (pts.length >= 9) return;
    updatePoints([...pts, p]);
  };

  const lut = buildCurveLut(pts);
  const polyline = Array.from({length: 64}, (_, i) => {
    const idx = Math.round((i / 63) * 255);
    const x = (i / 63) * 100;
    const y = 100 - (lut[idx] / 255) * 100;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const handleCubeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCubeLut(text, file.name.replace(/\.cube$/i, ''));
      onChangeGrade({...grade, enabled: true, cubeLut: parsed});
      onNotify?.(`Loaded 3D LUT: ${parsed.title} (${parsed.size}³)`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Invalid .cube LUT file');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-3 pt-2 border-t border-[#2a2e35]">
      {/* .cube 3D LUT Importer */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#dce2eb]">3D LUT File (.cube)</span>
          <div className="flex items-center gap-1">
            {grade.cubeLut && (
              <button
                type="button"
                onClick={() => onChangeGrade({...grade, cubeLut: undefined})}
                className="text-[10px] text-[#ff8f8f] hover:underline cursor-pointer"
              >
                Clear
              </button>
            )}
            <input ref={lutFileRef} type="file" accept=".cube" className="hidden" onChange={handleCubeUpload} />
            <button
              type="button"
              onClick={() => lutFileRef.current?.click()}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#252a32] hover:bg-[#313844] border border-[#353b46] text-[10px] text-[#dce2eb] cursor-pointer"
            >
              <Upload className="w-2.5 h-2.5" />
              Import .cube
            </button>
          </div>
        </div>
        {grade.cubeLut && (
          <div className="text-[10px] font-mono text-[#7cc0ff] truncate">
            Active: {grade.cubeLut.title} ({grade.cubeLut.size}³ grid)
          </div>
        )}
      </div>

      {/* RGB / Master Curves */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#dce2eb]">Color Curves</span>
          <button
            type="button"
            onClick={() => onChangeGrade({...grade, curves: createDefaultCurves()})}
            title="Reset curves"
            className="text-[#7e8797] hover:text-white cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {(['master', 'red', 'green', 'blue'] as CurveChannel[]).map((ch) => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannel(ch)}
              className={`flex-1 py-0.5 rounded-[2px] text-[10px] capitalize cursor-pointer border ${
                channel === ch
                  ? 'bg-[#2a303a] text-white border-[#4a5568]'
                  : 'bg-[#15171b] text-[#8a92a0] border-[#262b33]'
              }`}
              style={{color: channel === ch ? CHANNEL_COLORS[ch] : undefined}}
            >
              {ch}
            </button>
          ))}
        </div>

        <svg
          ref={svgRef}
          viewBox="0 0 100 100"
          onDoubleClick={handleSvgDoubleClick}
          className="w-full h-36 bg-[#0f1115] border border-[#2c313b] rounded cursor-crosshair"
        >
          {[25, 50, 75].map((g) => (
            <React.Fragment key={g}>
              <line x1={g} y1={0} x2={g} y2={100} stroke="rgba(255,255,255,0.06)" strokeWidth="0.6" />
              <line x1={0} y1={g} x2={100} y2={g} stroke="rgba(255,255,255,0.06)" strokeWidth="0.6" />
            </React.Fragment>
          ))}
          <line x1={0} y1={100} x2={100} y2={0} stroke="rgba(255,255,255,0.14)" strokeDasharray="2 2" strokeWidth="0.6" />
          <polyline fill="none" stroke={CHANNEL_COLORS[channel]} strokeWidth="1.6" points={polyline} />
          {pts.map((pt, idx) => (
            <circle
              key={idx}
              cx={pt.x * 100}
              cy={100 - pt.y * 100}
              r={2.8}
              fill="#ffffff"
              stroke={CHANNEL_COLORS[channel]}
              strokeWidth="1"
              className="cursor-grab"
              onMouseDown={(e) => startDragPoint(idx, e)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (idx > 0 && idx < pts.length - 1) {
                  updatePoints(pts.filter((_, j) => j !== idx));
                }
              }}
            />
          ))}
        </svg>
        <div className="text-[9px] text-[#737b8a]">Double-click curve to add point · Right-click point to remove</div>
      </div>

      {/* HSL Secondary Qualifier */}
      <div className="space-y-1.5 pt-2 border-t border-[#2a2e35]">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#dce2eb] cursor-pointer">
            <input
              type="checkbox"
              checked={hsl.enabled}
              onChange={(e) =>
                onChangeGrade({
                  ...grade,
                  enabled: true,
                  hslSecondary: {...hsl, enabled: e.target.checked},
                })
              }
            />
            HSL Secondary Qualifier
          </label>
          <label className="flex items-center gap-1 text-[10px] text-[#9aa1ad] cursor-pointer">
            <input
              type="checkbox"
              checked={hsl.showMask}
              onChange={(e) =>
                onChangeGrade({
                  ...grade,
                  enabled: true,
                  hslSecondary: {...hsl, enabled: true, showMask: e.target.checked},
                })
              }
            />
            Show Matte
          </label>
        </div>
        {[
          {label: 'Hue Center', val: hsl.hueCenter, min: 0, max: 360, step: 1, key: 'hueCenter'},
          {label: 'Hue Width', val: hsl.hueWidth, min: 5, max: 120, step: 1, key: 'hueWidth'},
          {label: 'Shift Hue', val: hsl.shiftHue, min: -180, max: 180, step: 1, key: 'shiftHue'},
          {label: 'Shift Sat', val: hsl.shiftSat, min: 0, max: 2, step: 0.05, key: 'shiftSat'},
          {label: 'Shift Luma', val: hsl.shiftLuma, min: -0.5, max: 0.5, step: 0.02, key: 'shiftLuma'},
        ].map((c) => (
          <div key={c.key} className="flex items-center gap-2 text-[10px]">
            <span className="w-20 text-[#9aa1ad] shrink-0">{c.label}</span>
            <input
              type="range"
              min={c.min}
              max={c.max}
              step={c.step}
              value={c.val}
              onChange={(e) =>
                onChangeGrade({
                  ...grade,
                  enabled: true,
                  hslSecondary: {...hsl, enabled: true, [c.key]: parseFloat(e.target.value)},
                })
              }
              className="studio-slider flex-1 min-w-0"
            />
            <span className="w-10 text-right font-mono tabular-nums text-[#8d96a5]">
              {c.step < 1 ? c.val.toFixed(2) : Math.round(c.val)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

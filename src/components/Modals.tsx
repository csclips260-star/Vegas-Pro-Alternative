import React, {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import {ProjectSettings} from '../types/editor';
import {COMPATIBILITY_MATRIX, RESOLUTION_PRESETS} from '../utils/mediaFormats';

export const ProjectPropertiesModal: React.FC<{
  open: boolean;
  settings: ProjectSettings;
  onSave: (s: ProjectSettings) => void;
  onClose: () => void;
}> = ({open, settings, onSave, onClose}) => {
  const [draft, setDraft] = useState<ProjectSettings>(settings);

  useEffect(() => {
    if (open) setDraft(settings);
  }, [open, settings]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <h2 className="text-sm font-semibold text-white">Project Properties</h2>
          <button type="button" onClick={onClose} className="text-[#9aa1ad] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs">
          <div>
            <label className="block text-[11px] text-[#9aa1ad] mb-1">Project Name</label>
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft({...draft, name: e.target.value})}
              className="w-full bg-[#121417] border border-[#30353e] rounded px-2.5 py-1.5 text-white outline-none focus:border-[#2b82d9]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#9aa1ad] mb-1">Template</label>
            <select
              defaultValue=""
              onChange={(e) => {
                const p = RESOLUTION_PRESETS.find((r) => r.id === e.target.value);
                if (p) setDraft({...draft, width: p.width, height: p.height, fps: p.fps});
              }}
              className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1.5 text-[#dce2eb]"
            >
              <option value="">Choose preset...</option>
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
                value={draft.width}
                onChange={(e) => setDraft({...draft, width: Math.max(160, parseInt(e.target.value, 10) || 1920)})}
                className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#8d96a5] mb-1">Height</label>
              <input
                type="number"
                value={draft.height}
                onChange={(e) => setDraft({...draft, height: Math.max(90, parseInt(e.target.value, 10) || 1080)})}
                className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#8d96a5] mb-1">Frame Rate</label>
              <select
                value={draft.fps}
                onChange={(e) => setDraft({...draft, fps: parseFloat(e.target.value)})}
                className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
              >
                <option value={23.976}>23.976</option>
                <option value={24}>24</option>
                <option value={25}>25</option>
                <option value={29.97}>29.97</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={59.94}>59.94</option>
                <option value={60}>60</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[#8d96a5] mb-1">Audio Sample Rate</label>
              <select
                value={draft.sampleRate}
                onChange={(e) => setDraft({...draft, sampleRate: parseInt(e.target.value, 10)})}
                className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 font-mono text-white"
              >
                <option value={44100}>44,100 Hz</option>
                <option value={48000}>48,000 Hz</option>
                <option value={96000}>96,000 Hz</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[#8d96a5] mb-1">Canvas Background</label>
              <input
                type="color"
                value={draft.backgroundColor}
                onChange={(e) => setDraft({...draft, backgroundColor: e.target.value})}
                className="w-full h-7 rounded border border-[#30353e] bg-[#121417] cursor-pointer"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded bg-[#2a2f38] text-xs text-[#dce2eb] hover:bg-[#353b45] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="px-4 py-1 rounded bg-[#2b82d9] text-xs font-semibold text-white hover:bg-[#3b93ea] cursor-pointer"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};

export const CompatibilityModal: React.FC<{open: boolean; onClose: () => void}> = ({open, onClose}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-2xl rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <h2 className="text-sm font-semibold text-white">Offline Format &amp; Plugin Compatibility</h2>
          <button type="button" onClick={onClose} className="text-[#9aa1ad] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto studio-scroll p-4 space-y-3 text-xs">
          <p className="text-[#b5bcc7] leading-relaxed">
            VegaCut Studio runs completely offline in your browser and can be installed as a standalone desktop app on Windows (via Chrome or Edge). All media decoding, editing, audio mixing, and rendering stay 100% local on your machine with zero cloud uploads.
          </p>
          <div className="border border-[#2e333c] rounded overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#23272f] text-[10px] uppercase tracking-wide text-[#9aa1ad]">
                  <th className="p-2 border-b border-[#2e333c]">Category</th>
                  <th className="p-2 border-b border-[#2e333c]">Supported Now (Offline Base)</th>
                  <th className="p-2 border-b border-[#2e333c]">Future Desktop Bridge (Tauri / Electron)</th>
                </tr>
              </thead>
              <tbody>
                {COMPATIBILITY_MATRIX.map((row) => (
                  <tr key={row.category} className="border-b border-[#262b33] last:border-b-0">
                    <td className="p-2 font-medium text-[#eaecef] align-top">{row.category}</td>
                    <td className="p-2 text-[#b8c0cd] align-top">{row.supportedNow}</td>
                    <td className="p-2 text-[#858e9d] align-top">{row.desktopBridge}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-[#8d96a5]">
            * Web browsers sandbox native Windows DLL execution, so compiled <span className="font-mono">.ofx</span>, <span className="font-mono">.vst3</span>, and proprietary native codecs cannot load directly inside a browser tab. Wrapping this open-source project in Tauri or Electron with FFmpeg + native plugin hosts is the standard next phase for full binary parity.
          </p>
        </div>
        <div className="flex justify-end px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1 rounded bg-[#2b82d9] text-xs font-semibold text-white hover:bg-[#3b93ea] cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export const ShortcutsModal: React.FC<{open: boolean; onClose: () => void}> = ({open, onClose}) => {
  if (!open) return null;
  const rows = [
    ['Space', 'Play / Pause timeline'],
    ['J / K / L', 'Reverse / Stop / Fast-Forward shuttle'],
    ['Left / Right', 'Step back / forward 1 frame'],
    ['Home / End', 'Jump to start / end of project'],
    ['S', 'Split selected event (or under playhead)'],
    ['Delete', 'Delete selected event'],
    ['Shift + Delete', 'Ripple delete selected event'],
    ['M', 'Drop timeline marker at cursor'],
    ['I / O', 'Set Loop Region In / Out point'],
    ['Q', 'Toggle loop playback'],
    ['F8', 'Toggle snapping'],
    ['Shift + F', 'Fit entire timeline to window'],
    ['Ctrl + Z / Y', 'Undo / Redo'],
    ['Ctrl + S', 'Save project (.ovp)'],
    ['Ctrl + O', 'Open project (.ovp)'],
    ['Ctrl + I', 'Import local media'],
    ['Ctrl + M', 'Open Render As dialog'],
    ['Ctrl + Wheel', 'Zoom timeline in / out'],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
          <button type="button" onClick={onClose} className="text-[#9aa1ad] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-[65vh] overflow-y-auto studio-scroll p-3 divide-y divide-[#262b33]">
          {rows.map(([k, d]) => (
            <div key={k} className="flex items-center justify-between py-1.5 text-xs">
              <span className="text-[#b8c0cd]">{d}</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#14161a] border border-[#2f3540] text-[#dce2eb]">
                {k}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

import React, {useRef, useState} from 'react';
import {Download, Play, Terminal, Upload, X} from 'lucide-react';
import {downloadBlob} from '../engine/exporter';

export type MacroActionId =
  | 'close-gaps'
  | 'normalize-audio'
  | 'add-beat-markers'
  | 'apply-cinema-grade'
  | 'reset-fades'
  | 'export-bundle';

interface MacroDef {
  id: MacroActionId;
  name: string;
  description: string;
}

const BUILTIN_MACROS: MacroDef[] = [
  {
    id: 'close-gaps',
    name: 'Close Timeline Gaps',
    description: 'Packs all clips back-to-back on each track with zero dead air.',
  },
  {
    id: 'normalize-audio',
    name: 'Normalize Clip Audio Gain (0 dB)',
    description: 'Sets every audio and video event gain back to unity 0.0 dB.',
  },
  {
    id: 'add-beat-markers',
    name: 'Insert Scene Markers (Every 4s)',
    description: 'Places numbered timeline markers at 4-second intervals across the project.',
  },
  {
    id: 'apply-cinema-grade',
    name: 'Apply Cinema Contrast Look',
    description: 'Enables a subtle filmic contrast & warm tone grade across video clips.',
  },
  {
    id: 'reset-fades',
    name: 'Reset All Fades & Transitions',
    description: 'Clears fade-in/fade-out ramps and transitions on every event.',
  },
  {
    id: 'export-bundle',
    name: 'Export Project Bundle (.ovp + .edl + .fcpxml + .srt)',
    description: 'Downloads all interchange formats together in one click.',
  },
];

interface ScriptRunnerModalProps {
  open: boolean;
  onRunMacro: (id: MacroActionId) => void;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const ScriptRunnerModal: React.FC<ScriptRunnerModalProps> = ({
  open,
  onRunMacro,
  onClose,
  onNotify,
}) => {
  const [selectedQueue, setSelectedQueue] = useState<MacroActionId[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const allowedIds = new Set<MacroActionId>(BUILTIN_MACROS.map((m) => m.id));

  const toggleInQueue = (id: MacroActionId) => {
    setSelectedQueue((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleExportMacroJson = () => {
    const payload = {format: 'vegacut-macro-v1', steps: selectedQueue};
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'}), 'vegacut-macro.json');
  };

  const handleImportMacroJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as {steps?: unknown[]};
      const valid = Array.isArray(parsed.steps)
        ? parsed.steps.filter((s): s is MacroActionId => typeof s === 'string' && allowedIds.has(s as MacroActionId))
        : [];
      if (valid.length === 0) throw new Error('No valid macro steps found.');
      setSelectedQueue(valid);
      onNotify?.(`Loaded macro (${valid.length} steps)`);
    } catch {
      onNotify?.('Invalid macro JSON file.');
    }
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-[600px] rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-[#e2b04a]" />
            <div>
              <h2 className="text-sm font-semibold text-white">Scripting &amp; Timeline Macros</h2>
              <p className="text-[11px] text-[#8d96a5]">
                Safe, sandboxed offline automation — runs declarative timeline actions with zero arbitrary code execution
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9aa1ad] hover:bg-[#2f3540] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2 text-xs">
          {BUILTIN_MACROS.map((m) => {
            const inQueue = selectedQueue.includes(m.id);
            return (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 p-2.5 rounded bg-[#15171b] border border-[#282d36]"
              >
                <label className="flex items-start gap-2 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inQueue}
                    onChange={() => toggleInQueue(m.id)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#eaecef]">{m.name}</div>
                    <div className="text-[11px] text-[#8d96a5]">{m.description}</div>
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => onRunMacro(m.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#263140] hover:bg-[#2b82d9] text-[#d5e4f5] hover:text-white text-[11px] font-medium shrink-0 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  Run
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          <div className="flex items-center gap-1.5">
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportMacroJson} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2a2f38] hover:bg-[#353c47] text-[11px] text-[#dce2eb] cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              Import JSON
            </button>
            <button
              type="button"
              disabled={selectedQueue.length === 0}
              onClick={handleExportMacroJson}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2a2f38] hover:bg-[#353c47] text-[11px] text-[#dce2eb] disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Save Macro
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedQueue.length === 0}
              onClick={() => {
                selectedQueue.forEach((id) => onRunMacro(id));
                onClose();
              }}
              className="px-3.5 py-1 rounded bg-[#2b82d9] hover:bg-[#3b93ea] disabled:opacity-40 text-xs font-semibold text-white cursor-pointer"
            >
              Run Selected ({selectedQueue.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, {useState} from 'react';
import {Keyboard, RotateCcw, X} from 'lucide-react';

export interface ShortcutMap {
  playPause: string;
  split: string;
  marker: string;
  group: string;
  ungroup: string;
  loopIn: string;
  loopOut: string;
  toggleLoop: string;
  stepBack: string;
  stepForward: string;
}

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  playPause: ' ',
  split: 's',
  marker: 'm',
  group: 'g',
  ungroup: 'u',
  loopIn: 'i',
  loopOut: 'o',
  toggleLoop: 'q',
  stepBack: 'ArrowLeft',
  stepForward: 'ArrowRight',
};

export const SHORTCUT_LABELS: Record<keyof ShortcutMap, string> = {
  playPause: 'Play / Pause',
  split: 'Split Event at Playhead',
  marker: 'Insert Timeline Marker',
  group: 'Group Selected Events',
  ungroup: 'Ungroup Selected Events',
  loopIn: 'Set Loop Region In',
  loopOut: 'Set Loop Region Out',
  toggleLoop: 'Toggle Loop Playback',
  stepBack: 'Step Frame Back',
  stepForward: 'Step Frame Forward',
};

export const SHORTCUT_STORAGE_KEY = 'vegacut.shortcuts.v1';

export function loadSavedShortcuts(): ShortcutMap {
  try {
    const raw = localStorage.getItem(SHORTCUT_STORAGE_KEY);
    if (!raw) return {...DEFAULT_SHORTCUTS};
    const parsed = JSON.parse(raw) as Partial<ShortcutMap>;
    return {...DEFAULT_SHORTCUTS, ...parsed};
  } catch {
    return {...DEFAULT_SHORTCUTS};
  }
}

export function formatShortcutKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'ArrowLeft') return '←';
  if (key === 'ArrowRight') return '→';
  return key.length === 1 ? key.toUpperCase() : key;
}

interface ShortcutsRemapModalProps {
  open: boolean;
  shortcuts: ShortcutMap;
  onChangeShortcuts: (next: ShortcutMap) => void;
  onClose: () => void;
}

export const ShortcutsRemapModal: React.FC<ShortcutsRemapModalProps> = ({
  open,
  shortcuts,
  onChangeShortcuts,
  onClose,
}) => {
  const [capturing, setCapturing] = useState<keyof ShortcutMap | null>(null);

  if (!open) return null;

  const updateKey = (action: keyof ShortcutMap, key: string) => {
    const next = {...shortcuts, [action]: key};
    onChangeShortcuts(next);
    try {
      localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    setCapturing(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-[520px] rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#59a6f2]" />
            <div>
              <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
              <p className="text-[11px] text-[#8d96a5]">Click any key badge to rebind — saved offline locally</p>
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

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-1.5 text-xs">
          {(Object.keys(SHORTCUT_LABELS) as Array<keyof ShortcutMap>).map((action) => (
            <div
              key={action}
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#15171b] border border-[#282d36]"
            >
              <span className="text-[#dce2eb]">{SHORTCUT_LABELS[action]}</span>
              <button
                type="button"
                onClick={() => setCapturing(action)}
                onKeyDown={(e) => {
                  if (capturing !== action) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.key === 'Escape') {
                    setCapturing(null);
                    return;
                  }
                  updateKey(action, e.key);
                }}
                className={`min-w-[78px] px-2.5 py-1 rounded font-mono text-[11px] border cursor-pointer ${
                  capturing === action
                    ? 'bg-[#2b82d9] border-[#59a6f2] text-white'
                    : 'bg-[#232730] border-[#363d49] text-[#cfe1f5] hover:border-[#59a6f2]'
                }`}
              >
                {capturing === action ? 'Press key...' : formatShortcutKey(shortcuts[action])}
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          <button
            type="button"
            onClick={() => {
              onChangeShortcuts({...DEFAULT_SHORTCUTS});
              try {
                localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(DEFAULT_SHORTCUTS));
              } catch {
                // ignore
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-[#2a2f38] hover:bg-[#353c47] text-[11px] text-[#dce2eb] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-xs font-semibold text-white cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

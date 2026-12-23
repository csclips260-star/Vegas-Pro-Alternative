import React, {useEffect, useRef, useState} from 'react';
import {
  Camera,
  Download,
  FilePlus2,
  FolderOpen,
  Magnet,
  MousePointer2,
  Redo2,
  Save,
  Scissors,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {ToolMode} from '../types/editor';
import {PWAInstallButton} from './PWAInstallButton';

interface MenuBarProps {
  projectName: string;
  canUndo: boolean;
  canRedo: boolean;
  snapping: boolean;
  autoRipple: boolean;
  toolMode: ToolMode;
  hasSelection: boolean;
  onNewProject: () => void;
  onLoadDemo: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onImportMedia: () => void;
  onRenderAs: () => void;
  onSnapshot: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSplit: () => void;
  onDelete: () => void;
  onRippleDelete: () => void;
  onToggleSnapping: () => void;
  onToggleAutoRipple: () => void;
  onSetToolMode: (m: ToolMode) => void;
  onAddVideoTrack: () => void;
  onAddAudioTrack: () => void;
  onAddAdjustmentTrack?: () => void;
  onAddSubmixTrack?: () => void;
  onImportInterchange?: () => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onMulticamSync?: () => void;
  onOpenMulticam?: () => void;
  onOpenScripts?: () => void;
  onAddMarker: () => void;
  onAddTextEvent: () => void;
  onOpenProperties: () => void;
  onOpenCompatibility: () => void;
  onOpenDesktopHost: () => void;
  onOpenShortcuts: () => void;
  onFitTimeline: () => void;
  onOpenTab: (tab: 'media' | 'color' | 'scopes' | 'videofx' | 'audiofx' | 'generators' | 'transitions' | 'trimmer' | 'inspector') => void;
  isOffline: boolean;
}

type MenuId = 'file' | 'edit' | 'view' | 'insert' | 'tools' | 'help' | null;

export const MenuBar: React.FC<MenuBarProps> = (props) => {
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const act = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const menus: Record<Exclude<MenuId, null>, Array<{label: string; shortcut?: string; action: () => void; divider?: boolean; disabled?: boolean}>> = {
    file: [
      {label: 'New Blank Project', shortcut: 'Ctrl+N', action: props.onNewProject},
      {label: 'Load Welcome Demo', action: props.onLoadDemo},
      {label: 'Open Project (.ovp)...', shortcut: 'Ctrl+O', action: props.onOpenProject, divider: true},
      {label: 'Save Project (.ovp)', shortcut: 'Ctrl+S', action: props.onSaveProject},
      {label: 'Import Local Media...', shortcut: 'Ctrl+I', action: props.onImportMedia},
      ...(props.onImportInterchange
        ? [{label: 'Import EDL / SRT / XML / FCPXML / .veg...', action: props.onImportInterchange, divider: true}]
        : []),
      {label: 'Render As...', shortcut: 'Ctrl+M', action: props.onRenderAs},
      {label: 'Save Preview Snapshot (PNG)', action: props.onSnapshot, divider: true},
      {label: 'Project Properties...', shortcut: 'Alt+Enter', action: props.onOpenProperties},
    ],
    edit: [
      {label: 'Undo', shortcut: 'Ctrl+Z', action: props.onUndo, disabled: !props.canUndo},
      {label: 'Redo', shortcut: 'Ctrl+Y', action: props.onRedo, disabled: !props.canRedo, divider: true},
      {label: 'Split at Playhead', shortcut: 'S', action: props.onSplit},
      {label: 'Delete Selected Event', shortcut: 'Del', action: props.onDelete, disabled: !props.hasSelection},
      {label: 'Ripple Delete Selected', shortcut: 'Shift+Del', action: props.onRippleDelete, disabled: !props.hasSelection, divider: true},
      ...(props.onGroupSelected
        ? [{label: 'Group Selected Events', shortcut: 'G', action: props.onGroupSelected, disabled: !props.hasSelection}]
        : []),
      ...(props.onUngroupSelected
        ? [{label: 'Ungroup Selected Events', shortcut: 'U', action: props.onUngroupSelected, disabled: !props.hasSelection, divider: true}]
        : []),
      {label: snappingLabel(props.snapping), shortcut: 'F8', action: props.onToggleSnapping},
      {label: props.autoRipple ? 'Disable Auto Ripple' : 'Enable Auto Ripple', action: props.onToggleAutoRipple},
    ],
    view: [
      {label: 'Project Media', action: () => props.onOpenTab('media')},
      {label: 'Transitions', action: () => props.onOpenTab('transitions')},
      {label: 'Video FX', action: () => props.onOpenTab('videofx')},
      {label: 'Audio FX & Plugins', action: () => props.onOpenTab('audiofx')},
      {label: 'Media Generators', action: () => props.onOpenTab('generators')},
      {label: 'Color Grading Panel', action: () => props.onOpenTab('color'), divider: true},
      {label: 'Video Scopes', action: () => props.onOpenTab('scopes')},
      {label: 'Event Inspector', action: () => props.onOpenTab('inspector')},
      {label: 'Trimmer', action: () => props.onOpenTab('trimmer'), divider: true},
      {label: 'Fit Timeline to Window', shortcut: 'Shift+F', action: props.onFitTimeline},
    ],
    insert: [
      {label: 'Video Track', shortcut: 'Ctrl+Shift+Q', action: props.onAddVideoTrack},
      {label: 'Audio Track', shortcut: 'Ctrl+Q', action: props.onAddAudioTrack},
      ...(props.onAddAdjustmentTrack ? [{label: 'Adjustment Track', action: props.onAddAdjustmentTrack}] : []),
      ...(props.onAddSubmixTrack ? [{label: 'Submix Audio Bus', action: props.onAddSubmixTrack, divider: true}] : []),
      {label: 'Text / Title Event', action: props.onAddTextEvent},
      {label: 'Timeline Marker', shortcut: 'M', action: props.onAddMarker},
    ],
    tools: [
      {label: 'Render As...', shortcut: 'Ctrl+M', action: props.onRenderAs},
      ...(props.onOpenMulticam ? [{label: 'Multicam Live Switcher Grid...', action: props.onOpenMulticam}] : []),
      ...(props.onMulticamSync ? [{label: 'Multicam Waveform Auto-Sync', action: props.onMulticamSync}] : []),
      ...(props.onOpenScripts ? [{label: 'Scripting & Timeline Macros...', action: props.onOpenScripts, divider: true}] : []),
      {label: 'Native Plugins & FFmpeg Host...', action: props.onOpenDesktopHost, divider: true},
      {label: 'Project Properties...', shortcut: 'Alt+Enter', action: props.onOpenProperties},
      {label: 'Format & Plugin Compatibility...', action: props.onOpenCompatibility},
    ],
    help: [
      {label: 'Keyboard Shortcuts', shortcut: '?', action: props.onOpenShortcuts},
      {label: 'Native Desktop Build Guide...', action: props.onOpenDesktopHost},
      {label: 'Offline Mode & Format Guide', action: props.onOpenCompatibility},
    ],
  };

  return (
    <div ref={barRef} className="shrink-0 bg-[#191b1f] border-b border-[#2b2f36] select-none">
      {/* Classic Desktop Menu Row */}
      <div className="flex items-center justify-between h-8 px-2.5 border-b border-[#25282e]">
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <img src="/icon.svg" alt="VegaCut" className="w-4 h-4 rounded-[3px]" />
            <span className="text-[12px] font-semibold tracking-tight text-[#eaecef] whitespace-nowrap">
              VegaCut
            </span>
          </div>

          <nav className="flex items-center gap-0.5 text-[12px]">
            {(['file', 'edit', 'view', 'insert', 'tools', 'help'] as Array<Exclude<MenuId, null>>).map((id) => (
              <div key={id} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(openMenu === id ? null : id)}
                  onMouseEnter={() => openMenu && setOpenMenu(id)}
                  className={`px-2 py-0.5 rounded-[3px] capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    openMenu === id
                      ? 'bg-[#2b82d9] text-white'
                      : 'text-[#b5bcc7] hover:bg-[#272b32] hover:text-white'
                  }`}
                >
                  {id}
                </button>
                {openMenu === id && (
                  <div className="absolute left-0 top-full mt-0.5 z-50 min-w-[230px] rounded bg-[#1f2228] border border-[#363b45] shadow-2xl py-1">
                    {menus[id].map((item, idx) => (
                      <React.Fragment key={idx}>
                        <button
                          type="button"
                          disabled={item.disabled}
                          onClick={() => act(item.action)}
                          className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[12px] text-[#dce2ec] hover:bg-[#2b82d9] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#dce2ec] cursor-pointer"
                        >
                          <span className="whitespace-nowrap">{item.label}</span>
                          {item.shortcut && (
                            <span className="text-[10px] font-mono text-[#868e9c] ml-5 whitespace-nowrap">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                        {item.divider && <div className="my-1 border-t border-[#2f343d]" />}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <span className="text-[11px] text-[#858d9b] truncate max-w-[240px]">
            {props.projectName}
            {props.isOffline ? ' · Offline Ready' : ''}
          </span>
          <PWAInstallButton />
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex items-center justify-between h-9 px-2.5 gap-2 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <ToolbarBtn icon={FilePlus2} title="New Project (Ctrl+N)" onClick={props.onNewProject} />
          <ToolbarBtn icon={FolderOpen} title="Open Project .ovp (Ctrl+O)" onClick={props.onOpenProject} />
          <ToolbarBtn icon={Save} title="Save Project .ovp (Ctrl+S)" onClick={props.onSaveProject} />
          <Divider />
          <ToolbarBtn
            icon={Upload}
            label="Import Media"
            title="Import local video, audio, or image files (Ctrl+I)"
            onClick={props.onImportMedia}
          />
          <Divider />
          <ToolbarBtn icon={Undo2} title="Undo (Ctrl+Z)" onClick={props.onUndo} disabled={!props.canUndo} />
          <ToolbarBtn icon={Redo2} title="Redo (Ctrl+Y)" onClick={props.onRedo} disabled={!props.canRedo} />
          <Divider />
          <ToolbarBtn
            icon={MousePointer2}
            title="Normal Edit Tool"
            active={props.toolMode === 'select'}
            onClick={() => props.onSetToolMode('select')}
          />
          <ToolbarBtn
            icon={Scissors}
            label="Split"
            title="Split clip at playhead (S)"
            onClick={props.onSplit}
          />
          <ToolbarBtn
            icon={Trash2}
            title="Delete selected clip (Del)"
            onClick={props.onDelete}
            disabled={!props.hasSelection}
          />
          <Divider />
          <ToolbarBtn
            icon={Magnet}
            label="Snap"
            title="Toggle timeline snapping (F8)"
            active={props.snapping}
            onClick={props.onToggleSnapping}
          />
          <button
            type="button"
            onClick={props.onToggleAutoRipple}
            title="Toggle Auto Ripple editing"
            className={`px-2 py-1 rounded-[3px] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              props.autoRipple
                ? 'bg-[#2b82d9]/25 text-[#7cc0ff] border border-[#2b82d9]/60'
                : 'text-[#a0a6b0] hover:bg-[#272b32] hover:text-white border border-transparent'
            }`}
          >
            Auto Ripple
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ToolbarBtn icon={Camera} title="Save current frame as PNG" onClick={props.onSnapshot} />
          <button
            type="button"
            onClick={props.onRenderAs}
            className="flex items-center gap-1.5 px-3 py-1 rounded-[3px] bg-[#2b82d9] hover:bg-[#3b93ea] text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Render As...
          </button>
        </div>
      </div>
    </div>
  );
};

function snappingLabel(on: boolean) {
  return on ? 'Disable Snapping' : 'Enable Snapping';
}

const Divider: React.FC = () => <div className="w-px h-4 bg-[#2f343d] mx-1 shrink-0" />;

interface ToolbarBtnProps {
  icon: React.ComponentType<{className?: string}>;
  label?: string;
  title: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}

const ToolbarBtn: React.FC<ToolbarBtnProps> = ({icon: Icon, label, title, onClick, disabled, active}) => (
  <button
    type="button"
    title={title}
    disabled={disabled}
    onClick={onClick}
    className={`flex items-center gap-1.5 px-2 py-1 rounded-[3px] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
      active
        ? 'bg-[#2b82d9]/25 text-[#7cc0ff] border border-[#2b82d9]/60'
        : 'text-[#c2c8d2] hover:bg-[#2a2e36] hover:text-white border border-transparent'
    }`}
  >
    <Icon className="w-3.5 h-3.5 shrink-0" />
    {label && <span>{label}</span>}
  </button>
);

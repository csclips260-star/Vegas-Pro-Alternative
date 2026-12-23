import React, {useRef, useState} from 'react';
import {
  Activity,
  AudioWaveform,
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Palette,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
  Scissors,
  FolderPlus,
  Crosshair,
  Link2,
} from 'lucide-react';
import {
  AudioFxInstance,
  ColorGrade,
  CustomPluginManifest,
  DockTab,
  EditorProject,
  FadeCurve,
  GeneratedConfig,
  MediaAsset,
  TimelineClip,
  VideoFxInstance,
} from '../types/editor';
import {
  AUDIO_FX_CATALOG,
  createAudioFx,
  createVideoFx,
  TRANSITION_CATALOG,
  VIDEO_FX_CATALOG,
} from '../utils/fxPresets';
import {formatDb, formatFileSize, formatShortTime, uid} from '../utils/timecode';
import {createDefaultMask} from '../utils/colorTools';
import {ColorGradingPanel} from './ColorGradingPanel';
import {SurroundPanner} from './SurroundPanner';
import {VideoScopesPanel} from './VideoScopesPanel';

interface DockPanelProps {
  activeTab: DockTab;
  onSelectTab: (tab: DockTab) => void;
  project: EditorProject;
  selectedClip: TimelineClip | null;
  trimmerAsset: MediaAsset | null;
  previewCanvas: HTMLCanvasElement | null;
  currentTime: number;
  isPlaying: boolean;
  onImportMedia: () => void;
  onAddAssetToTimeline: (asset: MediaAsset, sourceStart?: number, duration?: number) => void;
  onDeleteAsset: (assetId: string) => void;
  onSelectTrimmerAsset: (asset: MediaAsset) => void;
  onCreateGenerated: (name: string, config: GeneratedConfig) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, commit?: boolean) => void;
  onUpdateColorGrade: (clipId: string, grade: ColorGrade) => void;
  onAddCustomPlugin: (manifest: CustomPluginManifest) => void;
  onOpenCompatibility: () => void;
  onOpenDesktopHost: () => void;
  onTrackClipMotion?: (clipId: string) => void;
  onNotify?: (msg: string) => void;
}

const TABS: Array<{id: DockTab; label: string; icon: React.ComponentType<{className?: string}>}> = [
  {id: 'media', label: 'Project Media', icon: Film},
  {id: 'transitions', label: 'Transitions', icon: Layers},
  {id: 'videofx', label: 'Video FX', icon: Sparkles},
  {id: 'audiofx', label: 'Audio FX', icon: AudioWaveform},
  {id: 'generators', label: 'Generators', icon: Type},
  {id: 'color', label: 'Color', icon: Palette},
  {id: 'scopes', label: 'Scopes', icon: Activity},
  {id: 'inspector', label: 'Inspector', icon: SlidersHorizontal},
  {id: 'trimmer', label: 'Trimmer', icon: Scissors},
];

export const DockPanel: React.FC<DockPanelProps> = (props) => {
  const {activeTab, onSelectTab, project, selectedClip} = props;
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'audio' | 'image' | 'generated'>('all');
  const [mediaSearch, setMediaSearch] = useState('');
  const [trimIn, setTrimIn] = useState(0);
  const [trimOut, setTrimOut] = useState(5);
  const pluginFileRef = useRef<HTMLInputElement>(null);
  const trimmerVideoRef = useRef<HTMLVideoElement>(null);

  const filteredAssets = project.assets.filter((a) => {
    if (mediaFilter !== 'all' && a.type !== mediaFilter) return false;
    if (mediaSearch && !a.name.toLowerCase().includes(mediaSearch.toLowerCase())) return false;
    return true;
  });

  const handleImportPluginJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<CustomPluginManifest>;
      if (!parsed.name || !parsed.baseFxType || !parsed.category) {
        throw new Error('Invalid plugin preset manifest JSON.');
      }
      props.onAddCustomPlugin({
        id: uid('plg'),
        name: parsed.name,
        format: parsed.format || (parsed.category === 'audio' ? 'VST-JSON' : 'OFX-JSON'),
        category: parsed.category,
        vendor: parsed.vendor || 'Community',
        version: parsed.version || '1.0',
        description: parsed.description || 'Imported custom plugin preset.',
        baseFxType: parsed.baseFxType,
        defaultParams: parsed.defaultParams || {},
      });
    } catch {
      // ignore invalid file silently or keep clean UI
    }
    e.target.value = '';
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#181a1e] min-h-0 min-w-0">
      {/* Tab Strip */}
      <div className="flex items-center gap-0.5 px-1.5 h-8 bg-[#1e2025] border-b border-[#2b2f36] overflow-x-auto shrink-0">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTab(t.id)}
              className={`flex items-center gap-1 px-2 py-1 rounded-[3px] text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#2b82d9] text-white'
                  : 'text-[#9aa1ad] hover:bg-[#2a2e36] hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-hidden">
        {/* PROJECT MEDIA */}
        {activeTab === 'media' && (
          <div className="flex flex-col h-full p-2.5 gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={props.onImportMedia}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[#2b82d9] hover:bg-[#3b93ea] text-white text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0"
              >
                <Upload className="w-3 h-3" />
                Import Media
              </button>
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-[#6e7685]" />
                <input
                  type="text"
                  placeholder="Search bin..."
                  value={mediaSearch}
                  onChange={(e) => setMediaSearch(e.target.value)}
                  className="w-full bg-[#121417] border border-[#2f343d] rounded-[3px] pl-6 pr-2 py-1 text-[11px] text-[#dce2eb] placeholder-[#68707d] outline-none focus:border-[#2b82d9]"
                />
              </div>
            </div>

            <div className="flex items-center gap-1 text-[10px]">
              {(['all', 'video', 'audio', 'image', 'generated'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setMediaFilter(f)}
                  className={`px-2 py-0.5 rounded-[2px] capitalize cursor-pointer ${
                    mediaFilter === f
                      ? 'bg-[#2e343e] text-white font-medium'
                      : 'text-[#87909f] hover:text-white'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto studio-scroll space-y-1 pr-0.5">
              {filteredAssets.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center px-4 text-[#7c8492]">
                  <Upload className="w-7 h-7 mb-2 opacity-40" />
                  <p className="text-xs font-medium text-[#b5bcc7]">No media in this bin</p>
                  <p className="text-[11px] mt-1">
                    Import local MP4, WebM, MOV, WAV, MP3, PNG, or JPEG files. Everything stays offline on your computer.
                  </p>
                </div>
              ) : (
                filteredAssets.map((asset) => (
                  <div
                    key={asset.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-vegacut-asset', asset.id);
                    }}
                    onDoubleClick={() => {
                      props.onSelectTrimmerAsset(asset);
                      setTrimIn(0);
                      setTrimOut(asset.duration);
                      onSelectTab('trimmer');
                    }}
                    className="flex items-center gap-2.5 p-1.5 rounded-[3px] bg-[#1e2127] hover:bg-[#262a32] border border-[#2a2e36] group cursor-grab"
                  >
                    <div className="w-12 h-7 rounded-[2px] bg-[#111316] overflow-hidden shrink-0 flex items-center justify-center border border-[#2e333c]">
                      {asset.thumbnailUrl ? (
                        <img src={asset.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                      ) : asset.type === 'audio' ? (
                        <Music className="w-3.5 h-3.5 text-[#4db8a8]" />
                      ) : asset.type === 'image' ? (
                        <ImageIcon className="w-3.5 h-3.5 text-[#8792a3]" />
                      ) : asset.type === 'generated' ? (
                        <Wand2 className="w-3.5 h-3.5 text-[#e6a13c]" />
                      ) : (
                        <Film className="w-3.5 h-3.5 text-[#4d9be6]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-medium text-[#e4e9f2] truncate">{asset.name}</div>
                      <div className="text-[10px] text-[#7c8492] font-mono tabular-nums truncate">
                        {formatShortTime(asset.duration)}
                        {asset.width ? ` · ${asset.width}×${asset.height}` : ''}
                        {asset.size > 0 ? ` · ${formatFileSize(asset.size)}` : ' · Generated'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        title="Add to Timeline at Playhead"
                        onClick={() => props.onAddAssetToTimeline(asset)}
                        className="p-1 rounded bg-[#2b82d9] text-white hover:bg-[#3b93ea] cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Remove from Project Media"
                        onClick={() => props.onDeleteAsset(asset.id)}
                        className="p-1 rounded bg-[#2f343d] text-[#a0a6b0] hover:text-[#ff8585] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="text-[10px] text-[#6d7583] pt-1 border-t border-[#262a31]">
              Drag media onto any timeline track or double-click to open in Trimmer.
            </div>
          </div>
        )}

        {/* TRANSITIONS */}
        {activeTab === 'transitions' && (
          <div className="h-full overflow-y-auto studio-scroll p-2.5 space-y-2.5">
            {!selectedClip ? (
              <p className="text-xs text-[#7d8594] py-4 text-center">
                Select a video or generated event on the timeline to apply transitions.
              </p>
            ) : (
              <div className="p-2 rounded bg-[#14161a] border border-[#2a2e35] space-y-2">
                <div className="text-[11px] font-semibold text-[#eaecef] truncate">{selectedClip.name}</div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div>
                    <span className="text-[#87909f]">In Duration</span>
                    <input
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      value={selectedClip.transitionInDuration}
                      onChange={(e) =>
                        props.onUpdateClip(selectedClip.id, {
                          transitionInDuration: Math.max(0.1, parseFloat(e.target.value) || 0.5),
                        })
                      }
                      className="mt-0.5 w-full bg-[#22262c] border border-[#343942] rounded px-1.5 py-0.5 font-mono text-white"
                    />
                  </div>
                  <div>
                    <span className="text-[#87909f]">Out Duration</span>
                    <input
                      type="number"
                      min={0.1}
                      max={5}
                      step={0.1}
                      value={selectedClip.transitionOutDuration}
                      onChange={(e) =>
                        props.onUpdateClip(selectedClip.id, {
                          transitionOutDuration: Math.max(0.1, parseFloat(e.target.value) || 0.5),
                        })
                      }
                      className="mt-0.5 w-full bg-[#22262c] border border-[#343942] rounded px-1.5 py-0.5 font-mono text-white"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1">
              {TRANSITION_CATALOG.map((tr) => (
                <div
                  key={tr.type}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#1e2127] border border-[#2a2e36]"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#e2e7f0] truncate">{tr.name}</div>
                    <div className="text-[10px] text-[#7c8492] truncate">{tr.description}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={!selectedClip || selectedClip.type === 'audio'}
                      onClick={() =>
                        selectedClip && props.onUpdateClip(selectedClip.id, {transitionIn: tr.type}, true)
                      }
                      className={`px-2 py-0.5 rounded-[2px] text-[10px] cursor-pointer disabled:opacity-30 ${
                        selectedClip?.transitionIn === tr.type
                          ? 'bg-[#2b82d9] text-white'
                          : 'bg-[#2a2f38] text-[#c5cbd6] hover:bg-[#383f4b]'
                      }`}
                    >
                      In
                    </button>
                    <button
                      type="button"
                      disabled={!selectedClip || selectedClip.type === 'audio'}
                      onClick={() =>
                        selectedClip && props.onUpdateClip(selectedClip.id, {transitionOut: tr.type}, true)
                      }
                      className={`px-2 py-0.5 rounded-[2px] text-[10px] cursor-pointer disabled:opacity-30 ${
                        selectedClip?.transitionOut === tr.type
                          ? 'bg-[#2b82d9] text-white'
                          : 'bg-[#2a2f38] text-[#c5cbd6] hover:bg-[#383f4b]'
                      }`}
                    >
                      Out
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* VIDEO FX */}
        {activeTab === 'videofx' && (
          <div className="h-full overflow-y-auto studio-scroll p-2.5 space-y-3">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#2a2e35]">
              <span className="text-[11px] font-semibold text-[#dce2eb]">
                {selectedClip ? `FX Chain: ${selectedClip.name}` : 'Video FX Library (OFX-Equivalent)'}
              </span>
              <div className="flex items-center gap-1">
                <input
                  ref={pluginFileRef}
                  type="file"
                  accept=".json,.ofxjson"
                  className="hidden"
                  onChange={handleImportPluginJson}
                />
                <button
                  type="button"
                  onClick={() => pluginFileRef.current?.click()}
                  title="Import custom OFX-JSON / VST-JSON plugin preset"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#252931] border border-[#343a44] text-[10px] text-[#c5cbd6] hover:text-white cursor-pointer"
                >
                  <FolderPlus className="w-3 h-3" />
                  Load Preset
                </button>
              </div>
            </div>

            {/* Active FX Stack on Selected Clip */}
            {selectedClip && selectedClip.videoFx.length > 0 && (
              <div className="space-y-2">
                {selectedClip.videoFx.map((fx) => {
                  const def = VIDEO_FX_CATALOG.find((c) => c.type === fx.type);
                  if (!def) return null;
                  return (
                    <div key={fx.id} className="p-2 rounded bg-[#14171c] border border-[#313844] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#e4e9f2] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fx.enabled}
                            onChange={(e) => {
                              const next: VideoFxInstance[] = selectedClip.videoFx.map((item) =>
                                item.id === fx.id ? {...item, enabled: e.target.checked} : item
                              );
                              props.onUpdateClip(selectedClip.id, {videoFx: next}, true);
                            }}
                          />
                          {fx.name}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next = selectedClip.videoFx.filter((item) => item.id !== fx.id);
                            props.onUpdateClip(selectedClip.id, {videoFx: next}, true);
                          }}
                          className="text-[#78808f] hover:text-[#ff7878] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      {def.controls.map((ctrl) => (
                        <div key={ctrl.key} className="flex items-center gap-2 text-[10px]">
                          <span className="w-20 text-[#9aa1ad] shrink-0 truncate">{ctrl.label}</span>
                          {ctrl.kind === 'range' && (
                            <>
                              <input
                                type="range"
                                min={ctrl.min}
                                max={ctrl.max}
                                step={ctrl.step}
                                value={Number(fx.params[ctrl.key] ?? 0)}
                                onChange={(e) => {
                                  const next = selectedClip.videoFx.map((item) =>
                                    item.id === fx.id
                                      ? {...item, params: {...item.params, [ctrl.key]: parseFloat(e.target.value)}}
                                      : item
                                  );
                                  props.onUpdateClip(selectedClip.id, {videoFx: next}, false);
                                }}
                                className="studio-slider flex-1 min-w-0"
                              />
                              <span className="w-10 text-right font-mono tabular-nums text-[#8d96a5]">
                                {Number(fx.params[ctrl.key] ?? 0).toFixed(ctrl.step && ctrl.step < 1 ? 2 : 0)}
                                {ctrl.unit || ''}
                              </span>
                            </>
                          )}
                          {ctrl.kind === 'color' && (
                            <input
                              type="color"
                              value={String(fx.params[ctrl.key] || '#00b140')}
                              onChange={(e) => {
                                const next = selectedClip.videoFx.map((item) =>
                                  item.id === fx.id
                                    ? {...item, params: {...item.params, [ctrl.key]: e.target.value}}
                                    : item
                                );
                                props.onUpdateClip(selectedClip.id, {videoFx: next}, false);
                              }}
                              className="h-5 w-10 rounded border border-[#343942] bg-transparent cursor-pointer"
                            />
                          )}
                          {ctrl.kind === 'boolean' && (
                            <input
                              type="checkbox"
                              checked={Boolean(fx.params[ctrl.key])}
                              onChange={(e) => {
                                const next = selectedClip.videoFx.map((item) =>
                                  item.id === fx.id
                                    ? {...item, params: {...item.params, [ctrl.key]: e.target.checked}}
                                    : item
                                );
                                props.onUpdateClip(selectedClip.id, {videoFx: next}, true);
                              }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add Effect Catalog */}
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-[#8d96a5] pt-1">Add Effect to Selected Event</div>
              {VIDEO_FX_CATALOG.map((fx) => (
                <div
                  key={fx.type}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#1e2127] border border-[#2a2e36]"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#e2e7f0] truncate">{fx.name}</div>
                    <div className="text-[10px] text-[#7c8492] truncate">{fx.description}</div>
                  </div>
                  <button
                    type="button"
                    disabled={!selectedClip || selectedClip.type === 'audio'}
                    onClick={() => {
                      if (!selectedClip) return;
                      const inst = createVideoFx(fx.type);
                      props.onUpdateClip(selectedClip.id, {videoFx: [...selectedClip.videoFx, inst]}, true);
                    }}
                    className="px-2 py-0.5 rounded-[2px] bg-[#2a313c] hover:bg-[#2b82d9] text-[#dce2eb] hover:text-white text-[10px] font-medium cursor-pointer disabled:opacity-30 shrink-0"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AUDIO FX & PLUGIN RACK */}
        {activeTab === 'audiofx' && (
          <div className="h-full overflow-y-auto studio-scroll p-2.5 space-y-3">
            <div className="p-2 rounded bg-[#14171c] border border-[#2d333d] text-[10px] text-[#9aa3b2] leading-relaxed">
              Built-in Web Audio DSP chain runs 100% offline. Load real Windows{' '}
              <span className="font-mono text-[#dce2eb]">.vst3</span> /{' '}
              <span className="font-mono text-[#dce2eb]">.ofx</span> /{' '}
              <span className="font-mono text-[#dce2eb]">.dll</span> plugins via the Electron desktop host:{' '}
              <button
                type="button"
                onClick={props.onOpenDesktopHost}
                className="text-[#59a6f2] hover:underline cursor-pointer"
              >
                Open Native Host
              </button>
              {' · '}
              <button
                type="button"
                onClick={props.onOpenCompatibility}
                className="text-[#59a6f2] hover:underline cursor-pointer"
              >
                Compatibility
              </button>
            </div>

            {selectedClip && selectedClip.audioFx.length > 0 && (
              <div className="space-y-2">
                {selectedClip.audioFx.map((fx) => {
                  const def = AUDIO_FX_CATALOG.find((c) => c.type === fx.type);
                  if (!def) return null;
                  return (
                    <div key={fx.id} className="p-2 rounded bg-[#14171c] border border-[#313844] space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#e4e9f2] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fx.enabled}
                            onChange={(e) => {
                              const next: AudioFxInstance[] = selectedClip.audioFx.map((i) =>
                                i.id === fx.id ? {...i, enabled: e.target.checked} : i
                              );
                              props.onUpdateClip(selectedClip.id, {audioFx: next}, true);
                            }}
                          />
                          {fx.name}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateClip(
                              selectedClip.id,
                              {audioFx: selectedClip.audioFx.filter((i) => i.id !== fx.id)},
                              true
                            )
                          }
                          className="text-[#78808f] hover:text-[#ff7878] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      {def.controls.map((c) => (
                        <div key={c.key} className="flex items-center gap-2 text-[10px]">
                          <span className="w-20 text-[#9aa1ad] shrink-0">{c.label}</span>
                          <input
                            type="range"
                            min={c.min}
                            max={c.max}
                            step={c.step}
                            value={Number(fx.params[c.key] ?? 0)}
                            onChange={(e) => {
                              const next = selectedClip.audioFx.map((i) =>
                                i.id === fx.id
                                  ? {...i, params: {...i.params, [c.key]: parseFloat(e.target.value)}}
                                  : i
                              );
                              props.onUpdateClip(selectedClip.id, {audioFx: next}, false);
                            }}
                            className="studio-slider flex-1 min-w-0"
                          />
                          <span className="w-14 text-right font-mono tabular-nums text-[#8d96a5]">
                            {Number(fx.params[c.key] ?? 0).toFixed(c.step < 1 ? 2 : 0)} {c.unit}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1">
              <div className="text-[10px] font-medium text-[#8d96a5]">Add Audio DSP Effect</div>
              {AUDIO_FX_CATALOG.map((fx) => (
                <div
                  key={fx.type}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-[#1e2127] border border-[#2a2e36]"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#e2e7f0] truncate">{fx.name}</div>
                    <div className="text-[10px] text-[#7c8492] truncate">{fx.description}</div>
                  </div>
                  <button
                    type="button"
                    disabled={!selectedClip}
                    onClick={() => {
                      if (!selectedClip) return;
                      props.onUpdateClip(selectedClip.id, {audioFx: [...selectedClip.audioFx, createAudioFx(fx.type)]}, true);
                    }}
                    className="px-2 py-0.5 rounded-[2px] bg-[#2a313c] hover:bg-[#2b82d9] text-[#dce2eb] hover:text-white text-[10px] font-medium cursor-pointer disabled:opacity-30 shrink-0"
                  >
                    + Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MEDIA GENERATORS */}
        {activeTab === 'generators' && (
          <div className="h-full overflow-y-auto studio-scroll p-2.5 grid grid-cols-2 gap-2 content-start">
            {[
              {
                name: 'Title / Text Card',
                desc: 'Crisp editable headline overlay',
                swatch: 'linear-gradient(135deg, #1b2430, #2b82d9)',
                config: {
                  kind: 'text',
                  primaryColor: 'transparent',
                  secondaryColor: '#2b82d9',
                  angle: 0,
                  textConfig: {
                    text: 'Your Title Here',
                    subText: 'Edit text in Event Inspector',
                    fontFamily: 'Plus Jakarta Sans',
                    fontSize: 64,
                    fontWeight: '700',
                    color: '#ffffff',
                    accentColor: '#2b82d9',
                    backgroundColor: '#000000',
                    backgroundOpacity: 0,
                    align: 'center',
                    positionY: 0.5,
                    shadow: true,
                    letterSpacing: 1,
                  },
                } as GeneratedConfig,
              },
              {
                name: 'Lower Third',
                desc: 'Broadcast speaker chyron bar',
                swatch: 'linear-gradient(135deg, #141921, #364559)',
                config: {
                  kind: 'lower-third',
                  primaryColor: 'transparent',
                  secondaryColor: '#2b82d9',
                  angle: 0,
                  textConfig: {
                    text: 'Speaker Name',
                    subText: 'Role or Location',
                    fontFamily: 'Plus Jakarta Sans',
                    fontSize: 42,
                    fontWeight: '600',
                    color: '#ffffff',
                    accentColor: '#2b82d9',
                    backgroundColor: '#101318',
                    backgroundOpacity: 0.85,
                    align: 'left',
                    positionY: 0.82,
                    shadow: true,
                    letterSpacing: 0,
                  },
                } as GeneratedConfig,
              },
              {
                name: 'Solid Color',
                desc: 'Matte background plate',
                swatch: '#1c2a3a',
                config: {kind: 'solid', primaryColor: '#1c2a3a', secondaryColor: '#1c2a3a', angle: 0} as GeneratedConfig,
              },
              {
                name: 'Cinema Gradient',
                desc: 'Animated atmospheric backdrop',
                swatch: 'linear-gradient(135deg, #0f2035, #1f4e5f)',
                config: {kind: 'gradient', primaryColor: '#0f2035', secondaryColor: '#1f4e5f', angle: 135} as GeneratedConfig,
              },
              {
                name: 'SMPTE Color Bars',
                desc: 'Broadcast 75% calibration bars',
                swatch: 'linear-gradient(90deg, #c0c0c0 14%, #c0c000 28%, #00c0c0 42%, #00c000 57%, #c000c0 71%, #c00000 85%, #0000c0 100%)',
                config: {kind: 'color-bars', primaryColor: '#141517', secondaryColor: '#2b82d9', angle: 0} as GeneratedConfig,
              },
              {
                name: 'Timecode Slate',
                desc: 'Live SMPTE leader slate',
                swatch: 'linear-gradient(135deg, #16191f, #223044)',
                config: {
                  kind: 'timecode-slate',
                  primaryColor: '#1a2029',
                  secondaryColor: '#2b82d9',
                  angle: 135,
                  textConfig: {
                    text: 'PRODUCTION SLATE',
                    subText: 'TAKE 01 · SYNC REFERENCE',
                    fontFamily: 'Plus Jakarta Sans',
                    fontSize: 64,
                    fontWeight: '700',
                    color: '#eaecef',
                    accentColor: '#2b82d9',
                    backgroundColor: '#14171d',
                    backgroundOpacity: 0.72,
                    align: 'center',
                    positionY: 0.5,
                    shadow: true,
                    letterSpacing: 3,
                  },
                } as GeneratedConfig,
              },
            ].map((g) => (
              <button
                key={g.name}
                type="button"
                onClick={() => props.onCreateGenerated(g.name, g.config)}
                className="flex flex-col text-left rounded bg-[#1e2127] hover:bg-[#262b33] border border-[#2c313a] overflow-hidden cursor-pointer transition-colors"
              >
                <div className="h-14 w-full" style={{background: g.swatch}} />
                <div className="p-2">
                  <div className="text-[11px] font-semibold text-[#e6ecf5]">{g.name}</div>
                  <div className="text-[10px] text-[#7c8492]">{g.desc}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* COLOR GRADING */}
        {activeTab === 'color' && (
          <ColorGradingPanel
            clip={selectedClip}
            onChangeGrade={(grade) => selectedClip && props.onUpdateColorGrade(selectedClip.id, grade)}
            onNotify={props.onNotify}
          />
        )}

        {/* VIDEO SCOPES */}
        {activeTab === 'scopes' && (
          <VideoScopesPanel
            previewCanvas={props.previewCanvas}
            currentTime={props.currentTime}
            isPlaying={props.isPlaying}
          />
        )}

        {/* EVENT INSPECTOR (Pan/Crop, Speed, Fades, Text Editor) */}
        {activeTab === 'inspector' && (
          <div className="h-full overflow-y-auto studio-scroll p-3 space-y-3 text-xs">
            {!selectedClip ? (
              <div className="flex items-center justify-center h-full text-[#7d8594] text-center px-4">
                Select any clip on the timeline to edit Pan/Crop, keyframes, speed, fades, audio gain, or titles.
              </div>
            ) : (
              <>
                <div className="pb-2 border-b border-[#2a2e35]">
                  <input
                    type="text"
                    value={selectedClip.name}
                    onChange={(e) => props.onUpdateClip(selectedClip.id, {name: e.target.value}, false)}
                    className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 text-[12px] font-semibold text-white outline-none focus:border-[#2b82d9]"
                  />
                  <div className="mt-1 flex items-center gap-2 text-[10px] font-mono tabular-nums text-[#7c8492]">
                    <span>Start {formatShortTime(selectedClip.start)}</span>
                    <span>·</span>
                    <span>Dur {formatShortTime(selectedClip.duration)}</span>
                    <span>·</span>
                    <span className="capitalize">{selectedClip.type}</span>
                    {selectedClip.groupId && (
                      <span className="ml-auto inline-flex items-center gap-0.5 px-1.5 py-0 rounded bg-[#2b82d9]/25 text-[#7cc0ff] font-sans">
                        <Link2 className="w-2.5 h-2.5" />
                        Grouped
                      </span>
                    )}
                  </div>
                </div>

                {/* Pan / Crop & Transform (Video/Image/Generated) */}
                {selectedClip.type !== 'audio' && (
                  <div className="space-y-2 pb-2 border-b border-[#262a31]">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#dce2eb]">Pan / Crop &amp; Motion</span>
                      <button
                        type="button"
                        onClick={() =>
                          props.onUpdateClip(
                            selectedClip.id,
                            {
                              transform: {
                                ...selectedClip.transform,
                                x: 0,
                                y: 0,
                                scale: 1,
                                rotation: 0,
                                flipH: false,
                                flipV: false,
                              },
                            },
                            true
                          )
                        }
                        className="text-[10px] text-[#59a6f2] hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                    {[
                      {label: 'Opacity', val: selectedClip.opacity, min: 0, max: 1, step: 0.02, set: (v: number) => props.onUpdateClip(selectedClip.id, {opacity: v})},
                      {label: 'Scale', val: selectedClip.transform.scale, min: 0.1, max: 3, step: 0.02, set: (v: number) => props.onUpdateClip(selectedClip.id, {transform: {...selectedClip.transform, scale: v}})},
                      {label: 'Position X', val: selectedClip.transform.x, min: -1, max: 1, step: 0.01, set: (v: number) => props.onUpdateClip(selectedClip.id, {transform: {...selectedClip.transform, x: v}})},
                      {label: 'Position Y', val: selectedClip.transform.y, min: -1, max: 1, step: 0.01, set: (v: number) => props.onUpdateClip(selectedClip.id, {transform: {...selectedClip.transform, y: v}})},
                      {label: 'Rotation°', val: selectedClip.transform.rotation, min: -180, max: 180, step: 1, set: (v: number) => props.onUpdateClip(selectedClip.id, {transform: {...selectedClip.transform, rotation: v}})},
                    ].map((s) => (
                      <div key={s.label} className="flex items-center gap-2 text-[10px]">
                        <span className="w-16 text-[#9aa1ad] shrink-0">{s.label}</span>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={s.val}
                          onChange={(e) => s.set(parseFloat(e.target.value))}
                          className="studio-slider flex-1 min-w-0"
                        />
                        <span className="w-10 text-right font-mono tabular-nums text-[#8d96a5]">
                          {s.val.toFixed(s.step < 1 ? 2 : 0)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center gap-3 pt-1 text-[10px]">
                      <label className="flex items-center gap-1 text-[#c2c8d2] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedClip.transform.flipH}
                          onChange={(e) =>
                            props.onUpdateClip(selectedClip.id, {
                              transform: {...selectedClip.transform, flipH: e.target.checked},
                            }, true)
                          }
                        />
                        Flip H
                      </label>
                      <label className="flex items-center gap-1 text-[#c2c8d2] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedClip.transform.flipV}
                          onChange={(e) =>
                            props.onUpdateClip(selectedClip.id, {
                              transform: {...selectedClip.transform, flipV: e.target.checked},
                            }, true)
                          }
                        />
                        Flip V
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const offset = Math.max(0, Math.min(selectedClip.duration, props.currentTime - selectedClip.start));
                          const kf = {
                            id: uid('kf'),
                            timeOffset: offset,
                            x: selectedClip.transform.x,
                            y: selectedClip.transform.y,
                            scale: selectedClip.transform.scale,
                            rotation: selectedClip.transform.rotation,
                            opacity: selectedClip.opacity,
                          };
                          props.onUpdateClip(
                            selectedClip.id,
                            {
                              transform: {
                                ...selectedClip.transform,
                                keyframes: [...selectedClip.transform.keyframes, kf],
                              },
                            },
                            true
                          );
                        }}
                        className="ml-auto px-2 py-0.5 rounded bg-[#273140] border border-[#3a4a63] text-[#7cc0ff] hover:bg-[#314056] cursor-pointer"
                      >
                        + Keyframe ({selectedClip.transform.keyframes.length})
                      </button>
                    </div>

                    {/* Bezier/Polygon Mask & Offline Motion Tracking */}
                    <div className="pt-2 mt-1 border-t border-[#262a31] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#dce2eb] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedClip.mask?.enabled)}
                            onChange={(e) => {
                              const next = selectedClip.mask
                                ? {...selectedClip.mask, enabled: e.target.checked}
                                : createDefaultMask('rect');
                              next.enabled = e.target.checked;
                              props.onUpdateClip(selectedClip.id, {mask: next}, true);
                            }}
                          />
                          Event Mask
                        </label>
                        {props.onTrackClipMotion && (
                          <button
                            type="button"
                            onClick={() => props.onTrackClipMotion?.(selectedClip.id)}
                            title="Run offline block-matching motion tracker across this event"
                            className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#242c38] hover:bg-[#2b82d9] border border-[#364050] text-[10px] text-[#cfe1f5] hover:text-white cursor-pointer"
                          >
                            <Crosshair className="w-3 h-3" />
                            Track Motion
                          </button>
                        )}
                      </div>
                      {selectedClip.mask?.enabled && (
                        <div className="space-y-1.5 pl-1">
                          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                            <select
                              aria-label="Mask shape"
                              value={selectedClip.mask.shape}
                              onChange={(e) => {
                                const shape = e.target.value as 'rect' | 'ellipse' | 'polygon';
                                props.onUpdateClip(selectedClip.id, {mask: createDefaultMask(shape)}, true);
                              }}
                              className="bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 text-[#dce2eb]"
                            >
                              <option value="rect">Rectangle</option>
                              <option value="ellipse">Ellipse</option>
                              <option value="polygon">Polygon</option>
                            </select>
                            <select
                              aria-label="Mask mode"
                              value={selectedClip.mask.mode}
                              onChange={(e) =>
                                props.onUpdateClip(
                                  selectedClip.id,
                                  {mask: {...selectedClip.mask!, mode: e.target.value as 'positive' | 'negative'}},
                                  true
                                )
                              }
                              className="bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 text-[#dce2eb]"
                            >
                              <option value="positive">Positive</option>
                              <option value="negative">Negative</option>
                            </select>
                          </div>
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="w-12 text-[#9aa1ad] shrink-0">Feather</span>
                            <input
                              type="range"
                              min={0}
                              max={40}
                              step={1}
                              value={selectedClip.mask.feather}
                              onChange={(e) =>
                                props.onUpdateClip(
                                  selectedClip.id,
                                  {mask: {...selectedClip.mask!, feather: parseFloat(e.target.value)}},
                                  false
                                )
                              }
                              className="studio-slider flex-1 min-w-0"
                            />
                            <span className="w-8 text-right font-mono tabular-nums text-[#8d96a5]">
                              {selectedClip.mask.feather}px
                            </span>
                            <label className="flex items-center gap-1 text-[#c2c8d2] cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedClip.mask.curved)}
                                onChange={(e) =>
                                  props.onUpdateClip(
                                    selectedClip.id,
                                    {mask: {...selectedClip.mask!, curved: e.target.checked}},
                                    true
                                  )
                                }
                              />
                              Bézier
                            </label>
                            <label className="flex items-center gap-1 text-[#c2c8d2] cursor-pointer shrink-0">
                              <input
                                type="checkbox"
                                checked={selectedClip.mask.inverted}
                                onChange={(e) =>
                                  props.onUpdateClip(
                                    selectedClip.id,
                                    {mask: {...selectedClip.mask!, inverted: e.target.checked}},
                                    true
                                  )
                                }
                              />
                              Inv
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Timing & Fades */}
                <div className="space-y-2 pb-2 border-b border-[#262a31]">
                  <div className="text-[11px] font-semibold text-[#dce2eb]">Speed &amp; Fades</div>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="w-16 text-[#9aa1ad]">Speed</span>
                    <input
                      type="range"
                      min={0.25}
                      max={4}
                      step={0.05}
                      value={selectedClip.speed}
                      onChange={(e) => props.onUpdateClip(selectedClip.id, {speed: parseFloat(e.target.value)})}
                      className="studio-slider flex-1 min-w-0"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[#8d96a5]">
                      {selectedClip.speed.toFixed(2)}×
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[10px]">
                    <div>
                      <span className="text-[#87909f]">Fade In (s)</span>
                      <input
                        type="number"
                        min={0}
                        max={selectedClip.duration}
                        step={0.1}
                        value={Number(selectedClip.fadeIn.toFixed(2))}
                        onChange={(e) =>
                          props.onUpdateClip(selectedClip.id, {fadeIn: Math.max(0, parseFloat(e.target.value) || 0)})
                        }
                        className="mt-0.5 w-full bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 font-mono text-white"
                      />
                    </div>
                    <div>
                      <span className="text-[#87909f]">Fade Out (s)</span>
                      <input
                        type="number"
                        min={0}
                        max={selectedClip.duration}
                        step={0.1}
                        value={Number(selectedClip.fadeOut.toFixed(2))}
                        onChange={(e) =>
                          props.onUpdateClip(selectedClip.id, {fadeOut: Math.max(0, parseFloat(e.target.value) || 0)})
                        }
                        className="mt-0.5 w-full bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 font-mono text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[10px]">
                    <select
                      aria-label="Fade in curve"
                      value={selectedClip.fadeInCurve}
                      onChange={(e) => props.onUpdateClip(selectedClip.id, {fadeInCurve: e.target.value as FadeCurve})}
                      className="bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 text-[#dce2eb]"
                    >
                      <option value="linear">Linear</option>
                      <option value="smooth">Smooth</option>
                      <option value="fast">Fast</option>
                      <option value="slow">Slow</option>
                    </select>
                    <select
                      aria-label="Fade out curve"
                      value={selectedClip.fadeOutCurve}
                      onChange={(e) => props.onUpdateClip(selectedClip.id, {fadeOutCurve: e.target.value as FadeCurve})}
                      className="bg-[#121417] border border-[#30353e] rounded px-1.5 py-0.5 text-[#dce2eb]"
                    >
                      <option value="linear">Linear</option>
                      <option value="smooth">Smooth</option>
                      <option value="fast">Fast</option>
                      <option value="slow">Slow</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] text-[#c2c8d2] cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={selectedClip.reversed}
                      onChange={(e) => props.onUpdateClip(selectedClip.id, {reversed: e.target.checked}, true)}
                    />
                    Reverse playback (audio &amp; video)
                  </label>
                  {selectedClip.type === 'video' && (
                    <label
                      className="flex items-center gap-1.5 text-[10px] text-[#c2c8d2] cursor-pointer pt-0.5"
                      title="Applies FFmpeg minterpolate motion-compensated frame blending during desktop render when speed is below 100%."
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedClip.opticalFlow)}
                        onChange={(e) => props.onUpdateClip(selectedClip.id, {opticalFlow: e.target.checked}, true)}
                      />
                      Optical-flow slow motion (FFmpeg render)
                    </label>
                  )}
                </div>

                {/* Audio Gain / Pan */}
                {(selectedClip.type === 'audio' || selectedClip.type === 'video') && (
                  <div className="space-y-2 pb-2 border-b border-[#262a31]">
                    <div className="text-[11px] font-semibold text-[#dce2eb]">Audio Levels</div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-16 text-[#9aa1ad]">Gain</span>
                      <input
                        type="range"
                        min={-60}
                        max={12}
                        step={0.5}
                        value={selectedClip.volumeDb}
                        onChange={(e) => props.onUpdateClip(selectedClip.id, {volumeDb: parseFloat(e.target.value)})}
                        className="studio-slider flex-1"
                      />
                      <span className="w-14 text-right font-mono tabular-nums text-[#8d96a5]">
                        {formatDb(selectedClip.volumeDb)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="w-16 text-[#9aa1ad]">Pan</span>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={selectedClip.pan}
                        onChange={(e) => props.onUpdateClip(selectedClip.id, {pan: parseFloat(e.target.value)})}
                        className="studio-slider flex-1"
                      />
                      <span className="w-14 text-right font-mono tabular-nums text-[#8d96a5]">
                        {selectedClip.pan === 0 ? 'Center' : selectedClip.pan < 0 ? `L ${Math.round(-selectedClip.pan * 100)}` : `R ${Math.round(selectedClip.pan * 100)}`}
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-[#262a31]">
                      <SurroundPanner
                        value={selectedClip.surround || {x: selectedClip.pan, y: 0.6, center: 0.5, lfe: 0}}
                        onChange={(surround) =>
                          props.onUpdateClip(selectedClip.id, {surround, pan: surround.x}, false)
                        }
                      />
                    </div>
                  </div>
                )}

                {/* Generated Media / Text Editor */}
                {selectedClip.generatedOverride?.textConfig && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-[#dce2eb]">Title &amp; Text Editor</div>
                    <input
                      type="text"
                      value={selectedClip.generatedOverride.textConfig.text}
                      onChange={(e) =>
                        props.onUpdateClip(selectedClip.id, {
                          generatedOverride: {
                            ...selectedClip.generatedOverride!,
                            textConfig: {
                              ...selectedClip.generatedOverride!.textConfig!,
                              text: e.target.value,
                            },
                          },
                        })
                      }
                      className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 text-[11px] text-white"
                    />
                    <input
                      type="text"
                      placeholder="Subtitle..."
                      value={selectedClip.generatedOverride.textConfig.subText}
                      onChange={(e) =>
                        props.onUpdateClip(selectedClip.id, {
                          generatedOverride: {
                            ...selectedClip.generatedOverride!,
                            textConfig: {
                              ...selectedClip.generatedOverride!.textConfig!,
                              subText: e.target.value,
                            },
                          },
                        })
                      }
                      className="w-full bg-[#121417] border border-[#30353e] rounded px-2 py-1 text-[11px] text-white"
                    />
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="text-[#9aa1ad]">Size</span>
                      <input
                        type="range"
                        min={20}
                        max={140}
                        value={selectedClip.generatedOverride.textConfig.fontSize}
                        onChange={(e) =>
                          props.onUpdateClip(selectedClip.id, {
                            generatedOverride: {
                              ...selectedClip.generatedOverride!,
                              textConfig: {
                                ...selectedClip.generatedOverride!.textConfig!,
                                fontSize: parseInt(e.target.value, 10),
                              },
                            },
                          })
                        }
                        className="studio-slider flex-1"
                      />
                      <input
                        type="color"
                        value={selectedClip.generatedOverride.textConfig.color}
                        onChange={(e) =>
                          props.onUpdateClip(selectedClip.id, {
                            generatedOverride: {
                              ...selectedClip.generatedOverride!,
                              textConfig: {
                                ...selectedClip.generatedOverride!.textConfig!,
                                color: e.target.value,
                              },
                            },
                          })
                        }
                        className="w-6 h-5 rounded border border-[#343942] bg-transparent cursor-pointer"
                      />
                      <input
                        type="color"
                        title="Accent color"
                        value={selectedClip.generatedOverride.textConfig.accentColor}
                        onChange={(e) =>
                          props.onUpdateClip(selectedClip.id, {
                            generatedOverride: {
                              ...selectedClip.generatedOverride!,
                              textConfig: {
                                ...selectedClip.generatedOverride!.textConfig!,
                                accentColor: e.target.value,
                              },
                            },
                          })
                        }
                        className="w-6 h-5 rounded border border-[#343942] bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TRIMMER */}
        {activeTab === 'trimmer' && (
          <div className="flex flex-col h-full p-2.5 gap-2">
            {!props.trimmerAsset ? (
              <div className="flex items-center justify-center h-full text-xs text-[#7d8594] text-center px-4">
                Double-click any clip in Project Media to mark In/Out points and send a subclip to the timeline.
              </div>
            ) : (
              <>
                <div className="text-[11px] font-semibold text-[#eaecef] truncate">{props.trimmerAsset.name}</div>
                <div className="flex-1 min-h-[120px] bg-[#0c0d0f] border border-[#2a2e35] rounded overflow-hidden flex items-center justify-center">
                  {props.trimmerAsset.type === 'video' && props.trimmerAsset.objectUrl ? (
                    <video
                      ref={trimmerVideoRef}
                      src={props.trimmerAsset.objectUrl}
                      controls
                      className="max-w-full max-h-full"
                    />
                  ) : props.trimmerAsset.type === 'audio' && props.trimmerAsset.objectUrl ? (
                    <audio src={props.trimmerAsset.objectUrl} controls className="w-[90%]" />
                  ) : props.trimmerAsset.thumbnailUrl ? (
                    <img src={props.trimmerAsset.thumbnailUrl} alt="" className="max-w-full max-h-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#7d8594]">Generated Media ({formatShortTime(props.trimmerAsset.duration)})</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div>
                    <span className="text-[#87909f]">In Point (s)</span>
                    <input
                      type="number"
                      min={0}
                      max={props.trimmerAsset.duration}
                      step={0.1}
                      value={trimIn}
                      onChange={(e) => setTrimIn(Math.max(0, parseFloat(e.target.value) || 0))}
                      className="mt-0.5 w-full bg-[#121417] border border-[#30353e] rounded px-1.5 py-1 font-mono text-white"
                    />
                  </div>
                  <div>
                    <span className="text-[#87909f]">Out Point (s)</span>
                    <input
                      type="number"
                      min={0.1}
                      max={props.trimmerAsset.duration}
                      step={0.1}
                      value={trimOut}
                      onChange={(e) =>
                        setTrimOut(Math.max(trimIn + 0.1, parseFloat(e.target.value) || props.trimmerAsset!.duration))
                      }
                      className="mt-0.5 w-full bg-[#121417] border border-[#30353e] rounded px-1.5 py-1 font-mono text-white"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!props.trimmerAsset) return;
                    const dur = Math.max(0.2, trimOut - trimIn);
                    props.onAddAssetToTimeline(props.trimmerAsset, trimIn, dur);
                  }}
                  className="w-full py-1.5 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Insert Subclip at Playhead ({formatShortTime(Math.max(0.2, trimOut - trimIn))})
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

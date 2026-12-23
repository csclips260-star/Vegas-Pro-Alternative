/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {DockPanel} from './components/DockPanel';
import {MasterMixer} from './components/MasterMixer';
import {MenuBar} from './components/MenuBar';
import {CompatibilityModal, ProjectPropertiesModal} from './components/Modals';
import {MulticamModal} from './components/MulticamModal';
import {NativeDesktopModal} from './components/NativeDesktopModal';
import {PreviewPane} from './components/PreviewPane';
import {RenderDialog} from './components/RenderDialog';
import {MacroActionId, ScriptRunnerModal} from './components/ScriptRunnerModal';
import {loadSavedShortcuts, ShortcutMap, ShortcutsRemapModal} from './components/ShortcutsRemapModal';
import {TimelinePane} from './components/TimelinePane';
import {StudioAudioEngine} from './engine/audioEngine';
import {createMediaElementCache, disposeMediaCache, renderFrame} from './engine/compositor';
import {createBlankProject, createStarterDemoProject, synthesizeAmbientWavBlob} from './engine/demoProject';
import {getDesktopApi} from './engine/desktopBridge';
import {downloadBlob, exportEdl, exportFcpxml, exportProjectJson, exportSrtSubtitles} from './engine/exporter';
import {loadLocalMediaFile} from './engine/mediaLoader';
import {useOnlineStatus} from './hooks/usePWAInstall';
import {
  ColorGrade,
  CustomPluginManifest,
  DockTab,
  EditorProject,
  EnvelopeKind,
  GeneratedConfig,
  MediaAsset,
  PreviewQuality,
  SafeGuideMode,
  TimelineClip,
  TimelineSequence,
  ToolMode,
  Track,
} from './types/editor';
import {
  computeWaveformLag,
  parseEdlFile,
  parseSrtFile,
  parseXmlTimeline,
  trackFeatureAcrossCanvas,
} from './utils/colorTools';
import {createAudioFx, createDefaultColorGrade, createVideoFx} from './utils/fxPresets';
import {clearProjectDb, loadMediaBlob, loadProjectFromDb, saveMediaBlob, saveProjectToDb} from './utils/idb';
import {SUPPORTED_IMPORT_ACCEPT} from './utils/mediaFormats';
import {clamp, uid} from './utils/timecode';
import {parseVegBinaryFile} from './utils/vegParser';

const MAX_HISTORY = 40;

export default function App() {
  const isOnline = useOnlineStatus();
  const [project, setProject] = useState<EditorProject>(() => createStarterDemoProject());
  const [history, setHistory] = useState<EditorProject[]>([]);
  const [future, setFuture] = useState<EditorProject[]>([]);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<DockTab>('media');
  const [trimmerAsset, setTrimmerAsset] = useState<MediaAsset | null>(null);
  const [zoomPps, setZoomPps] = useState(56);
  const [snapping, setSnapping] = useState(true);
  const [autoRipple, setAutoRipple] = useState(false);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>('preview');
  const [safeGuides, setSafeGuides] = useState<SafeGuideMode>('none');
  const [bypassFx, setBypassFx] = useState(false);
  const [timecodeMode, setTimecodeMode] = useState<'smpte' | 'ms'>('smpte');

  // Resizable layout splits
  const [upperRatio, setUpperRatio] = useState(0.50);
  const [leftRatio, setLeftRatio] = useState(0.42);

  // Modals
  const [showRender, setShowRender] = useState(false);
  const [showProps, setShowProps] = useState(false);
  const [showCompat, setShowCompat] = useState(false);
  const [showDesktopHost, setShowDesktopHost] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showMulticam, setShowMulticam] = useState(false);
  const [showScripts, setShowScripts] = useState(false);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() => loadSavedShortcuts());
  const [toast, setToast] = useState<string | null>(null);
  const [dragFileOver, setDragFileOver] = useState(false);

  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);
  const [envelopeKind, setEnvelopeKind] = useState<EnvelopeKind>('none');
  const [isRecording, setIsRecording] = useState(false);
  const [ramCachedCount, setRamCachedCount] = useState(0);
  const [audioLevelSnapshot, setAudioLevelSnapshot] = useState<{left: number; right: number}>({left: 0, right: 0});

  const audioEngine = useMemo(() => new StudioAudioEngine(), []);
  const mediaCache = useMemo(() => createMediaElementCache(), []);
  const importInputRef = useRef<HTMLInputElement>(null);
  const openProjInputRef = useRef<HTMLInputElement>(null);
  const interchangeInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const ramCacheRef = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const projectRef = useRef(project);
  projectRef.current = project;
  const playTimeRef = useRef(currentTime);
  playTimeRef.current = currentTime;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Preload demo audio buffer + attempt IndexedDB restore on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadProjectFromDb();
      if (saved && saved.tracks && saved.tracks.length > 0 && !cancelled) {
        const restoredAssets: MediaAsset[] = [];
        for (const a of saved.assets || []) {
          if (a.isProcedural && a.id === 'demo_audio_pad') {
            const {url, peaks} = synthesizeAmbientWavBlob(14, 22050);
            restoredAssets.push({...a, objectUrl: url, waveformPeaks: peaks});
          } else if (a.type === 'generated') {
            restoredAssets.push(a);
          } else {
            const blob = await loadMediaBlob(a.id);
            restoredAssets.push(blob ? {...a, objectUrl: URL.createObjectURL(blob)} : a);
          }
        }
        setProject({...saved, assets: restoredAssets});
      }
    })();

    return () => {
      cancelled = true;
      audioEngine.stopAll();
      disposeMediaCache(mediaCache);
    };
  }, [audioEngine, mediaCache]);

  // Decode audio buffers whenever assets change
  useEffect(() => {
    project.assets.forEach((a) => {
      if (a.hasAudio && a.objectUrl) {
        audioEngine.ensureBuffer(a.id, a.objectUrl);
      }
    });
  }, [project.assets, audioEngine]);

  // Debounced offline autosave to IndexedDB
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveProjectToDb(project);
    }, 900);
    return () => window.clearTimeout(id);
  }, [project]);

  // Sample live audio level snapshot for per-track mini meters while playing
  useEffect(() => {
    if (!isPlaying) {
      setAudioLevelSnapshot({left: 0, right: 0});
      return;
    }
    const id = window.setInterval(() => {
      const lv = audioEngine.getStereoLevels();
      setAudioLevelSnapshot({left: lv.left, right: lv.right});
    }, 90);
    return () => window.clearInterval(id);
  }, [isPlaying, audioEngine]);

  const duration = useMemo(() => {
    let maxEnd = 10;
    for (const c of project.clips) {
      maxEnd = Math.max(maxEnd, c.start + c.duration);
    }
    return maxEnd;
  }, [project.clips]);

  const selectedClip = useMemo(
    () => project.clips.find((c) => c.id === selectedClipIds[0]) || null,
    [project.clips, selectedClipIds]
  );

  // History helper
  const commitSnapshot = useCallback((snapshot?: EditorProject) => {
    const s = snapshot || projectRef.current;
    setHistory((prev) => [...prev.slice(-MAX_HISTORY + 1), structuredClone(s)]);
    setFuture([]);
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFuture((f) => [structuredClone(projectRef.current), ...f.slice(0, MAX_HISTORY - 1)]);
      setProject(last);
      notify('Undo');
      return prev.slice(0, -1);
    });
  }, [notify]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[0];
      setHistory((h) => [...h.slice(-MAX_HISTORY + 1), structuredClone(projectRef.current)]);
      setProject(next);
      notify('Redo');
      return prev.slice(1);
    });
  }, [notify]);

  // Playback engine loop
  useEffect(() => {
    if (!isPlaying) {
      audioEngine.stopAll();
      mediaCache.videos.forEach((v) => v.pause());
      return;
    }

    audioEngine.startPlayback(projectRef.current, playTimeRef.current, playbackRate);

    let lastWall = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastWall) / 1000);
      lastWall = now;

      let nextT = playTimeRef.current + dt * playbackRate;
      const proj = projectRef.current;
      const endLimit =
        proj.loopEnabled && proj.loopOut > proj.loopIn
          ? proj.loopOut
          : Math.max(10, proj.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));

      if (proj.loopEnabled && proj.loopOut > proj.loopIn) {
        if (nextT >= proj.loopOut) {
          nextT = proj.loopIn;
          audioEngine.startPlayback(proj, nextT, playbackRate);
        } else if (nextT < proj.loopIn) {
          nextT = proj.loopIn;
        }
      } else if (nextT >= endLimit) {
        setCurrentTime(endLimit);
        setIsPlaying(false);
        return;
      } else if (nextT < 0) {
        setCurrentTime(0);
        setIsPlaying(false);
        return;
      }

      // Sync active video elements gently during playback
      const assetMap = new Map(proj.assets.map((a) => [a.id, a]));
      proj.clips.forEach((c) => {
        if (c.type !== 'video') return;
        const asset = assetMap.get(c.assetId);
        const video = asset ? mediaCache.videos.get(asset.id) : undefined;
        if (!video) return;
        if (nextT >= c.start && nextT < c.start + c.duration) {
          const local = c.reversed ? Math.max(0, c.duration - (nextT - c.start)) : nextT - c.start;
          const target = clamp(c.sourceStart + local * c.speed, 0, Math.max(0, (asset?.duration || 10) - 0.05));
          video.playbackRate = clamp(Math.abs(c.speed * playbackRate), 0.25, 4);
          if (Math.abs(video.currentTime - target) > (c.reversed ? 0.06 : 0.22)) {
            try {
              video.currentTime = target;
            } catch {
              // ignore
            }
          }
          if (video.paused && playbackRate > 0 && !c.reversed) video.play().catch(() => {});
          else if (!video.paused && c.reversed) video.pause();
        } else if (!video.paused) {
          video.pause();
        }
      });

      setCurrentTime(nextT);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      audioEngine.stopAll();
    };
  }, [isPlaying, playbackRate, audioEngine, mediaCache]);

  const handleSeek = useCallback(
    (t: number) => {
      const clamped = Math.max(0, t);
      setCurrentTime(clamped);
      if (isPlayingRef.current) {
        audioEngine.startPlayback(projectRef.current, clamped, playbackRate);
      }
    },
    [audioEngine, playbackRate]
  );

  const handlePlayToggle = useCallback(() => {
    setPlaybackRate(1);
    setIsPlaying((p) => !p);
  }, []);

  const handleStop = useCallback(() => {
    setIsPlaying(false);
    setPlaybackRate(1);
    setCurrentTime(0);
  }, []);

  const handleStepFrame = useCallback(
    (delta: number) => {
      setIsPlaying(false);
      const step = 1 / Math.max(1, project.settings.fps);
      setCurrentTime((t) => Math.max(0, t + delta * step));
    },
    [project.settings.fps]
  );

  // Import local files
  const handleFilesSelected = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      for (const file of list) {
        if (file.name.endsWith('.ovp') || (file.name.endsWith('.json') && !file.type.startsWith('video'))) {
          try {
            const parsed = JSON.parse(await file.text()) as EditorProject;
            if (parsed.tracks && parsed.clips && parsed.settings) {
              commitSnapshot();
              setProject(parsed);
              notify(`Opened project: ${parsed.settings.name}`);
              continue;
            }
          } catch {
            // fall through to media error
          }
        }
        try {
          const asset = await loadLocalMediaFile(file);
          const api = getDesktopApi();
          const electronPath = api?.getPathForFile?.(file) || (file as File & {path?: string}).path;
          if (electronPath) asset.localFilePath = electronPath;
          await saveMediaBlob(asset.id, file);
          setProject((prev) => ({...prev, assets: [...prev.assets, asset]}));
          notify(`Imported: ${file.name}`);
        } catch (err) {
          notify(err instanceof Error ? err.message : `Could not import ${file.name}`);
        }
      }
    },
    [commitSnapshot, notify]
  );

  const handleAddAssetToTimeline = useCallback(
    (asset: MediaAsset, sourceStart = 0, customDuration?: number, targetTrackId?: string, atTime?: number) => {
      commitSnapshot();
      const isAudio = asset.type === 'audio';
      setProject((prev) => {
        let track = prev.tracks.find((t) => t.id === targetTrackId);
        if (!track) {
          track = prev.tracks.find((t) => (isAudio ? t.type === 'audio' : t.type === 'video'));
        }
        let tracks = prev.tracks;
        if (!track) {
          track = {
            id: uid('trk'),
            name: isAudio ? 'Audio Track' : 'Video Track',
            type: isAudio ? 'audio' : 'video',
            muted: false,
            solo: false,
            locked: false,
            height: 68,
            opacity: 1,
            volumeDb: 0,
            pan: 0,
            compositeMode: 'source-over',
            expanded: true,
            videoFx: [],
            audioFx: [],
          };
          tracks = isAudio ? [...prev.tracks, track] : [track, ...prev.tracks];
        }
        const clip: TimelineClip = {
          id: uid('clip'),
          assetId: asset.id,
          trackId: track.id,
          name: asset.name,
          type: asset.type,
          start: atTime !== undefined ? atTime : currentTime,
          duration: customDuration ?? Math.max(0.5, asset.duration),
          sourceStart,
          speed: 1,
          reversed: false,
          muted: false,
          locked: false,
          opacity: 1,
          volumeDb: 0,
          pan: 0,
          fadeIn: 0,
          fadeOut: 0,
          fadeInCurve: 'smooth',
          fadeOutCurve: 'smooth',
          transitionIn: 'none',
          transitionOut: 'none',
          transitionInDuration: 0.65,
          transitionOutDuration: 0.65,
          color:
            asset.type === 'audio'
              ? '#2b8a78'
              : asset.type === 'generated'
                ? '#b88232'
                : asset.type === 'image'
                  ? '#5c6b82'
                  : '#3b73a8',
          transform: {x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, keyframes: []},
          colorGrade: createDefaultColorGrade(),
          videoFx: [],
          audioFx: [],
          generatedOverride: asset.generated ? structuredClone(asset.generated) : undefined,
        };
        setSelectedClipIds([clip.id]);
        return {...prev, tracks, clips: [...prev.clips, clip]};
      });
    },
    [commitSnapshot, currentTime]
  );

  const handleDropAssetOnTrack = useCallback(
    (assetId: string, trackId: string, time: number) => {
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset) return;
      handleAddAssetToTimeline(asset, 0, undefined, trackId, time);
    },
    [project.assets, handleAddAssetToTimeline]
  );

  const handleCreateGenerated = useCallback(
    (name: string, config: GeneratedConfig) => {
      const asset: MediaAsset = {
        id: uid('gen'),
        name,
        type: 'generated',
        mimeType: 'application/x-generated',
        size: 0,
        duration: 5,
        width: project.settings.width,
        height: project.settings.height,
        generated: config,
        isProcedural: true,
        addedAt: Date.now(),
      };
      setProject((prev) => ({...prev, assets: [...prev.assets, asset]}));
      handleAddAssetToTimeline(asset, 0, 5);
      setActiveTab('inspector');
      notify(`Inserted ${name}`);
    },
    [project.settings.width, project.settings.height, handleAddAssetToTimeline, notify]
  );

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, commit = false) => {
      if (commit) commitSnapshot();
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? {...c, ...patch} : c)),
      }));
    },
    [commitSnapshot]
  );

  const handleUpdateColorGrade = useCallback(
    (clipId: string, grade: ColorGrade) => {
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === clipId ? {...c, colorGrade: grade} : c)),
      }));
    },
    []
  );

  const handleSplitAtCursor = useCallback(() => {
    const t = playTimeRef.current;
    const candidates = project.clips.filter((c) => {
      const hit = t > c.start + 0.08 && t < c.start + c.duration - 0.08;
      if (!hit) return false;
      return selectedClipIds.length > 0 ? selectedClipIds.includes(c.id) : true;
    });
    if (candidates.length === 0) {
      notify('Move playhead inside a clip to split');
      return;
    }
    commitSnapshot();
    const newIds: string[] = [];
    setProject((prev) => {
      const nextClips: TimelineClip[] = [];
      for (const c of prev.clips) {
        if (!candidates.some((x) => x.id === c.id)) {
          nextClips.push(c);
          continue;
        }
        const leftDur = t - c.start;
        const rightDur = c.duration - leftDur;
        const leftClip: TimelineClip = {
          ...c,
          duration: leftDur,
          fadeOut: Math.min(c.fadeOut, leftDur * 0.5),
          transitionOut: 'none',
        };
        const rightClip: TimelineClip = {
          ...structuredClone(c),
          id: uid('clip'),
          start: t,
          duration: rightDur,
          sourceStart: c.sourceStart + leftDur * c.speed,
          fadeIn: 0,
          transitionIn: 'none',
        };
        newIds.push(rightClip.id);
        nextClips.push(leftClip, rightClip);
      }
      return {...prev, clips: nextClips};
    });
    setSelectedClipIds(newIds);
    notify(`Split ${candidates.length} event${candidates.length > 1 ? 's' : ''}`);
  }, [project.clips, selectedClipIds, commitSnapshot, notify]);

  const handleDeleteSelected = useCallback(
    (ripple = false) => {
      if (selectedClipIds.length === 0) return;
      commitSnapshot();
      setProject((prev) => {
        const removing = prev.clips.filter((c) => selectedClipIds.includes(c.id));
        let remaining = prev.clips.filter((c) => !selectedClipIds.includes(c.id));
        if (ripple || autoRipple) {
          for (const rem of removing) {
            const gap = rem.duration;
            remaining = remaining.map((c) =>
              c.trackId === rem.trackId && c.start >= rem.start + rem.duration - 0.01
                ? {...c, start: Math.max(0, c.start - gap)}
                : c
            );
          }
        }
        return {...prev, clips: remaining};
      });
      setSelectedClipIds([]);
      notify(ripple || autoRipple ? 'Ripple deleted' : 'Deleted selected event');
    },
    [selectedClipIds, autoRipple, commitSnapshot, notify]
  );

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedClip) return;
    commitSnapshot();
    const copy: TimelineClip = {
      ...structuredClone(selectedClip),
      id: uid('clip'),
      start: selectedClip.start + selectedClip.duration,
    };
    setProject((prev) => ({...prev, clips: [...prev.clips, copy]}));
    setSelectedClipIds([copy.id]);
    notify('Duplicated event');
  }, [selectedClip, commitSnapshot, notify]);

  const handleAddTrack = useCallback(
    (type: Track['type']) => {
      commitSnapshot();
      const count = project.tracks.filter((t) => t.type === type).length + 1;
      const label =
        type === 'adjustment'
          ? 'Adjustment'
          : type === 'submix'
            ? 'Submix Bus'
            : type === 'video'
              ? 'Video Track'
              : 'Audio Track';
      const track: Track = {
        id: uid('trk'),
        name: `${label} ${count}`,
        type,
        muted: false,
        solo: false,
        locked: false,
        busTarget: type === 'audio' ? 'master' : undefined,
        height: type === 'video' ? 72 : type === 'adjustment' ? 54 : 64,
        opacity: 1,
        volumeDb: 0,
        pan: 0,
        compositeMode: 'source-over',
        expanded: true,
        videoFx: [],
        audioFx: [],
        colorGrade: type === 'adjustment' ? createDefaultColorGrade() : undefined,
      };
      setProject((prev) => ({
        ...prev,
        tracks: type === 'video' || type === 'adjustment' ? [track, ...prev.tracks] : [...prev.tracks, track],
      }));
      notify(`Added ${track.name}`);
    },
    [project.tracks, commitSnapshot, notify]
  );

  const ensureSequences = useCallback((p: EditorProject): {sequences: TimelineSequence[]; activeId: string} => {
    if (p.sequences && p.sequences.length > 0) {
      return {sequences: p.sequences, activeId: p.activeSequenceId || p.sequences[0].id};
    }
    const main: TimelineSequence = {
      id: 'seq_main',
      name: 'Main Sequence',
      tracks: p.tracks,
      clips: p.clips,
      markers: p.markers,
      loopIn: p.loopIn,
      loopOut: p.loopOut,
      loopEnabled: p.loopEnabled,
    };
    return {sequences: [main], activeId: main.id};
  }, []);

  const displayedSequences = useMemo(() => {
    const {sequences, activeId} = ensureSequences(project);
    return {sequences, activeId};
  }, [project, ensureSequences]);

  const handleSwitchSequence = useCallback(
    (nextSeqId: string) => {
      setProject((prev) => {
        const {sequences, activeId} = ensureSequences(prev);
        if (nextSeqId === activeId) return prev;
        const savedSeqs = sequences.map((s) =>
          s.id === activeId
            ? {
                ...s,
                tracks: prev.tracks,
                clips: prev.clips,
                markers: prev.markers,
                loopIn: prev.loopIn,
                loopOut: prev.loopOut,
                loopEnabled: prev.loopEnabled,
              }
            : s
        );
        const target = savedSeqs.find((s) => s.id === nextSeqId);
        if (!target) return prev;
        return {
          ...prev,
          sequences: savedSeqs,
          activeSequenceId: nextSeqId,
          tracks: target.tracks,
          clips: target.clips,
          markers: target.markers,
          loopIn: target.loopIn,
          loopOut: target.loopOut,
          loopEnabled: target.loopEnabled,
        };
      });
      setSelectedClipIds([]);
      setCurrentTime(0);
    },
    [ensureSequences]
  );

  const handleCreateSequence = useCallback(() => {
    commitSnapshot();
    const newId = uid('seq');
    setProject((prev) => {
      const {sequences, activeId} = ensureSequences(prev);
      const savedSeqs = sequences.map((s) =>
        s.id === activeId
          ? {
              ...s,
              tracks: prev.tracks,
              clips: prev.clips,
              markers: prev.markers,
              loopIn: prev.loopIn,
              loopOut: prev.loopOut,
              loopEnabled: prev.loopEnabled,
            }
          : s
      );
      const freshTrack: Track = {
        id: uid('trk'),
        name: 'Video Track 1',
        type: 'video',
        muted: false,
        solo: false,
        locked: false,
        height: 72,
        opacity: 1,
        volumeDb: 0,
        pan: 0,
        compositeMode: 'source-over',
        expanded: true,
        videoFx: [],
        audioFx: [],
      };
      const newSeq: TimelineSequence = {
        id: newId,
        name: `Sequence ${savedSeqs.length + 1}`,
        tracks: [freshTrack],
        clips: [],
        markers: [],
        loopIn: 0,
        loopOut: 0,
        loopEnabled: false,
      };
      return {
        ...prev,
        sequences: [...savedSeqs, newSeq],
        activeSequenceId: newId,
        tracks: newSeq.tracks,
        clips: [],
        markers: [],
      };
    });
    setSelectedClipIds([]);
    notify('Created new nested sequence');
  }, [commitSnapshot, ensureSequences, notify]);

  const handleInsertSequenceAsClip = useCallback(
    (seqId: string) => {
      const {sequences} = ensureSequences(projectRef.current);
      const seq = sequences.find((s) => s.id === seqId);
      if (!seq) return;
      const seqDur = Math.max(4, seq.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
      const asset: MediaAsset = {
        id: uid('seq_asset'),
        name: `[Seq] ${seq.name}`,
        type: 'sequence',
        mimeType: 'application/x-sequence',
        size: 0,
        duration: seqDur,
        nestedSequenceId: seq.id,
        width: project.settings.width,
        height: project.settings.height,
        isProcedural: true,
        addedAt: Date.now(),
      };
      setProject((prev) => ({...prev, assets: [...prev.assets, asset]}));
      handleAddAssetToTimeline(asset, 0, seqDur);
      notify(`Nested "${seq.name}" onto timeline`);
    },
    [ensureSequences, project.settings.width, project.settings.height, handleAddAssetToTimeline, notify]
  );

  const handleGroupSelected = useCallback(() => {
    if (selectedClipIds.length < 2) {
      notify('Select 2 or more events (Shift+Click) to group');
      return;
    }
    commitSnapshot();
    const gid = uid('grp');
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (selectedClipIds.includes(c.id) ? {...c, groupId: gid} : c)),
    }));
    notify(`Grouped ${selectedClipIds.length} events`);
  }, [selectedClipIds, commitSnapshot, notify]);

  const handleUngroupSelected = useCallback(() => {
    if (selectedClipIds.length === 0) return;
    commitSnapshot();
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (selectedClipIds.includes(c.id) ? {...c, groupId: undefined} : c)),
    }));
    notify('Ungrouped selected events');
  }, [selectedClipIds, commitSnapshot, notify]);

  const handleMulticamSync = useCallback(() => {
    const audioClips = projectRef.current.clips.filter((c) => c.type === 'audio' || c.type === 'video');
    const assetMap = new Map(projectRef.current.assets.map((a) => [a.id, a]));
    const withPeaks = audioClips.filter((c) => {
      const p = assetMap.get(c.assetId)?.waveformPeaks;
      return p && p.length > 8;
    });
    if (withPeaks.length < 2) {
      notify('Need at least 2 clips with audio waveforms for multicam sync');
      return;
    }
    commitSnapshot();
    const refClip = withPeaks[0];
    const refPeaks = assetMap.get(refClip.assetId)!.waveformPeaks!;
    let synced = 0;
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => {
        if (c.id === refClip.id) return c;
        const targetPeaks = assetMap.get(c.assetId)?.waveformPeaks;
        if (!targetPeaks || targetPeaks.length <= 8) return c;
        const lagBins = computeWaveformLag(refPeaks, targetPeaks);
        const secPerBin = (assetMap.get(refClip.assetId)?.duration || 10) / Math.max(1, refPeaks.length);
        synced++;
        return {...c, start: Math.max(0, refClip.start + lagBins * secPerBin)};
      }),
    }));
    notify(`Multicam waveform sync aligned ${synced} clip${synced === 1 ? '' : 's'}`);
  }, [commitSnapshot, notify]);

  const handleTrackClipMotion = useCallback(
    (clipId: string) => {
      const clip = projectRef.current.clips.find((c) => c.id === clipId);
      if (!clip || clip.type === 'audio') return;
      const offscreen = document.createElement('canvas');
      offscreen.width = 320;
      offscreen.height = 180;
      const offCtx = offscreen.getContext('2d');
      if (!offCtx) return;
      const kfs = trackFeatureAcrossCanvas(
        (t) => {
          renderFrame(offCtx, 320, 180, projectRef.current, t, mediaCache, {bypassFx: true});
          return offscreen;
        },
        clip,
        0.5,
        0.5,
        8
      );
      if (kfs.length > 0) {
        handleUpdateClip(clipId, {transform: {...clip.transform, keyframes: kfs}}, true);
        notify(`Motion tracked ${kfs.length} keyframes`);
      }
    },
    [mediaCache, handleUpdateClip, notify]
  );

  const handleToggleRecordVoiceover = useCallback(async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const chunks: BlobPart[] = [];
      const mr = new MediaRecorder(stream);
      const startTime = playTimeRef.current;
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, {type: 'audio/webm'});
        const file = new File([blob], `voiceover-${Date.now()}.webm`, {type: 'audio/webm'});
        try {
          const asset = await loadLocalMediaFile(file);
          await saveMediaBlob(asset.id, file);
          setProject((prev) => ({...prev, assets: [...prev.assets, asset]}));
          handleAddAssetToTimeline(asset, 0, Math.max(0.5, asset.duration), undefined, startTime);
          notify('Voiceover recorded onto timeline');
        } catch {
          notify('Voiceover saved as local audio clip');
        }
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setIsRecording(true);
      notify('Recording microphone voiceover...');
    } catch {
      notify('Microphone permission denied or unavailable.');
    }
  }, [isRecording, handleAddAssetToTimeline, notify]);

  const handleBuildRamPreview = useCallback(() => {
    const p = projectRef.current;
    const start = p.loopOut > p.loopIn ? p.loopIn : Math.max(0, playTimeRef.current);
    const end = p.loopOut > p.loopIn ? Math.min(p.loopOut, start + 6) : start + 4;
    const step = 1 / Math.min(15, Math.max(8, Math.round(p.settings.fps / 2)));
    ramCacheRef.current.clear();
    let count = 0;
    for (let t = start; t <= end && count < 60; t += step) {
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 270;
      const cCtx = c.getContext('2d');
      if (cCtx) {
        renderFrame(cCtx, 480, 270, p, t, mediaCache, {bypassFx});
      }
      ramCacheRef.current.set(Math.round(t * 100), c);
      count++;
    }
    setRamCachedCount(count);
    notify(`RAM Preview cached ${count} frames (${(end - start).toFixed(1)}s)`);
  }, [mediaCache, bypassFx, notify]);

  const handleImportInterchangeFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.veg')) {
        const buffer = await file.arrayBuffer();
        const parsed = parseVegBinaryFile(buffer);
        if (!parsed.isOle2) {
          notify(`File ${file.name} does not have a valid VEGAS OLE2 compound binary header.`);
          return;
        }
        if (parsed.mediaRefs.length === 0) {
          notify(
            `Parsed VEGAS OLE2 v${parsed.majorVersion}.${parsed.minorVersion} (${parsed.sectorSize}B sectors, ${parsed.directoryEntries.length} internal streams) — no embedded media paths found. Export EDL/XML from VEGAS Pro for full cut timing.`
          );
          return;
        }
        commitSnapshot();
        const vTrackId = projectRef.current.tracks.find((t) => t.type === 'video')?.id;
        const aTrackId = projectRef.current.tracks.find((t) => t.type === 'audio')?.id;
        const vegAssets: MediaAsset[] = [];
        const vegClips: TimelineClip[] = [];
        let cursorVideo = 0;
        let cursorAudio = 0;
        for (const ref of parsed.mediaRefs) {
          const isAudio = ref.kind === 'audio';
          const clipDur = 5;
          const gen: GeneratedConfig = {
            kind: 'timecode-slate',
            primaryColor: '#1f2633',
            secondaryColor: '#e08b36',
            angle: 0,
            textConfig: {
              text: ref.fileName,
              subText: `VEGAS .veg offline ref: ${ref.path}`,
              fontFamily: 'Inter, system-ui, sans-serif',
              fontSize: 34,
              fontWeight: '600',
              color: '#f0f4fa',
              accentColor: '#e08b36',
              backgroundColor: '#12151b',
              backgroundOpacity: 0.9,
              align: 'center',
              positionY: 0.5,
              shadow: true,
              letterSpacing: 0,
            },
          };
          const a: MediaAsset = {
            id: uid('veg'),
            name: `${ref.fileName} (Offline .veg)`,
            type: isAudio ? 'audio' : 'generated',
            mimeType: 'application/x-veg-ref',
            size: 0,
            duration: clipDur,
            localFilePath: ref.path,
            fileHandleName: ref.fileName,
            generated: isAudio ? undefined : gen,
            isProcedural: true,
            addedAt: Date.now(),
          };
          vegAssets.push(a);
          const targetTrack = isAudio ? aTrackId : vTrackId;
          if (targetTrack) {
            const startAt = isAudio ? cursorAudio : cursorVideo;
            if (isAudio) cursorAudio += clipDur;
            else cursorVideo += clipDur;
            vegClips.push({
              id: uid('clip'),
              assetId: a.id,
              trackId: targetTrack,
              name: ref.fileName,
              type: a.type,
              start: startAt,
              duration: clipDur,
              sourceStart: 0,
              speed: 1,
              reversed: false,
              muted: false,
              locked: false,
              opacity: 1,
              volumeDb: 0,
              pan: 0,
              fadeIn: 0,
              fadeOut: 0,
              fadeInCurve: 'smooth',
              fadeOutCurve: 'smooth',
              transitionIn: 'none',
              transitionOut: 'none',
              transitionInDuration: 0.4,
              transitionOutDuration: 0.4,
              color: isAudio ? '#2b8a78' : '#b87432',
              transform: {x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, keyframes: []},
              colorGrade: createDefaultColorGrade(),
              videoFx: [],
              audioFx: [],
              generatedOverride: isAudio ? undefined : gen,
            });
          }
        }
        setProject((prev) => ({
          ...prev,
          assets: [...prev.assets, ...vegAssets],
          clips: [...prev.clips, ...vegClips],
        }));
        notify(
          `VEGAS OLE2 v${parsed.majorVersion}.${parsed.minorVersion} (${parsed.directoryEntries.length} streams${parsed.timecodesFound.length ? `, ${parsed.timecodesFound.length} timecodes` : ''}): extracted ${parsed.mediaRefs.length} media refs as offline placeholders.`
        );
        return;
      }
      const text = await file.text();
      if (lower.endsWith('.srt')) {
        const cues = parseSrtFile(text);
        if (cues.length === 0) {
          notify('No valid subtitle cues found in SRT.');
          return;
        }
        commitSnapshot();
        const textTrackId =
          projectRef.current.tracks.find((t) => t.type === 'video')?.id || projectRef.current.tracks[0]?.id;
        const newAssets: MediaAsset[] = [];
        const newClips: TimelineClip[] = [];
        for (const cue of cues) {
          const gen: GeneratedConfig = {
            kind: 'text',
            primaryColor: 'transparent',
            secondaryColor: '#2b82d9',
            angle: 0,
            textConfig: {
              text: cue.text,
              subText: '',
              fontFamily: 'Plus Jakarta Sans',
              fontSize: 42,
              fontWeight: '600',
              color: '#ffffff',
              accentColor: '#2b82d9',
              backgroundColor: '#000000',
              backgroundOpacity: 0.45,
              align: 'center',
              positionY: 0.85,
              shadow: true,
              letterSpacing: 0,
            },
          };
          const a: MediaAsset = {
            id: uid('srt'),
            name: cue.text.slice(0, 28),
            type: 'generated',
            mimeType: 'application/x-generated',
            size: 0,
            duration: cue.end - cue.start,
            generated: gen,
            isProcedural: true,
            addedAt: Date.now(),
          };
          newAssets.push(a);
          if (textTrackId) {
            newClips.push({
              id: uid('clip'),
              assetId: a.id,
              trackId: textTrackId,
              name: a.name,
              type: 'generated',
              start: cue.start,
              duration: Math.max(0.25, cue.end - cue.start),
              sourceStart: 0,
              speed: 1,
              reversed: false,
              muted: false,
              locked: false,
              opacity: 1,
              volumeDb: 0,
              pan: 0,
              fadeIn: 0,
              fadeOut: 0,
              fadeInCurve: 'smooth',
              fadeOutCurve: 'smooth',
              transitionIn: 'none',
              transitionOut: 'none',
              transitionInDuration: 0.4,
              transitionOutDuration: 0.4,
              color: '#b88232',
              transform: {x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, keyframes: []},
              colorGrade: createDefaultColorGrade(),
              videoFx: [],
              audioFx: [],
              generatedOverride: gen,
            });
          }
        }
        setProject((prev) => ({...prev, assets: [...prev.assets, ...newAssets], clips: [...prev.clips, ...newClips]}));
        notify(`Imported ${cues.length} SRT subtitle events`);
        return;
      }

      const parsed = lower.endsWith('.edl')
        ? parseEdlFile(text, projectRef.current.settings.fps)
        : parseXmlTimeline(text);
      if (parsed.length === 0) {
        notify(`No cut events parsed from ${file.name}`);
        return;
      }
      commitSnapshot();
      const vTrackId = projectRef.current.tracks.find((t) => t.type === 'video')?.id;
      const aTrackId = projectRef.current.tracks.find((t) => t.type === 'audio')?.id;
      const addAssets: MediaAsset[] = [];
      const addClips: TimelineClip[] = [];
      for (const ev of parsed) {
        const gen: GeneratedConfig = {
          kind: 'solid',
          primaryColor: '#1f2d3f',
          secondaryColor: '#2b82d9',
          angle: 0,
        };
        const a: MediaAsset = {
          id: uid('int'),
          name: ev.name,
          type: ev.type === 'audio' ? 'audio' : 'generated',
          mimeType: 'application/x-interchange',
          size: 0,
          duration: ev.duration,
          generated: ev.type === 'video' ? gen : undefined,
          isProcedural: true,
          addedAt: Date.now(),
        };
        addAssets.push(a);
        const targetTrack = ev.type === 'audio' ? aTrackId : vTrackId;
        if (targetTrack) {
          addClips.push({
            id: uid('clip'),
            assetId: a.id,
            trackId: targetTrack,
            name: ev.name,
            type: a.type,
            start: ev.start,
            duration: ev.duration,
            sourceStart: ev.sourceStart,
            speed: 1,
            reversed: false,
            muted: false,
            locked: false,
            opacity: 1,
            volumeDb: 0,
            pan: 0,
            fadeIn: 0,
            fadeOut: 0,
            fadeInCurve: 'smooth',
            fadeOutCurve: 'smooth',
            transitionIn: 'none',
            transitionOut: 'none',
            transitionInDuration: 0.4,
            transitionOutDuration: 0.4,
            color: ev.type === 'audio' ? '#2b8a78' : '#4a6285',
            transform: {x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false, keyframes: []},
            colorGrade: createDefaultColorGrade(),
            videoFx: [],
            audioFx: [],
            generatedOverride: ev.type === 'video' ? gen : undefined,
          });
        }
      }
      setProject((prev) => ({...prev, assets: [...prev.assets, ...addAssets], clips: [...prev.clips, ...addClips]}));
      notify(`Imported ${parsed.length} events from ${file.name}`);
    },
    [commitSnapshot, notify]
  );

  const handleUpdateTrack = useCallback((trackId: string, patch: Partial<Track>) => {
    setProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? {...t, ...patch} : t)),
    }));
  }, []);

  const handleMoveTrack = useCallback(
    (trackId: string, dir: -1 | 1) => {
      commitSnapshot();
      setProject((prev) => {
        const idx = prev.tracks.findIndex((t) => t.id === trackId);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= prev.tracks.length) return prev;
        const arr = [...prev.tracks];
        const [item] = arr.splice(idx, 1);
        arr.splice(nextIdx, 0, item);
        return {...prev, tracks: arr};
      });
    },
    [commitSnapshot]
  );

  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      commitSnapshot();
      setProject((prev) => ({
        ...prev,
        tracks: prev.tracks.filter((t) => t.id !== trackId),
        clips: prev.clips.filter((c) => c.trackId !== trackId),
      }));
    },
    [commitSnapshot]
  );

  const handleAddMarker = useCallback(() => {
    const label = `Marker ${project.markers.length + 1}`;
    setProject((prev) => ({
      ...prev,
      markers: [...prev.markers, {id: uid('mkr'), time: currentTime, label, color: '#e6a13c'}],
    }));
    notify(`Added ${label}`);
  }, [project.markers.length, currentTime, notify]);

  const handleSnapshot = useCallback(() => {
    if (!previewCanvas) return;
    previewCanvas.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, `${project.settings.name.replace(/\s+/g, '-').toLowerCase()}-frame.png`);
        notify('Saved frame snapshot (PNG)');
      }
    }, 'image/png');
  }, [previewCanvas, project.settings.name, notify]);

  const handleFitTimeline = useCallback(() => {
    const approxLaneWidth = Math.max(500, window.innerWidth - 360);
    setZoomPps(clamp(approxLaneWidth / Math.max(8, duration + 2), 12, 240));
  }, [duration]);

  const handleAddCustomPlugin = useCallback(
    (manifest: CustomPluginManifest) => {
      setProject((prev) => ({...prev, customPlugins: [...prev.customPlugins, manifest]}));
      if (selectedClip) {
        if (manifest.category === 'video' && selectedClip.type !== 'audio') {
          const inst = createVideoFx(manifest.baseFxType as Parameters<typeof createVideoFx>[0], manifest.name);
          inst.name = manifest.name;
          inst.params = {...inst.params, ...manifest.defaultParams};
          handleUpdateClip(selectedClip.id, {videoFx: [...selectedClip.videoFx, inst]}, true);
        } else if (manifest.category === 'audio') {
          const inst = createAudioFx(manifest.baseFxType as Parameters<typeof createAudioFx>[0], manifest.name);
          inst.name = manifest.name;
          inst.params = {...inst.params, ...(manifest.defaultParams as Record<string, number | boolean>)};
          handleUpdateClip(selectedClip.id, {audioFx: [...selectedClip.audioFx, inst]}, true);
        }
      }
      notify(`Loaded plugin preset: ${manifest.name}`);
    },
    [selectedClip, handleUpdateClip, notify]
  );

  // Global VEGAS Pro Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (inInput) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        exportProjectJson(projectRef.current, `${projectRef.current.settings.name}.ovp`);
        notify('Saved project (.ovp)');
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openProjInputRef.current?.click();
        return;
      }
      if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        importInputRef.current?.click();
        return;
      }
      if (mod && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setShowRender(true);
        return;
      }
      if (e.altKey && e.key === 'Enter') {
        e.preventDefault();
        setShowProps(true);
        return;
      }

      const kLow = e.key.toLowerCase();
      const matchKey = (bound: string) =>
        bound.length === 1 ? !mod && kLow === bound.toLowerCase() : e.key === bound;

      if (matchKey(shortcuts.playPause)) {
        e.preventDefault();
        handlePlayToggle();
        return;
      }
      if (matchKey(shortcuts.split)) {
        handleSplitAtCursor();
        return;
      }
      if (matchKey(shortcuts.marker)) {
        handleAddMarker();
        return;
      }
      if (matchKey(shortcuts.group)) {
        handleGroupSelected();
        return;
      }
      if (matchKey(shortcuts.ungroup)) {
        handleUngroupSelected();
        return;
      }
      if (matchKey(shortcuts.loopIn)) {
        setProject((p) => ({...p, loopIn: currentTime}));
        notify('Set Loop In');
        return;
      }
      if (matchKey(shortcuts.loopOut)) {
        setProject((p) => ({...p, loopOut: Math.max(p.loopIn + 0.5, currentTime)}));
        notify('Set Loop Out');
        return;
      }
      if (matchKey(shortcuts.toggleLoop)) {
        setProject((p) => ({...p, loopEnabled: !p.loopEnabled}));
        return;
      }
      if (matchKey(shortcuts.stepBack)) {
        e.preventDefault();
        handleStepFrame(-1);
        return;
      }
      if (matchKey(shortcuts.stepForward)) {
        e.preventDefault();
        handleStepFrame(1);
        return;
      }

      switch (e.key) {
        case 'Escape':
          setShowRender(false);
          setShowProps(false);
          setShowCompat(false);
          setShowDesktopHost(false);
          setShowShortcuts(false);
          setShowMulticam(false);
          setShowScripts(false);
          if (isPlaying) handleStop();
          break;
        case 'Delete':
        case 'Backspace':
          handleDeleteSelected(e.shiftKey);
          break;
        case 'F8':
          e.preventDefault();
          setSnapping((s) => !s);
          break;
        case 'F':
          if (e.shiftKey) handleFitTimeline();
          break;
        case 'Home':
          handleSeek(0);
          break;
        case 'End':
          handleSeek(duration);
          break;
        case 'j':
        case 'J':
          setPlaybackRate((r) => (r < 0 ? Math.max(-4, r * 2) : -1));
          setIsPlaying(true);
          break;
        case 'k':
        case 'K':
          setIsPlaying(false);
          setPlaybackRate(1);
          break;
        case 'l':
        case 'L':
          setPlaybackRate((r) => (r > 0 && isPlaying ? Math.min(4, r * 2) : 1));
          setIsPlaying(true);
          break;
        case '?':
          setShowShortcuts(true);
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handlePlayToggle,
    handleStop,
    handleSplitAtCursor,
    handleDeleteSelected,
    handleAddMarker,
    handleFitTimeline,
    handleStepFrame,
    handleSeek,
    handleGroupSelected,
    handleUngroupSelected,
    shortcuts,
    currentTime,
    duration,
    isPlaying,
    notify,
  ]);

  // Splitters
  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      const topH = 68;
      const ratio = clamp((ev.clientY - topH) / Math.max(200, window.innerHeight - topH), 0.30, 0.72);
      setUpperRatio(ratio);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startHorizontalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const onMove = (ev: MouseEvent) => {
      setLeftRatio(clamp(ev.clientX / Math.max(400, window.innerWidth), 0.25, 0.65));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden bg-[#141517] text-[#eaecef] relative"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragFileOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragFileOver(false);
      }}
      onDrop={(e) => {
        setDragFileOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={importInputRef}
        type="file"
        multiple
        accept={SUPPORTED_IMPORT_ACCEPT}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={openProjInputRef}
        type="file"
        accept=".ovp,.json"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={interchangeInputRef}
        type="file"
        accept=".edl,.srt,.xml,.fcpxml,.veg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportInterchangeFile(f);
          e.target.value = '';
        }}
      />

      {/* Top Menu & Toolbar */}
      <MenuBar
        projectName={project.settings.name}
        canUndo={history.length > 0}
        canRedo={future.length > 0}
        snapping={snapping}
        autoRipple={autoRipple}
        toolMode={toolMode}
        hasSelection={selectedClipIds.length > 0}
        isOffline={!isOnline}
        onNewProject={() => {
          commitSnapshot();
          clearProjectDb();
          setProject(createBlankProject('Untitled Project'));
          setSelectedClipIds([]);
          setCurrentTime(0);
          notify('Created blank project');
        }}
        onLoadDemo={() => {
          commitSnapshot();
          setProject(createStarterDemoProject());
          setSelectedClipIds([]);
          setCurrentTime(0);
          notify('Loaded Welcome Demo');
        }}
        onOpenProject={() => openProjInputRef.current?.click()}
        onSaveProject={() => {
          exportProjectJson(project, `${project.settings.name}.ovp`);
          notify('Saved project (.ovp)');
        }}
        onImportMedia={() => importInputRef.current?.click()}
        onRenderAs={() => setShowRender(true)}
        onSnapshot={handleSnapshot}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onSplit={handleSplitAtCursor}
        onDelete={() => handleDeleteSelected(false)}
        onRippleDelete={() => handleDeleteSelected(true)}
        onToggleSnapping={() => setSnapping((s) => !s)}
        onToggleAutoRipple={() => setAutoRipple((r) => !r)}
        onSetToolMode={setToolMode}
        onAddVideoTrack={() => handleAddTrack('video')}
        onAddAudioTrack={() => handleAddTrack('audio')}
        onAddAdjustmentTrack={() => handleAddTrack('adjustment')}
        onAddSubmixTrack={() => handleAddTrack('submix')}
        onImportInterchange={() => interchangeInputRef.current?.click()}
        onGroupSelected={handleGroupSelected}
        onUngroupSelected={handleUngroupSelected}
        onMulticamSync={handleMulticamSync}
        onOpenMulticam={() => setShowMulticam(true)}
        onOpenScripts={() => setShowScripts(true)}
        onAddMarker={handleAddMarker}
        onAddTextEvent={() =>
          handleCreateGenerated('Title Card', {
            kind: 'text',
            primaryColor: 'transparent',
            secondaryColor: '#2b82d9',
            angle: 0,
            textConfig: {
              text: 'Title Text',
              subText: 'Edit in Inspector',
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
          })
        }
        onOpenProperties={() => setShowProps(true)}
        onOpenCompatibility={() => setShowCompat(true)}
        onOpenDesktopHost={() => setShowDesktopHost(true)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onFitTimeline={handleFitTimeline}
        onOpenTab={setActiveTab}
      />

      {/* Upper Dock & Video Preview Split */}
      <div className="flex min-h-0 min-w-0 shrink-0" style={{height: `${upperRatio * 100}%`}}>
        <div className="min-w-0 min-h-0 h-full" style={{width: `${leftRatio * 100}%`}}>
          <DockPanel
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            project={project}
            selectedClip={selectedClip}
            trimmerAsset={trimmerAsset}
            previewCanvas={previewCanvas}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onImportMedia={() => importInputRef.current?.click()}
            onAddAssetToTimeline={(asset, sStart, dur) => handleAddAssetToTimeline(asset, sStart, dur)}
            onDeleteAsset={(assetId) => {
              commitSnapshot();
              setProject((p) => ({
                ...p,
                assets: p.assets.filter((a) => a.id !== assetId),
                clips: p.clips.filter((c) => c.assetId !== assetId),
              }));
            }}
            onSelectTrimmerAsset={setTrimmerAsset}
            onCreateGenerated={handleCreateGenerated}
            onUpdateClip={handleUpdateClip}
            onUpdateColorGrade={handleUpdateColorGrade}
            onAddCustomPlugin={handleAddCustomPlugin}
            onOpenCompatibility={() => setShowCompat(true)}
            onOpenDesktopHost={() => setShowDesktopHost(true)}
            onTrackClipMotion={handleTrackClipMotion}
            onNotify={notify}
          />
        </div>

        {/* Horizontal Resize Splitter */}
        <div
          onMouseDown={startHorizontalResize}
          className="w-[5px] bg-[#25282f] hover:bg-[#2b82d9] cursor-col-resize shrink-0 transition-colors"
        />

        <div className="flex-1 min-w-0 min-h-0 h-full">
          <PreviewPane
            project={project}
            selectedClip={selectedClip}
            toolMode={toolMode}
            currentTime={currentTime}
            duration={duration}
            isPlaying={isPlaying}
            isRecording={isRecording}
            playbackRate={playbackRate}
            previewQuality={previewQuality}
            safeGuides={safeGuides}
            bypassFx={bypassFx}
            timecodeMode={timecodeMode}
            mediaCache={mediaCache}
            ramCachedCount={ramCachedCount}
            onCanvasReady={setPreviewCanvas}
            onPlayToggle={handlePlayToggle}
            onStop={handleStop}
            onSeek={handleSeek}
            onStepFrame={handleStepFrame}
            onToggleLoop={() => setProject((p) => ({...p, loopEnabled: !p.loopEnabled}))}
            onSetLoopIn={() => setProject((p) => ({...p, loopIn: currentTime}))}
            onSetLoopOut={() => setProject((p) => ({...p, loopOut: Math.max(p.loopIn + 0.5, currentTime)}))}
            onSetQuality={setPreviewQuality}
            onSetGuides={setSafeGuides}
            onToggleBypassFx={() => setBypassFx((b) => !b)}
            onToggleTimecodeMode={() => setTimecodeMode((m) => (m === 'smpte' ? 'ms' : 'smpte'))}
            onSnapshot={handleSnapshot}
            onSetToolMode={setToolMode}
            onUpdateClip={handleUpdateClip}
            onToggleRecordVoiceover={handleToggleRecordVoiceover}
            onBuildRamPreview={handleBuildRamPreview}
          />
        </div>
      </div>

      {/* Vertical Resize Splitter */}
      <div
        onMouseDown={startVerticalResize}
        className="h-[5px] bg-[#25282f] hover:bg-[#2b82d9] cursor-row-resize shrink-0 transition-colors"
      />

      {/* Lower Multi-Track Timeline + Master Audio Mixer */}
      <div className="flex flex-1 min-h-0 min-w-0">
        <TimelinePane
          project={project}
          currentTime={currentTime}
          selectedClipIds={selectedClipIds}
          zoomPps={zoomPps}
          snapping={snapping}
          duration={duration}
          onSeek={handleSeek}
          onSelectClips={setSelectedClipIds}
          onUpdateClip={handleUpdateClip}
          onCommitHistory={() => commitSnapshot()}
          onDropAssetOnTrack={handleDropAssetOnTrack}
          onUpdateTrack={handleUpdateTrack}
          onMoveTrack={handleMoveTrack}
          onDeleteTrack={handleDeleteTrack}
          onAddVideoTrack={() => handleAddTrack('video')}
          onAddAudioTrack={() => handleAddTrack('audio')}
          onDeleteMarker={(id) =>
            setProject((p) => ({...p, markers: p.markers.filter((m) => m.id !== id)}))
          }
          onSetZoom={setZoomPps}
          onFitTimeline={handleFitTimeline}
          onSplitAtCursor={handleSplitAtCursor}
          onDeleteSelected={() => handleDeleteSelected(false)}
          onRippleDeleteSelected={() => handleDeleteSelected(true)}
          onDuplicateSelected={handleDuplicateSelected}
          onOpenInspector={() => setActiveTab('inspector')}
          onAddMarkerAtCursor={handleAddMarker}
          sequences={displayedSequences.sequences}
          activeSequenceId={displayedSequences.activeId}
          onSwitchSequence={handleSwitchSequence}
          onCreateSequence={handleCreateSequence}
          onInsertSequenceAsClip={handleInsertSequenceAsClip}
          envelopeKind={envelopeKind}
          onSetEnvelopeKind={setEnvelopeKind}
          toolMode={toolMode}
          onSetToolMode={setToolMode}
          onAddAdjustmentTrack={() => handleAddTrack('adjustment')}
          onAddSubmixTrack={() => handleAddTrack('submix')}
          onGroupSelected={handleGroupSelected}
          onUngroupSelected={handleUngroupSelected}
          onMulticamSync={handleMulticamSync}
          audioLevelSnapshot={audioLevelSnapshot}
        />

        <MasterMixer
          audioEngine={audioEngine}
          isPlaying={isPlaying}
          volumeDb={project.masterVolumeDb}
          muted={project.masterMuted}
          onVolumeChange={(db) => {
            setProject((p) => ({...p, masterVolumeDb: db}));
            audioEngine.updateMasterGain(db, project.masterMuted);
          }}
          onToggleMute={() => {
            setProject((p) => {
              const next = !p.masterMuted;
              audioEngine.updateMasterGain(p.masterVolumeDb, next);
              return {...p, masterMuted: next};
            });
          }}
        />
      </div>

      {/* Drag & Drop File Overlay */}
      {dragFileOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1318]/80 border-2 border-dashed border-[#2b82d9] pointer-events-none">
          <div className="px-6 py-4 rounded bg-[#1c2129] border border-[#3a4557] text-sm font-semibold text-white">
            Drop local video, audio, image, or .ovp project file to import
          </div>
        </div>
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded bg-[#22262e] border border-[#3a414e] shadow-xl text-[12px] text-[#eaf0f8] pointer-events-none">
          {toast}
        </div>
      )}

      {/* Modals */}
      <RenderDialog
        open={showRender}
        project={project}
        duration={duration}
        audioEngine={audioEngine}
        onSnapshot={handleSnapshot}
        onOpenDesktopHost={() => setShowDesktopHost(true)}
        onClose={() => setShowRender(false)}
      />
      <ProjectPropertiesModal
        open={showProps}
        settings={project.settings}
        onSave={(settings) => {
          commitSnapshot();
          setProject((p) => ({...p, settings}));
          notify(`Project set to ${settings.width}×${settings.height} @ ${settings.fps} fps`);
        }}
        onClose={() => setShowProps(false)}
      />
      <NativeDesktopModal
        open={showDesktopHost}
        onClose={() => setShowDesktopHost(false)}
        onNotify={notify}
      />
      <CompatibilityModal open={showCompat} onClose={() => setShowCompat(false)} />
      <MulticamModal
        open={showMulticam}
        project={project}
        currentTime={currentTime}
        isPlaying={isPlaying}
        mediaCache={mediaCache}
        onPlayToggle={handlePlayToggle}
        onSwitchAngle={(trackId, time) => {
          commitSnapshot();
          setProject((prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) =>
              t.type === 'video' ? {...t, muted: t.id !== trackId} : t
            ),
            markers: [
              ...prev.markers,
              {
                id: uid('cam'),
                time,
                label: prev.tracks.find((t) => t.id === trackId)?.name || 'Cam Switch',
                color: '#ef5350',
              },
            ],
          }));
          notify('Switched live camera angle');
        }}
        onClose={() => setShowMulticam(false)}
      />
      <ScriptRunnerModal
        open={showScripts}
        onRunMacro={(id: MacroActionId) => {
          const base = projectRef.current.settings.name.replace(/\s+/g, '-').toLowerCase() || 'vegacut';
          if (id === 'close-gaps') {
            commitSnapshot();
            setProject((prev) => {
              const nextClips: TimelineClip[] = [];
              for (const tr of prev.tracks) {
                const trClips = prev.clips.filter((c) => c.trackId === tr.id).sort((a, b) => a.start - b.start);
                let cursor = 0;
                for (const c of trClips) {
                  nextClips.push({...c, start: cursor});
                  cursor += c.duration;
                }
              }
              return {...prev, clips: nextClips};
            });
            notify('Macro: Closed all timeline gaps');
          } else if (id === 'normalize-audio') {
            commitSnapshot();
            setProject((prev) => ({
              ...prev,
              clips: prev.clips.map((c) => ({...c, volumeDb: 0})),
            }));
            notify('Macro: Normalized all clip gains to 0 dB');
          } else if (id === 'add-beat-markers') {
            commitSnapshot();
            setProject((prev) => {
              const added = [];
              for (let t = 4; t < duration; t += 4) {
                added.push({id: uid('mkr'), time: t, label: `Scene ${Math.round(t / 4)}`, color: '#e6a13c'});
              }
              return {...prev, markers: [...prev.markers, ...added]};
            });
            notify('Macro: Inserted scene markers every 4s');
          } else if (id === 'apply-cinema-grade') {
            commitSnapshot();
            setProject((prev) => ({
              ...prev,
              clips: prev.clips.map((c) =>
                c.type === 'audio'
                  ? c
                  : {
                      ...c,
                      colorGrade: {
                        ...c.colorGrade,
                        enabled: true,
                        contrast: 0.22,
                        saturation: 1.08,
                        temperature: 0.08,
                        shadows: -0.06,
                      },
                    }
              ),
            }));
            notify('Macro: Applied cinema contrast look');
          } else if (id === 'reset-fades') {
            commitSnapshot();
            setProject((prev) => ({
              ...prev,
              clips: prev.clips.map((c) => ({
                ...c,
                fadeIn: 0,
                fadeOut: 0,
                transitionIn: 'none',
                transitionOut: 'none',
              })),
            }));
            notify('Macro: Reset all fades and transitions');
          } else if (id === 'export-bundle') {
            exportProjectJson(projectRef.current, `${base}.ovp`);
            exportEdl(projectRef.current, `${base}.edl`);
            exportFcpxml(projectRef.current, `${base}.fcpxml`);
            exportSrtSubtitles(projectRef.current, `${base}.srt`);
            notify('Macro: Exported .ovp + .edl + .fcpxml + .srt bundle');
          }
        }}
        onClose={() => setShowScripts(false)}
        onNotify={notify}
      />
      <ShortcutsRemapModal
        open={showShortcuts}
        shortcuts={shortcuts}
        onChangeShortcuts={setShortcuts}
        onClose={() => setShowShortcuts(false)}
      />
    </div>
  );
}

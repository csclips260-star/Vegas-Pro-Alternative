import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  FileVideo,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  BROWSER_FALLBACK_STATUS,
  DesktopStatus,
  DiscoveredNativePlugin,
  getDesktopApi,
  WINDOWS_BUILD_GUIDE,
} from '../engine/desktopBridge';
import {downloadBlob} from '../engine/exporter';
import {formatFileSize} from '../utils/timecode';

interface NativeDesktopModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const NativeDesktopModal: React.FC<NativeDesktopModalProps> = ({open, onClose, onNotify}) => {
  const [status, setStatus] = useState<DesktopStatus>(BROWSER_FALLBACK_STATUS);
  const [plugins, setPlugins] = useState<DiscoveredNativePlugin[]>([]);
  const [scanning, setScanning] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [mediaInfo, setMediaInfo] = useState<{path: string; summary: string} | null>(null);
  const [proxyBusy, setProxyBusy] = useState(false);

  const api = getDesktopApi();

  const refreshStatus = async () => {
    if (!api) {
      setStatus(BROWSER_FALLBACK_STATUS);
      return;
    }
    try {
      const s = await api.getStatus();
      setStatus(s);
    } catch {
      setStatus(BROWSER_FALLBACK_STATUS);
    }
  };

  useEffect(() => {
    if (open) {
      refreshStatus();
    }
  }, [open]);

  if (!open) return null;

  const handleScanPlugins = async () => {
    if (!api) return;
    setScanning(true);
    try {
      const list = await api.scanPlugins();
      setPlugins(list);
      onNotify(`Scanned ${list.length} native plugin${list.length === 1 ? '' : 's'}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Plugin scan failed');
    } finally {
      setScanning(false);
    }
  };

  const handlePickFolder = async () => {
    if (!api) return;
    const chosen = await api.pickPluginFolder();
    if (chosen) {
      await refreshStatus();
      onNotify(`Added plugin folder: ${chosen}`);
      handleScanPlugins();
    }
  };

  const handleInspect = async (plg: DiscoveredNativePlugin) => {
    if (!api) return;
    setProbingId(plg.id);
    try {
      const res = await api.inspectPlugin(plg.path);
      setPlugins((prev) =>
        prev.map((p) =>
          p.id === plg.id
            ? {
                ...p,
                status: res.loaded ? 'verified' : 'error',
                entryPoint: res.entryPoint,
                ofxPluginCount: res.ofxPluginCount,
                note: res.note,
              }
            : p
        )
      );
      onNotify(`Verified ${plg.name} (${res.entryPoint})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load plugin binary';
      setPlugins((prev) =>
        prev.map((p) => (p.id === plg.id ? {...p, status: 'error', note: msg} : p))
      );
      onNotify(msg);
    } finally {
      setProbingId(null);
    }
  };

  const handleProbeAndProxy = async (transcode: boolean) => {
    if (!api) return;
    const filePath = await api.pickMediaFile();
    if (!filePath) return;
    setProxyBusy(true);
    try {
      const probe = await api.probeMedia(filePath);
      const fmt = (probe.format as {format_name?: string; duration?: string}) || {};
      const streams = (probe.streams as Array<{codec_name?: string; codec_type?: string; width?: number; height?: number}>) || [];
      const vStream = streams.find((s) => s.codec_type === 'video');
      const aStream = streams.find((s) => s.codec_type === 'audio');
      let summary = `Container: ${fmt.format_name || 'unknown'} · Duration: ${Number(fmt.duration || 0).toFixed(2)}s`;
      if (vStream) summary += ` · Video: ${vStream.codec_name} (${vStream.width}×${vStream.height})`;
      if (aStream) summary += ` · Audio: ${aStream.codec_name}`;

      if (transcode) {
        const res = await api.transcodeProxy(filePath);
        summary += `\nProxy ready: ${res.outputPath}`;
        onNotify('FFmpeg edit proxy created successfully');
      } else {
        onNotify('FFprobe inspected file');
      }
      setMediaInfo({path: filePath, summary});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'FFmpeg operation failed');
    } finally {
      setProxyBusy(false);
    }
  };

  const handleDownloadGuide = () => {
    downloadBlob(new Blob([WINDOWS_BUILD_GUIDE], {type: 'text/markdown;charset=utf-8'}), 'README-WINDOWS.md');
    onNotify('Downloaded README-WINDOWS.md');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-3xl rounded-md bg-[#1c1e22] border border-[#353b46] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#22252b] border-b border-[#303640]">
          <div>
            <h2 className="text-sm font-semibold text-white">Windows Desktop Wrapper — FFmpeg &amp; Native Plugins</h2>
            <p className="text-[11px] text-[#8d96a5]">
              Electron + C++17 host bridge for .ofx, .vst3, .vst, .dll plugins and proprietary codecs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[#9aa1ad] hover:bg-[#2f3540] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4 space-y-4 text-xs">
          {/* Runtime Mode Banner */}
          <div className="p-3 rounded bg-[#14171c] border border-[#2d333d] flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-[#eaecef]">
                {status.isDesktop ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#3eb37a]" />
                    <span>Electron Desktop Runtime Connected ({status.platform} / {status.arch})</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-4 h-4 text-[#4ea1f3]" />
                    <span>Browser Preview Mode — Desktop Shell Ready to Package for Windows</span>
                  </>
                )}
              </div>
              <p className="text-[11px] text-[#9aa3b2] leading-relaxed">
                {status.isDesktop
                  ? 'Native FFmpeg probing, hardware encoding, and local Windows OFX/VST3 DLL scanning are active.'
                  : 'All Electron wrapper files (electron/main.cjs, preload.cjs, electron-builder.json) and the C++17 plugin host (native-host/src/main.cpp) are included in this project. Build on Windows to enable live .ofx/.vst3 DLL loading and FFmpeg codecs.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadGuide}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Build Guide
            </button>
          </div>

          {/* FFmpeg & Native Host Status Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded bg-[#17191e] border border-[#2b3038] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold text-[#dce2eb]">
                  <FileVideo className="w-3.5 h-3.5 text-[#4ea1f3]" />
                  <span>FFmpeg &amp; FFprobe Engine</span>
                </div>
                <span className={`text-[10px] font-mono ${status.ffmpegAvailable ? 'text-[#4ade80]' : 'text-[#8e97a8]'}`}>
                  {status.ffmpegAvailable ? 'Available' : 'Desktop Required'}
                </span>
              </div>
              <div className="text-[11px] text-[#8d96a5] font-mono truncate">
                {status.ffmpegAvailable ? status.ffmpegVersion : 'Place ffmpeg.exe & ffprobe.exe in resources/bin/'}
              </div>
              {status.hwEncoders.length > 0 && (
                <div className="text-[10px] text-[#a9b4c4]">
                  Encoders: {status.hwEncoders.join(' · ')}
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={!status.isDesktop || !status.ffprobeAvailable || proxyBusy}
                  onClick={() => handleProbeAndProxy(false)}
                  className="px-2.5 py-1 rounded bg-[#252a32] hover:bg-[#303642] border border-[#353b46] text-[11px] text-[#dce2eb] disabled:opacity-40 cursor-pointer"
                >
                  Probe Codec
                </button>
                <button
                  type="button"
                  disabled={!status.isDesktop || !status.ffmpegAvailable || proxyBusy}
                  onClick={() => handleProbeAndProxy(true)}
                  className="px-2.5 py-1 rounded bg-[#252a32] hover:bg-[#303642] border border-[#353b46] text-[11px] text-[#dce2eb] disabled:opacity-40 cursor-pointer"
                >
                  {proxyBusy ? 'Transcoding...' : 'Create Edit Proxy'}
                </button>
              </div>
              {mediaInfo && (
                <div className="p-2 rounded bg-[#111317] border border-[#2a2f38] text-[10px] font-mono text-[#c5cedd] whitespace-pre-wrap break-all">
                  {mediaInfo.summary}
                </div>
              )}
            </div>

            <div className="p-3 rounded bg-[#17191e] border border-[#2b3038] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-semibold text-[#dce2eb]">
                  <Cpu className="w-3.5 h-3.5 text-[#e6a13c]" />
                  <span>Native Plugin Host (C++17)</span>
                </div>
                <span className={`text-[10px] font-mono ${status.pluginHostReady ? 'text-[#4ade80]' : 'text-[#8e97a8]'}`}>
                  {status.pluginHostReady ? 'Running' : status.pluginHostAvailable ? 'Built (Idle)' : 'Build on Win'}
                </span>
              </div>
              <div className="text-[11px] text-[#8d96a5]">
                Probes Win32 <span className="font-mono text-[#cfd5df]">LoadLibraryExW</span> entry points for OpenFX (<span className="font-mono">OfxGetNumberOfPlugins</span>), VST3 (<span className="font-mono">GetPluginFactory</span>), and VST2 (<span className="font-mono">VSTPluginMain</span>).
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-[#9aa3b2]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#3eb37a] shrink-0" />
                <span>Sandboxed IPC · Strict folder allowlist · No shell execution</span>
              </div>
            </div>
          </div>

          {/* Plugin Folders & Scanner */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#eaecef]">
                Windows Plugin Search Directories (.ofx / .vst3 / .vst / .dll)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!status.isDesktop}
                  onClick={handlePickFolder}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#252a32] hover:bg-[#303642] border border-[#353b46] text-[11px] text-[#dce2eb] disabled:opacity-40 cursor-pointer"
                >
                  <FolderOpen className="w-3 h-3" />
                  Add Folder
                </button>
                <button
                  type="button"
                  disabled={!status.isDesktop || scanning}
                  onClick={handleScanPlugins}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-[11px] font-medium text-white disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${scanning ? 'animate-spin' : ''}`} />
                  Scan Plugins
                </button>
              </div>
            </div>

            <div className="p-2 rounded bg-[#131519] border border-[#282d35] space-y-1 font-mono text-[10px] text-[#8d96a5]">
              {status.pluginDirs.map((d) => (
                <div key={d} className="truncate">{d}</div>
              ))}
            </div>

            {/* Discovered Plugin List */}
            {plugins.length > 0 && (
              <div className="border border-[#2b3038] rounded overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[#23272f] text-[10px] text-[#9aa1ad]">
                    <tr>
                      <th className="p-2 border-b border-[#2d323b]">Plugin</th>
                      <th className="p-2 border-b border-[#2d323b]">Format</th>
                      <th className="p-2 border-b border-[#2d323b]">Size</th>
                      <th className="p-2 border-b border-[#2d323b]">Status</th>
                      <th className="p-2 border-b border-[#2d323b] text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plugins.map((p) => (
                      <tr key={p.id} className="border-b border-[#262b33] last:border-b-0">
                        <td className="p-2">
                          <div className="font-medium text-[#e4e9f2]">{p.name}</div>
                          <div className="text-[10px] font-mono text-[#7a8290] truncate max-w-[260px]">{p.path}</div>
                        </td>
                        <td className="p-2 font-mono text-[#b5bcc7]">{p.format}</td>
                        <td className="p-2 font-mono tabular-nums text-[#8d96a5]">
                          {p.isBundle ? 'Bundle' : p.size ? formatFileSize(p.size) : '—'}
                        </td>
                        <td className="p-2">
                          {p.status === 'verified' ? (
                            <span className="inline-flex items-center gap-1 text-[#4ade80]">
                              <CheckCircle2 className="w-3 h-3" /> {p.entryPoint}
                            </span>
                          ) : p.status === 'error' ? (
                            <span className="inline-flex items-center gap-1 text-[#ff9090]" title={p.note}>
                              <AlertCircle className="w-3 h-3" /> Error
                            </span>
                          ) : (
                            <span className="text-[#8d96a5]">Discovered</span>
                          )}
                        </td>
                        <td className="p-2 text-right">
                          <button
                            type="button"
                            disabled={probingId === p.id}
                            onClick={() => handleInspect(p)}
                            className="px-2 py-0.5 rounded bg-[#2a313c] hover:bg-[#2b82d9] text-[10px] text-white disabled:opacity-40 cursor-pointer"
                          >
                            {probingId === p.id ? 'Probing...' : 'Probe DLL'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Windows Quick Build Commands */}
          <div className="p-3 rounded bg-[#131519] border border-[#2a2f38] space-y-1.5">
            <div className="text-[11px] font-semibold text-[#dce2eb]">Windows Build Commands</div>
            <pre className="font-mono text-[10px] text-[#a9c8ea] overflow-x-auto leading-relaxed">
{`npm install -D electron electron-builder
npm run native-host:build
npm run build
npm run electron:build`}
            </pre>
            <div className="text-[10px] text-[#7c8492]">
              Outputs <span className="font-mono text-[#c5cbd6]">release/VegaCut Studio Setup.exe</span> and a portable x64 executable with bundled FFmpeg and native plugin host support.
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-4 py-2.5 bg-[#202328] border-t border-[#303640]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[#2b82d9] hover:bg-[#3b93ea] text-xs font-semibold text-white cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

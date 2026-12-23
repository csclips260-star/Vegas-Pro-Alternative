'use strict';

const {contextBridge, ipcRenderer, webUtils} = require('electron');

// Strict, allowlisted desktop IPC surface (zero raw fs or child_process exposure)
contextBridge.exposeInMainWorld('vegacutDesktop', {
  isDesktop: true,
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file) || '';
      }
    } catch {
      // ignore if file object is synthetic or unsupported
    }
    return '';
  },
  getStatus: () => ipcRenderer.invoke('desktop:get-status'),
  pickPluginFolder: () => ipcRenderer.invoke('desktop:pick-plugin-folder'),
  scanPlugins: (extraDirs) => ipcRenderer.invoke('desktop:scan-plugins', Array.isArray(extraDirs) ? extraDirs : []),
  inspectPlugin: (pluginPath) => ipcRenderer.invoke('desktop:inspect-plugin', String(pluginPath || '')),
  pickMediaFile: () => ipcRenderer.invoke('desktop:pick-media-file'),
  probeMedia: (filePath) => ipcRenderer.invoke('desktop:probe-media', String(filePath || '')),
  transcodeProxy: (inputPath) => ipcRenderer.invoke('desktop:transcode-proxy', String(inputPath || '')),
  ffmpegExport: (req) => ipcRenderer.invoke('desktop:ffmpeg-export', req),
  ffmpegRenderTimeline: (req) => ipcRenderer.invoke('desktop:ffmpeg-render-timeline', req),
});

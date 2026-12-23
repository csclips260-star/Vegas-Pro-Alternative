'use strict';

const {app, BrowserWindow, dialog, ipcMain, shell} = require('electron');
const path = require('path');
const fs = require('fs');
const {spawn} = require('child_process');
const readline = require('readline');

let mainWindow = null;
let pluginHostProc = null;
let pluginHostSeq = 1;
const pendingHostCalls = new Map();

const ALLOWED_PLUGIN_EXTS = new Set(['.ofx', '.vst3', '.vst', '.dll']);
const ALLOWED_CODEC_PRESETS = new Map([
  ['prores-422-hq', {ext: 'mov', videoArgs: ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le'], audioArgs: ['-c:a', 'pcm_s24le']}],
  ['prores-4444', {ext: 'mov', videoArgs: ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le'], audioArgs: ['-c:a', 'pcm_s24le']}],
  ['dnxhr-sq', {ext: 'mov', videoArgs: ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_sq', '-pix_fmt', 'yuv422p'], audioArgs: ['-c:a', 'pcm_s24le']}],
  ['h264-nvenc', {ext: 'mp4', videoArgs: ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'aac', '-b:a', '256k']}],
  ['h264-x264', {ext: 'mp4', videoArgs: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'aac', '-b:a', '256k']}],
  ['hevc-nvenc', {ext: 'mp4', videoArgs: ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'aac', '-b:a', '256k']}],
  ['hevc-x265', {ext: 'mp4', videoArgs: ['-c:v', 'libx265', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'aac', '-b:a', '256k']}],
  ['av1-svt', {ext: 'mkv', videoArgs: ['-c:v', 'libsvtav1', '-preset', '6', '-crf', '26'], audioArgs: ['-c:a', 'libopus', '-b:a', '192k']}],
  ['mpeg2-dvd', {ext: 'mpg', videoArgs: ['-target', 'ntsc-dvd', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'ac3', '-b:a', '192k', '-ar', '48000']}],
  ['bluray-h264', {ext: 'm2ts', videoArgs: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-bluray-compat', '1', '-pix_fmt', 'yuv420p'], audioArgs: ['-c:a', 'ac3', '-b:a', '448k', '-ar', '48000']}],
  ['flac-lossless', {ext: 'flac', videoArgs: ['-vn'], audioArgs: ['-c:a', 'flac', '-sample_fmt', 's32']}],
  ['bwf-wav', {ext: 'wav', videoArgs: ['-vn'], audioArgs: ['-c:a', 'pcm_s24le']}],
]);

// User-approved plugin root directories (populated with Windows defaults + user folder picker)
const approvedPluginRoots = new Set();

function getDefaultPluginDirs() {
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return [
      path.join(pf, 'Common Files', 'OFX', 'Plugins'),
      path.join(pf, 'Common Files', 'VST3'),
      path.join(pf, 'VSTPlugins'),
      path.join(pf, 'Steinberg', 'VSTPlugins'),
      path.join(pf86, 'Common Files', 'OFX', 'Plugins'),
      path.join(pf86, 'Common Files', 'VST3'),
      path.join(pf86, 'VSTPlugins'),
    ];
  }
  if (process.platform === 'darwin') {
    return ['/Library/OFX/Plugins', '/Library/Audio/Plug-Ins/VST3', '/Library/Audio/Plug-Ins/VST'];
  }
  return ['/usr/OFX/Plugins', '/usr/lib/vst3', '/usr/lib/vst'];
}

for (const d of getDefaultPluginDirs()) {
  approvedPluginRoots.add(path.resolve(d));
}

function getBundledBinaryPath(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const candidates = [
    path.join(process.resourcesPath || '', 'bin', exe),
    path.join(__dirname, '..', 'resources', 'bin', exe),
    path.join(__dirname, '..', 'native-host', 'build', 'Release', exe),
    path.join(__dirname, '..', 'native-host', 'build', exe),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return exe; // fallback to PATH lookup
}

function runCommandSafe(binary, args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const proc = spawn(binary, args, {
      shell: false,
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          proc.kill();
        } catch {
          // ignore
        }
        reject(new Error(`Process timed out: ${path.basename(binary)}`));
      }
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    proc.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({code, stdout, stderr});
      }
    });
  });
}

function isSafeAbsolutePath(p) {
  if (typeof p !== 'string' || p.length === 0 || p.includes('\0')) return false;
  if (p.trimStart().startsWith('-')) return false;
  return path.isAbsolute(p);
}

function isInsideApprovedRoots(targetPath) {
  let resolved = path.resolve(targetPath);
  const isWin = process.platform === 'win32';
  if (isWin) resolved = resolved.toLowerCase();
  for (const root of approvedPluginRoots) {
    let r = path.resolve(root);
    if (isWin) r = r.toLowerCase();
    if (resolved === r || resolved.startsWith(r + path.sep)) return true;
  }
  return false;
}

// ---------- Native C++ Plugin Host (stdio JSON-lines) ----------
function ensurePluginHost() {
  if (pluginHostProc && !pluginHostProc.killed) return pluginHostProc;
  const hostExe = getBundledBinaryPath('vegacut-plugin-host');
  if (!path.isAbsolute(hostExe) || !fs.existsSync(hostExe)) {
    return null;
  }

  pluginHostProc = spawn(hostExe, [], {
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const rl = readline.createInterface({input: pluginHostProc.stdout});
  rl.on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      const entry = pendingHostCalls.get(msg.id);
      if (entry) {
        pendingHostCalls.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'Native plugin host error'));
      }
    } catch {
      // ignore non-JSON diagnostic lines
    }
  });

  if (pluginHostProc.stdin) {
    pluginHostProc.stdin.on('error', () => {
      // Prevent unhandled EPIPE if host exits before write finishes
    });
  }

  pluginHostProc.on('exit', () => {
    pendingHostCalls.forEach((entry) => {
      clearTimeout(entry.timer);
      entry.reject(new Error('Native plugin host exited unexpectedly.'));
    });
    pendingHostCalls.clear();
    pluginHostProc = null;
  });

  return pluginHostProc;
}

function callPluginHost(method, params = {}, timeoutMs = 12000) {
  const proc = ensurePluginHost();
  if (!proc) {
    return Promise.reject(
      new Error('vegacut-plugin-host.exe is not built yet. Run npm run native-host:build on Windows.')
    );
  }
  const id = pluginHostSeq++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingHostCalls.delete(id);
      reject(new Error(`Plugin host timeout for ${method}`));
    }, timeoutMs);
    pendingHostCalls.set(id, {resolve, reject, timer});
    try {
      proc.stdin.write(`${JSON.stringify({id, method, params})}\n`);
    } catch (err) {
      pendingHostCalls.delete(id);
      clearTimeout(timer);
      reject(err);
    }
  });
}

// ---------- Window Creation ----------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#141517',
    title: 'VegaCut Studio',
    icon: path.join(__dirname, '..', 'dist', 'pwa-512x512.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(devUrl)) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({url}) => {
    if (url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return {action: 'deny'};
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (pluginHostProc) {
    try {
      pluginHostProc.kill();
    } catch {
      // ignore
    }
  }
  if (process.platform !== 'darwin') app.quit();
});

// ---------- Plugin Directory Scanner ----------
function walkPlugins(dir, maxDepth, results, seen, depth = 0) {
  if (depth > maxDepth || !fs.existsSync(dir)) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, {withFileTypes: true});
  } catch {
    return;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const ext = path.extname(entry.name).toLowerCase();

    // Handle OFX / VST3 bundles (directories ending in .ofx.bundle or .vst3)
    if (entry.isDirectory()) {
      if (ext === '.vst3' || entry.name.toLowerCase().endsWith('.ofx.bundle')) {
        if (!seen.has(full)) {
          seen.add(full);
          const format = ext === '.vst3' ? 'VST3' : 'OFX';
          results.push({
            id: `${format.toLowerCase()}_${Buffer.from(full).toString('base64url').slice(0, 16)}`,
            name: entry.name.replace(/\.ofx\.bundle$|\.vst3$/i, ''),
            fileName: entry.name,
            path: full,
            format,
            kind: format === 'OFX' ? 'video' : 'audio',
            isBundle: true,
            status: 'discovered',
          });
        }
        continue;
      }
      walkPlugins(full, maxDepth, results, seen, depth + 1);
      continue;
    }

    if (ALLOWED_PLUGIN_EXTS.has(ext) && !seen.has(full)) {
      seen.add(full);
      const format = ext === '.ofx' ? 'OFX' : ext === '.vst3' ? 'VST3' : ext === '.vst' ? 'VST2' : 'DLL';
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        size = 0;
      }
      results.push({
        id: `${format.toLowerCase()}_${Buffer.from(full).toString('base64url').slice(0, 16)}`,
        name: path.basename(entry.name, ext),
        fileName: entry.name,
        path: full,
        format,
        kind: format === 'OFX' ? 'video' : 'audio',
        isBundle: false,
        size,
        status: 'discovered',
      });
    }
  }
}

// ---------- IPC Handlers ----------
function registerIpcHandlers() {
  ipcMain.handle('desktop:get-status', async () => {
    const ffmpegBin = getBundledBinaryPath('ffmpeg');
    const ffprobeBin = getBundledBinaryPath('ffprobe');
    const hostExe = getBundledBinaryPath('vegacut-plugin-host');

    let ffmpegAvailable = false;
    let ffmpegVersion = '';
    const hwEncoders = [];

    try {
      const ver = await runCommandSafe(ffmpegBin, ['-version'], 6000);
      if (ver.code === 0) {
        ffmpegAvailable = true;
        ffmpegVersion = (ver.stdout.split('\n')[0] || '').trim();
        const enc = await runCommandSafe(ffmpegBin, ['-hide_banner', '-encoders'], 6000);
        if (enc.code === 0) {
          for (const id of ['h264_nvenc', 'hevc_nvenc', 'h264_qsv', 'h264_amf', 'prores_ks', 'dnxhd', 'libsvtav1', 'libx264', 'libx265']) {
            if (enc.stdout.includes(id)) hwEncoders.push(id);
          }
        }
      }
    } catch {
      ffmpegAvailable = false;
    }

    let ffprobeAvailable = false;
    try {
      const p = await runCommandSafe(ffprobeBin, ['-version'], 4000);
      ffprobeAvailable = p.code === 0;
    } catch {
      ffprobeAvailable = false;
    }

    const hostAvailable = path.isAbsolute(hostExe) && fs.existsSync(hostExe);
    let hostPing = null;
    if (hostAvailable) {
      try {
        hostPing = await callPluginHost('ping', {}, 4000);
      } catch {
        hostPing = null;
      }
    }

    return {
      isDesktop: true,
      platform: process.platform,
      arch: process.arch,
      ffmpegAvailable,
      ffmpegVersion,
      ffprobeAvailable,
      hwEncoders,
      pluginHostAvailable: hostAvailable,
      pluginHostReady: !!hostPing,
      pluginDirs: Array.from(approvedPluginRoots),
      supportedExportPresets: Array.from(ALLOWED_CODEC_PRESETS.keys()),
    };
  });

  ipcMain.handle('desktop:pick-plugin-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Windows OFX / VST3 / DLL Plugin Folder',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const chosen = path.resolve(res.filePaths[0]);
    approvedPluginRoots.add(chosen);
    return chosen;
  });

  ipcMain.handle('desktop:scan-plugins', async (_evt, extraDirs = []) => {
    const results = [];
    const seen = new Set();
    const dirs = [...approvedPluginRoots];
    if (Array.isArray(extraDirs)) {
      for (const d of extraDirs) {
        if (isSafeAbsolutePath(d) && isInsideApprovedRoots(d)) {
          dirs.push(path.resolve(d));
        }
      }
    }
    for (const dir of dirs) {
      walkPlugins(dir, 4, results, seen, 0);
    }
    return results.slice(0, 500);
  });

  ipcMain.handle('desktop:inspect-plugin', async (_evt, pluginPath) => {
    if (!isSafeAbsolutePath(pluginPath) || !isInsideApprovedRoots(pluginPath)) {
      throw new Error('Plugin path must reside inside an approved plugin folder.');
    }
    const ext = path.extname(pluginPath).toLowerCase();
    let isBundle = false;
    try {
      isBundle = fs.statSync(pluginPath).isDirectory();
    } catch {
      throw new Error('Plugin file or bundle is not accessible.');
    }
    if (!isBundle && !ALLOWED_PLUGIN_EXTS.has(ext)) {
      throw new Error('Unsupported plugin file extension.');
    }
    return await callPluginHost('inspect', {path: path.resolve(pluginPath)});
  });

  ipcMain.handle('desktop:pick-media-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Proprietary Media File for FFmpeg Probe / Proxy',
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('desktop:probe-media', async (_evt, filePath) => {
    if (!isSafeAbsolutePath(filePath) || !fs.existsSync(filePath)) {
      throw new Error('Invalid media file path.');
    }
    const ffprobeBin = getBundledBinaryPath('ffprobe');
    const res = await runCommandSafe(
      ffprobeBin,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      15000
    );
    if (res.code !== 0) {
      throw new Error(res.stderr || 'ffprobe failed to inspect media file.');
    }
    return JSON.parse(res.stdout);
  });

  ipcMain.handle('desktop:transcode-proxy', async (_evt, inputPath) => {
    if (!isSafeAbsolutePath(inputPath) || !fs.existsSync(inputPath)) {
      throw new Error('Invalid input media path.');
    }
    const proxyDir = path.join(app.getPath('userData'), 'proxies');
    fs.mkdirSync(proxyDir, {recursive: true});
    const base = path.basename(inputPath, path.extname(inputPath)).replace(/[^a-zA-Z0-9_-]/g, '_');
    const outputPath = path.join(proxyDir, `${base}_${Date.now()}.mp4`);
    const ffmpegBin = getBundledBinaryPath('ffmpeg');

    const res = await runCommandSafe(
      ffmpegBin,
      [
        '-y',
        '-i', inputPath,
        '-vf', 'scale=1280:-2',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart',
        outputPath,
      ],
      600000
    );

    if (res.code !== 0) {
      throw new Error(res.stderr || 'FFmpeg proxy transcode failed.');
    }
    return {outputPath};
  });

  ipcMain.handle('desktop:ffmpeg-export', async (_evt, req) => {
    const presetKey = req && typeof req.presetId === 'string' ? req.presetId : '';
    const preset = ALLOWED_CODEC_PRESETS.get(presetKey);
    if (!preset) {
      throw new Error('Unknown FFmpeg export preset.');
    }
    if (!req || !isSafeAbsolutePath(req.inputPath) || !fs.existsSync(req.inputPath)) {
      throw new Error('Invalid FFmpeg input file path.');
    }

    const saveRes = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Native Master via FFmpeg',
      defaultPath: `${(req.fileName || 'vegacut-master').replace(/[^a-zA-Z0-9_-]/g, '-')}.${preset.ext}`,
      filters: [{name: preset.ext.toUpperCase(), extensions: [preset.ext]}],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return {canceled: true};
    }

    const args = ['-y', '-i', path.resolve(req.inputPath)];
    if (Number.isFinite(req.width) && Number.isFinite(req.height) && preset.videoArgs[0] !== '-vn' && presetKey !== 'mpeg2-dvd') {
      const w = Math.max(160, Math.min(7680, Math.round(req.width / 2) * 2));
      const h = Math.max(90, Math.min(4320, Math.round(req.height / 2) * 2));
      args.push('-vf', `scale=${w}:${h}`);
    }
    if (Number.isFinite(req.fps) && preset.videoArgs[0] !== '-vn' && presetKey !== 'mpeg2-dvd') {
      args.push('-r', String(Math.max(12, Math.min(120, req.fps))));
    }
    if (Number.isFinite(req.bitrateMbps) && req.bitrateMbps > 0 && presetKey.includes('nvenc')) {
      args.push('-b:v', `${Math.max(1, Math.min(200, Math.round(req.bitrateMbps)))}M`);
    }
    args.push(...preset.videoArgs, ...preset.audioArgs, path.resolve(saveRes.filePath));

    const ffmpegBin = getBundledBinaryPath('ffmpeg');
    const res = await runCommandSafe(ffmpegBin, args, 1800000);
    if (res.code !== 0) {
      throw new Error(res.stderr || 'FFmpeg export failed.');
    }
    return {canceled: false, outputPath: saveRes.filePath};
  });

  // Multi-track edited timeline render via FFmpeg filter_complex (shell: false, strict validation)
  ipcMain.handle('desktop:ffmpeg-render-timeline', async (_evt, req) => {
    const presetKey = req && typeof req.presetId === 'string' ? req.presetId : '';
    const preset = ALLOWED_CODEC_PRESETS.get(presetKey);
    if (!preset) {
      throw new Error('Unknown FFmpeg export preset.');
    }
    if (!req || !Array.isArray(req.clips) || req.clips.length === 0) {
      throw new Error('Timeline has no local media clips to render.');
    }

    const validClips = [];
    const ffprobeBin = getBundledBinaryPath('ffprobe');
    for (const raw of req.clips.slice(0, 64)) {
      if (!raw || !isSafeAbsolutePath(raw.path) || !fs.existsSync(raw.path)) continue;
      const resolvedPath = path.resolve(raw.path);

      // Probe actual audio/video streams so silent B-roll or screen recordings never crash FFmpeg
      let hasVideo = raw.type !== 'audio';
      let hasAudio = raw.type === 'audio';
      try {
        const probeRes = await runCommandSafe(
          ffprobeBin,
          ['-v', 'quiet', '-print_format', 'json', '-show_entries', 'stream=codec_type', resolvedPath],
          8000
        );
        if (probeRes.code === 0 && probeRes.stdout) {
          const parsed = JSON.parse(probeRes.stdout);
          const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
          hasVideo = streams.some((s) => s.codec_type === 'video');
          hasAudio = streams.some((s) => s.codec_type === 'audio');
        }
      } catch {
        // fallback to declared clip type if ffprobe is unavailable
      }

      const speed = Math.max(0.25, Math.min(4, Number(raw.speed) || 1));
      validClips.push({
        path: resolvedPath,
        type: raw.type === 'audio' ? 'audio' : 'video',
        hasVideo,
        hasAudio,
        start: Math.max(0, Math.min(86400, Number(raw.start) || 0)),
        duration: Math.max(0.1, Math.min(86400, Number(raw.duration) || 1)),
        sourceStart: Math.max(0, Math.min(86400, Number(raw.sourceStart) || 0)),
        volumeDb: Math.max(-60, Math.min(18, Number(raw.volumeDb) || 0)),
        muted: Boolean(raw.muted),
        speed,
        reversed: Boolean(raw.reversed),
        opticalFlow: Boolean(raw.opticalFlow),
        opacity: Math.max(0, Math.min(1, raw.opacity === undefined ? 1 : Number(raw.opacity))),
        brightness: Math.max(-1, Math.min(1, Number(raw.brightness) || 0)),
        contrast: Math.max(0, Math.min(3, raw.contrast === undefined ? 1 : Number(raw.contrast))),
        saturation: Math.max(0, Math.min(3, raw.saturation === undefined ? 1 : Number(raw.saturation))),
      });
    }
    if (validClips.length === 0) {
      throw new Error('No accessible local media files were found on the timeline.');
    }

    const saveRes = await dialog.showSaveDialog(mainWindow, {
      title: 'Render Multi-Track Timeline via FFmpeg',
      defaultPath: `${String(req.fileName || 'vegacut-master').replace(/[^a-zA-Z0-9_-]/g, '-')}.${preset.ext}`,
      filters: [{name: preset.ext.toUpperCase(), extensions: [preset.ext]}],
    });
    if (saveRes.canceled || !saveRes.filePath) {
      return {canceled: true};
    }

    const w = Math.max(160, Math.min(7680, Math.round((Number(req.width) || 1920) / 2) * 2));
    const h = Math.max(90, Math.min(4320, Math.round((Number(req.height) || 1080) / 2) * 2));
    const fps = Math.max(12, Math.min(120, Number(req.fps) || 30));
    const totalDur = Math.max(
      0.5,
      Math.min(86400, Number(req.duration) || Math.max(...validClips.map((c) => c.start + c.duration)))
    );

    const isAudioOnly = preset.videoArgs[0] === '-vn';
    const args = ['-y'];

    if (!isAudioOnly) {
      args.push('-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}:r=${fps}:d=${totalDur.toFixed(3)}`);
    } else {
      args.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${totalDur.toFixed(3)}`);
    }

    for (const c of validClips) {
      args.push('-i', c.path);
    }

    const buildAtempoChain = (spd) => {
      const parts = [];
      let rem = spd;
      while (rem > 2.0) {
        parts.push('atempo=2.0');
        rem /= 2.0;
      }
      while (rem < 0.5) {
        parts.push('atempo=0.5');
        rem /= 0.5;
      }
      if (Math.abs(rem - 1.0) > 0.01) parts.push(`atempo=${rem.toFixed(4)}`);
      return parts;
    };

    const filters = [];
    let lastVideoLabel = '[0:v]';
    const audioLabels = [];

    validClips.forEach((c, idx) => {
      const inputIdx = idx + 1;
      const srcSpan = c.duration * c.speed;
      const trimEnd = (c.sourceStart + srcSpan).toFixed(3);
      const startSec = c.start.toFixed(3);
      const endSec = (c.start + c.duration).toFixed(3);

      if (!isAudioOnly && c.type === 'video' && c.hasVideo) {
        const vLbl = `v${idx}`;
        const ovLbl = `ov${idx}`;
        const vChain = [
          `trim=start=${c.sourceStart.toFixed(3)}:end=${trimEnd}`,
          'setpts=PTS-STARTPTS',
        ];
        if (c.reversed) vChain.push('reverse');
        if (Math.abs(c.speed - 1) > 0.01) vChain.push(`setpts=${(1 / c.speed).toFixed(4)}*PTS`);
        if (c.opticalFlow && c.speed < 0.99) {
          vChain.push(`minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
        }
        vChain.push(`setpts=PTS+${startSec}/TB`);
        vChain.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease`);
        vChain.push(`pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`);
        if (Math.abs(c.brightness) > 0.01 || Math.abs(c.contrast - 1) > 0.01 || Math.abs(c.saturation - 1) > 0.01) {
          vChain.push(`eq=brightness=${c.brightness.toFixed(3)}:contrast=${c.contrast.toFixed(3)}:saturation=${c.saturation.toFixed(3)}`);
        }
        if (c.opacity < 0.995) {
          vChain.push(`format=rgba,colorchannelmixer=aa=${c.opacity.toFixed(3)}`);
        }
        filters.push(`[${inputIdx}:v]${vChain.join(',')}[${vLbl}]`);
        filters.push(
          `${lastVideoLabel}[${vLbl}]overlay=eof_action=pass:enable='between(t,${startSec},${endSec})'[${ovLbl}]`
        );
        lastVideoLabel = `[${ovLbl}]`;
      }

      if (!c.muted && c.hasAudio) {
        const gainLin = Math.pow(10, c.volumeDb / 20).toFixed(4);
        const delayMs = Math.round(c.start * 1000);
        const aLbl = `a${idx}`;
        const aChain = [
          `atrim=start=${c.sourceStart.toFixed(3)}:end=${trimEnd}`,
          'asetpts=PTS-STARTPTS',
        ];
        if (c.reversed) aChain.push('areverse');
        aChain.push(...buildAtempoChain(c.speed));
        aChain.push(`volume=${gainLin}`);
        aChain.push(`adelay=${delayMs}|${delayMs}`);
        filters.push(`[${inputIdx}:a]${aChain.join(',')}[${aLbl}]`);
        audioLabels.push(`[${aLbl}]`);
      }
    });

    if (audioLabels.length === 0) {
      filters.push(`anullsrc=r=48000:cl=stereo:d=${totalDur.toFixed(3)}[aout]`);
    } else if (audioLabels.length === 1) {
      filters.push(`${audioLabels[0]}apad=whole_dur=${totalDur.toFixed(3)}[aout]`);
    } else {
      filters.push(`${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0,apad=whole_dur=${totalDur.toFixed(3)}[aout]`);
    }

    args.push('-filter_complex', filters.join(';'));
    if (!isAudioOnly) {
      args.push('-map', lastVideoLabel, '-map', '[aout]');
      if (presetKey !== 'mpeg2-dvd') {
        args.push('-r', String(fps));
      }
    } else {
      args.push('-map', '[aout]');
    }
    if (Number.isFinite(req.bitrateMbps) && req.bitrateMbps > 0 && presetKey.includes('nvenc')) {
      args.push('-b:v', `${Math.max(1, Math.min(200, Math.round(req.bitrateMbps)))}M`);
    }
    args.push('-t', totalDur.toFixed(3), ...preset.videoArgs, ...preset.audioArgs, path.resolve(saveRes.filePath));

    const ffmpegBin = getBundledBinaryPath('ffmpeg');
    const res = await runCommandSafe(ffmpegBin, args, 1800000);
    if (res.code !== 0) {
      throw new Error(res.stderr || 'FFmpeg multi-track timeline render failed.');
    }
    return {canceled: false, outputPath: saveRes.filePath};
  });
}

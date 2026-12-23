import {AudioFxInstance, EditorProject} from '../types/editor';
import {clamp, dbToGain, getFadeMultiplier} from '../utils/timecode';

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  panner: StereoPannerNode;
  clipId: string;
}

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const k = Math.max(0, amount) * 3;
  const n = 256;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = k === 0 ? x : ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function buildFxChain(
  ctx: BaseAudioContext,
  input: AudioNode,
  output: AudioNode,
  fxList: AudioFxInstance[]
) {
  let cursor: AudioNode = input;
  for (const fx of fxList) {
    if (!fx.enabled) continue;
    const p = fx.params;
    if (fx.type === 'eq') {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 120;
      low.gain.value = Number(p.lowGain || 0);

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;
      mid.gain.value = Number(p.midGain || 0);

      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 6000;
      high.gain.value = Number(p.highGain || 0);

      cursor.connect(low);
      low.connect(mid);
      mid.connect(high);
      cursor = high;
    } else if (fx.type === 'compressor') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = clamp(Number(p.threshold ?? -18), -100, 0);
      comp.ratio.value = clamp(Number(p.ratio ?? 4), 1, 20);
      comp.attack.value = clamp(Number(p.attack ?? 0.01), 0, 1);
      comp.release.value = clamp(Number(p.release ?? 0.25), 0, 1);
      cursor.connect(comp);
      cursor = comp;
    } else if (fx.type === 'highpass') {
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = clamp(Number(p.frequency ?? 120), 20, 10000);
      cursor.connect(f);
      cursor = f;
    } else if (fx.type === 'lowpass') {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = clamp(Number(p.frequency ?? 4500), 100, 20000);
      cursor.connect(f);
      cursor = f;
    } else if (fx.type === 'distortion') {
      const ws = ctx.createWaveShaper();
      ws.curve = makeDistortionCurve(Number(p.drive ?? 20));
      ws.oversample = '2x';
      cursor.connect(ws);
      cursor = ws;
    } else if (fx.type === 'delay') {
      const merge = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const delay = ctx.createDelay(2.0);
      delay.delayTime.value = clamp(Number(p.time ?? 0.28), 0.01, 1.5);
      const mix = clamp(Number(p.mix ?? 0.35), 0, 1);
      dry.gain.value = 1 - mix * 0.4;
      wet.gain.value = mix;
      cursor.connect(dry);
      dry.connect(merge);
      cursor.connect(delay);
      delay.connect(wet);
      wet.connect(merge);
      cursor = merge;
    } else if (fx.type === 'denoise') {
      const rumble = ctx.createBiquadFilter();
      rumble.type = 'highpass';
      rumble.frequency.value = clamp(Number(p.rumbleHz ?? 85), 30, 300);
      rumble.Q.value = 0.707;

      const hiss = ctx.createBiquadFilter();
      hiss.type = 'lowpass';
      hiss.frequency.value = clamp(Number(p.hissHz ?? 11500), 4000, 18000);
      hiss.Q.value = 0.6;

      const reduction = clamp(Number(p.reduction ?? 0.45), 0, 1);
      const tamer = ctx.createDynamicsCompressor();
      tamer.threshold.value = -38 + reduction * 16;
      tamer.ratio.value = 1.5 + reduction * 3.5;
      tamer.attack.value = 0.008;
      tamer.release.value = 0.14;

      cursor.connect(rumble);
      rumble.connect(hiss);
      hiss.connect(tamer);
      cursor = tamer;
    } else if (fx.type === 'dereverb') {
      const roomCut = ctx.createBiquadFilter();
      roomCut.type = 'peaking';
      roomCut.frequency.value = 420;
      roomCut.Q.value = 1.3;
      roomCut.gain.value = clamp(Number(p.roomCutDb ?? -4.5), -14, 0);

      const clarity = ctx.createBiquadFilter();
      clarity.type = 'highshelf';
      clarity.frequency.value = 5000;
      clarity.gain.value = clamp(Number(p.clarityDb ?? 2.5), -4, 10);

      const tight = clamp(Number(p.tightness ?? 0.5), 0, 1);
      const envComp = ctx.createDynamicsCompressor();
      envComp.threshold.value = -26 - tight * 12;
      envComp.ratio.value = 2 + tight * 4;
      envComp.attack.value = 0.003;
      envComp.release.value = Math.max(0.03, 0.12 - tight * 0.08);

      cursor.connect(roomCut);
      roomCut.connect(clarity);
      clarity.connect(envComp);
      cursor = envComp;
    }
  }
  cursor.connect(output);
}

export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private kAnalyserL: AnalyserNode | null = null;
  private kAnalyserR: AnalyserNode | null = null;
  private splitter: ChannelSplitterNode | null = null;
  private kSplitter: ChannelSplitterNode | null = null;
  private kEnergySum = 0;
  private kSampleCount = 0;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Set<string>();
  private activeVoices: ActiveVoice[] = [];
  private streamDest: MediaStreamAudioDestinationNode | null = null;

  public resetLoudness() {
    this.kEnergySum = 0;
    this.kSampleCount = 0;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.splitter = this.ctx.createChannelSplitter(2);
      this.analyserL = this.ctx.createAnalyser();
      this.analyserR = this.ctx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;
      this.masterGain.connect(this.splitter);
      this.splitter.connect(this.analyserL, 0);
      this.splitter.connect(this.analyserR, 1);

      // ITU-R BS.1770 K-weighting pre-filter stages (Stage 1 shelf + Stage 2 RLB high-pass)
      const kShelf = this.ctx.createBiquadFilter();
      kShelf.type = 'highshelf';
      kShelf.frequency.value = 1681.97;
      kShelf.gain.value = 4.0;
      const kHp = this.ctx.createBiquadFilter();
      kHp.type = 'highpass';
      kHp.frequency.value = 38.13;
      kHp.Q.value = 0.5003;
      this.kSplitter = this.ctx.createChannelSplitter(2);
      this.kAnalyserL = this.ctx.createAnalyser();
      this.kAnalyserR = this.ctx.createAnalyser();
      this.kAnalyserL.fftSize = 256;
      this.kAnalyserR.fftSize = 256;
      this.masterGain.connect(kShelf);
      kShelf.connect(kHp);
      kHp.connect(this.kSplitter);
      this.kSplitter.connect(this.kAnalyserL, 0);
      this.kSplitter.connect(this.kAnalyserR, 1);

      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getStreamDestination(): MediaStreamAudioDestinationNode {
    const ctx = this.ensureContext();
    if (!this.streamDest) {
      this.streamDest = ctx.createMediaStreamDestination();
      this.masterGain!.connect(this.streamDest);
    }
    return this.streamDest;
  }

  public async ensureBuffer(assetId: string, url: string): Promise<AudioBuffer | null> {
    if (this.buffers.has(assetId)) return this.buffers.get(assetId)!;
    if (this.loading.has(assetId)) return null;
    this.loading.add(assetId);
    try {
      const ctx = this.ensureContext();
      const resp = await fetch(url);
      const ab = await resp.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab);
      this.buffers.set(assetId, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      this.loading.delete(assetId);
    }
  }

  public stopAll() {
    for (const v of this.activeVoices) {
      try {
        v.source.stop();
        v.source.disconnect();
        v.gain.disconnect();
        v.panner.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeVoices = [];
  }

  public startPlayback(project: EditorProject, fromTime: number, rate = 1) {
    this.stopAll();
    const ctx = this.ensureContext();
    const now = ctx.currentTime;

    this.masterGain!.gain.setValueAtTime(
      project.masterMuted ? 0 : dbToGain(project.masterVolumeDb),
      now
    );

    const anySolo = project.tracks.some((t) => t.solo && (t.type === 'audio' || t.type === 'video' || t.type === 'submix'));
    const playableTracks = project.tracks.filter((t) => (anySolo ? t.solo : !t.muted));
    const trackMap = new Map(playableTracks.map((t) => [t.id, t]));
    const assetMap = new Map(project.assets.map((a) => [a.id, a]));

    // Build submix bus GainNodes
    const busNodes = new Map<string, GainNode>();
    for (const t of project.tracks) {
      if (t.type === 'submix') {
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(t.muted ? 0 : dbToGain(t.volumeDb), now);
        bg.connect(this.masterGain!);
        busNodes.set(t.id, bg);
      }
    }

    for (const clip of project.clips) {
      if (clip.muted) continue;
      const track = trackMap.get(clip.trackId);
      if (!track) continue;
      const asset = assetMap.get(clip.assetId);
      if (!asset || !asset.hasAudio || !asset.objectUrl) continue;

      const clipEnd = clip.start + clip.duration;
      if (clipEnd <= fromTime) continue;

      const buffer = this.buffers.get(asset.id);
      if (!buffer) {
        this.ensureBuffer(asset.id, asset.objectUrl);
        continue;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = clamp(clip.speed * Math.abs(rate), 0.1, 4);

      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner();
      const surroundPanX = clip.surround ? clip.surround.x * 0.75 : 0;
      panner.pan.value = clamp(clip.pan + track.pan + surroundPanX, -1, 1);

      const baseGain = dbToGain(clip.volumeDb) * dbToGain(track.volumeDb);
      const delaySec = Math.max(0, (clip.start - fromTime) / Math.max(0.1, Math.abs(rate)));
      const offsetInClip = Math.max(0, fromTime - clip.start);
      const playOffset = clamp(clip.sourceStart + offsetInClip * clip.speed, 0, Math.max(0, buffer.duration - 0.01));
      const remainingTimeline = clip.duration - offsetInClip;

      const startAt = now + delaySec;
      const fadeInMult = getFadeMultiplier(
        offsetInClip,
        clip.duration,
        clip.fadeIn,
        clip.fadeOut,
        clip.fadeInCurve,
        clip.fadeOutCurve
      );
      gain.gain.setValueAtTime(baseGain * fadeInMult, startAt);

      // Schedule Volume automation envelope points
      if (clip.envelopes?.volume && clip.envelopes.volume.length > 0) {
        const sortedVol = [...clip.envelopes.volume].sort((a, b) => a.timeOffset - b.timeOffset);
        for (const pt of sortedVol) {
          if (pt.timeOffset >= offsetInClip && pt.timeOffset <= clip.duration) {
            gain.gain.linearRampToValueAtTime(
              Math.max(0, baseGain * pt.value),
              startAt + (pt.timeOffset - offsetInClip) / Math.max(0.1, Math.abs(rate))
            );
          }
        }
      }

      // Schedule Pan automation envelope points
      if (clip.envelopes?.pan && clip.envelopes.pan.length > 0) {
        const sortedPan = [...clip.envelopes.pan].sort((a, b) => a.timeOffset - b.timeOffset);
        for (const pt of sortedPan) {
          if (pt.timeOffset >= offsetInClip && pt.timeOffset <= clip.duration) {
            panner.pan.linearRampToValueAtTime(
              clamp(pt.value + track.pan, -1, 1),
              startAt + (pt.timeOffset - offsetInClip) / Math.max(0.1, Math.abs(rate))
            );
          }
        }
      }

      const rateScale = Math.max(0.1, Math.abs(rate));
      const hasVolEnv = Boolean(clip.envelopes?.volume && clip.envelopes.volume.length > 0);
      if (!hasVolEnv && clip.fadeIn > offsetInClip + 0.02) {
        gain.gain.linearRampToValueAtTime(baseGain, startAt + (clip.fadeIn - offsetInClip) / rateScale);
      }
      if (!hasVolEnv && clip.fadeOut > 0.02) {
        const fadeOutStart = clip.duration - clip.fadeOut - offsetInClip;
        if (fadeOutStart > 0) {
          gain.gain.setValueAtTime(baseGain, startAt + fadeOutStart / rateScale);
          gain.gain.linearRampToValueAtTime(0, startAt + remainingTimeline / rateScale);
        } else {
          gain.gain.linearRampToValueAtTime(0, startAt + remainingTimeline / rateScale);
        }
      }

      const combinedFx = [...clip.audioFx, ...track.audioFx];
      const targetBus = (track.busTarget && busNodes.get(track.busTarget)) || this.masterGain!;
      buildFxChain(ctx, src, gain, combinedFx);
      gain.connect(panner);
      panner.connect(targetBus);

      try {
        src.start(startAt, playOffset, Math.max(0.01, remainingTimeline * clip.speed));
        this.activeVoices.push({source: src, gain, panner, clipId: clip.id});
      } catch {
        // ignore invalid start offset
      }
    }
  }

  public updateMasterGain(volumeDb: number, muted: boolean) {
    if (!this.masterGain || !this.ctx) return;
    this.masterGain.gain.setTargetAtTime(muted ? 0 : dbToGain(volumeDb), this.ctx.currentTime, 0.015);
  }

  public getStereoLevels(): {
    left: number;
    right: number;
    lufs: number;
    integratedLufs: number;
    truePeakDb: number;
  } {
    if (!this.analyserL || !this.analyserR) {
      return {left: 0, right: 0, lufs: -70, integratedLufs: -70, truePeakDb: -60};
    }
    const read = (an: AnalyserNode) => {
      const buf = new Uint8Array(an.frequencyBinCount);
      an.getByteTimeDomainData(buf);
      let max = 0;
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        const av = Math.abs(v);
        if (av > max) max = av;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, buf.length));
      return {peak: Math.min(1, max * 1.45), rms};
    };
    const l = read(this.analyserL);
    const r = read(this.analyserR);
    const kl = this.kAnalyserL ? read(this.kAnalyserL) : l;
    const kr = this.kAnalyserR ? read(this.kAnalyserR) : r;
    const kMeanSq = Math.max(1e-8, (kl.rms * kl.rms + kr.rms * kr.rms) / 2);
    const lufs = Math.max(-70, -0.691 + 10 * Math.log10(kMeanSq));
    // Absolute gating at -70 LUFS per ITU-R BS.1770
    if (lufs > -69.5) {
      this.kEnergySum += kMeanSq;
      this.kSampleCount += 1;
    }
    const integratedLufs =
      this.kSampleCount > 0
        ? Math.max(-70, -0.691 + 10 * Math.log10(Math.max(1e-8, this.kEnergySum / this.kSampleCount)))
        : -70;
    const maxPk = Math.max(1e-6, l.peak, r.peak);
    const truePeakDb = 20 * Math.log10(maxPk);
    return {left: l.peak, right: r.peak, lufs, integratedLufs, truePeakDb};
  }

  public async renderOfflineWav(
    project: EditorProject,
    rangeStart: number,
    rangeEnd: number,
    sampleRate = 48000
  ): Promise<Blob> {
    const duration = Math.max(0.2, rangeEnd - rangeStart);
    const offline = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
    const master = offline.createGain();
    master.gain.value = project.masterMuted ? 0 : dbToGain(project.masterVolumeDb);
    master.connect(offline.destination);

    const anySolo = project.tracks.some((t) => t.solo);
    const playableTracks = project.tracks.filter((t) => (anySolo ? t.solo : !t.muted));
    const trackMap = new Map(playableTracks.map((t) => [t.id, t]));
    const assetMap = new Map(project.assets.map((a) => [a.id, a]));

    for (const clip of project.clips) {
      if (clip.muted) continue;
      const track = trackMap.get(clip.trackId);
      if (!track) continue;
      const asset = assetMap.get(clip.assetId);
      if (!asset || !asset.hasAudio || !asset.objectUrl) continue;

      const cStart = clip.start;
      const cEnd = clip.start + clip.duration;
      if (cEnd <= rangeStart || cStart >= rangeEnd) continue;

      let buf = this.buffers.get(asset.id);
      if (!buf) {
        try {
          const resp = await fetch(asset.objectUrl);
          buf = await offline.decodeAudioData(await resp.arrayBuffer());
        } catch {
          continue;
        }
      }

      const src = offline.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = clamp(clip.speed, 0.1, 4);

      const gain = offline.createGain();
      const panner = offline.createStereoPanner();
      panner.pan.value = clamp(clip.pan + track.pan, -1, 1);
      const baseGain = dbToGain(clip.volumeDb) * dbToGain(track.volumeDb);

      const offsetInClip = Math.max(0, rangeStart - cStart);
      const when = Math.max(0, cStart - rangeStart);
      const playDur = Math.min(clip.duration - offsetInClip, rangeEnd - Math.max(cStart, rangeStart));
      gain.gain.setValueAtTime(baseGain, when);
      if (clip.fadeIn > offsetInClip + 0.02) {
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(baseGain, when + (clip.fadeIn - offsetInClip));
      }
      if (clip.fadeOut > 0.02 && playDur > 0.05) {
        const fadeStart = Math.max(when, when + playDur - clip.fadeOut);
        gain.gain.setValueAtTime(baseGain, fadeStart);
        gain.gain.linearRampToValueAtTime(0, when + playDur);
      }

      buildFxChain(offline, src, gain, [...clip.audioFx, ...track.audioFx]);
      gain.connect(panner);
      panner.connect(master);

      src.start(
        when,
        clamp(clip.sourceStart + offsetInClip * clip.speed, 0, Math.max(0, buf.duration - 0.01)),
        Math.max(0.01, playDur * clip.speed)
      );
    }

    const rendered = await offline.startRendering();
    return encodeWavBlob(rendered);
  }

  // Real 6-channel (L, R, C, LFE, Ls, Rs) 5.1 Surround PCM WAV offline mixdown
  public async renderOffline51Wav(
    project: EditorProject,
    rangeStart: number,
    rangeEnd: number,
    sampleRate = 48000
  ): Promise<Blob> {
    const duration = Math.max(0.2, rangeEnd - rangeStart);
    const totalFrames = Math.ceil(duration * sampleRate);
    const chData: Float32Array[] = [
      new Float32Array(totalFrames), // L
      new Float32Array(totalFrames), // R
      new Float32Array(totalFrames), // C
      new Float32Array(totalFrames), // LFE
      new Float32Array(totalFrames), // Ls
      new Float32Array(totalFrames), // Rs
    ];

    const anySolo = project.tracks.some((t) => t.solo);
    const playableTracks = project.tracks.filter((t) => (anySolo ? t.solo : !t.muted));
    const trackMap = new Map(playableTracks.map((t) => [t.id, t]));
    const assetMap = new Map(project.assets.map((a) => [a.id, a]));
    const masterGain = project.masterMuted ? 0 : dbToGain(project.masterVolumeDb);

    for (const clip of project.clips) {
      if (clip.muted) continue;
      const track = trackMap.get(clip.trackId);
      if (!track) continue;
      const asset = assetMap.get(clip.assetId);
      if (!asset || !asset.hasAudio || !asset.objectUrl) continue;

      const cStart = clip.start;
      const cEnd = clip.start + clip.duration;
      if (cEnd <= rangeStart || cStart >= rangeEnd) continue;

      let buf = this.buffers.get(asset.id);
      if (!buf) {
        try {
          const ctx = this.ensureContext();
          const resp = await fetch(asset.objectUrl);
          buf = await ctx.decodeAudioData(await resp.arrayBuffer());
          this.buffers.set(asset.id, buf);
        } catch {
          continue;
        }
      }

      const sur = clip.surround || {x: clamp(clip.pan + track.pan, -1, 1), y: 0.6, center: 0.35, lfe: 0.1};
      const leftW = (1 - clamp((sur.x + 1) * 0.5, 0, 1));
      const rightW = clamp((sur.x + 1) * 0.5, 0, 1);
      const frontW = clamp((sur.y + 1) * 0.5, 0, 1);
      const rearW = 1 - frontW;
      const gClip = dbToGain(clip.volumeDb) * dbToGain(track.volumeDb) * masterGain;

      const srcL = buf.getChannelData(0);
      const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;

      const offsetInClip = Math.max(0, rangeStart - cStart);
      const outStartIdx = Math.max(0, Math.floor((cStart - rangeStart) * sampleRate));
      const playSec = Math.min(clip.duration - offsetInClip, rangeEnd - Math.max(cStart, rangeStart));
      const outCount = Math.min(totalFrames - outStartIdx, Math.floor(playSec * sampleRate));

      for (let i = 0; i < outCount; i++) {
        const tLocal = offsetInClip + i / sampleRate;
        const srcPos = (clip.reversed ? (clip.sourceStart + (clip.duration - tLocal) * clip.speed) : (clip.sourceStart + tLocal * clip.speed)) * buf.sampleRate;
        const si = clamp(Math.floor(srcPos), 0, buf.length - 1);
        const fade = getFadeMultiplier(tLocal, clip.duration, clip.fadeIn, clip.fadeOut, clip.fadeInCurve, clip.fadeOutCurve);
        const sL = srcL[si] * gClip * fade;
        const sR = srcR[si] * gClip * fade;
        const mono = 0.5 * (sL + sR);
        const oi = outStartIdx + i;

        chData[0][oi] += sL * Math.sqrt(leftW * frontW);
        chData[1][oi] += sR * Math.sqrt(rightW * frontW);
        chData[2][oi] += mono * sur.center * frontW;
        chData[3][oi] += mono * sur.lfe;
        chData[4][oi] += sL * Math.sqrt(leftW * rearW);
        chData[5][oi] += sR * Math.sqrt(rightW * rearW);
      }
    }

    return encodeMultichannelWav(chData, sampleRate);
  }
}

function encodeWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const ab = new ArrayBuffer(44 + dataSize);
  const v = new DataView(ab);

  const ws = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  ws(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  ws(8, 'WAVE');
  ws(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  v.setUint16(32, numChannels * bytesPerSample, true);
  v.setUint16(34, 16, true);
  ws(36, 'data');
  v.setUint32(40, dataSize, true);

  const chans: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) chans.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clamp(chans[c][i], -1, 1);
      v.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], {type: 'audio/wav'});
}

function encodeMultichannelWav(channels: Float32Array[], sampleRate: number): Blob {
  const numChannels = channels.length;
  const numFrames = channels[0]?.length || 0;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const ab = new ArrayBuffer(44 + dataSize);
  const v = new DataView(ab);

  const ws = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  ws(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  ws(8, 'WAVE');
  ws(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  v.setUint16(32, numChannels * bytesPerSample, true);
  v.setUint16(34, 16, true);
  ws(36, 'data');
  v.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clamp(channels[c][i], -1, 1);
      v.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([ab], {type: 'audio/wav'});
}

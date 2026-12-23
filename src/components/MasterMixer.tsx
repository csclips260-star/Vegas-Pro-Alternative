import React, {useEffect, useRef, useState} from 'react';
import {Volume2, VolumeX} from 'lucide-react';
import {StudioAudioEngine} from '../engine/audioEngine';
import {formatDb} from '../utils/timecode';

interface MasterMixerProps {
  audioEngine: StudioAudioEngine;
  isPlaying: boolean;
  volumeDb: number;
  muted: boolean;
  onVolumeChange: (db: number) => void;
  onToggleMute: () => void;
}

export const MasterMixer: React.FC<MasterMixerProps> = ({
  audioEngine,
  isPlaying,
  volumeDb,
  muted,
  onVolumeChange,
  onToggleMute,
}) => {
  const [levels, setLevels] = useState({left: 0, right: 0, lufs: -70, integratedLufs: -70, truePeakDb: -60});
  const [peaks, setPeaks] = useState({left: 0, right: 0});
  const peakDecayRef = useRef({left: 0, right: 0, clip: false});
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const lv =
        isPlaying && !muted
          ? audioEngine.getStereoLevels()
          : {left: 0, right: 0, lufs: -70, integratedLufs: -70, truePeakDb: -60};
      peakDecayRef.current.left = Math.max(lv.left, peakDecayRef.current.left * 0.96);
      peakDecayRef.current.right = Math.max(lv.right, peakDecayRef.current.right * 0.96);
      if (lv.left > 0.97 || lv.right > 0.97) {
        peakDecayRef.current.clip = true;
        setClipped(true);
      }
      setLevels(lv);
      setPeaks({left: peakDecayRef.current.left, right: peakDecayRef.current.right});
      if (isPlaying || peakDecayRef.current.left > 0.01 || peakDecayRef.current.right > 0.01) {
        raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [audioEngine, isPlaying, muted]);

  const meterColor = (v: number) => {
    if (v > 0.92) return 'bg-[#d94646]';
    if (v > 0.72) return 'bg-[#e6a13c]';
    return 'bg-[#3eb37a]';
  };

  return (
    <div className="w-[112px] shrink-0 bg-[#1a1c20] border-l border-[#2c3037] flex flex-col items-center justify-between py-2 px-1.5 select-none">
      <div className="w-full text-center space-y-1">
        <div className="text-[10px] font-semibold tracking-wide text-[#cfd5df] uppercase">Master</div>
        <div
          onClick={() => {
            peakDecayRef.current.clip = false;
            setClipped(false);
          }}
          title="Click to reset clip indicator"
          className={`mx-auto w-14 text-center py-0.5 rounded-[2px] text-[9px] font-mono cursor-pointer border ${
            clipped
              ? 'bg-[#d94646]/25 border-[#d94646] text-[#ff8b8b]'
              : 'bg-[#121417] border-[#2c3038] text-[#6e7480]'
          }`}
        >
          {clipped ? 'CLIP' : 'OK'}
        </div>
        <div className="text-[9px] font-mono tabular-nums text-[#8e97a8]">
          {levels.lufs > -69 ? `M ${levels.lufs.toFixed(1)}` : 'M --'} LUFS
        </div>
        <button
          type="button"
          onClick={() => audioEngine.resetLoudness()}
          title="ITU-R BS.1770 K-weighted integrated loudness — click to reset"
          className="text-[9px] font-mono tabular-nums text-[#6d9be8] hover:text-[#9abfff] cursor-pointer"
        >
          {levels.integratedLufs > -69 ? `I ${levels.integratedLufs.toFixed(1)}` : 'I --'} LUFS
        </button>
      </div>

      {/* Stereo VU Meters */}
      <div className="flex-1 w-full flex items-center justify-center gap-2 my-1.5 min-h-[100px]">
        <div className="flex flex-col justify-between h-full text-[9px] font-mono text-[#68707d] text-right pr-0.5 tabular-nums">
          <span>0</span>
          <span>-6</span>
          <span>-12</span>
          <span>-24</span>
          <span>-48</span>
        </div>

        <div className="flex gap-1.5 h-full items-stretch">
          {[
            {lvl: levels.left, pk: peaks.left, ch: 'L'},
            {lvl: levels.right, pk: peaks.right, ch: 'R'},
          ].map((m) => (
            <div key={m.ch} className="relative w-3.5 h-full bg-[#0e1013] border border-[#2a2e35] rounded-[2px] overflow-hidden">
              <div
                className={`absolute bottom-0 left-0 right-0 transition-none ${meterColor(m.lvl)}`}
                style={{height: `${Math.min(100, m.lvl * 100)}%`}}
              />
              {m.pk > 0.02 && (
                <div
                  className="absolute left-0 right-0 h-[2px] bg-[#eaf0f8]"
                  style={{bottom: `${Math.min(99, m.pk * 100)}%`}}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Horizontal compact fader + readouts */}
      <div className="w-full space-y-1">
        <div className="text-center font-mono tabular-nums text-[9px] text-[#7c8492]">
          TP {levels.truePeakDb > -59 ? `${levels.truePeakDb.toFixed(1)}` : '-inf'} dB
        </div>
        <input
          type="range"
          min={-60}
          max={12}
          step={0.5}
          value={volumeDb}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          aria-label="Master bus volume"
          className="studio-slider w-full"
        />
        <div className="text-center font-mono tabular-nums text-[10px] text-[#c2c8d2]">
          {formatDb(volumeDb)}
        </div>
        <button
          type="button"
          onClick={onToggleMute}
          className={`w-full flex items-center justify-center gap-1 py-1 rounded-[3px] text-[10px] font-medium transition-colors cursor-pointer ${
            muted
              ? 'bg-[#d94646]/25 border border-[#d94646]/70 text-[#ff9393]'
              : 'bg-[#252930] border border-[#323740] text-[#c2c8d2] hover:text-white'
          }`}
        >
          {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
          {muted ? 'Muted' : 'Mute'}
        </button>
      </div>
    </div>
  );
};

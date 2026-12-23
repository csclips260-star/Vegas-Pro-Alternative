import React, {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install VegaCut Studio for offline desktop use"
        className="flex items-center gap-1.5 rounded bg-[#262a31] border border-[#3a404a] px-2.5 py-1 text-[11px] font-medium text-[#dce2eb] hover:bg-[#313640] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#3b93ea]" />
        Install Desktop
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="flex items-center gap-1.5 rounded bg-[#262a31] border border-[#3a404a] px-2.5 py-1 text-[11px] font-medium text-[#dce2eb] hover:bg-[#313640] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#3b93ea]" />
          Install Offline
        </button>
        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-lg bg-[#1c1e21] border border-[#343942] p-5 shadow-2xl">
              <h3 className="text-sm font-semibold text-white">Install VegaCut Offline</h3>
              <p className="mt-2 text-xs text-[#a0a6b0] leading-relaxed">
                Tap Share in your browser toolbar, then select Add to Home Screen to run VegaCut Studio completely offline.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full rounded bg-[#2b82d9] py-1.5 text-xs font-medium text-white hover:bg-[#3b93ea] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

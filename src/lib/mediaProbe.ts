export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  resolved: boolean;
}

/**
 * Probes video dimensions and REAL duration — specifically handles browser/OBS/MediaRecorder
 * `.webm` files (including 25+ minute recordings) whose container reports `duration === Infinity`
 * or `NaN` on initial `loadedmetadata`.
 */
export function probeVideoMetadata(url: string, timeoutMs = 15000): Promise<VideoMetadata> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;

    let settled = false;
    let triedSeekTrick = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      v.onloadedmetadata = null;
      v.ondurationchange = null;
      v.onseeked = null;
      v.onerror = null;
      try {
        v.pause();
        v.removeAttribute("src");
        v.load();
      } catch {
        // ignore cleanup errors
      }
    };

    const finish = (duration: number, resolved: boolean) => {
      if (settled) return;
      settled = true;
      const width = v.videoWidth || 1920;
      const height = v.videoHeight || 1080;
      const safeDuration =
        Number.isFinite(duration) && duration > 0 ? Math.max(0.5, Number(duration.toFixed(2))) : 10;
      cleanup();
      resolve({ duration: safeDuration, width, height, resolved });
    };

    const timer = window.setTimeout(() => {
      const d = v.duration;
      if (Number.isFinite(d) && d > 0) {
        finish(d, true);
      } else {
        finish(10, false);
      }
    }, timeoutMs);

    const checkAndResolve = () => {
      const d = v.duration;
      if (Number.isFinite(d) && d > 0) {
        finish(d, true);
        return true;
      }
      return false;
    };

    const tryWebmInfinityFix = () => {
      if (triedSeekTrick || settled) return;
      triedSeekTrick = true;
      v.ondurationchange = () => {
        if (checkAndResolve()) return;
      };
      v.onseeked = () => {
        if (!checkAndResolve()) {
          // Some WebM streams resolve duration slightly after seek completes
          window.setTimeout(() => {
            if (!checkAndResolve()) finish(10, false);
          }, 250);
        }
      };
      try {
        // Standard browser trick: seeking far past EOF forces WebM demuxer to scan clusters
        v.currentTime = 1e101;
      } catch {
        finish(10, false);
      }
    };

    v.onloadedmetadata = () => {
      if (checkAndResolve()) return;
      tryWebmInfinityFix();
    };

    v.ondurationchange = () => {
      checkAndResolve();
    };

    v.onerror = () => {
      finish(10, false);
    };

    v.src = url;
  });
}

export function getFileExtension(filename: string): string {
  const parts = filename.split(".");
  return parts.length > 1 ? parts.pop()!.toLowerCase() : "";
}

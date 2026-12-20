import type { AlarmRingtoneId } from "@/types/seasona";

export interface RingtoneMeta {
  id: AlarmRingtoneId;
  label: string;
  description: string;
  url: string | null;
}

export interface AlarmPlayResult {
  playing: boolean;
  blockedByAutoplay: boolean;
  usingFallback: boolean;
  errorMessage?: string;
}

export const ALARM_RINGTONES: RingtoneMeta[] = [
  {
    id: "default",
    label: "Default Bell Tower (Warm Chime)",
    description: "TASKER's signature carillon chime (or supplied default audio when configured)",
    url:
      (typeof process !== "undefined" &&
        process.env.NEXT_PUBLIC_DEFAULT_ALARM_RINGTONE_URL?.trim()) ||
      "/sounds/bell-tower.wav",
  },
  {
    id: "bell-tower",
    label: "Bell Tower Classic",
    description: "Resonant carillon alarm bells",
    url: "/sounds/bell-tower.wav",
  },
  {
    id: "rooster-morning",
    label: "Rooster Morning Fanfare",
    description: "Upbeat bright wake-up melody",
    url: "/sounds/rooster-morning.wav",
  },
  {
    id: "crystal-chime",
    label: "Crystal Chime",
    description: "Clear high-clarity bell tones",
    url: "/sounds/crystal-chime.wav",
  },
  {
    id: "gentle-breeze",
    label: "Gentle Breeze",
    description: "Warm ascending harmonic chime",
    url: "/sounds/gentle-breeze.wav",
  },
  {
    id: "custom",
    label: "Custom Uploaded Audio",
    description: "Play your own uploaded .mp3, .wav, .m4a, .aac, or .ogg audio",
    url: null,
  },
];

function isSafeAudioUrl(url: string): boolean {
  const trimmed = url.trim();
  return (
    trimmed.startsWith("/api/attachments/") ||
    trimmed.startsWith("/sounds/") ||
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith("blob:")
  );
}

export function resolveRingtoneUrl(
  ringtone: AlarmRingtoneId,
  customRingtoneUrl?: string | null,
): string | null {
  if (ringtone === "custom") {
    const trimmed = customRingtoneUrl?.trim();
    return trimmed && isSafeAudioUrl(trimmed) ? trimmed : null;
  }
  const match = ALARM_RINGTONES.find((r) => r.id === ringtone);
  return match?.url || "/sounds/bell-tower.wav";
}

async function diagnoseCustomAudioFailure(src: string): Promise<string> {
  if (typeof fetch === "undefined") {
    return "Unable to load your uploaded audio file in this environment.";
  }
  try {
    const res = await fetch(src, {
      method: "HEAD",
      cache: "no-store",
      credentials: "same-origin",
    });
    if (res.status === 401 || res.status === 403) {
      return "Your sign-in session expired, so TASKER could not load your uploaded audio. Please log in again.";
    }
    if (res.status === 404) {
      return "Your uploaded alarm audio file could not be found. Please re-upload it in Alarms.";
    }
    if (res.status >= 500) {
      return "Cloud audio storage is temporarily unavailable. Please try again in a moment.";
    }
  } catch {
    return "Network error while loading your uploaded audio file. Check your connection and retry.";
  }
  return "This browser could not play the uploaded audio format. Try uploading an MP3, WAV, or M4A file.";
}

class AlarmAudioController {
  private audioEl: HTMLAudioElement | null = null;
  private webAudioTimer: ReturnType<typeof setInterval> | null = null;
  private webAudioCtx: AudioContext | null = null;
  private playToken = 0;

  private cleanupAudioElement(el: HTMLAudioElement | null): void {
    if (!el) return;
    try {
      el.onended = null;
      el.onerror = null;
      el.pause();
      el.currentTime = 0;
      el.removeAttribute("src");
      el.load();
    } catch {
      // ignore cleanup errors
    }
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = this.webAudioCtx || new AudioCtx();
      this.webAudioCtx = ctx;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
    } catch {
      // ignore
    }
  }

  private startWebAudioFallback(): boolean {
    if (typeof window === "undefined") return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = this.webAudioCtx || new AudioCtx();
      this.webAudioCtx = ctx;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }

      const playMotif = () => {
        if (!this.webAudioCtx) return;
        const now = this.webAudioCtx.currentTime;
        const notes = [659.25, 587.33, 523.25, 392.0, 523.25, 659.25];
        notes.forEach((freq, idx) => {
          if (!this.webAudioCtx) return;
          const osc = this.webAudioCtx.createOscillator();
          const gain = this.webAudioCtx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now + idx * 0.32);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.32);
          gain.gain.exponentialRampToValueAtTime(0.2, now + idx * 0.32 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.32 + 0.38);
          osc.connect(gain);
          gain.connect(this.webAudioCtx.destination);
          osc.start(now + idx * 0.32);
          osc.stop(now + idx * 0.32 + 0.42);
        });
      };

      playMotif();
      this.webAudioTimer = setInterval(playMotif, 2600);
      return true;
    } catch {
      return false;
    }
  }

  async play(params: {
    ringtone: AlarmRingtoneId;
    customRingtoneUrl?: string | null;
    loop?: boolean;
    onEnded?: () => void;
    onError?: (message: string) => void;
  }): Promise<AlarmPlayResult> {
    this.stop();
    const token = ++this.playToken;

    if (typeof window === "undefined") {
      return { playing: false, blockedByAutoplay: false, usingFallback: false };
    }

    const src = resolveRingtoneUrl(params.ringtone, params.customRingtoneUrl);
    if (!src) {
      return {
        playing: false,
        blockedByAutoplay: false,
        usingFallback: false,
        errorMessage:
          "No custom audio file is linked to this alarm. Edit the alarm and upload an MP3, WAV, M4A, AAC, or OGG file.",
      };
    }

    let playbackStarted = false;
    const attachAudioAndPlay = async (audioUrl: string): Promise<void> => {
      const audio = new Audio();
      audio.loop = params.loop ?? true;
      audio.volume = 0.85;
      audio.preload = "auto";
      this.audioEl = audio;

      audio.onended = () => {
        if (token !== this.playToken) return;
        if (!(params.loop ?? true)) {
          this.cleanupAudioElement(audio);
          if (this.audioEl === audio) this.audioEl = null;
          params.onEnded?.();
        }
      };

      audio.onerror = () => {
        if (token !== this.playToken || !playbackStarted) return;
        if (this.audioEl === audio) {
          this.cleanupAudioElement(audio);
          this.audioEl = null;
        }
        if (params.ringtone === "custom") {
          void diagnoseCustomAudioFailure(audioUrl).then((msg) => {
            if (token === this.playToken) {
              params.onError?.(msg);
            }
          });
        }
      };

      audio.src = audioUrl;
      await audio.play();

      // Guard against stop() or another play() called while audio.play() was pending
      if (token !== this.playToken) {
        this.cleanupAudioElement(audio);
        throw new DOMException("Superseded by newer stop/play action", "AbortError");
      }
      playbackStarted = true;
    };

    try {
      await attachAudioAndPlay(src);
      return { playing: true, blockedByAutoplay: false, usingFallback: false };
    } catch (err: unknown) {
      if (token !== this.playToken) {
        return { playing: false, blockedByAutoplay: false, usingFallback: false };
      }

      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        // Browser blocked unmuted autoplay without recent user gesture
        return { playing: false, blockedByAutoplay: true, usingFallback: false };
      }

      // Strictly NEVER replace custom uploaded audio with the default bell-tower ringtone
      if (params.ringtone === "custom") {
        this.cleanupAudioElement(this.audioEl);
        this.audioEl = null;
        const msg = await diagnoseCustomAudioFailure(src);
        return {
          playing: false,
          blockedByAutoplay: false,
          usingFallback: false,
          errorMessage: msg,
        };
      }

      // Built-in ringtone fallback chain only when a non-custom asset failed
      if (src !== "/sounds/bell-tower.wav") {
        try {
          await attachAudioAndPlay("/sounds/bell-tower.wav");
          return { playing: true, blockedByAutoplay: false, usingFallback: true };
        } catch (fallbackErr: unknown) {
          const fallbackName = fallbackErr instanceof Error ? fallbackErr.name : "";
          if (fallbackName === "NotAllowedError") {
            return { playing: false, blockedByAutoplay: true, usingFallback: false };
          }
        }
      }

      const synthOk = this.startWebAudioFallback();
      return {
        playing: synthOk,
        blockedByAutoplay: !synthOk,
        usingFallback: synthOk,
        errorMessage: synthOk
          ? undefined
          : "Unable to play alarm audio in this browser.",
      };
    }
  }

  stop(): void {
    this.playToken += 1;
    this.cleanupAudioElement(this.audioEl);
    this.audioEl = null;
    if (this.webAudioTimer) {
      clearInterval(this.webAudioTimer);
      this.webAudioTimer = null;
    }
  }
}

export const alarmAudioPlayer = new AlarmAudioController();

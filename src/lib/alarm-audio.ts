import type { AlarmRingtoneId } from "@/types/seasona";

export interface RingtoneMeta {
  id: AlarmRingtoneId;
  label: string;
  description: string;
  url: string | null;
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
    description: "Play your own uploaded .mp3, .wav, .ogg, or .m4a audio",
    url: null,
  },
];

export function resolveRingtoneUrl(
  ringtone: AlarmRingtoneId,
  customRingtoneUrl?: string | null,
): string {
  if (ringtone === "custom" && customRingtoneUrl) {
    return customRingtoneUrl;
  }
  const match = ALARM_RINGTONES.find((r) => r.id === ringtone);
  return match?.url || "/sounds/bell-tower.wav";
}

class AlarmAudioController {
  private audioEl: HTMLAudioElement | null = null;
  private webAudioTimer: ReturnType<typeof setInterval> | null = null;
  private webAudioCtx: AudioContext | null = null;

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
  }): Promise<{ playing: boolean; blockedByAutoplay: boolean; usingFallback: boolean }> {
    this.stop();
    if (typeof window === "undefined") {
      return { playing: false, blockedByAutoplay: false, usingFallback: false };
    }

    const src = resolveRingtoneUrl(params.ringtone, params.customRingtoneUrl);
    try {
      const audio = new Audio(src);
      audio.loop = params.loop ?? true;
      audio.volume = 0.85;
      audio.preload = "auto";
      this.audioEl = audio;

      await audio.play();
      return { playing: true, blockedByAutoplay: false, usingFallback: false };
    } catch (err: unknown) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        // Browser blocked unmuted autoplay without recent user gesture
        return { playing: false, blockedByAutoplay: true, usingFallback: false };
      }

      // Missing custom audio or decode error -> try built-in bell-tower WAV, then Web Audio fallback
      if (src !== "/sounds/bell-tower.wav") {
        try {
          const fallbackEl = new Audio("/sounds/bell-tower.wav");
          fallbackEl.loop = params.loop ?? true;
          fallbackEl.volume = 0.85;
          this.audioEl = fallbackEl;
          await fallbackEl.play();
          return { playing: true, blockedByAutoplay: false, usingFallback: true };
        } catch {
          // continue to synthesized Web Audio fallback
        }
      }

      const synthOk = this.startWebAudioFallback();
      return {
        playing: synthOk,
        blockedByAutoplay: !synthOk,
        usingFallback: synthOk,
      };
    }
  }

  stop(): void {
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.audioEl = null;
    }
    if (this.webAudioTimer) {
      clearInterval(this.webAudioTimer);
      this.webAudioTimer = null;
    }
  }
}

export const alarmAudioPlayer = new AlarmAudioController();

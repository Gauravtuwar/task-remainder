import type { SoundChoice } from "@/types/seasona";

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

export function unlockAudioContext(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => undefined);
  }
}

export const SOUND_OPTIONS: Array<{
  id: SoundChoice;
  label: string;
  description: string;
}> = [
  { id: "bell-song", label: "Bell Song", description: "Melodic seasonal chime melody" },
  { id: "soft-bell", label: "Soft Bell", description: "Warm harmonic chime" },
  { id: "morning-dew", label: "Morning Dew", description: "Gentle rising two-note tone" },
  { id: "winter-crystal", label: "Winter Crystal", description: "Clear crystalline bell" },
  { id: "warm-breeze", label: "Warm Breeze", description: "Soft mellow chord" },
];

export function playNotificationSound(
  choice: SoundChoice = "bell-song",
  volumePercent = 70,
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainScalar = Math.max(0, Math.min(1, volumePercent / 100)) * 0.24;
  if (gainScalar <= 0.001) return;

  const now = ctx.currentTime;

  const playTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType = "sine",
    peak = gainScalar,
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.03);
  };

  switch (choice) {
    case "bell-song":
      // Melodic 5-note bell song (C5 - E5 - G5 - B5 - C6) with gentle shimmer overtones
      playTone(523.25, 0.0, 0.55, "sine", gainScalar * 0.9);
      playTone(659.25, 0.16, 0.55, "sine", gainScalar * 0.9);
      playTone(783.99, 0.32, 0.65, "triangle", gainScalar * 0.7);
      playTone(987.77, 0.48, 0.75, "sine", gainScalar * 0.8);
      playTone(1046.5, 0.66, 1.05, "sine", gainScalar * 0.95);
      playTone(1567.98, 0.68, 0.7, "sine", gainScalar * 0.25);
      break;
    case "morning-dew":
      playTone(523.25, 0, 0.45, "sine");
      playTone(659.25, 0.16, 0.65, "sine");
      break;
    case "winter-crystal":
      playTone(880, 0, 0.55, "triangle", gainScalar * 0.8);
      playTone(1318.5, 0.12, 0.75, "sine", gainScalar * 0.55);
      break;
    case "warm-breeze":
      playTone(392.0, 0, 0.7, "sine", gainScalar * 0.7);
      playTone(493.88, 0.08, 0.7, "sine", gainScalar * 0.6);
      playTone(587.33, 0.18, 0.85, "sine", gainScalar * 0.55);
      break;
    case "soft-bell":
    default:
      playTone(587.33, 0, 0.75, "sine");
      playTone(880.0, 0.04, 0.55, "sine", gainScalar * 0.35);
      break;
  }
}

export function playStreakCelebrationSound(volumePercent = 70): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainScalar = Math.max(0, Math.min(1, volumePercent / 100)) * 0.24;
  if (gainScalar <= 0.001) return;

  const now = ctx.currentTime;
  const notes = [
    { freq: 523.25, at: 0.0, dur: 0.22 },
    { freq: 659.25, at: 0.09, dur: 0.22 },
    { freq: 783.99, at: 0.18, dur: 0.24 },
    { freq: 1046.5, at: 0.28, dur: 0.65 },
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(n.freq, now + n.at);
    gain.gain.setValueAtTime(0.0001, now + n.at);
    gain.gain.exponentialRampToValueAtTime(gainScalar, now + n.at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + n.at + n.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + n.at);
    osc.stop(now + n.at + n.dur + 0.03);
  }
}

const MAX_VIBRATION_MS = 90_000;
let vibrationTimer: ReturnType<typeof setInterval> | null = null;
let vibrationStopCapTimer: ReturnType<typeof setTimeout> | null = null;

export function isVibrationSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  );
}

export function stopAlarmVibration(): void {
  if (vibrationTimer) {
    clearInterval(vibrationTimer);
    vibrationTimer = null;
  }
  if (vibrationStopCapTimer) {
    clearTimeout(vibrationStopCapTimer);
    vibrationStopCapTimer = null;
  }
  if (isVibrationSupported()) {
    try {
      navigator.vibrate(0);
    } catch {
      // ignore restricted device call
    }
  }
}

export function startAlarmVibration(enabled: boolean): boolean {
  stopAlarmVibration();
  if (!enabled || !isVibrationSupported()) return false;

  const pulse = () => {
    try {
      navigator.vibrate([220, 140, 220, 620]);
    } catch {
      // ignore
    }
  };

  pulse();
  vibrationTimer = setInterval(pulse, 2400);
  // Safety limit to avoid excessive continuous drain if unattended
  vibrationStopCapTimer = setTimeout(() => {
    stopAlarmVibration();
  }, MAX_VIBRATION_MS);
  return true;
}

export function triggerSnoozeHaptic(enabled = true): boolean {
  stopAlarmVibration();
  if (!enabled || !isVibrationSupported()) return false;
  try {
    return navigator.vibrate([60, 45, 60]);
  } catch {
    return false;
  }
}

export function triggerDismissHaptic(enabled = true): boolean {
  stopAlarmVibration();
  if (!enabled || !isVibrationSupported()) return false;
  try {
    return navigator.vibrate([110]);
  } catch {
    return false;
  }
}

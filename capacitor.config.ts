import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl =
  process.env.TASKER_ANDROID_SERVER_URL?.trim() ||
  "https://task-remainder-puce.vercel.app";

const isHttpLocal = serverUrl.startsWith("http://");

const config: CapacitorConfig = {
  appId: "app.tasker.remainder",
  appName: "TASKER",
  webDir: "android-shell",
  server: {
    url: serverUrl,
    cleartext: isHttpLocal,
    allowNavigation: [
      "task-remainder-puce.vercel.app",
      "*.vercel.app",
      "accounts.google.com",
      "*.google.com",
    ],
  },
  android: {
    allowMixedContent: isHttpLocal,
    captureInput: true,
    webContentsDebuggingEnabled: process.env.NODE_ENV !== "production",
  },
};

export default config;

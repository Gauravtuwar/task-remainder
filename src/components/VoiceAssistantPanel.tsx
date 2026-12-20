"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Mic, MicOff, Send, Volume2, VolumeX, X } from "lucide-react";
import { resolveDeviceTimeZone } from "@/lib/dates";
import { useSeasona } from "./SeasonaProvider";

interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
  items?: Array<{ label: string; detail?: string; href?: string }>;
}

const SAMPLE_COMMANDS = [
  "What tasks do I have remaining today?",
  "Add a coding task for tomorrow",
  "How many Gems do I have?",
  "Show my current streak",
  "Create my schedule for tomorrow",
];

export function VoiceAssistantPanel({ onTaskMutated }: { onTaskMutated?: () => void }) {
  const { user, showToast, refreshNotifications, locale, t } = useSeasona();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      role: "assistant",
      text: "Hi! Say or type a command like \"Hey TASKER, what tasks do I have remaining today?\"",
    },
  ]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tz = resolveDeviceTimeZone(user?.profile.timezone);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("mousedown", onClickOutside);
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  const sendCommand = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSending(true);
    setMessages((prev) => [...prev, { role: "user", text: trimmed }]);
    setInput("");

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed, timezone: tz }),
      });
      const data = (await res.json()) as {
        reply?: string;
        error?: string;
        createdTask?: unknown;
        intent?: string;
        items?: Array<{ label: string; detail?: string; href?: string }>;
      };
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: data.error || "Sorry, I couldn't process that command." },
        ]);
        return;
      }

      const replyText = data.reply || "Done.";
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: replyText, items: data.items },
      ]);

      if (speakReplies && typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(replyText);
          u.lang = locale;
          u.rate = 1.0;
          window.speechSynthesis.speak(u);
        } catch {
          // ignore speech synthesis restrictions
        }
      }

      if (data.createdTask || data.intent === "generate_schedule") {
        onTaskMutated?.();
        refreshNotifications();
      }
    } finally {
      setSending(false);
    }
  };

  const startVoiceListen = () => {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast("Voice recognition is unavailable in this browser—type your command below.");
      return;
    }

    type RecInstance = {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };

    const rec = new SpeechRec() as RecInstance;
    rec.lang = locale;
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      if (spoken) void sendCommand(spoken);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={t("voice.openAria")}
        title={t("voice.title")}
        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors hover:opacity-90 sm:min-h-[44px] sm:min-w-[44px]"
        style={{
          backgroundColor: open ? "var(--accent-soft)" : "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: open ? "var(--accent)" : "var(--text-primary)",
        }}
      >
        <Mic className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="TASKER AI Voice Assistant"
          className="fixed inset-x-3 top-16 z-50 rounded-2xl border p-4 shadow-2xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[390px]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-elevated)",
            color: "var(--text-primary)",
          }}
        >
          <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: "var(--border-subtle)" }}>
            <div>
              <p className="text-sm font-bold">{t("voice.title")}</p>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("dashboard.voiceHintDesc")}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSpeakReplies((s) => !s)}
                aria-label={speakReplies ? "Mute voice replies" : "Speak voice replies"}
                className="rounded-lg p-1.5"
                title={speakReplies ? "Voice replies on" : "Voice replies muted"}
              >
                {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="rounded-lg p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto pr-1 text-xs">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl p-2.5 ${
                  m.role === "user" ? "ml-6 font-semibold" : "mr-2 border"
                }`}
                style={{
                  backgroundColor:
                    m.role === "user" ? "var(--accent-soft)" : "var(--bg-surface-soft)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <p>{m.text}</p>
                {m.items && m.items.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {m.items.map((item, i) => (
                      <li key={i} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium">
                          • {item.label}
                          {item.detail ? ` (${item.detail})` : ""}
                        </span>
                        {item.href && (
                          <Link
                            href={item.href}
                            onClick={() => setOpen(false)}
                            className="shrink-0 font-bold underline"
                            style={{ color: "var(--accent)" }}
                          >
                            Open
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {SAMPLE_COMMANDS.slice(0, 3).map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={sending}
                onClick={() => sendCommand(cmd)}
                className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:opacity-80"
                style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
              >
                {cmd}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCommand(input);
            }}
            className="mt-3 flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={startVoiceListen}
              aria-label="Speak command"
              className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: listening ? "var(--accent)" : "var(--bg-surface-soft)",
                color: listening ? "var(--accent-contrast)" : "var(--text-primary)",
                borderColor: "var(--border-strong)",
              }}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("voice.placeholder")}
              className="min-h-[40px] min-w-0 flex-1 rounded-xl border px-3 text-xs"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label={t("voice.askBtn")}
              className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

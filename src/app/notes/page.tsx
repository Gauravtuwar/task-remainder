"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { NotebookPen, Pin, Plus, Search, Trash2 } from "lucide-react";
import type { DailyNoteRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { getTodayDateString } from "@/lib/dates";
import { formatLocalizedDate } from "@/lib/i18n";

const MOODS = ["calm", "focused", "grateful", "energized", "reflective"];

export default function NotesPage() {
  const router = useRouter();
  const { user, showToast, language, t } = useSeasona();
  const tz = user?.profile.timezone || "UTC";
  const today = getTodayDateString(tz);

  const [notes, setNotes] = useState<DailyNoteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mood, setMood] = useState("calm");
  const [noteDate, setNoteDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [busyIds, setBusyIds] = useState<string[]>([]);

  const loadNotes = useCallback(async (signal?: AbortSignal) => {
    try {
      const q = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
      const res = await fetch(`/api/notes${q}`, { cache: "no-store", signal });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        showToast(t("common.loadErrorToast"));
        return;
      }
      const d = (await res.json()) as { notes: DailyNoteRecord[] };
      setNotes(d.notes || []);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") return;
      showToast(t("common.loadErrorToast"));
    } finally {
      setLoading(false);
    }
  }, [search, router, showToast, t]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadNotes(controller.signal);
    }, search.trim() ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadNotes, search]);

  useEffect(() => {
    const onReconnect = () => void loadNotes();
    window.addEventListener("tasker:reconnected", onReconnect);
    return () => window.removeEventListener("tasker:reconnected", onReconnect);
  }, [loadNotes]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteDate, title: title.trim(), content: content.trim(), mood }),
      });
      if (res.ok) {
        setTitle("");
        setContent("");
        showToast(t("notes.savedToast"));
        await loadNotes();
      } else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(d.error || t("notes.saveErrorToast"));
      }
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (note: DailyNoteRecord) => {
    if (busyIds.includes(note.id)) return;
    setBusyIds((prev) => [...prev, note.id]);
    try {
      const res = await fetch(`/api/notes/${encodeURIComponent(note.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: !note.isPinned }),
      });
      if (res.ok) {
        await loadNotes();
      } else {
        showToast(t("notes.pinErrorToast"));
      }
    } finally {
      setBusyIds((prev) => prev.filter((item) => item !== note.id));
    }
  };

  const handleDelete = async (id: string) => {
    if (busyIds.includes(id)) return;
    setBusyIds((prev) => [...prev, id]);
    try {
      const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        setNotes((prev) => prev.filter((item) => item.id !== id));
        showToast(t("notes.deletedToast"));
      } else {
        showToast(t("notes.deleteErrorToast"));
      }
    } finally {
      setBusyIds((prev) => prev.filter((item) => item !== id));
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <NotebookPen className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("tasks.notesTitle")}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.notesSubtitle")}
            </p>
          </div>
          <search className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
            <label htmlFor="notes-search" className="visually-hidden">
              {t("notes.searchPlaceholder")}
            </label>
            <input
              id="notes-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("notes.searchPlaceholder")}
              className="min-h-[44px] w-full rounded-xl border pl-10 pr-3 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </search>
        </div>

        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border p-5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
        >
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="note-title" className="mb-1 block text-xs font-semibold">
                {t("tasks.fieldTitle")}
              </label>
              <input
                id="note-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("notes.titlePlaceholder")}
                className="min-h-[44px] w-full rounded-xl border px-3.5 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
            <div>
              <label htmlFor="note-date" className="mb-1 block text-xs font-semibold">
                {t("notes.dateLabel")}
              </label>
              <input
                id="note-date"
                type="date"
                value={noteDate}
                onChange={(e) => setNoteDate(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
            <div>
              <label htmlFor="note-mood" className="mb-1 block text-xs font-semibold">
                {t("notes.moodLabel")}
              </label>
              <select
                id="note-mood"
                value={mood}
                onChange={(e) => setMood(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm capitalize"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {MOODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`notes.mood_${m}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="note-content" className="mb-1 block text-xs font-semibold">
              {t("notes.noteLabel")}
            </label>
            <textarea
              id="note-content"
              rows={3}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t("notes.notePlaceholder")}
              className="w-full rounded-xl border p-3.5 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {saving ? t("common.saving") : t("notes.saveNoteBtn")}
          </button>
        </form>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-36 animate-pulse rounded-2xl border"
                style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
              />
            ))}
          </div>
        ) : notes.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-base font-bold">{t("notes.emptyTitle")}</p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("notes.emptyDesc")}
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {notes.map((n) => (
              <article
                key={n.id}
                className="flex flex-col justify-between rounded-2xl border p-5"
                style={{
                  backgroundColor: n.isPinned ? "var(--accent-soft)" : "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-card)",
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-bold">{n.title}</h2>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={busyIds.includes(n.id)}
                        onClick={() => togglePin(n)}
                        aria-label={n.isPinned ? t("notes.unpinNoteAria") : t("notes.pinNoteAria")}
                        className="rounded-lg p-1.5 hover:opacity-80 disabled:opacity-50"
                        style={{ color: n.isPinned ? "var(--accent)" : "var(--text-muted)" }}
                      >
                        <Pin className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={busyIds.includes(n.id)}
                        onClick={() => handleDelete(n.id)}
                        aria-label={`${t("common.delete")} ${n.title}`}
                        className="rounded-lg p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: "var(--text-secondary)" }}>
                    {n.content}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between text-xs" style={{ color: "var(--text-muted)" }}>
                  <span>{formatLocalizedDate(language, n.noteDate, { dateStyle: "medium" })}</span>
                  <span className="capitalize">{t(`notes.mood_${n.mood}`)}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

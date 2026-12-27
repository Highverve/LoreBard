import { useMemo, useState } from "react";
import { Brain, Check, PenLine, Plus, Search, X } from "lucide-react";
import { DeleteIcon } from "./form";
import type { Character } from "../types";
import { useStore } from "../store";
import { calendarOf, chatTime, clockLabel, dateLabel, dateOf, dayLabel } from "../lib/calendar";
import { daysAgo, memoriesOf, memoryTime, newMemory } from "../lib/memory";
import { Avatar } from "./Avatar";
import { Modal } from "./PortraitGrid";

/**
 * What one character remembers of this chat: newest first, searchable, and
 * editable. The DM adds to it every few messages.
 */
export function MemoriesDialog({ chatId, character, open, onClose }: { chatId: string; character: Character; open: boolean; onClose: () => void }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const updateChat = useStore((s) => s.updateChat);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const all = useMemo(() => (chat ? memoriesOf(chat, character.id) : []), [chat, character.id]);
  const cal = calendarOf(world);
  const now = chat ? chatTime(chat, world) : 0;
  const times = useMemo(() => new Map(chat ? all.map((m) => [m.id, memoryTime(chat, world, m)]) : []), [all, chat, world]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = [...all].reverse().filter((m) => words.every((w) => m.text.toLowerCase().includes(w)));

  const save = (id: string, text: string) => {
    const clean = text.trim();
    updateChat(chatId, (c) => ({
      ...c,
      memories: clean
        ? (c.memories ?? []).some((m) => m.id === id)
          ? (c.memories ?? []).map((m) => (m.id === id ? { ...m, text: clean, manual: true } : m))
          : [...(c.memories ?? []), { ...newMemory(character.id, clean, true), id }]
        : (c.memories ?? []).filter((m) => m.id !== id),
    }));
    setEditing(null);
  };
  const remove = (id: string) => updateChat(chatId, (c) => ({ ...c, memories: (c.memories ?? []).filter((m) => m.id !== id) }));

  return (
    <Modal open={open} onClose={onClose} width="max-w-xl">
      <header className="flex items-center gap-3 border-b border-white/5 p-4">
        <Avatar name={character.name} color={character.color} src={character.avatar} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 font-display text-lg text-parchment">
            <Brain size={18} /> Memories
          </div>
          <div className="truncate text-xs text-muted">What {character.name} remembers of this chat. The DM adds to it every few messages.</div>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="flex gap-2 border-b border-white/5 p-3">
        <label className="flex flex-1 items-center gap-2 rounded-xl border border-white/8 bg-ink-950/60 px-3">
          <Search size={14} className="text-muted" />
          <input className="w-full bg-transparent py-2 text-sm outline-none" placeholder="Search memories…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button
          className="btn-ghost"
          onClick={() => {
            setEditing(`new-${Date.now()}`);
            setDraft("");
          }}
        >
          <Plus size={14} /> Add
        </button>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {editing?.startsWith("new-") && <Editor text={draft} onChange={setDraft} onSave={() => save(editing.replace(/^new-/, "m"), draft)} onCancel={() => setEditing(null)} />}
        {shown.length === 0 && !editing && (
          <div className="py-10 text-center text-sm text-muted">
            {all.length ? "No memories match." : `${character.name} has no memories of this adventure yet. They're written every few messages, or add one yourself.`}
          </div>
        )}
        {shown.map((m) => {
          const at = times.get(m.id) ?? now;
          const date = dateOf(cal, at);
          return editing === m.id ? (
            <Editor key={m.id} text={draft} onChange={setDraft} onSave={() => save(m.id, draft)} onCancel={() => setEditing(null)} />
          ) : (
            <div key={m.id} className="group rounded-xl border border-white/6 bg-ink-950/50 p-3">
              <div className="mb-1 flex items-center gap-2 text-[11px] text-muted">
                <span title={`${dateLabel(cal, at)}, ${clockLabel(date.minute)}`}>
                  {dayLabel(cal, date.day)}, {clockLabel(date.minute)} · {daysAgo(cal, at, now)}
                </span>
                {m.manual && <span className="rounded bg-white/5 px-1">edited by you</span>}
                <span className="ml-auto flex gap-1 opacity-0 transition group-hover:opacity-100">
                  <button
                    className="icon-btn p-1"
                    title="Edit"
                    onClick={() => {
                      setEditing(m.id);
                      setDraft(m.text);
                    }}
                  >
                    <PenLine size={13} />
                  </button>
                  <DeleteIcon className="icon-btn p-1" size={13} onConfirm={() => remove(m.id)} />
                </span>
              </div>
              <p className="font-serif text-[15px] leading-relaxed text-parchment">{m.text}</p>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function Editor({ text, onChange, onSave, onCancel }: { text: string; onChange: (v: string) => void; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="rounded-xl border border-ember/30 bg-ink-950/70 p-2">
      <textarea
        autoFocus
        rows={3}
        className="w-full resize-none bg-transparent p-1 font-serif text-[15px] text-parchment outline-none"
        placeholder="Something they remember, e.g. Bram promised to pay back the silver he borrowed."
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSave();
          } else if (e.key === "Escape") onCancel();
        }}
      />
      <div className="flex justify-end gap-1">
        <button className="btn-ghost px-2 py-1 text-xs" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn-primary px-2 py-1 text-xs" disabled={!text.trim()} onClick={onSave}>
          <Check size={12} /> Save
        </button>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Medal, X } from "lucide-react";
import type { ID } from "../types";
import { useStore } from "../store";
import { startContest } from "../lib/engine";
import { deriveStates } from "../lib/mechanics";
import { talks } from "../lib/speech";
import { isPresent } from "../lib/scene";
import { useChatCharacters } from "./useChatCharacters";

/** Who is here to have a contest with. */
export function useRivals(chatId: ID) {
  const chat = useStore((s) => s.chats[chatId]);
  const characters = useChatCharacters(chatId);
  if (!chat?.playerCharacterId) return [];
  return chat.participants.filter((p) => isPresent(p) && p.characterId !== chat.playerCharacterId && characters[p.characterId]).map((p) => characters[p.characterId]).filter((c) => talks(chat, characters, c.id, () => deriveStates(chat, characters)));
}

/** Begins a contest of any kind: who with, and what it's about. */
export function ContestForm({ chatId, onClose, onAct }: { chatId: ID; onClose: () => void; onAct: () => void }) {
  const here = useRivals(chatId);
  const [picked, setPicked] = useState<ID[]>(here.length === 1 ? [here[0].id] : []);
  const [about, setAbout] = useState("");
  const against = picked.filter((id) => here.some((c) => c.id === id));
  const begin = () => {
    if (!against.length) return;
    onAct();
    onClose();
    void startContest(chatId, against, about);
  };
  return (
    <section aria-label="New contest" className="mb-2 rounded-xl border border-ember/25 bg-ink-950/90 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <Medal size={13} className="text-ember" />
        <span className="text-parchment">Contest with</span>
        {here.map((c) => {
          const on = against.includes(c.id);
          return (
            <button key={c.id} aria-pressed={on} onClick={() => setPicked((l) => (l.includes(c.id) ? l.filter((x) => x !== c.id) : [...l, c.id]))} className={`rounded-md border px-1.5 py-0.5 transition ${on ? "border-ember/50 bg-ember/10 text-amber-100" : "border-white/10 text-muted hover:text-parchment"}`}>
              {c.name}
            </button>
          );
        })}
        <button className="icon-btn ml-auto" title="Close" onClick={onClose}>
          <X size={12} />
        </button>
      </div>
      <div className="mt-2 flex gap-2">
        <input autoFocus className="field flex-1 px-2 py-1 text-xs" aria-label="What it's about" placeholder="What is it? A debate over the toll, a trial for theft, arm wrestling, a dance…" value={about} onChange={(e) => setAbout(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? begin() : e.key === "Escape" && onClose())} />
        <button className="btn-primary px-2.5 py-1 text-xs" disabled={!against.length} onClick={begin}>
          Begin
        </button>
      </div>
    </section>
  );
}

import { useMemo, useState } from "react";
import { create } from "zustand";
import { motion } from "motion/react";
import { Minus, Plus, TrendingUp, X } from "lucide-react";
import type { Ability, Character, ID, ParticipantState } from "../types";
import { useStore } from "../store";
import { fightOf } from "../lib/combat";
import { performAction } from "../lib/engine";
import { barsWith, grownAbilities, levelRules, pointsLeft, roomIn } from "../lib/levels";
import { abilityMod, deriveStates, fmtMod, resourceDef } from "../lib/mechanics";
import { attributesOf, rulesFor } from "../lib/rules";
import { useChatCharacters } from "./useChatCharacters";

/** Put off until later, by chat, who and how many points: a new level asks again. */
const usePutOff = create<{ off: Record<string, boolean>; set: (key: string, off: boolean) => void }>((set) => ({ off: {}, set: (key, off) => set((s) => ({ off: { ...s.off, [key]: off } })) }));
const keyOf = (chatId: ID, who: ID, points: number) => `${chatId}|${who}|${points}`;

/** Points waiting, in the Cast panel: opens the card again. */
export function PointsButton({ chatId, c, st }: { chatId: ID; c: Character; st: ParticipantState }) {
  const points = pointsLeft(c, st);
  const set = usePutOff((s) => s.set);
  if (!points) return null;
  return (
    <button className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/10 px-2.5 py-0.5 text-[11px] text-amber-200 hover:bg-amber-300/20" onClick={() => set(keyOf(chatId, c.id, points), false)}>
      <TrendingUp size={11} /> {points} attribute {points === 1 ? "point" : "points"} to spend
    </button>
  );
}

/** Your new attribute points, above the message box: where they go is up to you. */
export function LevelUp({ chatId }: { chatId: ID }) {
  const chat = useStore((s) => s.chats[chatId]);
  const busy = useStore((s) => !!s.generating);
  const characters = useChatCharacters(chatId);
  const { off, set } = usePutOff();
  const [add, setAdd] = useState<Record<Ability, number>>({});
  const me = chat?.playerCharacterId ? characters[chat.playerCharacterId] : undefined;
  const st = useMemo(() => (chat && me && !busy ? deriveStates(chat, characters)[me.id] : undefined), [chat, me, busy, characters]);
  const fighting = useMemo(() => !!chat && !busy && !!fightOf(chat), [chat, busy]);
  if (!chat || !me || !st || busy || fighting) return null;
  const points = pointsLeft(me, st);
  const key = keyOf(chatId, me.id, points);
  if (!points || off[key]) return null;

  const rules = rulesFor(me);
  const all = attributesOf(rules);
  const now = grownAbilities(me, st);
  const put = all.reduce((n, a) => n + (add[a.key] ?? 0), 0);
  const left = points - put;
  const stuck = left > 0 && all.every((a) => roomIn(a.key, me, st) <= (add[a.key] ?? 0));
  const change = (k: Ability, n: number) => setAdd((s) => ({ ...s, [k]: Math.max(0, (s[k] ?? 0) + n) }));
  const bars: Record<string, number> = {};
  for (const a of all) if (add[a.key]) for (const [k, n] of Object.entries(barsWith(a.key, add[a.key], me, st))) bars[k] = (bars[k] ?? 0) + n;
  const gains = Object.entries(bars).map(([k, n]) => `+${n} ${resourceDef(me, k)?.name ?? k}`);
  const confirm = () => {
    const chosen = Object.fromEntries(all.filter((a) => add[a.key]).map((a) => [a.key, add[a.key]]));
    const said = all.filter((a) => add[a.key]).map((a) => `${a.name} ${now[a.key] ?? 10} → ${(now[a.key] ?? 10) + add[a.key]}`);
    setAdd({});
    performAction(chatId, { kind: "grow", actor: me.id, add: chosen }, `${me.name} has grown: ${said.join(", ")}.`);
  };
  return (
    <motion.section aria-label="Attribute points" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="mb-2 overflow-hidden rounded-2xl border border-amber-300/25 bg-ink-950/90 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.9)]">
      <header className="flex items-center gap-2 border-b border-white/5 px-3 py-1.5">
        <TrendingUp size={14} className="text-amber-300" />
        <span className="font-display text-sm text-parchment">
          {me.name}, level {st.level ?? me.stats.level}
        </span>
        <span className="text-xs text-muted">
          {left} of {points} {points === 1 ? "point" : "points"} left to spend
        </span>
        <button className="icon-btn ml-auto size-6" title="Later: they wait in the Cast panel" onClick={() => set(key, true)}>
          <X size={13} />
        </button>
      </header>
      <div className="grid gap-1.5 p-3 sm:grid-cols-2 lg:grid-cols-3">
        {all.map((a) => {
          const n = add[a.key] ?? 0;
          const score = (now[a.key] ?? 10) + n;
          return (
            <div key={a.key} title={a.text} className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-sm ${n ? "border-amber-300/40 bg-amber-300/10" : "border-white/8 bg-white/3"}`}>
              <span className="min-w-0 flex-1 truncate text-parchment">{a.name}</span>
              <button className="icon-btn size-6" aria-label={`Less ${a.name}`} disabled={!n} onClick={() => change(a.key, -1)}>
                <Minus size={12} />
              </button>
              <span className="w-14 text-center tabular-nums">
                {score} <span className="text-xs text-muted">{fmtMod(abilityMod(score))}</span>
              </span>
              <button className="icon-btn size-6" aria-label={`More ${a.name}`} title={roomIn(a.key, me, st) <= n ? `${levelRules(rules).top} is the most here` : undefined} disabled={!left || roomIn(a.key, me, st) <= n} onClick={() => change(a.key, 1)}>
                <Plus size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <footer className="flex items-center gap-3 border-t border-white/5 px-3 py-2 text-xs text-muted">
        <span className="min-w-0 flex-1">{stuck ? "Everything is as high as it goes here." : gains.length ? `Also ${gains.join(", ")}` : ""}</span>
        <button className="btn-primary py-1 text-sm" disabled={!put} onClick={confirm}>
          Confirm
        </button>
      </footer>
    </motion.section>
  );
}

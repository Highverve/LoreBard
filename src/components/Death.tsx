import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, Eye, Plus, Skull } from "lucide-react";
import type { Character, Chat, ID } from "../types";
import { useStore } from "../store";
import { ageAt, calendarOf, chatTime } from "../lib/calendar";
import { atZero, daysSurvived, deathNow, deathRules, isOver, livingGroup, type DeathEvent } from "../lib/death";
import { blankCharacter } from "../lib/defaults";
import { checkFall, comeRound, endStory, goBack, goOnAs, reopenStory } from "../lib/engine";
import { deriveStates, isDead } from "../lib/mechanics";
import { YOUNGEST_PLAYED } from "../lib/minors";
import { effectOf, rulesOf } from "../lib/rules";
import { worldCast } from "../lib/scene";
import { Avatar } from "./Avatar";
import { useChatCharacters } from "./useChatCharacters";
import { useVeil } from "./useVeil";

/** The adventure whose story is being read again with the screen out of the way. */
const useAside = create<{ chatId?: ID }>(() => ({}));

/** Where an adventure stands with this: you are down and it's yours to say what now, or it's over. */
function useDeath(chatId: ID): { chat?: Chat; characters: Record<ID, Character>; e?: DeathEvent; over: boolean } {
  const chat = useStore((s) => s.chats[chatId]);
  const characters = useChatCharacters(chatId);
  return useMemo(() => ({ chat, characters, e: chat && deathNow(chat, characters)?.e, over: isOver(chat) }), [chat, characters]);
}

/** In place of the message box while you can't write: you are down, or the adventure is over. */
export function DeathGate({ chatId, children }: { chatId: ID; children: ReactNode }) {
  const { characters, e, over } = useDeath(chatId);
  const busy = useStore((s) => s.generating !== null);
  if (!e && !over) return children;
  return (
    <div className="relative px-6 pb-5">
      <div className="mx-auto flex max-w-3xl items-center justify-center gap-4 rounded-2xl border border-white/8 bg-ink-950/70 p-4 text-sm text-muted">
        <Skull size={16} className="text-rose-300/70" />
        {over ? "The adventure is over" : `${characters[e!.actorId]?.name} is ${e!.mode === "dead" ? "dead" : "knocked out"}`}
        <button className="btn-ghost px-3 py-1 text-xs" disabled={busy} onClick={() => (over ? reopenStory(chatId) : useAside.setState({ chatId: undefined }))}>
          {over ? "Reopen" : "Continue"}
        </button>
      </div>
    </div>
  );
}

/** Notices that you went down, and shows what comes of it over the story. */
export function DeathScreen({ chatId }: { chatId: ID }) {
  const { chat, characters, e } = useDeath(chatId);
  const aside = useAside((s) => s.chatId === chatId);
  const busy = useStore((s) => s.generating !== null);
  const count = chat?.messages.length ?? 0;
  const seen = useRef({ chatId, count });
  // Only what happens while you play: an old adventure isn't settled for being opened.
  useEffect(() => {
    if (seen.current.chatId !== chatId) seen.current = { chatId, count };
    if (busy || count <= seen.current.count) return void (seen.current.count = Math.min(seen.current.count, count));
    void checkFall(chatId);
  }, [chatId, count, busy]);
  // The next one comes up again.
  useEffect(() => {
    if (!e) useAside.setState({ chatId: undefined });
  }, [e]);
  return <AnimatePresence>{chat && e && !aside && !busy && <Screen key="death" chat={chat} characters={characters} e={e} />}</AnimatePresence>;
}

/** The icon's skull, solid, with the dark showing through. */
function FullSkull({ className }: { className: string }) {
  return (
    <svg viewBox="4 3 16 20" width={92} height={115} aria-hidden className={className}>
      <path fill="currentColor" d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z" />
      <g fill="#000">
        <ellipse cx="8.9" cy="12" rx="1.9" ry="2.1" />
        <ellipse cx="15.1" cy="12" rx="1.9" ry="2.1" />
        <path d="M12 14.6 13 17h-2z" />
      </g>
      <path stroke="#000" strokeWidth="0.45" strokeLinecap="round" d="M10.4 19.6V22M12 19.6V22M13.6 19.6V22" />
    </svg>
  );
}

const listed = (names: string[]) => names.join(", ");
const counted = (names: string[]) => {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([x, k]) => (k > 1 ? `${k} × ${x}` : x)).join(", ");
};

function Screen({ chat, characters, e }: { chat: Chat; characters: Record<ID, Character>; e: DeathEvent }) {
  const world = useStore((s) => (chat.worldId ? s.worlds[chat.worldId] : undefined));
  const everyone = useStore((s) => s.characters);
  const still = useStore((s) => s.settings.appearance.reduceMotion);
  const veil = useVeil(chat.id);
  const [picking, setPicking] = useState(false);
  const me = characters[e.actorId];
  const dead = e.mode === "dead";
  const rules = deathRules(world, chat);

  const stats = useMemo(() => {
    const out: [string, string][] = [];
    if (e.by) out.push(["Brought down by", veil.hide(e.by)]);
    if (e.rounds) out.push(["Rounds lasted", String(e.rounds)]);
    if (e.slain?.length) out.push(["Foes slain", veil.hide(counted(e.slain))]);
    if (e.dead?.length) out.push(["Also dead", listed(e.dead.map((id) => characters[id]?.name).filter(Boolean))]);
    if (dead) {
      const days = daysSurvived(chat, world);
      out.push(["Days survived", days ? String(days) : "Less than one"]);
    }
    if (e.mode === "out") {
      if (e.hours) out.push(["Time lost", `${e.hours} ${e.hours === 1 ? "hour" : "hours"}`]);
      if (e.lost?.coins) out.push(["Coins lost", String(e.lost.coins)]);
      if (e.lost?.xp) out.push(["XP lost", String(e.lost.xp)]);
      if (e.lost?.items.length) out.push(["Left behind", veil.hide(counted(e.lost.items.flatMap((i) => Array<string>(i.quantity).fill(i.name))))]);
      if (e.lost?.wear) out.push(["Gear wear", `${e.lost.wear}%`]);
      const effects = rules.effects.flatMap((u) => effectOf(u, rulesOf(world))?.name || []);
      if (effects.length) out.push(["Effects", listed(effects)]);
    }
    return out;
  }, [chat, characters, dead, e, rules.effects, veil, world]);

  const { companions, others } = useMemo(() => {
    const states = deriveStates(chat, characters);
    const cal = calendarOf(world);
    const now = chatTime(chat, world);
    const old = (c: Character) => c.born === undefined || ageAt(cal, c.born, now) >= YOUNGEST_PLAYED;
    const alive = livingGroup(chat, characters, states).filter((c) => c.id !== me.id);
    const cast = worldCast(everyone, chat.worldId);
    return {
      companions: alive.filter(old),
      others: (cast.length ? cast : Object.values(everyone)).filter((c) => c.id !== me.id && !alive.some((a) => a.id === c.id) && !(states[c.id] && (isDead(states[c.id]) || atZero(characters[c.id], states[c.id]))) && old(c)).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [chat, characters, everyone, me.id, world]);

  const create_ = () => {
    const { saveCharacter, setView } = useStore.getState();
    const c = blankCharacter();
    saveCharacter({ ...c, name: "My Character", homes: world ? [{ worldId: world.id, locationIds: [] }] : [] });
    setView({ kind: "characters", editingId: c.id });
  };

  const face = (c: Character, label: string) => (
    <button key={c.id} className="death-choice flex items-center gap-2.5 text-left" onClick={() => void goOnAs(chat.id, c.id)}>
      <Avatar name={c.name} color={c.color} src={c.avatar} size={30} />
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
  const rise = (i: number) => ({ initial: { opacity: 0, y: still ? 0 : 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: still ? 0 : 0.8, delay: still ? 0 : 0.35 + i * 0.22, ease: "easeOut" as const } });

  return (
    <motion.div
      role="dialog"
      aria-label={dead ? "Death" : "Knocked out"}
      className={`death absolute inset-0 z-30 overflow-hidden ${still ? "death-still" : ""}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: still ? 0 : 0.4 } }}
      transition={{ duration: still ? 0 : 1.1, ease: "easeOut" }}
    >
      <div className="death-cloud death-cloud-a" />
      <div className="death-cloud death-cloud-b" />
      <div className="absolute inset-0 overflow-y-auto">
        <div className="flex min-h-full items-center justify-center px-12 py-16">
        <div className="death-box flex w-full max-w-xl flex-col items-center gap-6 px-8 py-8 text-center">
          <motion.div {...rise(0)}>
            <FullSkull className={dead ? "text-rose-200" : "text-zinc-200"} />
          </motion.div>
          <motion.h2 {...rise(1)} className={`font-display text-5xl font-bold tracking-widest ${dead ? "text-rose-200" : "text-zinc-100"}`}>
            {dead ? "DEATH" : "KNOCKED OUT"}
          </motion.h2>
          {picking ? (
            <motion.div key="pick" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="w-full space-y-3">
              <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto">{others.map((c) => face(c, c.name))}</div>
              <div className="flex justify-center gap-2">
                <button className="death-choice flex items-center gap-1.5" onClick={() => setPicking(false)}>
                  <ArrowLeft size={14} /> Back
                </button>
                <button className="death-choice flex items-center gap-1.5" onClick={create_}>
                  <Plus size={14} /> Create
                </button>
              </div>
            </motion.div>
          ) : (
            <>
              <motion.dl {...rise(2)} className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1.5 text-sm">
                {stats.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-right text-zinc-400">{k}</dt>
                    <dd className="max-w-72 text-left text-zinc-100">{v}</dd>
                  </div>
                ))}
              </motion.dl>
              <motion.div {...rise(3)} className="flex flex-wrap justify-center gap-2.5">
                {e.mode === "out" && (
                  <button autoFocus className="death-choice" onClick={() => void comeRound(chat.id)}>
                    Wake up
                  </button>
                )}
                {e.mode === "back" && (
                  <button autoFocus className="death-choice" onClick={() => goBack(chat.id)}>
                    Go back
                  </button>
                )}
                {dead && (
                  <>
                    {companions.map((c) => face(c, `Play as ${c.name}`))}
                    <button className="death-choice" onClick={() => setPicking(true)}>
                      New character
                    </button>
                    <button className="death-choice" onClick={() => endStory(chat.id)}>
                      End adventure
                    </button>
                  </>
                )}
              </motion.div>
            </>
          )}
        </div>
        </div>
      </div>
      <button className="absolute top-3 right-3 flex size-10 items-center justify-center rounded-full bg-black text-zinc-300 shadow-[0_0_14px_8px_#000] transition hover:text-white" title="Read the story" onClick={() => useAside.setState({ chatId: chat.id })}>
        <Eye size={16} />
      </button>
    </motion.div>
  );
}

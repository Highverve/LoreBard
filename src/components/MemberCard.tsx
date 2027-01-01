import { callName } from "../lib/callname";
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Brain, ChevronDown, Coins, Eye, HeartHandshake, Crown, Dices, Drama, Flame, LogOut, MessageCircle, Moon, Hourglass, Package, PictureInPicture2, ScanEye, Store, UserPlus, Users,
} from "lucide-react";
import type { Character, EffectUse, ID, Item, Notice, ParticipantState, Resource, Rules, SceneStatus, TurnMode } from "../types";
import { useStore } from "../store";
import {
  castOnSomeone, castText, openShop, performAction, promptCharacter, inviteAlong, sendAway, setInGroup, setPlayerRole, setTurnMode,
  endEffect, lookAgain, setWatch,
} from "../lib/engine";
import { refusedFor } from "../lib/joining";
import { groupOf, watchOver } from "../lib/ambush";
import { calendarOf, chatTime, spanLabel } from "../lib/calendar";
import { isSlow, typeOf } from "../lib/actiontypes";
import { fightOf } from "../lib/combat";
import { actionText } from "../lib/itemactions";
import { iconOf } from "./ActionTypes";
import { XP_RATES, atCap, xpToNext } from "../lib/levels";
import { difficultyOf } from "../lib/difficulty";
import { DifficultySelect } from "./DifficultyPage";
import { PointsButton } from "./LevelUp";
import { asTheyAre, attributesOf, barsOf, blockedBy, costText, effectDoes, effectsOn, itemRules, rulesFor, timeLeft, usesText, roundsOf, type Holding } from "../lib/rules";
import { abilityMod, barMax, barStart, fmtMod, isDown, resourceDef, resourceDefs } from "../lib/mechanics";
import { isPresent } from "../lib/scene";
import { Avatar } from "./Avatar";
import { NoticeEye } from "./NoticeEye";
import { MemoriesDialog } from "./MemoriesDialog";
import { PLAYER, scoreOf, tierOf } from "../lib/relations";
import { StealButton } from "./PocketCard";
import { useChatCharacters, useRealCharacters } from "./useChatCharacters";
import { holdsUp, nextLook, strangersIn, type Known } from "../lib/strangers";
import { fitOf } from "../lib/body";
import { Gear } from "./Gear";
import { CraftDialog } from "./CraftDialog";
import { inNeed, restoring } from "../lib/itembars";
import { knownDefects, liftsOne, toLift } from "../lib/unknown";

const TURN_MODES: { value: TurnMode; label: string; hint: string }[] = [
  { value: "always", label: "Always", hint: "Replies after every message you send" },
  { value: "contextual", label: "Context", hint: "Replies when it makes sense (the DM decides)" },
  { value: "manual", label: "Manual", hint: "Only speaks when you press Speak" },
];

export type DeedTab = "spells" | "items" | "checks";

/** Party cards the user opened (by chat and character), kept across reloads. Cards start collapsed. */
const OPEN_KEY = "lorebard.openCards";
const openCards = new Set<string>((() => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
})());

function useCardOpen(key: string): [boolean, (open: boolean) => void] {
  const [open, set] = useState(() => openCards.has(key));
  return [
    open,
    (v) => {
      if (v) openCards.add(key);
      else openCards.delete(key);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...openCards]));
      set(v);
    },
  ];
}

/** Asks them to come along, or parts ways. */
function GroupButton({ chatId, c, states, joined, busy }: { chatId: ID; c: Character; states: Record<ID, ParticipantState>; joined: boolean; busy: boolean }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const no = !joined && chat?.playerCharacterId ? refusedFor(chat, world, c.id, scoreOf(states, c.id, chat.playerCharacterId)) : 0;
  const fighting = !joined && !!chat && !!fightOf(chat);
  return (
    <button
      className="icon-btn p-1"
      title={joined ? "Part ways (stays here)" : no ? `Said no. Ask again in ${spanLabel(calendarOf(world), no)}` : fighting ? "Not in a fight" : "Invite to your group"}
      disabled={busy || no > 0 || fighting}
      onClick={() => (joined ? setInGroup(chatId, c.id, false) : void inviteAlong(chatId, c.id))}
    >
      {joined ? <Users size={14} className="text-ember" /> : <UserPlus size={14} />}
    </button>
  );
}

export function MemberCard({
  chatId,
  character: c,
  state: st,
  states,
  turnMode,
  status,
  party,
  isPlayer,
  notice,
  busy,
  onGrab,
  onPop,
}: {
  chatId: string;
  character: Character;
  state: ParticipantState;
  /** Everyone's. */
  states: Record<ID, ParticipantState>;
  turnMode: TurnMode;
  status: SceneStatus;
  party: Character[];
  isPlayer: boolean;
  /** Whether they have noticed you: not for those who travel with you. */
  notice?: Notice;
  busy: boolean;
  /** In a panel: take the card out over the story. */
  onGrab?: (e: ReactPointerEvent) => void;
  onPop?: () => void;
}) {
  const known = useKnown(chatId, c.id);
  const [tab, setTab] = useState<DeedTab | null>(null);
  const down = isDown(c, st);
  // With every effect on them counted in.
  const now = asTheyAre(c, st);
  const on = effectsOn(c, st).filter((h) => !h.hidden);
  const rules = rulesFor(c);
  const plain = st.conditions.filter((x) => !on.some((h) => h.effect.name.toLowerCase() === x.toLowerCase()));
  const bars = resourceDefs(c);
  // Of someone not fully made out: what is worn or held, and the actions you've seen.
  const shown = known.depth >= 3 ? { c, st } : { c: { ...c, spells: c.spells.filter((s) => known.acts.includes(s.name)) }, st: { ...st, inventory: st.inventory.filter((i) => i.equipped) } };

  const playAnyone = useStore((s) => s.settings.playAnyone);
  const [open, setOpen] = useCardOpen(`${chatId}:${c.id}`);

  return (
    <div
      className={`group relative rounded-xl border p-3 transition ${down ? "border-blood/40 bg-ink-950/40" : isPlayer ? "bg-ink-950/40" : "border-transparent hover:bg-ink-950/40"}`}
      style={isPlayer && !down ? { borderColor: `${c.color}55`, boxShadow: `inset 0 0 0 1px ${c.color}22` } : undefined}
    >
      <div className="flex cursor-pointer items-center gap-2.5" title={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)} onPointerDown={onGrab && ((e) => !(e.target as Element).closest("button") && onGrab(e))}>
        <div className={down ? "grayscale" : ""}>
          <Avatar name={c.name} color={c.color} src={c.avatar} size={38} />
        </div>
        <div className="min-w-0 flex-1">
          <div className={`flex items-center gap-1.5 ${isPlayer ? "" : "pr-5"}`}>
            <span className="truncate font-display font-semibold" style={{ color: c.color }}>
              {c.name}
            </span>
            {isPlayer && (
              <span className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wider text-ink-950" style={{ background: c.color }}>
                You
              </span>
            )}
            {notice && !down && <NoticeEye now={notice} />}
            <ChevronDown size={13} className={`shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
          </div>
          <div className="text-xs text-muted">
            {known.depth >= 1 ? `Lv ${st.level ?? c.stats.level} ${c.stats.className}` : known.named ? "" : "Stranger"}
            {known.ac && `${known.depth >= 1 || !known.named ? " · " : ""}AC ${now.stats.armorClass}`}
          </div>
        </div>
        {!isPlayer && (
          <div className="absolute top-1.5 right-1.5 flex items-center" onClick={(e) => e.stopPropagation()}>
            {/* The box behind the buttons comes and goes with them, or it dims the end of a long name. */}
            <div className="pointer-events-none flex items-center rounded-lg bg-ink-950/90 opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
              {onPop && (
                <button className="icon-btn p-1" title="Pop out over the story (or drag it there)" onClick={onPop}>
                  <PictureInPicture2 size={14} />
                </button>
              )}
              <LookButton chatId={chatId} id={c.id} busy={busy} />
              <GroupButton chatId={chatId} c={c} states={states} joined={status === "group"} busy={busy || down} />
              <button className="icon-btn p-1" title={`Trade with ${c.name}`} disabled={busy} onClick={() => void openShop(chatId, c.id)}>
                <Store size={14} />
              </button>
              {status === "scene" && !down && <StealButton chatId={chatId} id={c.id} busy={busy} />}
              <button className="icon-btn p-1" title="Leave the scene" disabled={busy} onClick={() => sendAway(chatId, c.id)}>
                <LogOut size={14} />
              </button>
            </div>
            {(playAnyone || status === "group") && (
              <button className="icon-btn p-1" title={`Play as ${c.name}`} disabled={busy} onClick={() => setPlayerRole(chatId, c.id)}>
                <Crown size={14} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Collapsed: only the first bar (usually HP). */}
      {(open && known.depth >= 1 ? bars : bars.slice(0, 1)).map((r) => (
        <Bar key={r.key} resource={r} max={barMax(r, st)} value={st.resources[r.key] ?? barStart(r)} vague={known.depth < 1} />
      ))}

      <AnimatePresence initial={false}>
      {open && (
      <motion.div key="more" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
      {known.depth >= 2 && <PurseLine coins={st.coins ?? 0} level={st.level ?? c.stats.level} xp={st.xp ?? 0} rules={rules} chatId={isPlayer ? chatId : undefined} />}
      {isPlayer && <PointsButton chatId={chatId} c={c} st={st} />}
      {known.depth >= 1 && (plain.length > 0 || on.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {on.map((h, i) => (
            <EffectPill key={`${h.effect.id}-${i}`} chatId={chatId} who={c.id} held={h} rules={rules} />
          ))}
          {plain.map((x) => (
            <span key={x} className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[11px] capitalize text-amber-200">
              {x}
            </span>
          ))}
        </div>
      )}

      {!isPlayer && (
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <Feelings chatId={chatId} c={c} st={st} party={party} />
          </div>
          <MemoriesButton chatId={chatId} c={c} />
        </div>
      )}

      {/* Turn mode (not for the character the player plays: they speak through the composer) */}
      {isPlayer ? (
        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-ink-950/70 px-2 py-1.5 text-[11px] text-muted">
          <Drama size={12} style={{ color: c.color }} /> <span className="min-w-0 flex-1 truncate">You speak and act as {callName(c.name)}.</span>
          <DifficultyPick chatId={chatId} rules={rulesFor(c)} />
        </div>
      ) : (
      <div className="mt-3 flex items-center gap-2">
        <div className="relative grid flex-1 grid-cols-3 rounded-lg bg-ink-950/70 p-0.5 text-[11px]">
          {/* Slides by itself, by CSS: animated by its place on screen, it would trail behind a window being moved. */}
          <span className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md bg-ember transition-transform duration-200 ease-out" style={{ transform: `translateX(${TURN_MODES.findIndex((m) => m.value === turnMode) * 100}%)` }} />
          {TURN_MODES.map((m) => (
            <button
              key={m.value}
              title={m.hint}
              onClick={() => setTurnMode(chatId, c.id, m.value)}
              className={`relative rounded-md px-1.5 py-1 transition ${turnMode === m.value ? "text-ink-950" : "text-muted hover:text-parchment"}`}
            >
              <span className="relative">{m.label}</span>
            </button>
          ))}
        </div>
        <button className="btn-ghost px-2 py-1 text-xs" title={`Prompt ${c.name} to take a turn`} disabled={busy} onClick={() => promptCharacter(chatId, c.id)}>
          <MessageCircle size={13} /> Speak
        </button>
      </div>
      )}

      {/* What they can do (yours are sections of their own) */}
      {!isPlayer && (
      <div className="mt-2 flex gap-1 text-xs">
        {(
          [
            ["spells", Flame, `Actions (${shown.c.spells.length})`],
            ["items", Package, `Items (${shown.st.inventory.length})`],
            ["checks", Dices, "Checks"],
          ] as const
        )
          .filter(([key]) => (key === "spells" ? shown.c.spells.length > 0 : known.depth >= (key === "items" ? 1 : 2)))
          .map(([key, Icon, label]) => (
          <button
            key={key}
            onClick={() => setTab(tab === key ? null : key)}
            className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md py-1 transition ${tab === key ? "bg-white/8 text-parchment" : "text-muted hover:bg-white/4 hover:text-parchment"}`}
          >
            <Icon size={12} /> {label}
            <ChevronDown size={11} className={`transition ${tab === key ? "rotate-180" : ""}`} />
          </button>
        ))}
      </div>
      )}

      <AnimatePresence initial={false}>
        {tab && (tab === "spells" ? shown.c.spells.length > 0 : known.depth >= (tab === "items" ? 1 : 2)) && (
          <motion.div key="tab" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2">
              <Deeds chatId={chatId} character={shown.c} state={shown.st} states={states} party={party} tab={tab} canAct={status === "group"} busy={busy} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}


const FULLY: Pick<Known, "depth" | "named" | "ac" | "acts"> = { depth: 3, named: true, ac: true, acts: [] };
/** What you know of someone here. */
export function useKnown(chatId: ID, id: ID): Pick<Known, "depth" | "named" | "ac" | "acts"> {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  return strangersIn(chat, useRealCharacters(chatId), world).get(id) ?? FULLY;
}

/** Another try at making someone out, once some hours have gone by. */
export function LookButton({ chatId, id, busy }: { chatId: ID; id: ID; busy: boolean }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const characters = useRealCharacters(chatId);
  const wait = chat && nextLook(chat, characters, world, id);
  if (wait === undefined) return null;
  return (
    <button className="icon-btn p-1" title={wait ? `Look closer (in ${spanLabel(calendarOf(world), Math.ceil(wait))})` : "Look closer"} disabled={busy || wait > 0} onClick={() => lookAgain(chatId, id)}>
      <ScanEye size={14} />
    </button>
  );
}

/** What someone can do: their actions, their things, or a check. */
export function Deeds({ chatId, character: c, state: st, states, party, tab, canAct, busy }: {
  chatId: string;
  character: Character;
  state: ParticipantState;
  /** Everyone's. */
  states: Record<ID, ParticipantState>;
  party: Character[];
  tab: DeedTab;
  /** Only you and your group act on command; others act on their own turns. */
  canAct: boolean;
  busy: boolean;
}) {
  const [targetId, setTargetId] = useState(c.id);
  const target = party.find((x) => x.id === targetId) ?? c;
  /** What exactly they do with the next action ("convince her to hand over the key"); cleared once used. */
  const [detail, setDetail] = useState("");
  const how = detail.trim() || undefined;
  const fighting = useStore((s) => tab === "spells" && !!s.chats[chatId] && !!fightOf(s.chats[chatId]));
  /** Which of the target's things something that removes defects is for. */
  const [mend, setMend] = useState("");
  const used = () => (setDetail(""), setMend(""));
  /** Who else is here to aim at: foes, then the rest. */
  const characters = useChatCharacters(chatId);
  const present = useStore((s) => s.chats[chatId]?.participants);
  const here = useMemo(() => {
    const all = (present ?? []).filter((p) => isPresent(p) && p.characterId !== c.id && characters[p.characterId] && !isDown(characters[p.characterId], states[p.characterId]));
    return [...all.filter((p) => p.monster), ...all.filter((p) => !p.monster && p.status !== "group"), ...all.filter((p) => !p.monster && p.status === "group")].map((p) => characters[p.characterId]);
  }, [present, characters, states, c.id]);
  const down = isDown(c, st);
  /** The group rests as one, and one of them can stay up; nobody does alone. */
  const chat = useStore((s) => (tab === "checks" ? s.chats[chatId] : undefined));
  const group = chat ? groupOf(chat, characters, states) : [];
  const inGroup = group.some((g) => g.id === c.id);
  const together = inGroup && group.length > 1;
  const guard = chat && watchOver(chat, characters, states);
  const now = asTheyAre(c, st);
  const rules = rulesFor(c);
  const act = (action: Parameters<typeof performAction>[1], text: string) => performAction(chatId, action, text);
  const wear = (i: Item, on: boolean, slot?: string) => {
    const held = i.kind === "weapon" || fitOf(i) === "hand";
    act({ kind: "equip", actor: c.id, item: i.name, equipped: on, slot }, `${c.name} ${held ? (on ? "readies" : "puts away") : on ? "puts on" : "takes off"} the ${i.name}.`);
  };
  const flawed = knownDefects(states[target.id]);
  const mends = flawed.length > 1 && (tab === "spells" ? c.spells.some((s) => liftsOne(s.effects, rules)) : tab === "items" && st.inventory.some((i) => liftsOne(itemRules(i).effects, rules)));
  /** What of theirs could do with the repairs or refills at hand. */
  const short = (uses: EffectUse[] | undefined) => { const r = restoring(uses, rules); return r ? inNeed(states[target.id]?.inventory ?? [], r.key, rules) : []; };
  const worn = [...new Map((tab === "spells" ? c.spells.map((s) => s.effects) : tab === "items" ? st.inventory.map((i) => itemRules(i).effects) : []).flatMap(short).map((i) => [i.name, i])).values()];
  const [fix, setFix] = useState("");
  const [crafts, setCrafts] = useState(false);
  /** The item it's for, or false when that isn't settled yet. */
  const aimed = (uses: EffectUse[] | undefined): string | undefined | false => {
    if (restoring(uses, rules)) return (short(uses).find((i) => i.name === fix) ?? short(uses)[0])?.name;
    if (!liftsOne(uses, rules)) return undefined;
    const { item, problem } = toLift(target, states[target.id], flawed.some((i) => i.name === mend) ? mend : undefined);
    if (item || (!flawed.length && uses!.length > 1)) {
      if (/^Pick which item/.test(useStore.getState().error ?? "")) useStore.getState().setError(null);
      return item;
    }
    useStore.getState().setError(`${problem}.`);
    return false;
  };

  return (
    <div className="space-y-1">
      {tab !== "checks" && party.length > 1 && (
        <label className="mb-1 flex items-center gap-2 text-[11px] text-muted">
          Target
          <select className="field py-1 text-xs" value={target.id} onChange={(e) => setTargetId(e.target.value)}>
            {party.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === c.id ? `${p.name} (self)` : p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mends && canAct && (
        <label className="mb-1 flex items-center gap-2 text-[11px] text-muted">
          Defect
          <select className="field py-1 text-xs" title="Which item to remove defects from" value={flawed.some((i) => i.name === mend) ? mend : ""} onChange={(e) => setMend(e.target.value)}>
            <option value="">Pick an item…</option>
            {flawed.map((i) => (
              <option key={i.id} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {worn.length > 1 && canAct && (
        <label className="mb-1 flex items-center gap-2 text-[11px] text-muted">
          Repair
          <select className="field py-1 text-xs" value={worn.some((i) => i.name === fix) ? fix : ""} onChange={(e) => setFix(e.target.value)}>
            <option value="">Most worn</option>
            {worn.map((i) => (
              <option key={i.id} value={i.name}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(tab === "spells" || tab === "items") && canAct && (
        <input
          className="field mb-1 py-1 text-xs"
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          placeholder="Details (optional): what exactly they do"
          title="Added to the next action you pick: what you're trying to do with it. It decides what a resisted action does when it takes hold."
        />
      )}

      {!canAct && <div className="px-1 pb-1 text-[10px] text-muted">Not in your group: they act on their own turns.</div>}
      {tab === "spells" &&
        (c.spells.length === 0 ? (
          <div className="px-1 py-2 text-xs text-muted">No actions.</div>
        ) : (
          c.spells.map((s, i) => {
            const group = s.group?.trim() || "Actions";
            const showGroup = new Set(c.spells.map((x) => x.group?.trim() || "Actions")).size > 1 && (i === 0 || (c.spells[i - 1].group?.trim() || "Actions") !== group);
            const cost = resourceDef(c, barsOf(s)[0]?.key ?? "");
            const blocked = blockedBy(s, c, st);
            const uses = usesText(s, st);
            const type = typeOf(s, rulesFor(c));
            const Icon = iconOf(type);
            const slow = fighting && isSlow(s, rulesFor(c));
            return (
              <div key={s.id}>
              {showGroup && <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted/70">{group}</div>}
              <button
                disabled={busy || !!blocked || slow || down || !canAct}
                title={slow ? "Takes too long in a fight" : blocked ? blocked : [type.name, s.description, costText(s, c), uses && `${uses} uses`].filter(Boolean).join(" — ")}
                onClick={() => {
                  const on = aimed(s.effects);
                  if (on === false) return;
                  used();
                  const cast = { kind: "cast" as const, actor: c.id, spell: s.name, target: target.id, detail: how, on };
                  const said = castText(c, s, target, how ?? (on && `for the ${on}`));
                  if (target.id !== c.id) void castOnSomeone(chatId, cast, said);
                  else act(cast, said);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-arcane/10 disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <Icon size={12} className={s.effect === "healing" ? "text-emerald-400" : "text-ember"} />
                <span className="flex-1 truncate text-parchment">
                  {s.name}
                  {!!s.rank && <span className="ml-1.5 text-[10px] text-amber-300">Rank {s.rank}</span>}
                  {uses && <span className={`ml-1.5 text-[10px] tabular-nums ${uses.startsWith("0/") ? "text-rose-300" : "text-sky-300"}`}>{uses}</span>}
                </span>
                {s.dice && <span className="font-mono text-muted">{s.dice}</span>}
                <span className="w-16 truncate text-right tabular-nums" style={{ color: cost?.color ?? "#9d93a8" }}>
                  {costText(s, c)}
                </span>
              </button>
              </div>
            );
          })
        ))}

      {tab === "items" && (
        <Gear
          chatId={chatId}
          c={c}
          st={st}
          locked={busy || down || !canAct}
          onWear={wear}
          onCraft={() => setCrafts(true)}
          others={here}
          onAct={(i, a, more) => {
            if (a.does === "equip") return wear(i, !i.equipped);
            const does = { kind: "item_action" as const, actor: c.id, item: i.name, action: a.id, ...more, ...(a.free && { free: true }) };
            if (a.does === "drop") return act(does, more.quantity! > 1 ? `${c.name} ${a.verb || "drops"} ${more.quantity} × ${i.name}.` : actionText(c.name, a, i.name));
            if (a.does === "give") return act(does, `${c.name} ${a.verb || "gives"} ${more.quantity! > 1 ? `${more.quantity} ×` : "the"} ${i.name} to ${characters[more.target ?? ""]?.name ?? "someone"}.`);
            if (a.does === "inspect" || a.does === "butcher") return act(does, actionText(c.name, a, i.name));
            const on = aimed([...(a.does === "use" ? (itemRules(i).effects ?? []) : []), ...(a.effects ?? [])]);
            if (on === false) return;
            used();
            // Whom it's for: picked on the card, or the one picked above.
            const whom = more.target ?? (a.does === "use" || a.target ? target.id : undefined);
            const name = whom && whom !== c.id ? characters[whom]?.name : undefined;
            act({ ...does, target: whom, on, how }, actionText(c.name, a, i.name, on ? `${name ? `${name}'s` : "the"} ${on}` : name, how));
          }}
        />
      )}
      <CraftDialog chatId={chatId} who={c.id} open={crafts} onClose={() => setCrafts(false)} />

      {tab === "checks" && (
        <>
          <div className="grid grid-cols-3 gap-1">
            {attributesOf(rules).map((a) => (
              <button
                key={a.key}
                disabled={busy || !canAct}
                title={[`${a.name} check`, a.text].filter(Boolean).join(": ")}
                onClick={() => act({ kind: "check", actor: c.id, ability: a.key, label: `${a.name} check` }, `${c.name} makes a ${a.name} check.`)}
                className="rounded-lg border border-white/5 bg-ink-950/50 py-1.5 text-xs transition hover:border-ember/30 hover:bg-ember/5 disabled:opacity-40"
              >
                <div className="font-semibold uppercase text-muted">{a.short}</div>
                <div className="text-ember">{fmtMod(abilityMod(now.stats.abilities[a.key] ?? 10))}</div>
              </button>
            ))}
          </div>
          <div className="mt-1 flex gap-1">
            <button
              disabled={busy || !canAct}
              onClick={() => act({ kind: "rest", actor: c.id, length: "short", all: together }, `${together ? "The group" : c.name} takes a short rest.`)}
              title="About an hour's breather. Bars don't refill, but some actions can be used again."
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs text-muted transition hover:bg-white/5 hover:text-parchment disabled:opacity-40"
            >
              <Hourglass size={12} /> Short rest
            </button>
            <button
              disabled={busy || !canAct}
              onClick={() => act({ kind: "rest", actor: c.id, all: together }, `${together ? "The group" : c.name} takes a long rest${together && guard ? `, with ${guard.name} on watch` : ""}.`)}
              title={`A night's sleep: every bar refills, and used-up actions come back${together ? ", for the whole group" : ""}`}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs text-muted transition hover:bg-white/5 hover:text-parchment disabled:opacity-40"
            >
              <Moon size={12} /> Long rest
            </button>
          </div>
          {inGroup && (
            <label className={`mt-1 flex items-center gap-1.5 px-1 text-xs text-muted ${together ? "" : "opacity-40"}`} title={together ? "Over a long rest: notices danger better, recovers half" : "Takes someone else in your group"}>
              <Eye size={12} /> On watch
              <select className="field min-w-0 flex-1 py-0.5 text-xs" disabled={busy || !together} value={guard?.id ?? ""} onChange={(e) => setWatch(chatId, e.target.value || undefined)}>
                <option value="">Nobody</option>
                {group.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </div>
  );
}

/** Opens what this character remembers of the chat. */
function MemoriesButton({ chatId, c }: { chatId: string; c: Character }) {
  const [open, setOpen] = useState(false);
  const count = useStore((s) => (s.chats[chatId]?.memories ?? []).filter((m) => m.characterId === c.id).length);
  return (
    <>
      <button
        className="mt-2 inline-flex shrink-0 items-center gap-1 rounded-full border border-white/8 px-2 py-0.5 text-[11px] text-muted transition hover:border-white/20 hover:text-parchment"
        title={`What ${c.name} remembers of this adventure`}
        onClick={() => setOpen(true)}
      >
        <Brain size={11} /> {count}
      </button>
      <MemoriesDialog chatId={chatId} character={c} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** How this character feels about you and the others here, as small chips (neutral ones hidden, except toward you). */
function Feelings({ chatId, c, st, party }: { chatId: string; c: Character; st: ParticipantState; party: Character[] }) {
  const playerId = useStore((s) => s.chats[chatId]?.playerCharacterId);
  const personaName = useStore((s) => s.settings.persona?.name);
  const playing = party.some((p) => p.id === playerId);
  const youId = playing && playerId ? playerId : PLAYER;
  const rows = [
    { id: youId, name: "you" },
    ...party.filter((p) => p.id !== c.id && p.id !== youId).map((p) => ({ id: p.id, name: callName(p.name) })),
  ]
    .map((o, i) => ({ ...o, score: st.relations?.[o.id] ?? 0, you: i === 0 }))
    .filter((o) => o.you || tierOf(o.score).label !== "Neutral");
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {rows.map((o) => {
        const tier = tierOf(o.score);
        return (
          <span
            key={o.id}
            title={`${c.name} → ${o.you ? (playing ? party.find((p) => p.id === youId)?.name : personaName || "you") : o.name}: ${o.score} of -100 to 100`}
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
            style={{ borderColor: `${tier.color}40`, background: `${tier.color}14`, color: tier.color }}
          >
            <HeartHandshake size={11} />
            {tier.label} {o.you ? "to you" : `to ${o.name}`}
            <span className="tabular-nums opacity-70">{o.score > 0 ? `+${o.score}` : o.score}</span>
          </span>
        );
      })}
    </div>
  );
}

/** The adventure's difficulty, to change as you go. */
function DifficultyPick({ chatId, rules }: { chatId: ID; rules: Rules }) {
  const picked = useStore((s) => s.chats[chatId]?.difficulty);
  const updateChat = useStore((s) => s.updateChat);
  return <DifficultySelect rules={rules} value={difficultyOf({ difficulty: picked }, rules).id} onChange={(difficulty) => updateChat(chatId, (c) => ({ ...c, difficulty }))} className="max-w-24 shrink-0 cursor-pointer appearance-none truncate bg-transparent text-right text-ember/90 outline-none hover:text-amber-200" />;
}

/** Coins carried, and progress toward the next level. */
function PurseLine({ coins, level, xp, rules, chatId }: { coins: number; level: number; xp: number; rules: Rules; chatId?: ID }) {
  const rate = useStore((s) => (chatId ? s.chats[chatId]?.xpRate : undefined) ?? 1);
  const updateChat = useStore((s) => s.updateChat);
  const need = xpToNext(level, rules);
  const done = atCap(level, rules);
  return (
    <div className="mt-2.5 flex items-center gap-3 text-[11px] text-muted">
      <span className="flex shrink-0 items-center gap-1 text-yellow-200/90" title="Coins carried">
        <Coins size={12} />
        <motion.span key={coins} initial={{ scale: 1.35 }} animate={{ scale: 1 }} className="tabular-nums">
          {coins.toLocaleString()}
        </motion.span>
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5" title={done ? `Level ${level} is the highest in this world` : `${xp} of ${need} XP to level ${level + 1}`}>
        <span className="shrink-0 uppercase tracking-wider">XP</span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-ink-950">
          <motion.div className="h-full rounded-full bg-amber-300/80" initial={false} animate={{ width: `${done ? 100 : Math.min(100, (xp / need) * 100)}%` }} />
        </div>
        <span className="shrink-0 tabular-nums">
          {done ? "highest" : `${xp}/${need}`}
        </span>
        {chatId && !done && (
          <select
            className={`shrink-0 cursor-pointer appearance-none bg-transparent text-right tabular-nums outline-none hover:text-parchment ${rate === 1 ? "" : "text-amber-200"}`}
            title="XP multiplier"
            aria-label="XP multiplier"
            value={rate}
            onChange={(e) => updateChat(chatId, (c) => ({ ...c, xpRate: Number(e.target.value) === 1 ? undefined : Number(e.target.value) }))}
          >
            {XP_RATES.map((n) => (
              <option key={n} value={n} className="bg-ink-900 text-parchment">
                ×{n}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

/** An effect on someone: what it does and how long it has left, on hover. Click to end it. */
function EffectPill({ chatId, who, held, rules }: { chatId: string; who: ID; held: Holding; rules: Rules }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const busy = useStore((s) => s.generating !== null);
  const { effect: e, from } = held;
  const left = chat && from === "effect" ? timeLeft(held, { at: chatTime(chat, world), round: roundsOf(chat) }, calendarOf(world).hoursPerDay * 60) : undefined;
  const source = from === "bar" ? "until the bar behind it is better" : from === "item" ? "from something worn" : (left ?? "until cured");
  const cls = `inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${e.good ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" : "border-amber-400/25 bg-amber-400/10 text-amber-200"}`;
  const inside = (
    <>
      {e.name}
      {left && <span className="opacity-60">{left}</span>}
    </>
  );
  const title = `${[e.text, effectDoes(e, rules)].filter(Boolean).join(". ")} (${source})`;
  if (from !== "effect")
    return (
      <span className={cls} title={title}>
        {inside}
      </span>
    );
  return (
    <button className={`${cls} hover:brightness-125`} disabled={busy} title={`${title}. Click to end it.`} onClick={() => endEffect(chatId, who, e.name)}>
      {inside}
    </button>
  );
}

export function Bar({ resource, value, max: maxNow, vague = false }: { /** In words: nobody has made out how much is left. */ vague?: boolean; resource: Resource; value: number; /** With levels gained in the adventure. */ max?: number }) {
  const { name: label, color } = resource;
  const max = maxNow ?? resource.max;
  const from = `${color}99`;
  const to = color;
  const min = Math.min(resource.min ?? 0, max);
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  return (
    <div className="mt-2.5">
      <div className="mb-1 flex justify-between text-[11px] text-muted">
        <span className="uppercase tracking-wider">{label}</span>
        <motion.span key={value} initial={{ scale: 1.35, color: to }} animate={{ scale: 1, color: "#9d93a8" }} transition={{ duration: 0.6 }} className="tabular-nums">
          {vague ? holdsUp(value, max) : `${value}/${max}`}
        </motion.span>
      </div>
      {!vague && <div className="h-1.5 overflow-hidden rounded-full bg-ink-950">
        <motion.div
          className="h-full rounded-full"
          style={{ background: `linear-gradient(90deg, ${from}, ${to})`, boxShadow: `0 0 10px ${to}88` }}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>}
    </div>
  );
}

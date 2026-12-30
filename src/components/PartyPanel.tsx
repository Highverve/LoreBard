import { callName } from "../lib/callname";
import { InteriorSelect } from "./InteriorSelect";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BookmarkPlus, Box, Brain, ChevronDown, Coins, HeartHandshake, Crown, Dices, Drama, Flame, Globe2, Loader2, LogOut, MessageCircle, Moon, Hourglass, Package, ScrollText, Sparkles, Store, UserPlus, Users, UsersRound, X,
} from "lucide-react";
import type { Character, CrowdMember, EffectUse, ID, Item, Location, ParticipantState, Resource, Rules, SceneStatus, TurnMode } from "../types";
import { useStore } from "../store";
import {
  bringIn, castOnSomeone, castText, crowdSpeaks, dismissCrowd, keepPlace, movePlace, setInterior, openShop, performAction, promoteCrowd, promptCharacter, sendAway, setInGroup, setPlayerRole, setTurnMode,
  endEffect,
} from "../lib/engine";
import { calendarOf, chatTime } from "../lib/calendar";
import { isSlow, typeOf } from "../lib/actiontypes";
import { fightOf } from "../lib/combat";
import { actionText } from "../lib/itemactions";
import { iconOf } from "./ActionTypes";
import { XP_RATES, atCap, xpToNext } from "../lib/levels";
import { PointsButton } from "./LevelUp";
import { asTheyAre, attributesOf, barName, barsOf, costText, effectDoes, effectsOn, itemRules, rulesFor, shortOf, timeLeft, roundsOf, type Holding } from "../lib/rules";
import { abilityMod, barMax, barStart, deriveStates, fmtMod, isDown, resourceDef, resourceDefs } from "../lib/mechanics";
import { placesOn } from "../lib/map";
import { crowdHere, isDiscovered, isPresent, placeOf, worldCast } from "../lib/scene";
import { Avatar } from "./Avatar";
import { MemoriesDialog } from "./MemoriesDialog";
import { PLAYER, tierOf } from "../lib/relations";
import { PortraitPicker } from "./PortraitPicker";
import { ChatMap } from "./ChatMap";
import { MonstersSection } from "./MonstersSection";
import { PanelSection } from "./PanelSection";
import { QuestPanel } from "./QuestPanel";
import { ThingsPanel } from "./ThingsPanel";
import { activeQuests, deriveQuestLog } from "../lib/questlog";
import { useChatCharacters } from "./useChatCharacters";
import { fitOf } from "../lib/body";
import { Gear } from "./Gear";
import { CraftDialog } from "./CraftDialog";
import { inNeed, restoring } from "../lib/itembars";
import { knownDefects, liftsOne, toLift } from "../lib/unknown";
import { ambienceFor, SILENT } from "../lib/ambience";
import { ambiencesOf } from "../lib/audio";
import { setPlaceAmbience } from "../lib/pictures";

const TURN_MODES: { value: TurnMode; label: string; hint: string }[] = [
  { value: "always", label: "Always", hint: "Replies after every message you send" },
  { value: "contextual", label: "Context", hint: "Replies when it makes sense (the DM decides)" },
  { value: "manual", label: "Manual", hint: "Only speaks when you press Speak" },
];


/** The right panel: the map and sound, then tabs for the cast (you, your group, others here, creatures, the crowd), what stands and lies in the place, and quests. */
export function PartyPanel({ chatId }: { chatId: string }) {
  const chat = useStore((s) => s.chats[chatId]);
  const saved = useStore((s) => s.characters);
  // Saved characters plus this chat's monsters.
  const characters = useChatCharacters(chatId);
  const worlds = useStore((s) => s.worlds);
  const busy = useStore((s) => s.generating !== null);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [tab, setTabState] = useState<PanelTab>(() => PANEL_TABS.find((t) => t.key === localStorage.getItem(TAB_KEY))?.key ?? "cast");
  const setTab = (t: PanelTab) => {
    setTabState(t);
    localStorage.setItem(TAB_KEY, t);
  };
  const ambienceMap = useStore((s) => s.ambiences);

  const states = useMemo(() => (chat ? deriveStates(chat, characters) : {}), [chat, characters]);

  if (!chat) return null;
  const world = chat.worldId ? worlds[chat.worldId] : undefined;
  const ambiences = ambiencesOf(world, ambienceMap);
  const locName = (id?: string) => placeOf(chat, world, id)?.name;
  const discovered = chat.places ?? [];
  const here = placeOf(chat, world, chat.currentLocationId);
  const hereIsNew = isDiscovered(chat, chat.currentLocationId);
  const present = chat.participants.filter(isPresent).filter((p) => characters[p.characterId] && states[p.characterId]);
  const everyoneHere = present.map((p) => characters[p.characterId]);
  const playerId = present.some((p) => p.characterId === chat.playerCharacterId) ? chat.playerCharacterId : undefined;
  const player = present.find((p) => p.characterId === playerId);
  const group = present.filter((p) => p.status === "group" && p.characterId !== playerId);
  const scene = present.filter((p) => p.status === "scene" && !p.monster);
  const monsters = present.filter((p) => p.monster).map((p) => characters[p.characterId]);
  const crowd = crowdHere(chat);

  // Who can be brought in: the world's cast first, then anyone else; never the dead or those already here.
  const gone = new Set(chat.participants.filter((p) => isPresent(p) || p.status === "dead").map((p) => p.characterId));
  const cast = worldCast(saved, chat.worldId);
  const available = [...cast, ...Object.values(saved).filter((c) => !cast.includes(c))].filter((c) => !gone.has(c.id));

  const card = (p: (typeof present)[number]) => {
    const c = characters[p.characterId];
    return (
      <motion.div key={p.characterId} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}>
        <MemberCard
          chatId={chatId}
          character={c}
          state={states[p.characterId]}
          states={states}
          turnMode={p.turnMode}
          status={p.status}
          party={everyoneHere}
          isPlayer={p.characterId === playerId}
          busy={busy}
        />
      </motion.div>
    );
  };

  return (
    <aside className="panel flex w-80 shrink-0 flex-col overflow-hidden rounded-2xl">
      {/* Where */}
      <section className="shrink-0 border-b border-white/5 p-4">
        <div className="flex items-center gap-1.5 text-xs text-muted" title="An adventure stays in the world it started in">
          <Globe2 size={12} />
          <span className="truncate">{world?.name ?? "No world"}</span>
        </div>
        {world && world.locations.length + discovered.length > 0 && (
          <>
            <div className="mt-3">
              <ChatMap chatId={chatId} />
            </div>
            {here && (
              <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
                <span className="shrink-0">Sound</span>
                <select
                  className="field flex-1 py-0.5 text-[11px]"
                  value={here.ambience ?? ""}
                  onChange={(e) => setPlaceAmbience(chatId, here.id, e.target.value || undefined)}
                >
                  <option value="">Auto{(() => { const a = ambienceFor({ ...here, ambience: undefined }, ambiences); return a ? ` (${a.name})` : " (none fits)"; })()}</option>
                  {ambiences.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value={SILENT}>Silent</option>
                </select>
              </div>
            )}
            {here && (
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted">
                <span className="shrink-0">Place</span>
                <InteriorSelect className="field flex-1 py-0.5 text-[11px]" places={[...world.locations, ...discovered]} loc={here} onChange={(interior) => setInterior(chatId, here.id, interior)} />
              </div>
            )}
            {hereIsNew && here && (
              <div className="mt-2 flex items-center gap-2 rounded-lg border border-dashed border-white/10 px-2.5 py-1.5 text-[11px] text-muted">
                {here.between ? (
                  <span className="min-w-0 flex-1">
                    On the way between {locName(here.between.from)} and {locName(here.between.to)}.
                  </span>
                ) : (
                  <label className="flex min-w-0 flex-1 items-center gap-1.5" title="Found in this story. Which place it's inside of decides whose map it's on">
                    <span className="shrink-0">New, in</span>
                    <select className="field min-w-0 flex-1 py-0.5 text-[11px]" value={here.parentId ?? ""} onChange={(e) => movePlace(chatId, here.id, e.target.value || undefined)}>
                      <option value="">the world itself</option>
                      {insideOptions([...world.locations, ...discovered], here.id).map(({ loc, depth }) => (
                        <option key={loc.id} value={loc.id}>
                          {"\u2003".repeat(depth)}
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button className="flex shrink-0 items-center gap-1 text-ember hover:text-amber-300" title={`Add ${here.name} to ${world.name} as a permanent place`} onClick={() => keepPlace(chatId, here.id)}>
                  <BookmarkPlus size={12} /> Add to world
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <PanelTabs chatId={chatId} tab={tab} onTab={setTab} />

      {/* All stay mounted, so each keeps its place and what's unfolded. */}
      <section key={`${chatId}-cast`} className={`flex-1 space-y-3 overflow-y-auto p-4 ${tab === "cast" ? "" : "hidden"}`}>
        <PanelSection id="you" title="You" icon={<Crown size={12} />} empty={!player} hint={player ? undefined : "Nobody picked yet"}>
          {player ? (
            <AnimatePresence mode="popLayout" initial={false}>
              {card(player)}
            </AnimatePresence>
          ) : (
            <p className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-muted">
              Pick who you play with the <Crown size={11} className="inline text-ember" /> on a character below.
            </p>
          )}
        </PanelSection>

        <PanelSection id="group" title="Group" icon={<Users size={12} />} count={group.length} empty={group.length === 0} hint={group.length ? "Travel with you" : "Nobody yet"}>
          {group.length === 0 ? (
            <p className="text-xs text-muted/70">Nobody travels with you yet.</p>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>{group.map(card)}</AnimatePresence>
            </div>
          )}
        </PanelSection>

        <PanelSection
          id="characters"
          title="Characters"
          icon={<Drama size={12} />}
          count={scene.length}
          empty={scene.length === 0}
          hint={scene.length === 0 ? "No one else here" : locName(chat.currentLocationId) ? `At ${locName(chat.currentLocationId)}` : "Here for now"}
          adding={adding && available.length > 0}
          onStopAdding={() => setAdding(false)}
          action={
            <button className="icon-btn" title="Bring a character into the scene" disabled={available.length === 0 || busy} onClick={() => setAdding((a) => !a)}>
              <UserPlus size={15} />
            </button>
          }
        >
          <AnimatePresence>
            {adding && available.length > 0 && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mb-3 overflow-hidden">
                <div className="max-h-60 space-y-0.5 overflow-y-auto rounded-xl border border-white/5 bg-ink-950/50 p-1.5">
                  {available.map((c) => {
                    const at = chat.whereabouts?.[c.id];
                    return (
                      <button
                        key={c.id}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5"
                        onClick={() => {
                          bringIn(chatId, c.id);
                          setAdding(false);
                        }}
                      >
                        <Avatar name={c.name} color={c.color} src={c.avatar} size={24} />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        <span className="shrink-0 text-[11px] text-muted">
                          {cast.includes(c) ? (at === chat.currentLocationId ? "here" : locName(at) ?? "") : "not in this world"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {scene.length === 0 ? (
            <p className="text-xs text-muted/70">No one else here. The DM brings people in as the story calls for them.</p>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>{scene.map(card)}</AnimatePresence>
            </div>
          )}
        </PanelSection>

        <MonstersSection chatId={chatId} monsters={monsters} states={states} busy={busy} />

        <PanelSection id="crowd" title="Crowd" icon={<UsersRound size={12} />} count={crowd.length} empty={crowd.length === 0} hint={crowd.length ? "Background figures" : "Nobody about"}>
          {crowd.length === 0 ? (
            <p className="text-xs text-muted/70">The DM adds passers-by, staff and onlookers as they come up.</p>
          ) : (
            <div className="space-y-1">
              <AnimatePresence initial={false}>
                {crowd.map((m) => (
                  <CrowdCard key={m.id} chatId={chatId} member={m} busy={busy} onFace={() => setPicking(m.id)} />
                ))}
              </AnimatePresence>
            </div>
          )}
        </PanelSection>
      </section>
      <section key={`${chatId}-place`} className={`flex-1 space-y-3 overflow-y-auto p-4 ${tab === "place" ? "" : "hidden"}`}>
        <ThingsPanel chatId={chatId} />
      </section>
      <section key={`${chatId}-quests`} className={`flex-1 space-y-3 overflow-y-auto p-4 ${tab === "quests" ? "" : "hidden"}`}>
        <QuestPanel chatId={chatId} />
      </section>
      <PortraitPicker chatId={chatId} member={crowd.find((m) => m.id === picking) ?? null} onClose={() => setPicking(null)} />
    </aside>
  );
}

type PanelTab = "cast" | "place" | "quests";
const PANEL_TABS: { key: PanelTab; label: string; icon: typeof Users }[] = [
  { key: "cast", label: "Cast", icon: Users },
  { key: "place", label: "Environment", icon: Box },
  { key: "quests", label: "Quests", icon: ScrollText },
];
const TAB_KEY = "lorebard.panelTab";

/** The right panel's tabs, below the map. Quests shows how many are under way, and a dot while one is on offer. */
function PanelTabs({ chatId, tab, onTab }: { chatId: string; tab: PanelTab; onTab: (t: PanelTab) => void }) {
  const chat = useStore((s) => s.chats[chatId]);
  const quests = useMemo(() => {
    const log = chat ? deriveQuestLog(chat) : {};
    return { active: activeQuests(log).length, offered: Object.values(log).some((q) => q.status === "offered") };
  }, [chat]);
  return (
    <div role="tablist" className="mx-4 mt-3 flex shrink-0 gap-0.5 rounded-xl bg-ink-950/60 p-1">
      {PANEL_TABS.map((t) => {
        const active = tab === t.key;
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={active}
            onClick={() => onTab(t.key)}
            className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs transition ${active ? "text-parchment" : "text-muted hover:text-parchment"}`}
          >
            {active && <motion.span layoutId="panel-tab" className="absolute inset-0 rounded-lg bg-white/8" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
            <t.icon size={13} className="relative" />
            <span className="relative">{t.label}</span>
            {t.key === "quests" && quests.active > 0 && <span className="relative rounded-full bg-white/8 px-1.5 text-[10px] tabular-nums">{quests.active}</span>}
            {t.key === "quests" && quests.offered && <span className="relative size-1.5 rounded-full bg-ember" title="A quest is on offer" />}
          </button>
        );
      })}
    </div>
  );
}

const CROWD_GRAY = "#71717a";

/** A background figure: gray, just a blank portrait and a name. Voiced by the narrator. */
function CrowdCard({ chatId, member: m, busy, onFace }: { chatId: string; member: CrowdMember; busy: boolean; onFace: () => void }) {
  const promoting = useStore((s) => s.promoting.includes(m.id));
  const name = m.name.charAt(0).toUpperCase() + m.name.slice(1);
  return (
    <motion.div
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className="group flex items-center gap-2 rounded-lg border border-white/5 bg-ink-950/30 px-2 py-1.5"
      title={m.details.length ? m.details.join("\n") : "Nothing known yet"}
    >
      <button className={`shrink-0 transition hover:opacity-100 hover:grayscale-0 ${m.portrait ? "opacity-90 saturate-50" : "opacity-70 grayscale"}`} title="Change their face" onClick={onFace}>
        <Avatar name="?" color={CROWD_GRAY} src={m.portrait} size={26} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-zinc-300">{name}</div>
        {promoting ? (
          <div className="flex items-center gap-1 text-[10px] text-ember">
            <Loader2 size={10} className="animate-spin" /> Becoming a character…
          </div>
        ) : (
          m.details.length > 0 && <div className="truncate text-[10px] text-muted">{m.details[m.details.length - 1]}</div>
        )}
      </div>
      <div className="flex opacity-0 transition group-hover:opacity-100">
        <button className="icon-btn p-1" title={`Hear from ${m.name}`} disabled={busy} onClick={() => crowdSpeaks(chatId, m.id)}>
          <MessageCircle size={13} />
        </button>
        <button className="icon-btn p-1" title="Make them a full character of this world" disabled={promoting} onClick={() => promoteCrowd(chatId, m.id)}>
          <Sparkles size={13} />
        </button>
        <button className="icon-btn p-1" title="They slip away" disabled={busy} onClick={() => dismissCrowd(chatId, m.name)}>
          <X size={13} />
        </button>
      </div>
    </motion.div>
  );
}

type Tab = "spells" | "items" | "checks";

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

function MemberCard({
  chatId,
  character: c,
  state: st,
  states,
  turnMode,
  status,
  party,
  isPlayer,
  busy,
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
  busy: boolean;
}) {
  const [tab, setTab] = useState<Tab | null>(null);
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
  // With every effect on them counted in.
  const now = asTheyAre(c, st);
  const on = effectsOn(c, st).filter((h) => !h.hidden);
  const rules = rulesFor(c);
  const plain = st.conditions.filter((x) => !on.some((h) => h.effect.name.toLowerCase() === x.toLowerCase()));
  const bars = resourceDefs(c);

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
  // Only you and your group act on command; others act on their own turns.
  const canAct = isPlayer || status === "group";
  const playAnyone = useStore((s) => s.settings.playAnyone);
  const [open, setOpen] = useCardOpen(`${chatId}:${c.id}`);

  return (
    <div
      className={`group relative rounded-xl border p-3 transition ${down ? "border-blood/40 bg-ink-950/40" : isPlayer ? "bg-ink-950/40" : "border-transparent hover:bg-ink-950/40"}`}
      style={isPlayer && !down ? { borderColor: `${c.color}55`, boxShadow: `inset 0 0 0 1px ${c.color}22` } : undefined}
    >
      <div className="flex cursor-pointer items-center gap-2.5" title={open ? "Collapse" : "Expand"} onClick={() => setOpen(!open)}>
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
            <ChevronDown size={13} className={`shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
          </div>
          <div className="text-xs text-muted">
            Lv {st.level ?? c.stats.level} {c.stats.className} · AC {now.stats.armorClass}
          </div>
        </div>
        {!isPlayer && (
          <div className="absolute top-1.5 right-1.5 flex items-center" onClick={(e) => e.stopPropagation()}>
            {/* The box behind the buttons comes and goes with them, or it dims the end of a long name. */}
            <div className="pointer-events-none flex items-center rounded-lg bg-ink-950/90 opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
              <button
                className="icon-btn p-1"
                title={status === "group" ? "Part ways (stays here)" : "Invite to your group"}
                disabled={busy}
                onClick={() => setInGroup(chatId, c.id, status !== "group")}
              >
                {status === "group" ? <Users size={14} className="text-ember" /> : <UserPlus size={14} />}
              </button>
              <button className="icon-btn p-1" title={`Trade with ${c.name}`} disabled={busy} onClick={() => void openShop(chatId, c.id)}>
                <Store size={14} />
              </button>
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
      {(open ? bars : bars.slice(0, 1)).map((r) => (
        <Bar key={r.key} resource={r} max={barMax(r, st)} value={st.resources[r.key] ?? barStart(r)} />
      ))}

      <AnimatePresence initial={false}>
      {open && (
      <motion.div key="more" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
      <PurseLine coins={st.coins ?? 0} level={st.level ?? c.stats.level} xp={st.xp ?? 0} rules={rules} chatId={isPlayer ? chatId : undefined} />
      {isPlayer && <PointsButton chatId={chatId} c={c} st={st} />}
      {(plain.length > 0 || on.length > 0) && (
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
          <Drama size={12} style={{ color: c.color }} /> You speak and act as {callName(c.name)}.
        </div>
      ) : (
      <div className="mt-3 flex items-center gap-2">
        <div className="flex flex-1 rounded-lg bg-ink-950/70 p-0.5 text-[11px]">
          {TURN_MODES.map((m) => (
            <button
              key={m.value}
              title={m.hint}
              onClick={() => setTurnMode(chatId, c.id, m.value)}
              className={`relative flex-1 rounded-md px-1.5 py-1 transition ${turnMode === m.value ? "text-ink-950" : "text-muted hover:text-parchment"}`}
            >
              {turnMode === m.value && (
                <motion.span layoutId={`turnmode-${c.id}`} className="absolute inset-0 rounded-md bg-ember" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
              )}
              <span className="relative">{m.label}</span>
            </button>
          ))}
        </div>
        <button className="btn-ghost px-2 py-1 text-xs" title={`Prompt ${c.name} to take a turn`} disabled={busy} onClick={() => promptCharacter(chatId, c.id)}>
          <MessageCircle size={13} /> Speak
        </button>
      </div>
      )}

      {/* Action tabs */}
      <div className="mt-2 flex gap-1 text-xs">
        {(
          [
            ["spells", Flame, `Actions (${c.spells.length})`],
            ["items", Package, `Items (${st.inventory.length})`],
            ["checks", Dices, "Checks"],
          ] as const
        )
          .filter(([key]) => key !== "spells" || c.spells.length > 0)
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

      <AnimatePresence initial={false}>
        {tab && (
          <motion.div key="tab" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 space-y-1">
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
                    const short = shortOf(s, c, st);
                    const type = typeOf(s, rulesFor(c));
                    const Icon = iconOf(type);
                    const slow = fighting && isSlow(s, rulesFor(c));
                    return (
                      <div key={s.id}>
                      {showGroup && <div className="px-2 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted/70">{group}</div>}
                      <button
                        disabled={busy || !!short || slow || down || !canAct}
                        title={slow ? "Takes too long in a fight" : short ? `Needs ${short.cost} ${barName(short.key, c)}` : [type.name, s.description, costText(s, c)].join(" — ")}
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
                      onClick={() => act({ kind: "rest", actor: c.id, length: "short" }, `${c.name} takes a short rest.`)}
                      title="About an hour's breather. Time passes; nothing is refilled."
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs text-muted transition hover:bg-white/5 hover:text-parchment disabled:opacity-40"
                    >
                      <Hourglass size={12} /> Short rest
                    </button>
                    <button
                      disabled={busy || !canAct}
                      onClick={() => act({ kind: "rest", actor: c.id }, `${c.name} takes a long rest.`)}
                      title="A night's sleep: every bar refills"
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs text-muted transition hover:bg-white/5 hover:text-parchment disabled:opacity-40"
                    >
                      <Moon size={12} /> Long rest
                    </button>
                  </div>
                </>
              )}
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

export function Bar({ resource, value, max: maxNow }: { resource: Resource; value: number; /** With levels gained in the adventure. */ max?: number }) {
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
          {value}/{max}
        </motion.span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-ink-950">
        <motion.div
          className="h-full rounded-full"
          style={{ background: `linear-gradient(90deg, ${from}, ${to})`, boxShadow: `0 0 10px ${to}88` }}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
    </div>
  );
}

/** Every place a found one could be inside of, as a tree: all but itself and what's in it. */
function insideOptions(places: Location[], id: ID): { loc: Location; depth: number }[] {
  const out: { loc: Location; depth: number }[] = [];
  const walk = (parent: ID | undefined, depth: number) => {
    for (const loc of placesOn(places, parent)) {
      if (loc.id === id || depth > 8) continue;
      out.push({ loc, depth });
      walk(loc.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

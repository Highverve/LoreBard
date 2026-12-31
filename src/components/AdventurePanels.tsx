import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { BookmarkPlus, Crown, Dices, Drama, Flame, Loader2, Map as MapIcon, MessageCircle, Package, Sparkles, UserPlus, Users, UsersRound, X } from "lucide-react";
import type { Character, Chat, CrowdMember, ID, Location, Notice, PanelWindow, ParticipantState, World } from "../types";
import { useStore } from "../store";
import { bringIn, crowdSpeaks, dismissCrowd, keepPlace, movePlace, promoteCrowd, setInterior } from "../lib/engine";
import { awarenessOf, type Awareness } from "../lib/awareness";
import { deriveStates } from "../lib/mechanics";
import { placesOn } from "../lib/map";
import { crowdHere, isDiscovered, isPresent, placeOf, worldCast } from "../lib/scene";
import { ambienceFor, SILENT } from "../lib/ambience";
import { ambiencesOf } from "../lib/audio";
import { setPlaceAmbience } from "../lib/pictures";
import { cardKey, isOut, layoutOf, PANEL_WIDTH, shownIn, windowRect, type SectionKey, type Side, type Size } from "../lib/panels";
import { DropLine } from "./Sortable";
import { dragSection, dragWindow, fitWindow, foldWindow, landing, popOut, putBack, raise, sizeWindow, usePanelDrag } from "./panelDrag";
import { Avatar } from "./Avatar";
import { NoticeEye } from "./NoticeEye";
import { ChatMap } from "./ChatMap";
import { InteriorSelect } from "./InteriorSelect";
import { Deeds, MemberCard, type DeedTab } from "./MemberCard";
import { MonstersSection } from "./MonstersSection";
import { FrameContext, PanelSection, type SectionFrame } from "./PanelSection";
import { PortraitPicker } from "./PortraitPicker";
import { QuestPanel } from "./QuestPanel";
import { ThingsPanel } from "./ThingsPanel";
import { useChatCharacters } from "./useChatCharacters";

type Member = Chat["participants"][number];

/** The open adventure's scene, worked out once for both panels. */
interface Scene {
  chat: Chat;
  world?: World;
  characters: Record<ID, Character>;
  states: Record<ID, ParticipantState>;
  /** Everyone here, creatures too. */
  present: Member[];
  player?: Member;
  /** Who has noticed you. */
  eyes: Awareness;
}
const SceneContext = createContext<Scene | null>(null);

export function SceneProvider({ chatId, children }: { chatId?: ID; children: ReactNode }) {
  const chat = useStore((s) => (chatId ? s.chats[chatId] : undefined));
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  // Saved characters plus this chat's monsters.
  const characters = useChatCharacters(chatId);
  const scene = useMemo(() => {
    if (!chat) return null;
    const states = deriveStates(chat, characters);
    const present = chat.participants.filter(isPresent).filter((p) => characters[p.characterId] && states[p.characterId]);
    return { chat, world, characters, states, present, player: present.find((p) => p.characterId === chat.playerCharacterId), eyes: awarenessOf(chat) };
  }, [chat, world, characters]);
  return <SceneContext.Provider value={scene}>{children}</SceneContext.Provider>;
}

/** One side's sections, top to bottom. */
export function PanelSections({ side }: { side: Side }) {
  const scene = useContext(SceneContext);
  const layout = useLayout();
  const target = usePanelDrag((s) => (s.target && s.target !== "story" && s.target.side === side ? s.target : null));
  const dragged = usePanelDrag((s) => s.drag?.key);
  const shown = shownIn(layout, side);
  const line = (
    <div className="absolute inset-x-0 -top-2">
      <DropLine />
    </div>
  );
  return (
    <div key={scene?.chat.id} data-panel={side} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
      {scene &&
        shown.map((k) => (
          <div key={k} data-section={k} className={`relative transition-opacity ${dragged === k ? "opacity-40" : ""}`}>
            {target?.before === k && line}
            <InPanel id={k}>
              <Section id={k} scene={scene} />
            </InPanel>
          </div>
        ))}
      {scene && !shown.length && !target && <p className="pt-6 text-center text-xs text-muted/60">Drag a section here</p>}
      {target && !target.before && <div className="relative">{line}</div>}
    </div>
  );
}

function useLayout() {
  const saved = useStore((s) => s.settings.panels?.layout);
  return useMemo(() => layoutOf(saved), [saved]);
}

/** Lets the section in it be dragged by its header, or popped out. */
function InPanel({ id, children }: { id: SectionKey; children: ReactNode }) {
  const frame = useMemo<SectionFrame>(() => ({ grab: (e, title) => dragSection(e, id, title), onPop: () => popOut(id) }), [id]);
  return <FrameContext value={frame}>{children}</FrameContext>;
}

/** The sections and cards popped out, over the story. */
export function PanelWindows() {
  const scene = useContext(SceneContext);
  const { windows } = useLayout();
  const box = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Someone's card shows only where they are. In a fixed order, so raising one doesn't scroll another back to its top.
  const shown = windows.map((w, z) => ({ w, z, member: scene?.present.find((p) => cardKey(p.characterId) === w.key && p !== scene.player && !p.monster) })).filter(({ w, member }) => member || !w.key.startsWith("card:"));
  shown.sort((a, b) => a.w.key.localeCompare(b.w.key));
  return (
    <div ref={box} data-story-windows className="pointer-events-none absolute inset-0 z-20">
      {scene && area && shown.map(({ w, z, member }) => <Window key={w.key} w={w} z={z} area={area} scene={scene} member={member} />)}
      <DragGhost area={area} />
    </div>
  );
}

const EDGES: [string, string][] = [
  ["w", "top-0 bottom-3 -left-1 w-2.5 cursor-ew-resize"],
  ["e", "top-0 bottom-3 -right-1 w-2.5 cursor-ew-resize"],
  ["s", "inset-x-3 -bottom-1 h-2.5 cursor-ns-resize"],
  ["sw", "-bottom-1 -left-1 size-4 cursor-nesw-resize"],
  ["se", "-right-1 -bottom-1 size-4 cursor-nwse-resize"],
];

function Window({ w, z, area, scene, member }: { w: PanelWindow; z: number; area: Size; scene: Scene; member?: Member }) {
  const el = useRef<HTMLDivElement>(null);
  const live = usePanelDrag((s) => (s.live?.key === w.key ? s.live.rect : null));
  const r = live ?? windowRect(w, area);
  const folded = !!w.folded;
  const frame = useMemo<SectionFrame>(() => ({ grab: (e) => dragWindow(e, w.key), folded, onFold: () => foldWindow(w.key), onClose: () => putBack(w.key) }), [w.key, folded]);
  const style: CSSProperties & Record<`--${string}`, string> = {
    left: r.left,
    top: r.top,
    width: r.width,
    zIndex: live ? 999 : z,
    // On its own, no higher than there's room for below it, nor much of the story.
    ...(folded ? {} : r.height ? { height: r.height } : { maxHeight: Math.max(120, Math.min(area.height - r.top - 8, area.height * 0.7)) }),
    // A map gets what the window has.
    ...(r.height && !folded && { "--map-height": `${Math.max(140, r.height - 172)}px` }),
  };
  return (
    <div ref={el} className="pointer-events-auto absolute flex flex-col rounded-xl border border-white/10 bg-ink-900/95 shadow-2xl shadow-black/60" style={style} onPointerDownCapture={() => raise(w.key)}>
      <FrameContext value={frame}>
        {member ? (
          <PanelSection id={w.key} title={scene.characters[member.characterId].name}>
            <Card p={member} scene={scene} />
          </PanelSection>
        ) : (
          <Section id={w.key as SectionKey} scene={scene} />
        )}
      </FrameContext>
      {EDGES.filter(([e]) => !folded || !e.includes("s")).map(([e, where]) => (
        <div key={e} className={`absolute touch-none ${where}`} onPointerDown={(ev) => sizeWindow(ev, w.key, e, el.current?.offsetHeight ?? 0)} onDoubleClick={() => fitWindow(w.key)} />
      ))}
    </div>
  );
}

/** What's being dragged out of a panel, at the pointer, and where it would open over the story. */
function DragGhost({ area }: { area: Size | null }) {
  const drag = usePanelDrag((s) => s.drag);
  const over = usePanelDrag((s) => s.target === "story");
  if (!drag || !area) return null;
  const box = document.querySelector("[data-story-windows]")!.getBoundingClientRect();
  const r = landing(drag.x, drag.y, box);
  return (
    <>
      {over && <div className="absolute h-44 rounded-xl border-2 border-dashed border-ember/60 bg-ember/5" style={{ left: r.left, top: r.top, width: PANEL_WIDTH }} />}
      {createPortal(
        <div className="pointer-events-none fixed z-60 rounded-lg border border-ember/50 bg-ink-900 px-3 py-1.5 text-xs font-semibold text-parchment shadow-xl" style={{ left: drag.x + 12, top: drag.y + 10 }}>
          {drag.title}
        </div>,
        document.body,
      )}
    </>
  );
}

function Section({ id, scene }: { id: SectionKey; scene: Scene }) {
  const chatId = scene.chat.id;
  const busy = useStore((s) => s.generating !== null);
  switch (id) {
    case "map":
      return <MapSection scene={scene} />;
    case "you":
      return <YouSection scene={scene} />;
    case "inventory":
      return <DeedSection id={id} title="Inventory" icon={<Package size={12} />} tab="items" scene={scene} />;
    case "actions":
      return <DeedSection id={id} title="Actions" icon={<Flame size={12} />} tab="spells" scene={scene} />;
    case "checks":
      return <DeedSection id={id} title="Checks" icon={<Dices size={12} />} tab="checks" scene={scene} />;
    case "group":
      return <GroupSection scene={scene} />;
    case "characters":
      return <CharactersSection scene={scene} />;
    case "creatures":
      return <MonstersSection chatId={chatId} monsters={scene.present.filter((p) => p.monster).map((p) => scene.characters[p.characterId])} states={scene.states} eyes={scene.player && scene.eyes} busy={busy} />;
    case "crowd":
      return <CrowdSection scene={scene} />;
    case "objects":
    case "ground":
      return <ThingsPanel chatId={chatId} part={id} />;
    case "quests":
      return <QuestPanel chatId={chatId} />;
  }
}

function MapSection({ scene: { chat, world } }: { scene: Scene }) {
  const chatId = chat.id;
  const ambienceMap = useStore((s) => s.ambiences);
  const ambiences = ambiencesOf(world, ambienceMap);
  const locName = (id?: string) => placeOf(chat, world, id)?.name;
  const discovered = chat.places ?? [];
  const here = placeOf(chat, world, chat.currentLocationId);
  const hereIsNew = isDiscovered(chat, chat.currentLocationId);
  return (
    <PanelSection id="map" title="Map" icon={<MapIcon size={12} />} empty={!world || world.locations.length + discovered.length === 0}>
      {world && world.locations.length + discovered.length > 0 && (
        <>
          <div>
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
          {hereIsNew && here && !here.between?.spot && (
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
    </PanelSection>
  );
}

/** Someone's card, as it comes and goes. Loose: it can be taken out over the story. */
function Card({ p, scene, loose }: { p: Member; scene: Scene; loose?: boolean }) {
  const key = cardKey(p.characterId);
  const c = scene.characters[p.characterId];
  const busy = useStore((s) => s.generating !== null);
  const party = useMemo(() => scene.present.map((x) => scene.characters[x.characterId]), [scene]);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}>
      <MemberCard
        chatId={scene.chat.id}
        character={scene.characters[p.characterId]}
        state={scene.states[p.characterId]}
        states={scene.states}
        turnMode={p.turnMode}
        status={p.status}
        party={party}
        isPlayer={p === scene.player}
        notice={p.status === "scene" && p !== scene.player && scene.player ? scene.eyes.of(p.characterId) : undefined}
        busy={busy}
        {...(loose && { onGrab: (e) => dragSection(e, key, c.name), onPop: () => popOut(key) })}
      />
    </motion.div>
  );
}

function YouSection({ scene }: { scene: Scene }) {
  const { player } = scene;
  return (
    <PanelSection id="you" title="You" icon={<Crown size={12} />} empty={!player}>
      {player ? (
        <AnimatePresence mode="popLayout" initial={false}>
          <Card key={player.characterId} p={player} scene={scene} />
        </AnimatePresence>
      ) : (
        <p className="rounded-xl border border-dashed border-white/10 p-3 text-xs text-muted">
          Pick who you play with the <Crown size={11} className="inline text-ember" /> on a character's card.
        </p>
      )}
    </PanelSection>
  );
}

/** What you carry, or can do. */
function DeedSection({ id, title, icon, tab, scene }: { id: SectionKey; title: string; icon: ReactNode; tab: DeedTab; scene: Scene }) {
  const busy = useStore((s) => s.generating !== null);
  const party = useMemo(() => scene.present.map((x) => scene.characters[x.characterId]), [scene]);
  const who = scene.player?.characterId;
  const c = who ? scene.characters[who] : undefined;
  const count = !c ? 0 : tab === "items" ? scene.states[c.id].inventory.length : tab === "spells" ? c.spells.length : 0;
  const empty = !c || (tab !== "checks" && !count);
  return (
    <PanelSection id={id} title={title} icon={icon} count={count} empty={empty} startFolded={tab !== "items"}>
      {c && <Deeds key={c.id} chatId={scene.chat.id} character={c} state={scene.states[c.id]} states={scene.states} party={party} tab={tab} canAct busy={busy} />}
    </PanelSection>
  );
}

function GroupSection({ scene }: { scene: Scene }) {
  const layout = useLayout();
  const group = scene.present.filter((p) => p.status === "group" && p !== scene.player);
  return (
    <PanelSection id="group" title="Group" icon={<Users size={12} />} count={group.length} empty={group.length === 0}>
      {group.length === 0 ? (
        <p className="text-xs text-muted/70">Nobody travels with you yet.</p>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {group.filter((p) => !isOut(layout, cardKey(p.characterId))).map((p) => (
              <Card key={p.characterId} p={p} scene={scene} loose />
            ))}
          </AnimatePresence>
        </div>
      )}
    </PanelSection>
  );
}

function CharactersSection({ scene }: { scene: Scene }) {
  const { chat, world, present } = scene;
  const chatId = chat.id;
  const saved = useStore((s) => s.characters);
  const busy = useStore((s) => s.generating !== null);
  const layout = useLayout();
  const [adding, setAdding] = useState(false);
  const locName = (id?: string) => placeOf(chat, world, id)?.name;
  const others = present.filter((p) => p.status === "scene" && !p.monster && p !== scene.player);
  // Who can be brought in: the world's cast first, then anyone else; never the dead or those already here.
  const gone = new Set(chat.participants.filter((p) => isPresent(p) || p.status === "dead").map((p) => p.characterId));
  const cast = worldCast(saved, chat.worldId);
  const available = [...cast, ...Object.values(saved).filter((c) => !cast.includes(c))].filter((c) => !gone.has(c.id));
  return (
    <PanelSection
      id="characters"
      title="Characters"
      icon={<Drama size={12} />}
      count={others.length}
      empty={others.length === 0}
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
      {others.length === 0 ? (
        <p className="text-xs text-muted/70">No one else here. The DM brings people in as the story calls for them.</p>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>{others.filter((p) => !isOut(layout, cardKey(p.characterId))).map((p) => (
              <Card key={p.characterId} p={p} scene={scene} loose />
            ))}</AnimatePresence>
        </div>
      )}
    </PanelSection>
  );
}

function CrowdSection({ scene: { chat, eyes, player } }: { scene: Scene }) {
  const busy = useStore((s) => s.generating !== null);
  const [picking, setPicking] = useState<ID | null>(null);
  const crowd = crowdHere(chat);
  return (
    <>
      <PanelSection id="crowd" title="Crowd" icon={<UsersRound size={12} />} count={crowd.length} empty={crowd.length === 0}>
        {crowd.length === 0 ? (
          <p className="text-xs text-muted/70">The DM adds passers-by, staff and onlookers as they come up.</p>
        ) : (
          <div className="space-y-1">
            <AnimatePresence initial={false}>
              {crowd.map((m) => (
                <CrowdCard key={m.id} chatId={chat.id} member={m} notice={player && eyes.of(m.id)} busy={busy} onFace={() => setPicking(m.id)} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </PanelSection>
      <PortraitPicker chatId={chat.id} member={crowd.find((m) => m.id === picking) ?? null} onClose={() => setPicking(null)} />
    </>
  );
}

const CROWD_GRAY = "#71717a";

/** A background figure: gray, just a blank portrait and a name. Voiced by the narrator. */
function CrowdCard({ chatId, member: m, notice, busy, onFace }: { chatId: string; member: CrowdMember; notice?: Notice; busy: boolean; onFace: () => void }) {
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
        <div className="flex items-center gap-1.5 text-sm text-zinc-300">
          <span className="truncate">{name}</span>
          {notice && <NoticeEye now={notice} size={12} />}
        </div>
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

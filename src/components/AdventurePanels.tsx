import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BookmarkPlus, Crown, Dices, Drama, Flame, Loader2, Map as MapIcon, MessageCircle, Package, Sparkles, UserPlus, Users, UsersRound, X } from "lucide-react";
import type { Character, Chat, CrowdMember, ID, Location, ParticipantState, World } from "../types";
import { useStore } from "../store";
import { bringIn, crowdSpeaks, dismissCrowd, keepPlace, movePlace, promoteCrowd, setInterior } from "../lib/engine";
import { deriveStates } from "../lib/mechanics";
import { placesOn } from "../lib/map";
import { crowdHere, isDiscovered, isPresent, placeOf, worldCast } from "../lib/scene";
import { ambienceFor, SILENT } from "../lib/ambience";
import { ambiencesOf } from "../lib/audio";
import { setPlaceAmbience } from "../lib/pictures";
import { LAYOUT, type SectionKey, type Side } from "../lib/panels";
import { Avatar } from "./Avatar";
import { ChatMap } from "./ChatMap";
import { InteriorSelect } from "./InteriorSelect";
import { Deeds, MemberCard, type DeedTab } from "./MemberCard";
import { MonstersSection } from "./MonstersSection";
import { PanelSection } from "./PanelSection";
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
    return { chat, world, characters, states, present, player: present.find((p) => p.characterId === chat.playerCharacterId) };
  }, [chat, world, characters]);
  return <SceneContext.Provider value={scene}>{children}</SceneContext.Provider>;
}

/** One side's sections, top to bottom. */
export function PanelSections({ side }: { side: Side }) {
  const scene = useContext(SceneContext);
  return (
    <div key={scene?.chat.id} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
      {scene && LAYOUT[side].map((k) => <Section key={k} id={k} scene={scene} />)}
    </div>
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
      return <MonstersSection chatId={chatId} monsters={scene.present.filter((p) => p.monster).map((p) => scene.characters[p.characterId])} states={scene.states} busy={busy} />;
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
    <PanelSection id="map" title="Map" icon={<MapIcon size={12} />} empty={!world || world.locations.length + discovered.length === 0} hint={world?.name ?? "No world"}>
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
    </PanelSection>
  );
}

/** Someone's card, as it comes and goes. */
function Card({ p, scene }: { p: Member; scene: Scene }) {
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
        busy={busy}
      />
    </motion.div>
  );
}

function YouSection({ scene }: { scene: Scene }) {
  const { player } = scene;
  return (
    <PanelSection id="you" title="You" icon={<Crown size={12} />} empty={!player} hint={player ? undefined : "Nobody picked yet"}>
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
    <PanelSection id={id} title={title} icon={icon} count={count} empty={empty} startFolded={tab !== "items"} hint={empty ? "None" : undefined}>
      {c && <Deeds key={c.id} chatId={scene.chat.id} character={c} state={scene.states[c.id]} states={scene.states} party={party} tab={tab} canAct busy={busy} />}
    </PanelSection>
  );
}

function GroupSection({ scene }: { scene: Scene }) {
  const group = scene.present.filter((p) => p.status === "group" && p !== scene.player);
  return (
    <PanelSection id="group" title="Group" icon={<Users size={12} />} count={group.length} empty={group.length === 0} hint={group.length ? "Travel with you" : "Nobody yet"}>
      {group.length === 0 ? (
        <p className="text-xs text-muted/70">Nobody travels with you yet.</p>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {group.map((p) => (
              <Card key={p.characterId} p={p} scene={scene} />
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
      hint={others.length === 0 ? "No one else here" : locName(chat.currentLocationId) ? `At ${locName(chat.currentLocationId)}` : "Here for now"}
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
          <AnimatePresence initial={false}>{others.map((p) => (
              <Card key={p.characterId} p={p} scene={scene} />
            ))}</AnimatePresence>
        </div>
      )}
    </PanelSection>
  );
}

function CrowdSection({ scene: { chat } }: { scene: Scene }) {
  const busy = useStore((s) => s.generating !== null);
  const [picking, setPicking] = useState<ID | null>(null);
  const crowd = crowdHere(chat);
  return (
    <>
      <PanelSection id="crowd" title="Crowd" icon={<UsersRound size={12} />} count={crowd.length} empty={crowd.length === 0} hint={crowd.length ? "Background figures" : "Nobody about"}>
        {crowd.length === 0 ? (
          <p className="text-xs text-muted/70">The DM adds passers-by, staff and onlookers as they come up.</p>
        ) : (
          <div className="space-y-1">
            <AnimatePresence initial={false}>
              {crowd.map((m) => (
                <CrowdCard key={m.id} chatId={chat.id} member={m} busy={busy} onFace={() => setPicking(m.id)} />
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

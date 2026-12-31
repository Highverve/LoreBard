import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, GitFork, MapPin, Play, Plus, Wand2 } from "lucide-react";
import type { ID, World } from "../types";
import { allHeads, useStore } from "../store";
import type { ChatHead } from "../lib/chatinfo";
import { calendarOf, dateLabel, timeOfDayLabel } from "../lib/calendar";
import { useImage } from "../lib/images";
import { adventuresIn, useWorldShown } from "../lib/worldshown";
import { pictureOf } from "../lib/pictures";
import { Avatar } from "./Avatar";
import { DeleteIcon } from "./form";
import { GenerateStartDialog } from "./GenerateStartDialog";

const FORKS_OPEN = "lorebard.forksOpen";

/** Which adventures show their forks (all start closed). Kept between visits. */
function useOpenForks() {
  const [open, setOpen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(FORKS_OPEN) ?? "[]") as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) => {
    const n = new Set(open);
    if (!n.delete(id)) n.add(id);
    setOpen(n);
    localStorage.setItem(FORKS_OPEN, JSON.stringify([...n]));
  };
  return { open, toggle };
}

/** Where and when an adventure stands, and the picture of it. */
function standing(chat: ChatHead, world: World | undefined) {
  const places = [...(world?.locations ?? []), ...(chat.places ?? [])];
  const place = places.find((l) => l.id === chat.placeId);
  const cal = calendarOf(world);
  const time = (chat.startTime ?? cal.present) + chat.minutes;
  return { place, image: pictureOf(places, place, world).image, date: dateLabel(cal, time), hour: timeOfDayLabel(cal, time) };
}

/** What the app opens on: the last adventure to go on with, and all the others. */
export function HomeView() {
  const chats = useStore((s) => s.chats);
  const shelf = useStore((s) => s.shelf);
  const worlds = useStore((s) => s.worlds);
  // Picked in the sidebar's world list.
  const shown = useWorldShown("chat");
  const worldId = worlds[shown]?.id;
  const openNewChat = useStore((s) => s.openNewChat);
  const [generateStart, setGenerateStart] = useState(false);
  const forks = useOpenForks();

  // Forks sit under the adventure they came from. One played recently brings its whole family up the list.
  const { last, roots, under } = useMemo(() => {
    const under = new Map<ID, ChatHead[]>();
    const roots: ChatHead[] = [];
    const all = adventuresIn(allHeads({ chats, shelf }), shown, worlds);
    const here = new Set(all.map((c) => c.id));
    for (const c of all) {
      if (c.forkOf && here.has(c.forkOf)) under.set(c.forkOf, [...(under.get(c.forkOf) ?? []), c]);
      else roots.push(c);
    }
    const latest = (c: ChatHead): number => Math.max(c.updatedAt, ...(under.get(c.id) ?? []).map(latest));
    const sort = (l: ChatHead[]) => l.sort((a, b) => latest(b) - latest(a));
    under.forEach(sort);
    const last = [...all].sort((a, b) => b.updatedAt - a.updatedAt)[0] as ChatHead | undefined;
    // The one to go on with has its own card, unless its forks need it in the list.
    return { last, roots: sort(roots).filter((c) => c !== last || under.has(c.id)), under };
  }, [chats, shelf, shown, worlds]);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 px-8 py-8">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto font-display text-2xl text-parchment">Adventures</h1>
          <button className="btn-ghost border border-white/8 text-sm" onClick={() => setGenerateStart(true)}>
            <Wand2 size={14} /> Generate start
          </button>
          <button className="btn-primary text-sm" onClick={() => openNewChat({ worldId })}>
            <Plus size={15} /> New adventure
          </button>
        </div>

        {last ? <Continue chat={last} /> : <div className="flex flex-1 items-center justify-center font-display text-xl text-muted">No tale begun</div>}

        {roots.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-3">
            <AnimatePresence initial={false}>
              {roots.map((c) => (
                <AdventureCard key={c.id} chat={c} under={under} open={forks.open} toggle={forks.toggle} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
      <GenerateStartDialog worldId={worldId} open={generateStart} onClose={() => setGenerateStart(false)} />
    </div>
  );
}

function Continue({ chat }: { chat: ChatHead }) {
  const world = useStore((s) => (chat.worldId ? s.worlds[chat.worldId] : undefined));
  const lead = useStore((s) => s.characters[chat.leadId ?? ""]);
  const { place, image, date, hour } = standing(chat, world);
  const url = useImage(image);
  return (
    <button
      className="group relative flex min-h-72 w-full shrink-0 flex-col justify-end overflow-hidden rounded-2xl border border-white/8 bg-ink-900 text-left outline-none transition hover:border-ember/40 focus-visible:border-ember"
      onClick={() => useStore.getState().setActiveChat(chat.id)}
    >
      {url && <img src={url} alt="" className="absolute inset-0 size-full object-cover opacity-75 transition duration-700 group-hover:scale-[1.02]" />}
      <span className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/75 to-transparent" />
      <span className="relative flex items-end gap-4 p-6">
        {lead && <Avatar name={lead.name} color={lead.color} src={lead.avatar} size={64} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-2xl text-parchment">{chat.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-parchment/75">
            <MapPin size={12} />
            {[place?.name, world?.name].filter(Boolean).join(" · ") || "No world"}
            <span className="text-muted">
              {date}, {hour}
            </span>
          </span>
          {chat.last && <span className="mt-2 line-clamp-2 font-serif text-sm text-parchment/85 italic">{chat.last}</span>}
        </span>
        <span className="btn-primary shrink-0 text-sm">
          <Play size={14} fill="currentColor" /> Continue
        </span>
      </span>
    </button>
  );
}

interface Forks {
  under: Map<ID, ChatHead[]>;
  open: Set<string>;
  toggle: (id: string) => void;
}

function AdventureCard({ chat, ...forks }: { chat: ChatHead } & Forks) {
  const world = useStore((s) => (chat.worldId ? s.worlds[chat.worldId] : undefined));
  const { place, image } = standing(chat, world);
  const url = useImage(image);
  return (
    <motion.div layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} className="overflow-hidden rounded-2xl border border-white/6 bg-ink-900/70">
      <div className="relative h-24 cursor-pointer overflow-hidden bg-ink-850" onClick={() => useStore.getState().setActiveChat(chat.id)}>
        {url && <img src={url} alt="" className="size-full object-cover opacity-70" />}
        <span className="absolute inset-0 bg-gradient-to-t from-ink-900 to-transparent" />
        <span className="absolute inset-x-3 bottom-1.5 truncate text-[11px] text-parchment/75">{[place?.name, world?.name].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="p-1.5">
        <AdventureRow chat={chat} {...forks} />
      </div>
    </motion.div>
  );
}

/** An adventure's line, with its forks folded beneath it. */
function AdventureRow({ chat, under, open, toggle }: { chat: ChatHead } & Forks) {
  const lead = useStore((s) => s.characters[chat.leadId ?? ""]);
  const deleteChat = useStore((s) => s.deleteChat);
  const forks = under.get(chat.id) ?? [];
  const shown = open.has(chat.id);
  return (
    <div>
      <div className="group flex items-center gap-1 rounded-xl pr-1.5 transition hover:bg-white/4">
        <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-2 pl-2 text-left" onClick={() => useStore.getState().setActiveChat(chat.id)}>
          {lead && <Avatar name={lead.name} color={lead.color} src={lead.avatar} size={chat.forkOf ? 26 : 32} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm" title={chat.title}>{chat.title}</span>
            <span className="block truncate text-xs text-muted">{chat.last ?? "—"}</span>
          </span>
        </button>
        <DeleteIcon
          className="icon-btn shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          armedClassName="opacity-100"
          title={forks.length ? "Delete adventure (its forks stay)" : "Delete adventure"}
          onConfirm={() => deleteChat(chat.id)}
        />
        {forks.length > 0 && (
          <button className="flex h-7 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-xs text-muted tabular-nums transition hover:bg-white/8 hover:text-parchment" aria-expanded={shown} title={`${shown ? "Hide" : "Show"} its ${forks.length} fork${forks.length === 1 ? "" : "s"}`} onClick={() => toggle(chat.id)}>
            <GitFork size={12} /> {forks.length}
            <ChevronRight size={13} className={`transition ${shown ? "rotate-90" : ""}`} />
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {forks.length > 0 && shown && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-0.5 ml-4 space-y-0.5 border-l border-white/8 pl-1.5">
              {forks.map((f) => (
                <AdventureRow key={f.id} chat={f} under={under} open={open} toggle={toggle} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

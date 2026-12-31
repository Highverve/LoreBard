import { learnNames, learnTitles } from "./lib/callname";
import { create } from "zustand";
import type { AmbienceDef, CatalogItem, Character, Chat, ID, LibraryEntry, Monster, Quest, Settings, World } from "./types";
import { BUILT_IN } from "./lib/ambience";
import { dropSounds } from "./lib/audio";
import * as storage from "./lib/storage";
import { deleteImage } from "./lib/images";
import { headOf, infoOf, type ChatHead, type ChatInfo } from "./lib/chatinfo";
import { migrateWorld } from "./lib/lore";
import { defaultSettings, sampleCharacter, samplePlayer, sampleWorld, seedChat, migrateCharacter, migrateChat } from "./lib/defaults";
import { setCatalog } from "./lib/rules";
import { noteChatModel } from "./lib/comfy";
import { withCatalogIcons } from "./lib/items";

/**
 * Gives inventory copies (characters' gear, and what they start an adventure
 * with) their catalog item's icon: see `withCatalogIcons`. Returns only the
 * characters and chats that changed.
 */
function iconsForCopies(characters: Character[], chats: Chat[], catalog: Record<ID, CatalogItem>, was: Record<ID, string | undefined> = {}) {
  const chars = characters.flatMap((c) => {
    const inventory = withCatalogIcons(c.inventory, catalog, was);
    return inventory ? [{ ...c, inventory }] : [];
  });
  const chatList = chats.flatMap((chat) => {
    let changed = false;
    const participants = chat.participants.map((p) => {
      const inventory = withCatalogIcons(p.state.inventory, catalog, was);
      if (!inventory) return p;
      changed = true;
      return { ...p, state: { ...p.state, inventory } };
    });
    return changed ? [{ ...chat, participants }] : [];
  });
  return { chars, chats: chatList };
}

interface Generating {
  chatId: ID;
  /** Message being written or resolved; empty while the DM decides turns. */
  messageId: ID;
  abort: AbortController;
  /** writing = streaming prose; dm = the DM is making a decision. */
  phase: "writing" | "dm";
}

export type CharactersPage = "people" | "creatures" | "races" | "slots" | "crowd" | "names";

export type View =
  /** The open adventure, or Home while none is. */
  | { kind: "chat" }
  /** world: the side panel's filter (a world id, "none" for no world, or everyone). */
  /** page: which of its pages; creatureId: the creature to open there. */
  | { kind: "characters"; editingId: ID | null; world?: ID | "none" | null; page?: CharactersPage; creatureId?: ID }
  | { kind: "worlds"; editingId: ID | null }
  // world: only this world's pictures.
  | { kind: "library"; world?: string }
  // world: a world's id, or "none" for what is left without one. Unset (here and below): see lib/worldshown.ts.
  | { kind: "items"; editingId?: ID | null; world?: string }
  | { kind: "quests"; editingId?: ID | null; world?: string }
  /** worldId: whose sounds, or "default" for the defaults. */
  | { kind: "audio"; worldId?: ID }
  | { kind: "places"; worldId?: ID }
  | { kind: "culture"; worldId?: ID }
  | { kind: "climate"; worldId?: ID }
  | { kind: "rules"; worldId?: ID };

interface AppState {
  loaded: boolean;
  characters: Record<ID, Character>;
  worlds: Record<ID, World>;
  /** The adventures in memory: the open one, and any left less than a minute ago. */
  chats: Record<ID, Chat>;
  /** Every other adventure, as a summary; its text is only in its file. An adventure is in one or the other. */
  shelf: Record<ID, ChatInfo>;
  /** Pre-made portraits and item icons. */
  library: Record<ID, LibraryEntry>;
  saveLibraryEntry: (e: LibraryEntry) => void;
  deleteLibraryEntry: (id: ID) => void;
  /** The item catalog (Items tab). */
  items: Record<ID, CatalogItem>;
  saveItem: (i: CatalogItem) => void;
  saveItems: (items: CatalogItem[]) => void;
  deleteItem: (id: ID) => void;
  /** The bestiary (Monsters tab). */
  monsters: Record<ID, Monster>;
  saveMonster: (m: Monster) => void;
  saveMonsters: (list: Monster[]) => void;
  deleteMonster: (id: ID) => void;
  /** Quest templates (Quests tab). */
  quests: Record<ID, Quest>;
  saveQuest: (q: Quest) => void;
  saveQuests: (list: Quest[]) => void;
  /** Deletes a quest and drops it from others' prerequisites. */
  deleteQuest: (id: ID) => void;
  /** Background sounds, in matching order. */
  ambiences: Record<ID, AmbienceDef>;
  saveAmbience: (a: AmbienceDef) => void;
  deleteAmbience: (id: ID) => void;
  settings: Settings;
  activeChatId: ID | null;
  generating: Generating | null;
  error: string | null;
  view: View;
  /** The world last picked in any tab; the others open on it. */
  world: ID | null;
  /** Home's filter: a world's id, "none" for no world, or "" for all. */
  homeWorld: string;
  setHomeWorld: (world: string) => void;

  init: () => Promise<void>;
  setView: (view: View) => void;
  setActiveChat: (id: ID | null) => void;
  setSettings: (patch: Partial<Settings>) => void;
  setError: (msg: string | null) => void;
  setGenerating: (g: Generating | null) => void;

  saveCharacter: (c: Character) => void;
  deleteCharacter: (id: ID) => void;
  saveWorld: (w: World) => void;
  deleteWorld: (id: ID) => void;
  /**
   * Mutate a chat in place via an updater; persists (debounced) afterwards. One that isn't loaded is
   * changed in its file (resolves when done; return the same chat to leave it alone).
   */
  updateChat: (id: ID, fn: (chat: Chat) => Chat) => Promise<void>;
  /** Adds or replaces an adventure without opening it (importing). */
  putChat: (chat: Chat) => Promise<void>;
  /** Adds a finished chat (see scene.buildChat) and opens it. */
  addChat: (chat: Chat) => void;
  /** The New chat dialog: null = closed; presets fill its fields. */
  newChatDialog: { worldId?: ID; companionId?: ID; playerId?: ID } | null;
  openNewChat: (preset?: { worldId?: ID; companionId?: ID; playerId?: ID } | null) => void;
  /** Crowd members being turned into full characters. */
  promoting: ID[];
  setPromoting: (fn: (ids: ID[]) => ID[]) => void;
  deleteChat: (id: ID) => void;
}

let initPromise: Promise<void> | null = null;

const byId =<T extends { id: ID }>(items: T[]) => Object.fromEntries(items.map((i) => [i.id, i]));

// Streaming updates a chat many times per second; batch disk writes.
const pendingChatSaves = new Map<ID, ReturnType<typeof setTimeout>>();
function scheduleChatSave(chat: Chat) {
  clearTimeout(pendingChatSaves.get(chat.id));
  pendingChatSaves.set(
    chat.id,
    setTimeout(() => {
      pendingChatSaves.delete(chat.id);
      storage.saveOne("chats", chat).catch((e) => console.error("Chat save failed", e));
    }, 400),
  );
}

/** Writes a waiting save now. */
async function flushChat(id: ID) {
  const waiting = pendingChatSaves.get(id);
  const chat = useStore.getState().chats[id];
  if (waiting === undefined || !chat) return;
  clearTimeout(waiting);
  await storage.saveOne("chats", chat);
  // Still marked as waiting if that failed, so the next try saves it again.
  if (pendingChatSaves.get(id) === waiting) pendingChatSaves.delete(id);
}

// ---------------------------------------------------------------------------
// Loading and unloading adventures
// ---------------------------------------------------------------------------

/** How long an adventure stays in memory after you switch to another. */
const UNLOAD_AFTER = 60_000;

/** Work on one adventure's file runs one job at a time, so a change is never lost between a read and a write. */
const turns = new Map<ID, Promise<unknown>>();
function inTurn<T>(id: ID, job: () => Promise<T>): Promise<T> {
  const run = (turns.get(id) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {}).then(() => {
    if (turns.get(id) === tail) turns.delete(id);
  });
  turns.set(id, tail);
  return run;
}

/** Brings an adventure into memory from its file. */
const loadChat = (id: ID) =>
  inTurn(id, async () => {
    if (!useStore.getState().shelf[id]) return;
    const raw = await storage.readOne<Chat>("chats", id);
    const s = useStore.getState();
    if (!s.shelf[id]) return;
    if (!raw) return s.setError("This adventure couldn't be read from its file.");
    const { [id]: _, ...shelf } = s.shelf;
    useStore.setState({ shelf, chats: { ...s.chats, [id]: migrateChat(raw) } });
    if (s.activeChatId !== id) unloadLater(id);
  });

/** Other work that needs adventures to stay in memory (pictures being drawn). */
export const chatHolds: (() => boolean)[] = [];

const unloads = new Map<ID, ReturnType<typeof setTimeout>>();
function unloadLater(id: ID) {
  clearTimeout(unloads.get(id));
  unloads.set(id, setTimeout(() => void unloadChat(id), UNLOAD_AFTER));
}
async function unloadChat(id: ID) {
  unloads.delete(id);
  const now = useStore.getState();
  const chat = now.chats[id];
  if (!chat || now.activeChatId === id) return;
  // Something may still be writing to it: a reply, a picture, or the pause between two of them.
  if (now.generating || now.promoting.length || chatHolds.some((h) => h()) || Date.now() - chat.updatedAt < 15_000) return unloadLater(id);
  try {
    await inTurn(id, () => flushChat(id));
  } catch (e) {
    console.error("Chat save failed", e);
    return unloadLater(id);
  }
  useStore.setState((s) => {
    if (s.activeChatId === id || !s.chats[id]) return s;
    if (s.chats[id] !== chat) {
      unloadLater(id);
      return s;
    }
    const { [id]: _, ...chats } = s.chats;
    return { chats, shelf: { ...s.shelf, [id]: infoOf(chat) } };
  });
}

/** Changes an adventure that isn't loaded, in its file. */
function editShelved(id: ID, fn: (chat: Chat) => Chat): Promise<void> {
  return inTurn(id, async () => {
    const raw = useStore.getState().shelf[id] ? await storage.readOne<Chat>("chats", id) : null;
    const s = useStore.getState();
    if (!raw || !s.shelf[id]) return;
    const chat = migrateChat(raw);
    const next = fn(chat);
    if (next === chat) return;
    useStore.setState({ shelf: { ...s.shelf, [id]: infoOf(next) } });
    await storage.saveOne("chats", next);
  });
}

type ChatLists = Pick<AppState, "chats" | "shelf">;

/** Every adventure's summary, loaded or not. */
export const allHeads = (s: ChatLists): ChatHead[] => [...Object.values(s.shelf), ...Object.values(s.chats).map(headOf)];

/** Characters played in some adventure: they take quests rather than give them. */
export const playedCharacters = (s: ChatLists = useStore.getState()) => new Set(allHeads(s).map((c) => c.playerCharacterId));

/** A world's adventures in full, read from their files where needed (and not kept). */
export async function readChatsOf(worldId: ID): Promise<Chat[]> {
  const s = useStore.getState();
  const loaded = Object.values(s.chats).filter((c) => c.worldId === worldId);
  const read = await Promise.all(Object.values(s.shelf).filter((c) => c.worldId === worldId).map((c) => storage.readOne<Chat>("chats", c.id)));
  if (read.some((c) => !c)) throw new Error("One of its adventures couldn't be read.");
  return [...loaded, ...read.map((c) => migrateChat(c!))];
}

/** Whether anything still shows this picture: a Gallery entry, a world or place, a catalog item, a creature, or a character, their gear, or a chat. */
export function pictureInUse(ref: string, s: Pick<AppState, "library" | "worlds" | "items" | "characters" | "chats" | "shelf" | "monsters"> = useStore.getState()): boolean {
  return (
    Object.values(s.library).some((e) => e.image === ref || e.backdrop === ref) ||
    Object.values(s.worlds).some((w) => [w, ...w.locations].some((l) => l.image === ref || l.backdrop === ref)) ||
    Object.values(s.worlds).some((w) => w.gathering?.spots?.some((x) => x.icon === ref)) ||
    Object.values(s.items).some((i) => i.icon === ref) ||
    Object.values(s.monsters).some((m) => m.image === ref) ||
    Object.values(s.characters).some((c) => c.avatar === ref || c.inventory.some((x) => x.icon === ref)) ||
    Object.values(s.shelf).some((c) => c.refs.includes(ref)) ||
    Object.values(s.chats).some((c) => JSON.stringify(c).includes(ref))
  );
}

/** Deletes pictures nothing shows any more. Call it after dropping them: forks share their pictures with the adventure they came from. */
export function releaseImages(...refs: (string | undefined)[]) {
  for (const ref of refs) if (ref && !pictureInUse(ref)) deleteImage(ref);
}

export const useStore = create<AppState>((set, get) => ({
  loaded: false,
  characters: {},
  worlds: {},
  chats: {},
  shelf: {},
  library: {},
  items: {},
  monsters: {},
  quests: {},
  ambiences: {},
  settings: defaultSettings(),
  activeChatId: null,
  generating: null,
  error: null,
  view: { kind: "chat" },
  world: null,
  homeWorld: "",

  setView: (view) =>
    set((s) => {
      const asked = view.kind === "worlds" ? view.editingId : "worldId" in view ? view.worldId : "world" in view ? view.world : undefined;
      return { view, world: asked && s.worlds[asked] ? asked : s.world };
    }),
  setHomeWorld: (homeWorld) => set((s) => ({ homeWorld, world: s.worlds[homeWorld] ? homeWorld : s.world })),

  // Runs once even if called twice (React StrictMode double-invokes effects in dev),
  // so first-launch seeding can't happen twice.
  init: () => (initPromise ??= (async () => {
    const [rawCharacters, rawWorlds, rawChats, saved, library, ambiences, items, monsters, quests] = await Promise.all([
      storage.listAll<Character>("characters"),
      storage.listAll<World>("worlds"),
      storage.listAll<Chat>("chats"),
      storage.loadSettings<Settings>(),
      storage.listAll<LibraryEntry>("library"),
      storage.listAll<AmbienceDef>("ambiences"),
      storage.listAll<CatalogItem>("items"),
      storage.listAll<Monster>("monsters"),
      storage.listAll<Quest>("quests"),
    ]);
    // Upgrade data saved before custom resource bars; changed files are re-saved.
    let characters = rawCharacters.map(migrateCharacter);
    let chats = rawChats.map(migrateChat);
    const worlds = rawWorlds.map(migrateWorld);
    // Gear copied from the catalog before its icon was drawn gets the icon.
    const fixed = iconsForCopies(characters, chats, byId(items));
    if (fixed.chars.length || fixed.chats.length) {
      const c = byId(fixed.chars);
      const h = byId(fixed.chats);
      characters = characters.map((x) => c[x.id] ?? x);
      chats = chats.map((x) => h[x.id] ?? x);
      fixed.chars.forEach((x) => storage.saveOne("characters", x));
      fixed.chats.forEach((x) => storage.saveOne("chats", x));
    }
    characters.forEach((c, i) => c !== rawCharacters[i] && storage.saveOne("characters", c));
    chats.forEach((c, i) => c !== rawChats[i] && storage.saveOne("chats", c));
    // Gallery portraits from before they were tagged with a world: a character's portrait (or one
    // labelled with their name) takes the world they live in.
    for (const [i, e] of library.entries()) {
      if (e.worldId) continue;
      const who = characters.find((c) => c.avatar === e.image) ?? characters.find((c) => c.name && e.label.startsWith(`${c.name}:`));
      const worldId = who?.homes?.[0]?.worldId;
      if (!worldId) continue;
      library[i] = { ...e, worldId };
      storage.saveOne("library", library[i]);
    }
    const base = defaultSettings();
    const settings: Settings = { ...base, ...(saved ?? {}) };
    // Settings saved before a nested section existed get its defaults, key by key.
    settings.images = { ...base.images, ...(saved?.images ?? {}), sizes: { ...base.images.sizes, ...(saved?.images?.sizes ?? {}) } };
    // The bundled ambiences, added once; afterwards they're ordinary entries the user can edit or delete.
    if (!settings.ambiencesSeeded) {
      const now = Date.now();
      BUILT_IN.forEach((a, i) => {
        if (ambiences.some((x) => x.id === a.id)) return;
        const def = { ...a, createdAt: now + i };
        ambiences.push(def);
        storage.saveOne("ambiences", def);
      });
      settings.ambiencesSeeded = true;
      storage.saveSettings(settings);
    }

    // Remember the loaded chat model, so it can be loaded back if pictures (or another window) leave none loaded.
    if (settings.images.enabled) noteChatModel(settings.chatModel.baseUrl);

    // First launch: seed a sample world, character and chat.
    if (characters.length === 0 && worlds.length === 0 && chats.length === 0) {
      const world = sampleWorld();
      const character = sampleCharacter(world);
      const player = samplePlayer(world);
      const chat = seedChat(player, character, world);
      characters.push(character, player);
      worlds.push(world);
      chats.push(chat);
      await Promise.all([
        storage.saveOne("worlds", world),
        storage.saveOne("characters", character),
        storage.saveOne("characters", player),
        storage.saveOne("chats", chat),
        storage.saveSettings(settings),
      ]);
    }

    settings.appearance = { ...base.appearance, backdropBlur: saved?.images?.backdropBlur ?? base.appearance.backdropBlur, ...(saved?.appearance ?? {}) };

    // No adventure stays in memory: each is read again when opened.
    set({
      loaded: true,
      characters: byId(characters),
      worlds: byId(worlds),
      chats: {},
      shelf: byId(chats.map(infoOf)),
      library: byId(library),
      ambiences: byId(ambiences),
      items: byId(items),
      monsters: byId(monsters),
      quests: byId(quests),
      settings,
      activeChatId: null,
    });
  })()),

  setActiveChat: (id) => {
    set({ activeChatId: id, view: { kind: "chat" } });
    if (id && get().shelf[id]) void loadChat(id);
  },
  setError: (error) => set({ error }),
  setGenerating: (generating) => set({ generating }),

  setSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    storage.saveSettings(settings);
  },

  saveCharacter: (c) => {
    const updated = { ...c, updatedAt: Date.now() };
    set((s) => ({ characters: { ...s.characters, [c.id]: updated } }));
    storage.saveOne("characters", updated);
  },
  deleteCharacter: (id) => {
    set((s) => {
      const { [id]: _, ...rest } = s.characters;
      return { characters: rest };
    });
    storage.deleteOne("characters", id);
  },

  saveWorld: (w) => {
    const updated = { ...w, updatedAt: Date.now() };
    set((s) => ({ worlds: { ...s.worlds, [w.id]: updated } }));
    storage.saveOne("worlds", updated);
  },
  deleteWorld: (id) => {
    const sounds = get().worlds[id]?.audio;
    set((s) => {
      const { [id]: _, ...rest } = s.worlds;
      return { worlds: rest };
    });
    storage.deleteOne("worlds", id);
    dropSounds([...(sounds?.ambiences ?? []), ...(sounds?.music ?? [])].map((d) => d.src));
  },

  updateChat: (id, fn) => {
    const chat = get().chats[id];
    if (!chat)
      return editShelved(id, (c) => {
        const next = fn(c);
        return next === c ? c : { ...next, updatedAt: Date.now() };
      }).catch((e) => console.error("Chat save failed", e));
    const updated = { ...fn(chat), updatedAt: Date.now() };
    set((s) => ({ chats: { ...s.chats, [id]: updated } }));
    scheduleChatSave(updated);
    return Promise.resolve();
  },

  putChat: (chat) =>
    inTurn(chat.id, async () => {
      clearTimeout(pendingChatSaves.get(chat.id));
      pendingChatSaves.delete(chat.id);
      set((s) => (s.chats[chat.id] ? { chats: { ...s.chats, [chat.id]: chat } } : { shelf: { ...s.shelf, [chat.id]: infoOf(chat) } }));
      await storage.saveOne("chats", chat);
    }),

  addChat: (chat) => {
    set((s) => ({ chats: { ...s.chats, [chat.id]: chat }, activeChatId: chat.id, view: { kind: "chat" } }));
    storage.saveOne("chats", chat);
  },
  newChatDialog: null,
  openNewChat: (preset = {}) => set({ newChatDialog: preset }),
  promoting: [],
  setPromoting: (fn) => set((s) => ({ promoting: fn(s.promoting) })),

  saveLibraryEntry: (e) => {
    set((s) => ({ library: { ...s.library, [e.id]: e } }));
    storage.saveOne("library", e);
  },
  deleteLibraryEntry: (id) => {
    const entry = get().library[id];
    set((s) => {
      const { [id]: _, ...rest } = s.library;
      return { library: rest };
    });
    storage.deleteOne("library", id);
    // Characters, their gear, items and chats may show this picture; keep the file if so.
    releaseImages(entry?.image, entry?.backdrop);
  },

  saveItem: (i) => get().saveItems([i]),
  saveItems: (list) => {
    const now = Date.now();
    const before = get().items;
    const updated = list.map((i) => ({ ...i, updatedAt: now }));
    set((s) => ({ items: { ...s.items, ...byId(updated) } }));
    updated.forEach((i) => storage.saveOne("items", i));
    // A new or changed icon goes to the copies characters carry.
    const iconed = updated.filter((i) => i.icon && i.icon !== before[i.id]?.icon);
    if (!iconed.length) return;
    const s = get();
    const fresh = byId(iconed);
    const was = Object.fromEntries(iconed.map((i) => [i.id, before[i.id]?.icon]));
    const fixed = iconsForCopies(Object.values(s.characters), Object.values(s.chats), fresh, was);
    if (fixed.chars.length) set((s) => ({ characters: { ...s.characters, ...byId(fixed.chars) } }));
    if (fixed.chats.length) set((s) => ({ chats: { ...s.chats, ...byId(fixed.chats) } }));
    fixed.chars.forEach((c) => storage.saveOne("characters", c));
    fixed.chats.forEach((c) => scheduleChatSave(c));
    for (const c of Object.values(s.shelf))
      if (c.carries.some((x) => fresh[x])) editShelved(c.id, (chat) => iconsForCopies([], [chat], fresh, was).chats[0] ?? chat).catch((e) => console.error("Chat save failed", e));
  },
  deleteItem: (id) => {
    const item = get().items[id];
    set((s) => {
      const { [id]: _, ...rest } = s.items;
      return { items: rest };
    });
    storage.deleteOne("items", id);
    // The icon stays if the Gallery or a carried copy still shows it.
    releaseImages(item?.icon);
  },

  saveQuest: (q) => {
    const updated = { ...q, updatedAt: Date.now() };
    set((s) => ({ quests: { ...s.quests, [q.id]: updated } }));
    storage.saveOne("quests", updated);
  },
  saveQuests: (list) => {
    const now = Date.now();
    const updated = list.map((q) => ({ ...q, updatedAt: now }));
    set((s) => ({ quests: { ...s.quests, ...byId(updated) } }));
    updated.forEach((q) => storage.saveOne("quests", q));
  },
  deleteQuest: (id) => {
    const others = Object.values(get().quests).filter((q) => q.id !== id && q.requires.includes(id));
    set((s) => {
      const { [id]: _, ...rest } = s.quests;
      return { quests: rest };
    });
    storage.deleteOne("quests", id);
    if (others.length) get().saveQuests(others.map((q) => ({ ...q, requires: q.requires.filter((r) => r !== id) })));
  },

  saveMonster: (m) => {
    const updated = { ...m, updatedAt: Date.now() };
    set((s) => ({ monsters: { ...s.monsters, [m.id]: updated } }));
    storage.saveOne("monsters", updated);
  },
  saveMonsters: (list) => {
    const now = Date.now();
    const updated = list.map((m) => ({ ...m, updatedAt: now }));
    set((s) => ({ monsters: { ...s.monsters, ...byId(updated) } }));
    updated.forEach((m) => storage.saveOne("monsters", m));
  },
  deleteMonster: (id) => {
    const m = get().monsters[id];
    set((s) => {
      const { [id]: _, ...rest } = s.monsters;
      return { monsters: rest };
    });
    storage.deleteOne("monsters", id);
    // Monsters already in chats carry a copy of the sheet, portrait included.
    releaseImages(m?.image);
  },

  saveAmbience: (a) => {
    set((s) => ({ ambiences: { ...s.ambiences, [a.id]: a } }));
    storage.saveOne("ambiences", a);
  },
  deleteAmbience: (id) => {
    const a = get().ambiences[id];
    set((s) => {
      const { [id]: _, ...rest } = s.ambiences;
      return { ambiences: rest };
    });
    storage.deleteOne("ambiences", id);
    if (a) deleteImage(a.src);
  },

  deleteChat: (id) => {
    clearTimeout(pendingChatSaves.get(id));
    pendingChatSaves.delete(id);
    clearTimeout(unloads.get(id));
    unloads.delete(id);
    // Its forks move up to the adventure it was itself forked from, if any.
    const above = (get().chats[id] ?? get().shelf[id])?.forkOf;
    const forks = Object.values(get().chats)
      .filter((c) => c.forkOf === id)
      .map((c) => ({ ...c, forkOf: above }));
    const shelved = Object.values(get().shelf)
      .filter((c) => c.forkOf === id)
      .map((c) => ({ ...c, forkOf: above }));
    set((s) => {
      const { [id]: _, ...chats } = s.chats;
      const { [id]: __, ...shelf } = s.shelf;
      return { chats: { ...chats, ...byId(forks) }, shelf: { ...shelf, ...byId(shelved) }, activeChatId: s.activeChatId === id ? null : s.activeChatId };
    });
    void inTurn(id, () => storage.deleteOne("chats", id));
    forks.forEach(scheduleChatSave);
    shelved.forEach((c) => editShelved(c.id, (chat) => ({ ...chat, forkOf: above })).catch((e) => console.error("Chat save failed", e)));
  },
}));

// "Boyar Oleg" is Oleg: the titles worlds use aren't anyone's first name.
useStore.subscribe((s, was) => {
  if (s.items !== was.items) setCatalog(s.items);
  if (s.characters !== was.characters) learnNames(Object.values(s.characters));
  if (s.worlds !== was.worlds) learnTitles(Object.values(s.worlds).flatMap((w) => (w.names ?? []).flatMap((t) => t.parts.flatMap((p) => (p.kind === "title" && p.text ? [p.text] : [])))));
});

// Switching adventures starts the clock on the one you left. Looking at another tab doesn't.
useStore.subscribe((s, was) => {
  if (s.activeChatId === was.activeChatId) return;
  if (s.activeChatId) {
    clearTimeout(unloads.get(s.activeChatId));
    unloads.delete(s.activeChatId);
  }
  if (was.activeChatId && s.chats[was.activeChatId]) unloadLater(was.activeChatId);
});

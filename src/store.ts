import { create } from "zustand";
import type { AmbienceDef, CatalogItem, Character, Chat, ID, LibraryEntry, Monster, Quest, Settings, World } from "./types";
import { BUILT_IN } from "./lib/ambience";
import * as storage from "./lib/storage";
import { deleteImage } from "./lib/images";
import { defaultSettings, sampleCharacter, samplePlayer, sampleWorld, seedChat, migrateCharacter, migrateChat } from "./lib/defaults";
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

export type View =
  | { kind: "chat" }
  /** world: the side panel's filter (a world id, "none" for no world, or everyone). */
  | { kind: "characters"; editingId: ID | null; world?: ID | "none" | null }
  | { kind: "worlds"; editingId: ID | null }
  | { kind: "library" }
  // world: "" for all worlds, "any" for those made for any world (items, creatures), or a world's id.
  | { kind: "items"; world?: string }
  | { kind: "monsters"; editingId?: ID | null; world?: string }
  | { kind: "quests"; editingId?: ID | null; world?: string }
  | { kind: "ambiences" }
  | { kind: "culture"; worldId?: ID }
  /** Not built yet: shown as a disabled tab. */
  | { kind: "climate" };

interface AppState {
  loaded: boolean;
  characters: Record<ID, Character>;
  worlds: Record<ID, World>;
  chats: Record<ID, Chat>;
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
  /** Mutate a chat in place via an updater; persists (debounced) afterwards. */
  updateChat: (id: ID, fn: (chat: Chat) => Chat) => void;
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

/** Whether anything still shows this picture: a Gallery entry, a catalog item, a creature, or a character, their gear, or a chat. */
export function pictureInUse(ref: string, s: Pick<AppState, "library" | "items" | "characters" | "chats" | "monsters"> = useStore.getState()): boolean {
  return (
    Object.values(s.library).some((e) => e.image === ref) ||
    Object.values(s.items).some((i) => i.icon === ref) ||
    Object.values(s.monsters).some((m) => m.image === ref) ||
    Object.values(s.characters).some((c) => c.avatar === ref || c.inventory.some((x) => x.icon === ref)) ||
    Object.values(s.chats).some((c) => JSON.stringify(c).includes(ref))
  );
}

export const useStore = create<AppState>((set, get) => ({
  loaded: false,
  characters: {},
  worlds: {},
  chats: {},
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

  setView: (view) => set({ view }),

  // Runs once even if called twice (React StrictMode double-invokes effects in dev),
  // so first-launch seeding can't happen twice.
  init: () => (initPromise ??= (async () => {
    const [rawCharacters, worlds, rawChats, saved, library, ambiences, items, monsters, quests] = await Promise.all([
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

    const latest = [...chats].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    set({
      loaded: true,
      characters: byId(characters),
      worlds: byId(worlds),
      chats: byId(chats),
      library: byId(library),
      ambiences: byId(ambiences),
      items: byId(items),
      monsters: byId(monsters),
      quests: byId(quests),
      settings,
      activeChatId: latest?.id ?? null,
    });
  })()),

  setActiveChat: (id) => set({ activeChatId: id, view: { kind: "chat" } }),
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
    set((s) => {
      const { [id]: _, ...rest } = s.worlds;
      return { worlds: rest };
    });
    storage.deleteOne("worlds", id);
  },

  updateChat: (id, fn) => {
    const chat = get().chats[id];
    if (!chat) return;
    const updated = { ...fn(chat), updatedAt: Date.now() };
    set((s) => ({ chats: { ...s.chats, [id]: updated } }));
    scheduleChatSave(updated);
  },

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
    if (entry && !pictureInUse(entry.image, get())) deleteImage(entry.image);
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
    const fixed = iconsForCopies(Object.values(s.characters), Object.values(s.chats), byId(iconed), Object.fromEntries(iconed.map((i) => [i.id, before[i.id]?.icon])));
    if (fixed.chars.length) set((s) => ({ characters: { ...s.characters, ...byId(fixed.chars) } }));
    if (fixed.chats.length) set((s) => ({ chats: { ...s.chats, ...byId(fixed.chats) } }));
    fixed.chars.forEach((c) => storage.saveOne("characters", c));
    fixed.chats.forEach((c) => scheduleChatSave(c));
  },
  deleteItem: (id) => {
    const item = get().items[id];
    set((s) => {
      const { [id]: _, ...rest } = s.items;
      return { items: rest };
    });
    storage.deleteOne("items", id);
    // The icon stays if the Gallery or a carried copy still shows it.
    const s = get();
    const ref = item?.icon;
    const inUse =
      !!ref &&
      (Object.values(s.library).some((e) => e.image === ref) ||
        Object.values(s.characters).some((c) => c.inventory.some((x) => x.icon === ref)) ||
        Object.values(s.chats).some((c) => JSON.stringify(c.messages).includes(ref)));
    if (ref && !inUse) deleteImage(ref);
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
    const ref = m?.image;
    if (ref && !Object.values(get().chats).some((c) => (c.monsters ?? []).some((i) => i.sheet.image === ref))) deleteImage(ref);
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
    set((s) => {
      const { [id]: _, ...rest } = s.chats;
      return { chats: rest, activeChatId: s.activeChatId === id ? null : s.activeChatId };
    });
    storage.deleteOne("chats", id);
  },
}));

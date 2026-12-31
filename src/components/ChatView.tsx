import { ChatClock } from "./ChatClock";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, ArrowDown, Dices, Eye, Loader2, MapPin, Medal, MoonStar, Paintbrush, ScrollText, SendHorizontal, Square, Volume2, VolumeX, X } from "lucide-react";
import { useStore } from "../store";
import { narrate, sendMessage, stopGeneration } from "../lib/engine";
import { suggest } from "../lib/commands";
import { deriveStates } from "../lib/mechanics";
import { fightOf, isLatest } from "../lib/combat";
import { chatPlaces, placeOf } from "../lib/scene";
import { useImage } from "../lib/images";
import { useDoing } from "../lib/status";
import { ambienceFor, setAmbience, setAmbienceVolume } from "../lib/ambience";
import { ambiencesOf } from "../lib/audio";
import { useMusic } from "../lib/music";
import { backdropOf, paintPlace, usePictureBusy } from "../lib/pictures";
import { storyClass, storyVars } from "../lib/appearance";
import { MessageItem } from "./MessageItem";
import { MarksContext } from "./RichText";
import { marksFor, NO_MARKS } from "../lib/highlight";
import { itemsForWorld } from "../lib/items";
import { Chronicle } from "./Chronicle";
import { PanelWindows } from "./AdventurePanels";
import { DeathGate, DeathScreen } from "./Death";
import { openChronicle } from "../lib/chronicle";
import { Backdrop } from "./Backdrop";
import { CombatCard } from "./CombatCard";
import { LevelUp } from "./LevelUp";
import { SneakButton } from "./SneakButton";
import { ContestForm, useRivals } from "./ContestForm";
import { WeatherLayer } from "./WeatherLayer";
import { chatSky, isInterior } from "../lib/climate";
import { useChatCharacters } from "./useChatCharacters";

export function ChatView({ chatId }: { chatId: string }) {
  const chat = useStore((s) => s.chats[chatId]);
  const characters = useChatCharacters(chatId);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const error = useStore((s) => s.error);
  const setError = useStore((s) => s.setError);

  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  const storyRef = useRef<HTMLDivElement>(null);
  const lastTop = useRef(0);
  const look = useStore((s) => s.settings.appearance);

  // Only the latest messages are drawn. `from` is the first one drawn while reading further up; null = just the latest.
  const total = chat?.messages.length ?? 0;
  const latestFrom = Math.max(0, total - Math.max(5, look.recentMessages));
  const [from, setFrom] = useState<number | null>(null);
  const first = from === null ? latestFrom : Math.min(from, latestFrom);
  const [away, setAway] = useState(false);
  // Drawn without the slide-in: everything but messages that arrive while you watch.
  const seen = useRef<number | null>(null);
  if (chat && (seen.current === null || seen.current > total)) seen.current = total;
  // True on the render that lets old messages go, so they don't slide away like deleted ones.
  const wasFirst = useRef(first);
  const trimming = first > wasFirst.current;
  useEffect(() => {
    if (chat) seen.current = total;
    wasFirst.current = first;
  });
  // Where a message sat before older ones were added above it, so the page can hold still.
  const hold = useRef<{ id: string; top: number } | null>(null);

  const older = (el: HTMLElement, down = 0) => {
    if (first === 0 || hold.current) return;
    const row = el.querySelector<HTMLElement>("[data-message]");
    if (!row) return;
    hold.current = { id: row.dataset.message!, top: row.getBoundingClientRect().top + down };
    setFrom(Math.max(0, first - Math.max(5, look.recentMessages)));
  };
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const at = hold.current;
    if (!el || !at) return;
    const row = el.querySelector<HTMLElement>(`[data-message="${at.id}"]`);
    if (row) el.scrollTop += row.getBoundingClientRect().top - at.top;
    hold.current = null;
  }, [first]);

  const toLatest = () => {
    pinnedToBottom.current = true;
    setAway(false);
    setFrom(null);
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  const lastMessage = chat?.messages[chat.messages.length - 1];
  const lastText = lastMessage?.swipes.map((s) => s.content.length).join();

  // Follow the stream, unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedToBottom.current) el.scrollTop = el.scrollHeight;
  }, [chat?.messages.length, lastText, first]);

  // Badges, cards and pictures come in after the text, and the box below grows: follow those too.
  // What you open or type in the story yourself stays under your pointer.
  const touched = useRef(0);
  const touch = () => {
    touched.current = performance.now();
  };
  useEffect(() => {
    const el = scrollRef.current;
    const story = storyRef.current;
    if (!el || !story) return;
    const watch = new ResizeObserver(() => {
      if (pinnedToBottom.current && performance.now() - touched.current > 600) el.scrollTop = el.scrollHeight;
    });
    watch.observe(story);
    watch.observe(el);
    return () => watch.disconnect();
  }, [chatId, !chat]);

  // Names to pick out in the text. Worked out again when someone or something new turns up, not for every word written.
  const catalog = useStore((s) => s.items);
  const events = chat?.messages.reduce((n, m) => n + (m.swipes[m.activeSwipe]?.events?.length ?? 0), 0);
  const marks = useMemo(
    () => (chat && look.highlightNames ? marksFor(chat, characters, world, itemsForWorld(Object.values(catalog), world?.id)) : NO_MARKS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chatId, look.highlightNames, events, chat?.participants, chat?.crowd, chat?.places, characters, world, catalog],
  );
  // Weather shows only where there is sky.
  const weather = useMemo(() => (chat && world && !isInterior(chatPlaces(chat, world), chat.currentLocationId) ? chatSky(chat, world)?.weather.look : undefined), [chat, world]);
  const location = chat ? placeOf(chat, world, chat.currentLocationId) : undefined;
  const backdrop = useImage(chat && look.showBackdrop ? backdropOf(chatPlaces(chat, world), location, world) : undefined);
  const ambiences = useStore((s) => s.ambiences);
  const sound = useMemo(() => ambienceFor(location, ambiencesOf(world, ambiences)), [location, world, ambiences]);
  const volume = useStore((s) => s.settings.ambienceVolume);
  const musicVolume = useStore((s) => s.settings.musicVolume);
  const audible = volume > 0 || musicVolume > 0;
  // What the speaker button brings back.
  const lastVolume = useRef({ ambienceVolume: 0.4, musicVolume: 0.4 });
  if (audible) lastVolume.current = { ambienceVolume: volume, musicVolume };
  useMusic(chat, world);
  const setSettings = useStore((s) => s.setSettings);
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const blur = look.backdropBlur;
  const painting = usePictureBusy((b) => !!(location && b[`place:${location.id}`]));

  useEffect(() => setAmbienceVolume(volume), [volume]);
  useEffect(() => {
    setAmbience(sound);
  }, [sound]);
  // Leaving the chat screen silences the place.
  useEffect(() => () => void setAmbience(null), []);

  // Being read from its file (or it couldn't be).
  if (!chat)
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted">
        {error ? (
          <>
            <AlertTriangle size={20} className="text-rose-300" /> {error}
            <button
              className="btn-ghost"
              onClick={() => {
                setError(null);
                useStore.getState().setActiveChat(chatId);
              }}
            >
              Try again
            </button>
          </>
        ) : (
          <Loader2 size={20} className="animate-spin" />
        )}
      </div>
    );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <AnimatePresence>
        {backdrop && (
          <motion.div
            key={backdrop}
            className="pointer-events-none absolute inset-0 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: look.backdropStrength }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2 }}
          >
            <Backdrop src={backdrop} blur={blur} />
          </motion.div>
        )}
      </AnimatePresence>
      <WeatherLayer look={weather} />
      <header className="@container relative border-b border-white/5">
        <div className="flex items-center gap-3 px-6 py-3.5 @max-lg:gap-1.5 @max-lg:px-4">
        <div className="min-w-0 flex-1">
          <EditableTitle chatId={chatId} title={chat.title} />
          {location && (
            <div className="flex items-center gap-1 text-xs text-muted">
              <MapPin size={12} className="shrink-0" /> <span className="truncate">{location.name}</span>
              {world && <span className="truncate opacity-60 @max-lg:hidden">· {world.name}</span>}
            </div>
          )}
        </div>
        <ChatClock chat={chat} world={world} />
        <button className="icon-btn" title="Chronicle: the days of this adventure" onClick={() => openChronicle(chatId)}>
          <MoonStar size={16} />
        </button>
        {location && imagesOn && (
          <button
            className="icon-btn"
            disabled={painting}
            title={painting ? `Painting ${location.name}...` : location.image ? `Paint ${location.name} again` : `Paint ${location.name} (backdrop)`}
            onClick={() => paintPlace(chatId, location.id)}
          >
            {painting ? <Loader2 size={16} className="animate-spin" /> : <Paintbrush size={16} />}
          </button>
        )}
        <button
          className="icon-btn"
          title={audible ? `Sound: ${sound ? sound.name : "none for this place"}. Click to mute it and the music.` : "Sound and music off. Click to turn on."}
          onClick={() => setSettings(audible ? { ambienceVolume: 0, musicVolume: 0 } : lastVolume.current)}
        >
          {audible ? <Volume2 size={16} className={sound ? "" : "opacity-40"} /> : <VolumeX size={16} />}
        </button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          className={`relative flex-1 overflow-y-auto py-4 ${storyClass(look)}`}
          style={storyVars(look)}
          onPointerDownCapture={touch}
          onKeyDownCapture={touch}
          onScroll={(e) => {
            const el = e.currentTarget;
            const below = el.scrollHeight - el.scrollTop - el.clientHeight;
            const up = el.scrollTop < lastTop.current;
            lastTop.current = el.scrollTop;
            // Something grew before this event came in: only scrolling up lets go of the end.
            if (pinnedToBottom.current && below >= 80 && !up) return;
            pinnedToBottom.current = below < 80;
            setAway(below > 400);
            // Back at the end: older messages are let go again. On the way up: this stretch stays put, and more come in near the top.
            if (below < 80) setFrom(null);
            else {
              if (from === null) setFrom(first);
              if (el.scrollTop < 600) older(el);
            }
          }}
        >
          <div ref={storyRef} className="mx-auto" style={{ maxWidth: look.storyWidth }}>
            {first > 0 && (
              <div className="py-2 text-center">
                <button
                  className="btn-ghost text-xs"
                  onClick={() => {
                    const el = scrollRef.current;
                    if (!el) return;
                    pinnedToBottom.current = false;
                    older(el, el.clientHeight / 2);
                  }}
                >
                  {first} earlier message{first === 1 ? "" : "s"}
                </button>
              </div>
            )}
            <MarksContext value={marks}>
            <AnimatePresence initial={false} custom={trimming}>
              {chat.messages.slice(first).map((m, i) => (
                <MessageItem
                  key={m.id}
                  chatId={chatId}
                  message={m}
                  isLast={isLatest(chat, m.id)}
                  character={m.characterId ? characters[m.characterId] : undefined}
                  still={first + i < (seen.current ?? 0)}
                />
              ))}
            </AnimatePresence>
            </MarksContext>
          </div>
        </div>
        <AnimatePresence>
          {away && (
            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="absolute inset-x-0 bottom-3 z-10 mx-auto flex w-fit items-center gap-1.5 rounded-full border border-white/10 bg-ink-850/95 px-3.5 py-1.5 text-xs text-parchment shadow-xl transition-colors hover:border-ember/40 hover:text-ember"
              onClick={toLatest}
            >
              <ArrowDown size={13} /> Latest messages
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="relative mx-6 mb-2 flex items-start gap-2 rounded-xl border border-blood/30 bg-blood/10 px-3 py-2 text-sm text-rose-200"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button className="icon-btn size-6" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <DeathGate chatId={chatId}>
        <Composer chatId={chatId} onSend={toLatest} />
      </DeathGate>
      <PanelWindows />
      <DeathScreen chatId={chatId} />
      <Chronicle chatId={chatId} />
    </div>
  );
}

function Composer({ chatId, onSend }: { chatId: string; onSend: () => void }) {
  const [text, setText] = useState("");
  const generating = useStore((s) => s.generating !== null);
  const decidingTurns = useStore((s) => s.generating?.phase === "dm" && s.generating.messageId === "");
  const doing = useDoing();
  const playingAs = useStore((s) => {
    const id = s.chats[chatId]?.playerCharacterId;
    return id && s.chats[chatId]?.participants.some((p) => p.characterId === id) ? s.characters[id]?.name : undefined;
  });
  const ref = useRef<HTMLTextAreaElement>(null);
  const chat = useStore((s) => s.chats[chatId]);
  const characters = useChatCharacters(chatId);
  const settings = useStore((s) => s.settings);
  // Highlighted suggestion, and whether Escape closed the menu (until the text changes).
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const [contest, setContest] = useState(false);
  const canContest = useRivals(chatId).length > 0 && !!chat && !fightOf(chat) && settings.dmResolveActions;
  const suggestions = useMemo(
    () => (chat && text.startsWith("/") && !closed ? (suggest(text, { chat, characters, settings, states: deriveStates(chat, characters) }) ?? []) : []),
    [text, chat, characters, settings, closed],
  );
  useEffect(() => {
    setPick(0);
    setClosed(false);
  }, [text]);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>(`[data-i="${pick}"]`)?.scrollIntoView({ block: "nearest" });
  }, [pick]);

  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    }
  }, [text]);

  const submit = () => {
    if (generating) return;
    onSend();
    void sendMessage(chatId, text);
    setText("");
  };

  const fill = (value: string) => {
    setText(value);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        el.focus();
        el.setSelectionRange(value.length, value.length);
      }
    });
  };

  const choose = (i: number) => {
    const s = suggestions[i];
    if (s && !s.disabled) fill(s.fill);
  };

  return (
    <div className="relative px-6 pt-1 pb-5">
      <div className="relative mx-auto" style={{ maxWidth: settings.appearance.storyWidth }}>
        <AnimatePresence>
          {suggestions.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              ref={menuRef}
              className="absolute right-0 bottom-full left-0 mb-2 max-h-72 overflow-y-auto rounded-xl border border-white/8 bg-ink-850/95 p-1 shadow-2xl"
            >
              {suggestions.map((s, i) => (
                <button
                  key={s.fill + s.label}
                  data-i={i}
                  disabled={!!s.disabled}
                  title={s.disabled ?? s.hint}
                  onMouseEnter={() => setPick(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  className={`flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left disabled:opacity-45 ${i === pick ? "bg-white/8" : ""}`}
                >
                  <span className={`shrink-0 text-sm ${s.label.startsWith("/") ? "font-mono text-ember" : "text-parchment"}`}>{s.label}</span>
                  {s.detail && <span className="shrink-0 font-mono text-xs text-muted">{s.detail}</span>}
                  <span className="ml-auto truncate text-xs text-muted">{s.disabled ?? s.hint}</span>
                </button>
              ))}
              <div className="px-3 pt-1 pb-0.5 text-[10px] text-muted/70">↑ ↓ to choose · Tab to complete · Enter to send · Esc to close</div>
            </motion.div>
          )}
          {decidingTurns && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="absolute bottom-full left-2 mb-2 flex items-center gap-2 text-xs text-muted"
            >
              <motion.span animate={{ rotate: 360 }} transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }} className="inline-flex">
                <Dices size={13} className="text-ember" />
              </motion.span>
              {doing ?? "The DM is thinking…"}
            </motion.div>
          )}
        </AnimatePresence>

        <LevelUp chatId={chatId} />
        <CombatCard chatId={chatId} onAct={onSend} />
        {contest && canContest && !generating && <ContestForm chatId={chatId} onClose={() => setContest(false)} onAct={onSend} />}
        <div className="rounded-2xl border border-white/8 bg-ink-950/70 p-2 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.8)] transition focus-within:border-ember/40 focus-within:shadow-ember/10">
          <div className="flex items-end gap-2">
            <textarea
              ref={ref}
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                const open = suggestions.length > 0;
                if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                  e.preventDefault();
                  const n = suggestions.length;
                  setPick((p) => (p + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
                } else if (open && e.key === "Tab") {
                  e.preventDefault();
                  choose(pick);
                } else if (open && e.key === "Escape") {
                  e.preventDefault();
                  setClosed(true);
                } else if (open && e.key === "Enter" && !e.shiftKey && suggestions[pick] && !suggestions[pick].disabled && suggestions[pick].fill.trim() !== text.trim()) {
                  // Enter on a highlighted suggestion completes it first; a second Enter sends.
                  e.preventDefault();
                  choose(pick);
                } else if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={`${playingAs ? `Speak or act as ${playingAs}…` : "Speak or act…"}  "dialogue" and *actions*   ·   / for commands   ·   Enter on empty lets the party continue`}
              className="max-h-56 flex-1 resize-none bg-transparent px-2 py-1.5 font-serif text-[16px] leading-relaxed text-parchment outline-none placeholder:font-sans placeholder:text-sm placeholder:text-muted/60"
            />
            {generating ? (
              <motion.button initial={{ scale: 0.8 }} animate={{ scale: 1 }} className="btn shrink-0 bg-blood/20 text-rose-200 hover:bg-blood/30" onClick={stopGeneration} title="Stop">
                <Square size={14} fill="currentColor" /> Stop
              </motion.button>
            ) : (
              <motion.button whileTap={{ scale: 0.92 }} className="btn-primary shrink-0" onClick={submit} title="Send">
                <SendHorizontal size={16} />
              </motion.button>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 border-t border-white/5 px-1 pt-1.5">
            <button
              className="btn-ghost px-2 py-1 text-xs"
              disabled={generating}
              title="Narrator continues the scene, or follows what you typed as an instruction"
              onClick={() => {
                onSend();
                void narrate(chatId, text.trim() || undefined);
                setText("");
              }}
            >
              <ScrollText size={13} /> Narrate
            </button>
            <button className="btn-ghost px-2 py-1 text-xs" disabled={generating} title="Ask the narrator to describe something" onClick={() => fill("/describe ")}>
              <Eye size={13} /> Describe
            </button>
            {chat && settings.dmResolveActions && <SneakButton chat={chat} busy={generating} onAct={onSend} />}
            {canContest && (
              <button className="btn-ghost px-2 py-1 text-xs" disabled={generating} aria-expanded={contest} title="A contest with someone here: a match, a debate, a trial, a dance. Moves are made for it, and nobody gets hurt." onClick={() => setContest((v) => !v)}>
                <Medal size={13} /> Contest
              </button>
            )}
            <div className="mx-1 h-4 w-px bg-white/8" />
            {["1d20", "1d6", "2d6", "1d100"].map((d) => (
              <button
                key={d}
                className="btn-ghost px-2 py-1 font-mono text-xs"
                disabled={generating}
                title={`Roll ${d}`}
                onClick={() => {
                  onSend();
                  void sendMessage(chatId, `/roll ${d}`);
                }}
              >
                {d === "1d20" && <Dices size={13} />} {d}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The chat's name, edited in place: click to type, Enter or click away saves, Escape cancels. */
function EditableTitle({ chatId, title }: { chatId: string; title: string }) {
  const updateChat = useStore((s) => s.updateChat);
  const ref = useRef<HTMLDivElement>(null);
  const save = () => {
    const next = ref.current?.innerText.replace(/\s+/g, " ").trim();
    if (next && next !== title) updateChat(chatId, (c) => ({ ...c, title: next }));
    else if (ref.current) ref.current.innerText = title;
  };
  return (
    <div
      ref={ref}
      // Keyed on the title so outside changes replace the edited text.
      key={title}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      title="Click to rename"
      className="cursor-text truncate rounded-md px-1 -mx-1 font-display text-lg outline-none transition hover:bg-white/5 focus:bg-white/5 focus:text-clip focus:ring-1 focus:ring-ember/40"
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.currentTarget.innerText = title;
          e.currentTarget.blur();
        }
      }}
    >
      {title}
    </div>
  );
}

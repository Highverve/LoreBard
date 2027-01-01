import { memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { Check, ChevronLeft, ChevronRight, Compass, Dices, GitFork, ImageOff, Image as ImageIcon, Loader2, Pencil, RefreshCw, Scissors, X } from "lucide-react";
import { DeleteIcon } from "./form";
import type { Character, Message } from "../types";
import { useStore } from "../store";
import { useVeil } from "./useVeil";
import { canReroll, canRerollTurn, deleteFrom, deleteMessage, editMessage, forkFrom, regenerate, removeEvent, rerollAction, rerollTurn, swipe } from "../lib/engine";
import { Avatar } from "./Avatar";
import { RichText } from "./RichText";
import { AutoCard, EventChips } from "./EventChips";
import { bubbleStyle } from "../lib/appearance";
import { isEndCard } from "../lib/combat";
import { stripOOC } from "../lib/prompt";
import { useImage } from "../lib/images";
import { useDoing } from "../lib/status";
import { pictureMessage, removeMessagePicture, usePictureBusy } from "../lib/pictures";

const FORK_TITLE = "Fork: start a new adventure from here, with everything up to and including this message";

/**
 * How messages come and go. AnimatePresence's `custom` is true while old messages are
 * being let go of the screen: those just go, where a deleted one slides away.
 */
const card = (x: number): Variants => ({
  from: { opacity: 0, y: 12 },
  shown: { opacity: 1, y: 0 },
  gone: (trimmed?: boolean) => (trimmed ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x, height: 0, marginTop: 0, transition: { duration: 0.2 } }),
});
const MINE = card(30);
const THEIRS = card(-30);
const LINE: Variants = {
  from: { opacity: 0, scale: 0.97 },
  shown: { opacity: 1, scale: 1 },
  gone: (trimmed?: boolean) => (trimmed ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, height: 0, transition: { duration: 0.2 } }),
};

interface Props {
  chatId: string;
  message: Message;
  isLast: boolean;
  character?: Character;
  /** Appears without sliding in (older messages scrolled back to). */
  still?: boolean;
}

/** What the DM is doing right now. Its own component, so only the line at work follows it. */
const Doing = ({ fallback }: { fallback: string }) => <>{useDoing() ?? fallback}</>;

export const MessageItem = memo(function MessageItem({ chatId, message, isLast, character, still }: Props) {
  const isStreaming = useStore((s) => s.generating?.messageId === message.id && s.generating.phase === "writing");
  const dmThinking = useStore((s) => s.generating?.messageId === message.id && s.generating.phase === "dm");
  const busy = useStore((s) => s.generating !== null);
  // An action's game line: can it be rolled again, and would that rewrite replies after it?
  const reroll = useStore((s) => {
    const c = message.action ? s.chats[chatId] : undefined;
    if (!c || !canReroll(c, message.id)) return null;
    return c.messages[c.messages.length - 1]?.id === message.id ? "last" : "answered";
  });
  // A character's turn that was settled by dice before it was written.
  const rerollable = useStore((s) => {
    const c = message.role === "character" ? s.chats[chatId] : undefined;
    return !!c && canRerollTurn(c, message.id);
  });
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const look = useStore((s) => s.settings.appearance);
  const crowdFace = useStore((s) => (message.crowdId ? s.chats[chatId]?.crowd?.find((m) => m.id === message.crowdId)?.portrait : undefined));
  const picturing = usePictureBusy((b) => !!b[`msg:${message.id}`]);
  const [zoomed, setZoomed] = useState(false);
  const veil = useVeil(chatId);
  const heardBy = useStore((s) => (message.heard ?? []).map((id) => s.characters[id]?.name).filter(Boolean).join(", "));

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [directing, setDirecting] = useState(false);
  const [direction, setDirection] = useState("");

  const swipeData = message.swipes[message.activeSwipe];
  const text = swipeData?.content ?? "";
  const isUser = message.role === "user";
  const isCharacter = message.role === "character";
  const isNarrator = message.role === "narrator";
  const canRegen = isCharacter || isNarrator;
  const events = swipeData?.events ?? [];
  // Animate chips/dice only for results that just happened, not when scrolling history.
  const fresh = !!swipeData && Date.now() - swipeData.createdAt < 60_000;

  // Player messages written while playing a party member show as that character.
  const asCharacter = isUser && character ? character : undefined;
  // Background figures speak in gray bubbles under the name the story gave them.
  const isCrowd = isCharacter && !character && (!!message.crowdId || !!message.speakerName);
  const crowdName = message.speakerName ? message.speakerName.charAt(0).toUpperCase() + message.speakerName.slice(1) : "Someone";
  const name = asCharacter ? asCharacter.name : isUser ? "You" : isNarrator ? "Narrator" : isCrowd ? crowdName : character?.name ?? "Unknown";
  const color = asCharacter ? asCharacter.color : isUser ? "#a78bfa" : isNarrator ? "#94a3b8" : isCrowd ? "#71717a" : character?.color ?? "#94a3b8";

  const startEdit = () => {
    setDraft(text);
    setEditing(true);
  };
  const saveEdit = () => {
    editMessage(chatId, message.id, draft);
    setEditing(false);
  };
  const submitDirection = () => {
    const d = direction.trim();
    setDirecting(false);
    setDirection("");
    void regenerate(chatId, message.id, d || undefined);
  };

  // Game log line (dice rolls, spells cast from the party panel, rests…)
  if (message.role === "system") {
    // The weather (and holiday) an adventure opens in: the cards say it all.
    const skyOnly = events.length > 0 && events.some((e) => e.type === "sky" && e.changed.includes("opening")) && events.every((e) => e.type === "sky" || e.type === "holiday");
    // Nor does a fight's end need words around it.
    const bare = skyOnly || isEndCard(message);
    return (
      <>
      <motion.div
        data-message={message.id}
        variants={LINE}
        initial={still ? false : "from"}
        animate="shown"
        exit="gone"
        className="story-body group relative flex justify-center px-6 py-2"
      >
        <div className="flex max-w-2xl flex-col items-center text-center">
          {!bare && (
            <div className="flex items-center gap-2 text-sm italic text-muted">
              <Dices size={14} className="text-ember" /> {text}
            </div>
          )}
          <EventChips events={events} fresh={fresh} chatId={chatId} messageId={message.id} onRemove={(i) => removeEvent(chatId, message.id, i)} />
        </div>
        {reroll && (
          <button
            className="icon-btn absolute top-2 right-22 opacity-0 group-hover:opacity-100"
            title={reroll === "last" ? "Roll again" : "Roll again (the replies after it are written again)"}
            disabled={busy}
            onClick={() => void rerollAction(chatId, message.id)}
          >
            <RefreshCw size={14} />
          </button>
        )}
        <button className="icon-btn absolute top-2 right-14 opacity-0 group-hover:opacity-100" title={FORK_TITLE} disabled={busy} onClick={() => forkFrom(chatId, message.id)}>
          <GitFork size={14} />
        </button>
        <DeleteIcon
          className="icon-btn absolute top-2 right-6 opacity-0 group-hover:opacity-100"
          armedClassName="opacity-100"
          title="Delete (undoes its effects)"
          disabled={busy}
          onConfirm={() => deleteMessage(chatId, message.id)}
        />
      </motion.div>
      <AutoCard key={`auto-${message.activeSwipe}`} events={events} fresh={fresh} chatId={chatId} messageId={message.id} onRemove={(i) => removeEvent(chatId, message.id, i)} />
      </>
    );
  }

  return (
    <>
    <motion.div
      data-message={message.id}
      variants={isUser ? MINE : THEIRS}
      initial={still ? false : "from"}
      animate="shown"
      exit="gone"
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
      className={`group relative flex gap-3 px-6 py-3 ${isNarrator ? "justify-center" : ""} ${isUser ? "flex-row-reverse" : ""}`}
    >
      {!isNarrator && look.showPortraits &&
        (isCrowd ? (
          <div className={crowdFace ? "opacity-90 saturate-50" : "opacity-70 grayscale"}>
            <Avatar name="?" color={color} src={crowdFace} />
          </div>
        ) : (
          <Avatar name={name} color={color} src={character?.avatar} />
        ))}

      <div
        className={`min-w-0 ${isNarrator ? "max-w-2xl text-center" : `flex flex-1 flex-col ${isUser ? "items-end" : "items-start"}`}`}
      >
        {/* Header */}
        <div className={`mb-1.5 flex max-w-full min-w-0 items-center gap-2 ${isNarrator ? "justify-center" : ""} ${isUser ? "flex-row-reverse" : ""}`}>
          <span className="shrink-0 whitespace-nowrap font-display text-[15px] font-semibold" style={{ color }}>
            {name}
          </span>
          {message.heard && <span className="min-w-0 truncate text-[11px] text-muted">only {heardBy} understands</span>}
          {swipeData?.direction && (
            <span
              className="min-w-0 truncate rounded-full border border-arcane/30 bg-arcane/10 px-2 py-0.5 text-[11px] text-arcane"
              title={swipeData.direction}
            >
              ↳ {swipeData.direction}
            </span>
          )}
          {swipeData?.plan && (
            <span
              className="min-w-0 truncate rounded-full border border-ember/25 bg-ember/10 px-2 py-0.5 text-[11px] text-ember"
              title={swipeData.plan.intent ? `On their mind: ${swipeData.plan.intent}` : "What they chose to do this turn"}
            >
              {veil.hide(swipeData.plan.label)}
            </span>
          )}

          {/* Actions */}
          {!editing && !isStreaming && (
            <div className={`pointer-events-none absolute top-1 ${isUser ? "left-5" : "right-5"} z-10 flex items-center gap-0.5 rounded-lg border border-white/8 bg-ink-850/95 p-0.5 opacity-0 shadow-lg transition group-hover:pointer-events-auto group-hover:opacity-100`}>
              <button className="icon-btn" title="Edit" onClick={startEdit}>
                <Pencil size={14} />
              </button>
              {imagesOn && text && (
                <button
                  className="icon-btn"
                  title={picturing ? "Drawing..." : swipeData?.image ? "Picture this again" : "Picture this moment"}
                  disabled={picturing}
                  onClick={() => pictureMessage(chatId, message.id)}
                >
                  {picturing ? <Loader2 size={14} className="animate-spin" /> : <ImageIcon size={14} />}
                </button>
              )}
              {swipeData?.image && (
                <button className="icon-btn" title="Remove the picture" onClick={() => removeMessagePicture(chatId, message.id)}>
                  <ImageOff size={14} />
                </button>
              )}
              {canRegen && (
                <>
                  {rerollable && (
                    <button className="icon-btn" title="Roll again: the same action with new dice, as another version" disabled={busy} onClick={() => void rerollTurn(chatId, message.id)}>
                      <Dices size={14} />
                    </button>
                  )}
                  <button className="icon-btn" title={swipeData?.plan ? "Regenerate (the same turn and dice, in other words)" : "Regenerate"} disabled={busy} onClick={() => regenerate(chatId, message.id)}>
                    <RefreshCw size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Regenerate with direction"
                    disabled={busy}
                    onClick={() => setDirecting((d) => !d)}
                  >
                    <Compass size={14} />
                  </button>
                </>
              )}
              <button className="icon-btn" title={FORK_TITLE} disabled={busy} onClick={() => forkFrom(chatId, message.id)}>
                <GitFork size={14} />
              </button>
              <DeleteIcon
                title="Delete from here down"
                confirmTitle="Click again: delete this and everything after"
                icon={<Scissors size={14} />}
                disabled={busy}
                onConfirm={() => deleteFrom(chatId, message.id)}
              />
              <DeleteIcon title="Delete message" disabled={busy} onConfirm={() => deleteMessage(chatId, message.id)} />
            </div>
          )}
        </div>

        {/* Body: characters and the player get a card tinted with their accent color */}
        <div
          className={
            isNarrator
              ? look.narrationBackground
                ? "story-body rounded-2xl border px-5 py-3"
                : "story-body"
              : `story-body relative rounded-2xl border px-4 py-3 ${editing ? "w-full" : "max-w-[88%]"} ${isUser ? "rounded-tr-md" : "rounded-tl-md"}`
          }
          style={isNarrator && !look.narrationBackground ? undefined : bubbleStyle(color, look, isUser)}
        >
        {editing ? (
          <EditBox value={draft} onChange={setDraft} onSave={saveEdit} onCancel={() => setEditing(false)} />
        ) : (
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={message.activeSwipe}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.18 }}
              className={`whitespace-pre-wrap story-text leading-relaxed ${
                isNarrator ? "italic text-muted" : "text-parchment/85"
              }`}
            >
              {text ? <RichText text={isUser ? text : veil.faces.seen(stripOOC(text))} /> : isStreaming ? <TypingDots color={color} /> : null}
              {isStreaming && text && (
                <motion.span
                  className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[3px] rounded"
                  style={{ background: color }}
                  animate={{ opacity: [1, 0.2, 1] }}
                  transition={{ duration: 0.9, repeat: Infinity }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}

        {(swipeData?.image || picturing) && !editing && (
          <MomentPicture imageRef={swipeData?.image} drawing={picturing} zoomed={zoomed} onZoom={setZoomed} />
        )}

        {/* Mechanics resolved by the DM / engine */}
        {!editing && (
          <div className={isNarrator ? "flex flex-col items-center" : ""}>
            <EventChips key={message.activeSwipe} events={events} fresh={fresh} chatId={chatId} messageId={message.id} onRemove={(i) => removeEvent(chatId, message.id, i)} />
          </div>
        )}
        <AnimatePresence>
          {dmThinking && (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={`mt-2 flex items-center gap-2 text-xs text-muted ${isNarrator ? "justify-center" : ""}`}
            >
              <motion.span animate={{ rotate: 360 }} transition={{ duration: 1.4, repeat: Infinity, ease: "linear" }} className="inline-flex">
                <Dices size={13} className="text-ember" />
              </motion.span>
              <Doing fallback={text ? "The DM weighs the outcome…" : `${name} decides what to do…`} />
            </motion.div>
          )}
        </AnimatePresence>
        </div>

        {/* Regenerate-with-direction box */}
        <AnimatePresence>
          {directing && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="w-full overflow-hidden"
            >
              <div className="mt-2 flex items-center gap-2">
                <input
                  autoFocus
                  className="field"
                  placeholder="e.g. make her suspicious of the stranger, shorter reply…"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submitDirection();
                    if (e.key === "Escape") setDirecting(false);
                  }}
                />
                <button className="btn-primary shrink-0" onClick={submitDirection}>
                  <RefreshCw size={14} /> Regenerate
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Swipes */}
        {canRegen && (message.swipes.length > 1 || isLast) && !editing && (
          <div className={`mt-1.5 flex items-center gap-1 text-xs text-muted ${isNarrator ? "justify-center" : ""}`}>
            <button
              className="icon-btn size-6"
              disabled={busy || message.activeSwipe === 0}
              onClick={() => swipe(chatId, message.id, -1)}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="min-w-8 text-center tabular-nums">
              {message.activeSwipe + 1}/{message.swipes.length}
            </span>
            <button
              className="icon-btn size-6"
              title={message.activeSwipe === message.swipes.length - 1 ? "Generate another" : "Next"}
              disabled={busy || (!isLast && message.activeSwipe === message.swipes.length - 1)}
              onClick={() => swipe(chatId, message.id, 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    </motion.div>
    {!isStreaming && <AutoCard key={`auto-${message.activeSwipe}`} events={events} fresh={fresh} chatId={chatId} messageId={message.id} onRemove={(i) => removeEvent(chatId, message.id, i)} />}
    </>
  );
});

function EditBox({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 2}px`;
    }
  }, [value]);
  return (
    <div>
      <textarea
        ref={ref}
        className="field resize-none story-text leading-relaxed"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) onSave();
          if (e.key === "Escape") onCancel();
        }}
      />
      <div className="mt-1.5 flex items-center gap-2">
        <button className="btn-primary" onClick={onSave}>
          <Check size={14} /> Save
        </button>
        <button className="btn-ghost" onClick={onCancel}>
          <X size={14} /> Cancel
        </button>
        <span className="text-xs text-muted">Ctrl+Enter to save · Esc to cancel</span>
      </div>
    </div>
  );
}

function TypingDots({ color }: { color: string }) {
  return (
    <span className="inline-flex gap-1 py-2">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="size-1.5 rounded-full"
          style={{ background: color }}
          animate={{ opacity: [0.2, 1, 0.2], y: [0, -3, 0] }}
          transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
        />
      ))}
    </span>
  );
}

/** A picture of the moment under the message text; click to see it large. */
function MomentPicture({ imageRef, drawing, zoomed, onZoom }: { imageRef?: string; drawing: boolean; zoomed: boolean; onZoom: (z: boolean) => void }) {
  const url = useImage(imageRef);
  const size = useStore((s) => s.settings.images.sizes.scene);
  return (
    <>
      <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-white/8" style={{ aspectRatio: `${size.width} / ${size.height}`, maxWidth: Math.min(size.width, 640) }}>
        {url && !drawing ? (
          <img src={url} alt="" className="size-full cursor-zoom-in object-cover" onClick={() => onZoom(true)} />
        ) : (
          <div className="flex size-full items-center justify-center gap-2 bg-ink-950/60 text-xs text-muted">
            <Loader2 size={14} className="animate-spin" /> Drawing this moment…
          </div>
        )}
      </div>
      <AnimatePresence>
        {zoomed && url && (
          <motion.div
            className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/85 p-8"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onZoom(false)}
          >
            <img src={url} alt="" className="max-h-full max-w-full rounded-xl shadow-2xl" />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

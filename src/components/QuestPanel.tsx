import { callName } from "../lib/callname";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BookmarkPlus, Check, ChevronDown, ChevronRight, Circle, Coins, Flag, HandHelping, MapPin, ScrollText, Star, X } from "lucide-react";
import type { Character, ID, Quest, QuestEvent } from "../types";
import { useChatCharacters } from "./useChatCharacters";
import { useStore } from "../store";
import { activeQuests, currentStep, deriveQuestLog, offerableQuests, type ChatQuest } from "../lib/questlog";
import { tierInfo } from "../lib/quests";
import { placeOf } from "../lib/scene";
import { abandonQuest, acceptQuest, declineQuest, keepQuest, takeQuest, tickStep } from "../lib/engine";
import { noticeFor } from "../lib/errands";
import { Avatar } from "./Avatar";
import { PanelSection } from "./PanelSection";

/** Reward line: XP is per level of whoever gets it. */
function Reward({ quest }: { quest: Quest }) {
  return (
    <span className="flex items-center gap-2 text-[11px]">
      {quest.reward.coins > 0 && (
        <span className="flex items-center gap-0.5 text-yellow-200/80">
          <Coins size={10} /> {quest.reward.coins}
        </span>
      )}
      {quest.reward.xp > 0 && (
        <span className="flex items-center gap-0.5 text-amber-200/80" title="Per level of each group member: the same share of a level at any level">
          <Star size={10} /> {quest.reward.xp} XP/level
        </span>
      )}
    </span>
  );
}

/** Quests: what's under way, what's on offer here, what's finished. */
export function QuestPanel({ chatId }: { chatId: ID }) {
  const chat = useStore((s) => s.chats[chatId]);
  const templates = useStore((s) => s.quests);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const busy = useStore((s) => s.generating !== null);
  const log = useMemo(() => (chat ? deriveQuestLog(chat) : {}), [chat]);
  const book = useMemo(() => Object.values(templates).filter((q) => q.worldId === chat?.worldId), [templates, chat?.worldId]);
  const here = useMemo(() => (chat ? offerableQuests(chat, book, log, world) : []), [chat, book, log, world]);
  // Quests come from a world.
  if (!chat?.worldId) return null;
  const active = activeQuests(log);
  const offered = Object.values(log).filter((q) => q.status === "offered");
  const finished = Object.values(log).filter((q) => q.status === "completed" || q.status === "failed" || q.status === "abandoned");
  const waiting = here.filter((q) => !log[q.id]);

  const any = offered.length + active.length + waiting.length + finished.length > 0;
  return (
    <PanelSection id="quests" title="Quests" icon={<ScrollText size={12} />} count={active.length} empty={!any} hint={offered.length ? "One on offer" : undefined}>
      <div className="space-y-2">
      {offered.length > 0 && (
        <PanelSection id="quests-offered" title="Offered" icon={<HandHelping size={12} />} count={offered.length}>
          <div className="space-y-2">
            {offered.map((q) => (
              <div key={q.quest.id} className={`rounded-xl border border-dashed p-2 ${tierInfo(q.quest.tier).border}`}>
                <div className="truncate text-[11px] font-semibold text-parchment">{q.quest.title}</div>
                <div className="mt-1.5 flex gap-1.5">
                  <button className="btn-primary flex-1 justify-center py-1 text-xs" disabled={busy} onClick={() => acceptQuest(chatId, q.quest.id)}>
                    Accept
                  </button>
                  <button className="btn-ghost py-1 text-xs" disabled={busy} onClick={() => declineQuest(chatId, q.quest.id)}>
                    Not now
                  </button>
                </div>
              </div>
            ))}
          </div>
        </PanelSection>
      )}

      {active.length > 0 && (
          <div className="space-y-2">
            {active.map((q) => (
              <ActiveQuest key={q.quest.id} chatId={chatId} q={q} busy={busy} kept={!!templates[q.quest.id]} />
            ))}
          </div>
      )}

      {waiting.length > 0 && (
        <PanelSection id="quests-here" title="To be had here" icon={<MapPin size={12} />} count={waiting.length}>
          <div className="space-y-1">
            {waiting.map((t) => (
              <Waiting key={t.id} chatId={chatId} quest={t} busy={busy} onTake={() => takeQuest(chatId, t.id)} />
            ))}
          </div>
        </PanelSection>
      )}

      {finished.length > 0 && (
        <PanelSection id="quests-finished" title="Finished" icon={<Check size={12} />} count={finished.length} startFolded>
          <div className="space-y-1">
            {finished.map((q) => (
              <div key={q.quest.id} className="flex items-center gap-1.5 text-[11px] text-muted" title={q.reason}>
                {q.status === "completed" ? <Check size={11} className="text-emerald-300" /> : <X size={11} className="text-rose-300" />}
                <span className="truncate">{q.quest.title}</span>
                <span className="ml-auto shrink-0">{q.status === "completed" ? "done" : q.status}</span>
                {q.status === "completed" && !templates[q.quest.id] && (
                  <button className="shrink-0 text-ember hover:text-amber-300" title="Add this errand to the world's Quests tab" onClick={() => keepQuest(chatId, q.quest.id)}>
                    <BookmarkPlus size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </PanelSection>
      )}
      </div>
    </PanelSection>
  );
}

function Waiting({ chatId, quest, busy, onTake }: { chatId: ID; quest: Quest; busy: boolean; onTake: () => void }) {
  const giver = useChatCharacters(chatId)[quest.giverId ?? ""] as Character | undefined;
  const t = tierInfo(quest.tier);
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-white/5 px-2 py-1 text-[11px]" title={quest.hook}>
      <span className={`size-1.5 shrink-0 rounded-full ${t.bg} border ${t.border}`} />
      <span className="min-w-0 flex-1 truncate text-parchment/85">
        {quest.title}
        {giver && <span className="text-muted"> · {callName(giver.name)}</span>}
      </span>
      <button className="shrink-0 text-ember hover:text-amber-300 disabled:opacity-40" disabled={busy} title="Take it on without waiting to be asked" onClick={onTake}>
        Take
      </button>
    </div>
  );
}

function ActiveQuest({ chatId, q, busy, kept }: { chatId: ID; q: ChatQuest; busy: boolean; kept: boolean }) {
  const [open, setOpen] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const t = tierInfo(q.quest.tier);
  const now = currentStep(q);
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const where = (id?: ID) => (chat && id ? placeOf(chat, world, id)?.name : undefined);
  // A bonus step counts once it's done; one missed isn't brought up again.
  const steps = q.quest.steps.filter((s) => !s.hidden && (!s.bonus || q.steps[s.id] || q.status === "active"));
  const done = steps.filter((s) => !s.bonus && q.steps[s.id]?.state === "done").length;
  return (
    <div className={`rounded-xl border bg-ink-950/40 p-2 ${t.border}`}>
      <button className="flex w-full items-start gap-1.5 text-left" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={12} className="mt-0.5 shrink-0 text-muted" /> : <ChevronRight size={12} className="mt-0.5 shrink-0 text-muted" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-parchment">{q.quest.title}</div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className={t.text}>{q.invented ? "Errand (found in play)" : t.label}</span>
            <span className="text-muted">
              {done}/{steps.filter((s) => !s.bonus).length}
            </span>
          </div>
        </div>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <ol className="mt-1.5 space-y-1">
              {steps.map((s) => {
                const st = q.steps[s.id]?.state;
                const isNow = s === now;
                return (
                  <li key={s.id} className={`flex gap-1.5 text-[12px] leading-snug ${isNow ? "text-parchment" : st ? "text-muted line-through decoration-white/20" : "text-muted/70"}`} title={q.steps[s.id]?.note}>
                    {st === "done" ? (
                      <Check size={12} className="mt-0.5 shrink-0 text-emerald-300" />
                    ) : st === "failed" ? (
                      <X size={12} className="mt-0.5 shrink-0 text-rose-300" />
                    ) : isNow ? (
                      <Flag size={11} className="mt-0.5 shrink-0 text-ember" />
                    ) : (
                      <Circle size={9} className="mt-1 shrink-0" />
                    )}
                    <div className="min-w-0">
                      {s.bonus && <span className="mr-1 inline-block rounded-full bg-amber-300/15 px-1.5 text-[10px] text-amber-200 no-underline">Bonus</span>}
                      {s.goal}
                      {isNow && where(s.locationId) && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-muted no-underline">
                          <MapPin size={9} /> {where(s.locationId)}
                        </span>
                      )}
                      {isNow && s.approaches.length > 0 && <div className="text-[11px] text-muted">Ways: {s.approaches.join(" · ")}</div>}
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="mt-2 flex items-center gap-2">
              <Reward quest={q.quest} />
              <div className="ml-auto flex items-center gap-1">
                {q.invented && !kept && (
                  <button className="icon-btn p-1 text-ember" title="Add this errand to the world's Quests tab" onClick={() => keepQuest(chatId, q.quest.id)}>
                    <BookmarkPlus size={12} />
                  </button>
                )}
                {now && (
                  <button className="icon-btn p-1" disabled={busy} title={`Mark "${now.goal}" done (if the DM missed it)`} onClick={() => tickStep(chatId, q.quest.id)}>
                    <Check size={12} />
                  </button>
                )}
                <button
                  className={`icon-btn p-1 ${confirm ? "text-rose-300" : ""}`}
                  disabled={busy}
                  title={confirm ? "Click again to give up on this quest" : "Give up on this quest"}
                  onBlur={() => setConfirm(false)}
                  onClick={() => (confirm ? abandonQuest(chatId, q.quest.id) : setConfirm(true))}
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** An offer in the story: the quest, who asks, the reward, and Accept / Not now while it's open. */
export function QuestOfferCard({ chatId, messageId, event, fresh }: { chatId: ID; messageId: ID; event: Extract<QuestEvent, { change: "offer" }>; fresh: boolean }) {
  const chat = useStore((s) => s.chats[chatId]);
  const giver = useChatCharacters(chatId)[event.quest.giverId ?? ""] as Character | undefined;
  const busy = useStore((s) => s.generating !== null);
  const kept = useStore((s) => !!s.quests[event.questId]);
  const log = useMemo(() => (chat ? deriveQuestLog(chat) : {}), [chat]);
  const at = chat?.messages.findIndex((m) => m.id === messageId) ?? -1;
  const q = log[event.questId];
  const open = q?.status === "offered" && q.at === at;
  // A notice can be read again, so there is only ever its latest card, and none once it's put aside.
  const notice = useMemo(() => !!chat && !!noticeFor(chat, event.questId), [chat, event.questId]);
  const later = notice && !!chat?.messages.slice(at + 1).some((m) => m.swipes[m.activeSwipe]?.events?.some((e) => e.type === "quest" && e.change === "offer" && e.questId === event.questId));
  const t = tierInfo(event.quest.tier);
  const status = !q || (q.at !== at && q.status === "offered") ? null : q.status === "declined" ? "Turned down for now" : q.status === "offered" ? null : q.status === "active" ? "Accepted" : q.status === "completed" ? "Completed" : q.status === "failed" ? "Failed" : "Given up";
  if (later || (notice && q?.status === "declined")) return null;
  return (
    <motion.div
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className={`mt-2 max-w-md rounded-xl border bg-ink-950/60 p-3 font-sans ${t.border}`}
    >
      <div className="flex items-start gap-2.5">
        {giver ? <Avatar name={giver.name} color={giver.color} src={giver.avatar} size={34} /> : <ScrollText size={20} className={`mt-1 ${t.text}`} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 text-[11px]">
            <span className={t.text}>{event.invented ? "Errand" : t.label}</span>
            {giver && <span className="text-muted">from {giver.name}</span>}
          </div>
          <div className="font-display text-lg leading-tight text-parchment">{event.title}</div>
          {event.quest.hook && <p className="mt-1 font-serif text-[13px] leading-snug text-parchment/80">{event.quest.hook}</p>}
          <div className="mt-2 flex items-center gap-3">
            <Reward quest={event.quest} />
            <span className="text-[11px] text-muted">
              {event.quest.steps.filter((s) => !s.bonus).length} step{event.quest.steps.filter((s) => !s.bonus).length === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </div>
      {open ? (
        <div className="mt-2.5 flex gap-2">
          <button className="btn-primary flex-1 justify-center py-1.5 text-sm" disabled={busy} onClick={() => acceptQuest(chatId, event.questId)}>
            <Check size={14} /> Accept quest
          </button>
          <button className="btn-ghost py-1.5 text-sm" disabled={busy} onClick={() => declineQuest(chatId, event.questId)}>
            Not now
          </button>
        </div>
      ) : (
        status && (
          <div className="mt-2 flex items-center gap-2 text-xs text-muted">
            {status}
            {event.invented && !kept && (status === "Accepted" || status === "Completed") && (
              <button className="ml-auto flex items-center gap-1 text-ember hover:text-amber-300" onClick={() => keepQuest(chatId, event.questId)}>
                <BookmarkPlus size={12} /> Add to world
              </button>
            )}
          </div>
        )
      )}
    </motion.div>
  );
}

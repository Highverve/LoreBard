import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { MessageCircle, Minus, Plus, Shield, Shirt, Skull, Swords, X } from "lucide-react";
import type { Character, MonsterInstance, ParticipantState, Rules } from "../types";
import { useStore } from "../store";
import { addMonsters, dismissMonster, promptCharacter } from "../lib/engine";
import { HP, barStart, isDown, resourceDef } from "../lib/mechanics";
import { monstersForWorld, threatOf } from "../lib/monsters";
import { enhancementDoes } from "../lib/enhance";
import { asTheyAre, rulesOf } from "../lib/rules";
import { rarityOf } from "../lib/items";
import { workText } from "../lib/enchant";
import { barText } from "./ItemBars";
import { MonsterPortrait } from "./MonsterDialog";
import { StealButton } from "./PocketCard";
import { Bar, LookButton, useKnown } from "./MemberCard";
import { NoticeEye } from "./NoticeEye";
import type { Awareness } from "../lib/awareness";
import type { Notice } from "../types";
import { PanelSection } from "./PanelSection";

/** The Creatures section: what's fighting here. */
export function MonstersSection({
  chatId,
  monsters,
  states,
  eyes,
  busy,
}: {
  chatId: string;
  monsters: Character[];
  states: Record<string, ParticipantState>;
  eyes?: Awareness;
  busy: boolean;
}) {
  const worldId = useStore((s) => s.chats[chatId]?.worldId);
  const instances = useStore((s) => s.chats[chatId]?.monsters);
  const bestiary = useStore((s) => s.monsters);
  const [adding, setAdding] = useState(false);
  const [count, setCount] = useState(1);
  const choices = useMemo(() => monstersForWorld(Object.values(bestiary), worldId).sort((a, b) => a.name.localeCompare(b.name)), [bestiary, worldId]);
  const instanceOf = (id: string) => instances?.find((i) => i.id === id);
  const world = useStore((s) => (worldId ? s.worlds[worldId] : undefined));

  return (
    <PanelSection
      id="creatures"
      title="Creatures"
      icon={<Skull size={12} />}
      count={monsters.length}
      empty={monsters.length === 0}
      adding={adding}
      onStopAdding={() => setAdding(false)}
      action={
        <button className="icon-btn" title="Bring creatures from the bestiary into the scene" disabled={busy || choices.length === 0} onClick={() => setAdding((a) => !a)}>
          <Plus size={15} />
        </button>
      }
    >
      <AnimatePresence>
        {adding && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mb-3 overflow-hidden">
            <div className="rounded-xl border border-white/5 bg-ink-950/50 p-1.5">
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-muted">
                How many
                <button className="icon-btn p-0.5" onClick={() => setCount((c) => Math.max(1, c - 1))}>
                  <Minus size={11} />
                </button>
                <span className="w-4 text-center text-parchment tabular-nums">{count}</span>
                <button className="icon-btn p-0.5" onClick={() => setCount((c) => Math.min(8, c + 1))}>
                  <Plus size={11} />
                </button>
              </div>
              <div className="max-h-56 space-y-0.5 overflow-y-auto">
                {choices.map((m) => {
                  const t = threatOf(m.threat);
                  return (
                    <button
                      key={m.id}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white/5"
                      onClick={() => {
                        addMonsters(chatId, m.id, count);
                        setAdding(false);
                        setCount(1);
                      }}
                    >
                      <MonsterPortrait image={m.image} size={24} className="rounded-md" />
                      <span className="min-w-0 flex-1 truncate">{m.name}</span>
                      <span className={`shrink-0 text-[11px] ${t.text}`}>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {monsters.length === 0 ? (
        <p className="text-xs text-muted/70">{choices.length ? "None here. The DM brings them in when the story turns dangerous." : "No creatures in this world's bestiary yet."}</p>
      ) : (
        <div className="space-y-2">
          <AnimatePresence initial={false}>
            {monsters.map((c) => (
              <MonsterCard key={c.id} chatId={chatId} c={c} st={states[c.id]} of={instanceOf(c.id)} rules={rulesOf(world)} notice={eyes?.of(c.id)} busy={busy} />
            ))}
          </AnimatePresence>
        </div>
      )}
    </PanelSection>
  );
}

function MonsterCard({ chatId, c, st, of, rules, notice, busy }: { notice?: Notice; chatId: string; c: Character; st?: ParticipantState; of?: MonsterInstance; rules: Rules; busy: boolean }) {
  const known = useKnown(chatId, c.id);
  if (!st) return null;
  const t = threatOf(of?.sheet.threat);
  const down = isDown(c, st);
  const hp = resourceDef(c, HP);
  const gear = known.depth ? st.inventory.filter((i) => i.equipped && i.quantity > 0) : [];
  const conditions = st.conditions.filter((x) => x.toLowerCase() !== "dead");
  return (
    <motion.div
      initial={{ opacity: 0, x: 8 }}
      animate={{ opacity: down ? 0.55 : 1, x: 0 }}
      exit={{ opacity: 0, height: 0 }}
      className={`group rounded-xl border bg-ink-950/40 p-2.5 ${down || !known.depth ? "border-white/5" : t.border}`}
    >
      <div className="flex items-center gap-2.5">
        <div className={down ? "grayscale" : ""}>
          <MonsterPortrait image={c.avatar} size={34} className="rounded-lg" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`truncate text-sm font-semibold ${down ? "text-muted line-through" : "text-parchment"}`}>{c.name}</span>
            {notice && !down && <NoticeEye now={notice} />}
            {down && (
              <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-rose-300/80">
                <Skull size={10} /> Slain
              </span>
            )}
          </div>
          {of?.title && known.depth >= 2 && <div className={`truncate font-display text-xs italic ${down ? "text-muted" : "text-amber-200/90"}`}>{of.title[0].toUpperCase() + of.title.slice(1)}</div>}
          <div className="flex items-center gap-2 text-[11px] text-muted">
            {known.depth >= 1 && <span className={t.text}>{t.label}</span>}
            {known.ac && (
              <span className="flex items-center gap-0.5" title="Armor class">
                <Shield size={10} /> {asTheyAre(c, st).stats.armorClass}
              </span>
            )}
            {conditions.length > 0 && <span className="truncate text-amber-200/80">{conditions.join(", ")}</span>}
          </div>
        </div>
        <div className="flex opacity-0 transition group-hover:opacity-100">
          {!down && <LookButton chatId={chatId} id={c.id} busy={busy} />}
          {!down && <StealButton chatId={chatId} id={c.id} busy={busy} size={13} />}
          {!down && (
            <button className="icon-btn p-1" title={`${c.name} acts now`} disabled={busy} onClick={() => promptCharacter(chatId, c.id)}>
              <MessageCircle size={13} />
            </button>
          )}
          <button className="icon-btn p-1" title={down ? "Clear away" : "It flees"} disabled={busy} onClick={() => dismissMonster(chatId, c.id)}>
            <X size={13} />
          </button>
        </div>
      </div>
      {!!of?.enhanced?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {of.enhanced.map((e) => (
            <span key={e.id} title={enhancementDoes(e, rules)} className="cursor-help rounded-full border px-2 py-0.5 text-[10px]" style={{ color: e.color, borderColor: `${e.color}55`, backgroundColor: `${e.color}18` }}>
              {e.name}
            </span>
          ))}
        </div>
      )}
      {gear.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
          {gear.map((i) => (
            <span
              key={i.id}
              className={`flex min-w-0 cursor-help items-center gap-1 ${i.out ? "text-muted line-through" : rarityOf(i.rarity).text}`}
              title={[i.name, [rarityOf(i.rarity).label, i.dice].filter(Boolean).join(" · "), i.fitted ? `+${i.fitted} armor` : "", workText(i, rules), i.effect, barText(i, rules)].filter(Boolean).join("\n")}
            >
              {i.kind === "weapon" ? <Swords size={11} className="shrink-0" /> : <Shirt size={11} className="shrink-0" />}
              <span className="truncate">{i.name}</span>
            </span>
          ))}
        </div>
      )}
      {hp && (
        <div className="mt-2">
          <Bar resource={hp} value={st.resources[HP] ?? barStart(hp)} vague={known.depth < 1} />
        </div>
      )}
    </motion.div>
  );
}

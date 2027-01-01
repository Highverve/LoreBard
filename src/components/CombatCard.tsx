import { useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { TriangleAlert, RefreshCw, BicepsFlexed, HandCoins, Medal, Link, Check, ChevronDown, Crosshair, DoorOpen, EyeOff, Handshake, Footprints, Heart, Hourglass, Play, Skull, Sparkles, Swords, Trophy, Undo2, X } from "lucide-react";
import type { Aim, Character, FightIntent, GameEvent, ID, ParticipantState } from "../types";
import { useStore } from "../store";
import { fightOf, fightsHere, kinOf, movesOf, scoreIn, roundOf, roundsOf, sidesOf, stillToAct, type Move } from "../lib/combat";
import { AIMS, AIM_KEYS, freeMoves, isOut } from "../lib/intent";
import { setIntent, otherMoves, castOnSomeone, castText, answerOffer, offerTruce, endTurn, escapeFight, leaveOut, slipPast, startFight } from "../lib/engine";
import { unawares } from "../lib/ambush";
import { HP, barMax, deriveStates, isDown, resourceDef } from "../lib/mechanics";
import { isMonsterCharacter } from "../lib/monsters";
import { Avatar } from "./Avatar";
import { MonsterPortrait } from "./MonsterDialog";
import { useVeil } from "./useVeil";
import { useChatCharacters, useRealCharacters } from "./useChatCharacters";
import { holdsUp, strangersIn } from "../lib/strangers";

const ICON = { free: Medal, attack: Swords, hinder: Sparkles, heal: Heart, other: Hourglass };
const TINT: Record<Move["kind"], string> = {
  free: "border-ember/30 bg-ember/10 text-amber-100 hover:bg-ember/20",
  attack: "border-rose-400/25 bg-rose-500/10 text-rose-100 hover:bg-rose-500/20",
  hinder: "border-violet-400/25 bg-violet-500/10 text-violet-100 hover:bg-violet-500/20",
  heal: "border-emerald-400/25 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20",
  other: "border-white/10 bg-white/5 text-parchment/80 hover:bg-white/10",
};

const AIM_ICON = { kill: Skull, seize: Link, steal: HandCoins, brawl: BicepsFlexed, spar: Medal } satisfies Record<Aim, unknown>;
/** What an attack makes of a match or a brawl. */
const RAISED: Partial<Record<Aim, string>> = { brawl: "a real brawl", kill: "a fight to the death" };
const aimName = (i: FightIntent) => AIMS[i.bout ? "spar" : i.aim].name;

/** What the fight is for; click to change it. */
function IntentRow({ intent, onPick }: { intent?: FightIntent; onPick: (aim: Aim, detail: string) => void }) {
  const [detail, setDetail] = useState(intent?.detail ?? "");
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-white/5 px-3 py-2">
      {AIM_KEYS.map((k) => {
        const Icon = AIM_ICON[k];
        const on = intent?.aim === k;
        return (
          <button key={k} aria-pressed={on} title={AIMS[k].about} onClick={() => onPick(k, detail)} className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition ${on ? "border-ember/50 bg-ember/10 text-amber-100" : "border-white/10 bg-white/5 text-parchment/80 hover:bg-white/10"}`}>
            <Icon size={12} /> {AIMS[k].name}
          </button>
        );
      })}
      <input className="field min-w-40 flex-1 px-2 py-1 text-xs" aria-label="What it's about" placeholder="What it's about: jail, the amulet, a spilled drink…" value={detail} onChange={(e) => setDetail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onPick(intent?.aim ?? "kill", detail)} />
    </div>
  );
}

/** The fight, pinned above the message box: the round, who has acted, everyone's health, and what you can do. */
export function CombatCard({ chatId, onAct }: { chatId: ID; onAct: () => void }) {
  const chat = useStore((s) => s.chats[chatId]);
  const characters = useChatCharacters(chatId);
  const generating = useStore((s) => s.generating);
  const veil = useVeil(chatId);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const strangers = strangersIn(chat, useRealCharacters(chatId), world);
  const [folded, setFolded] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // An attack that would make more of a match or a brawl: the first click only warns.
  const [armed, setArmed] = useState<string>();
  /** What exactly they do, in your words: goes with the next move you pick. */
  const [detail, setDetail] = useState("");
  const [foeId, setFoe] = useState<ID>();
  const [friendId, setFriend] = useState<ID>();
  /** You or an ally was the last one clicked: what could go to either side goes to them, for one move. */
  const [inward, setInward] = useState(false);
  // Before a fight: the creatures you ticked or unticked, against what they'd do by themselves.
  const [flipped, setFlipped] = useState<ID[]>([]);

  const view = useMemo(() => {
    if (!chat) return null;
    const fight = fightOf(chat);
    const states = deriveStates(chat, characters);
    const { party, foes, bystanders } = sidesOf(chat, characters, fight);
    return { fight, states, party, foes, unready: unawares(chat, characters, states), near: bystanders.filter((c) => states[c.id] && !isDown(c, states[c.id])), left: fight ? stillToAct(chat, characters, states, fight) : [] };
  }, [chat, characters]);

  if (!chat || !view) return null;
  const { fight, states, party, foes, near, left, unready } = view;
  const up = foes.filter((f) => states[f.id] && !isOut(f, states[f.id], fight?.intent));

  // A foe is here, but nobody has struck yet.
  if (!fight) {
    if (!fightsHere(chat, characters)) return null;
    if (unready)
      return (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-ember/25 bg-ink-950/80 px-3 py-1.5 text-xs text-muted">
          <EyeOff size={13} className="text-ember" />
          <span className="min-w-0 flex-1 text-parchment" title={unready.ids.map((id) => characters[id].name).join(", ")}>
            {unready.ids.length > 1 ? "They haven't" : `${characters[unready.ids[0]].name} hasn't`} noticed you
          </span>
          <button className="btn-ghost shrink-0 px-2 py-1 text-xs" title={unready.passing || unready.hidden ? "They lose their first turn" : "Your Dexterity against the most watchful one's Wisdom. Unseen, they lose their first turn"} disabled={!!generating} onClick={() => (onAct(), startFight(chatId, unready.ids))}>
            <Swords size={12} /> Strike first
          </button>
          {unready.passing && (
            <button className="btn-ghost shrink-0 px-2 py-1 text-xs" disabled={!!generating} onClick={() => (onAct(), void slipPast(chatId))}>
              <Footprints size={12} /> {unready.goal ? "Slip past" : "Stay hidden"}
            </button>
          )}
          {unready.back && (
            <button className="btn-ghost shrink-0 px-2 py-1 text-xs" disabled={!!generating} onClick={() => (onAct(), void slipPast(chatId, true))}>
              <Undo2 size={12} /> Turn back
            </button>
          )}
        </div>
      );
    const here = [...up, ...near];
    const against = here.filter((c) => up.includes(c) !== flipped.includes(c.id));
    // Leaving out others of the same kind: it has to go unseen.
    const sneaking = !!characters[chat.playerCharacterId ?? ""] && kinOf(chat, characters, states, against.map((c) => c.id)).length > 0;
    return here.length && (up.length || flipped.length) ? (
      <div className="mb-2 flex items-center gap-2 rounded-xl border border-rose-400/20 bg-ink-950/80 px-3 py-1.5 text-xs text-muted">
        <Swords size={13} className="text-rose-300" />
        <span className="shrink-0" title="A fight also starts by itself, with the first blow">
          Fight
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {here.map((c) => {
            const on = against.includes(c);
            return (
              <button
                key={c.id}
                aria-pressed={on}
                title={on ? "Click to leave it out" : "Click to fight it too"}
                onClick={() => setFlipped((f) => (f.includes(c.id) ? f.filter((x) => x !== c.id) : [...f, c.id]))}
                className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition ${on ? "border-rose-400/40 bg-rose-500/10 text-rose-100" : "border-white/8 text-muted line-through hover:text-parchment"}`}
              >
                {c.name}
              </button>
            );
          })}
        </span>
        <button
          className="btn-ghost shrink-0 px-2 py-1 text-xs"
          title={sneaking ? "Your Dexterity against the most watchful one's Wisdom. Unseen: it loses its first turn, and the others only notice if it lives past the first round. Seen: they all join in." : undefined}
          disabled={!!generating || !against.length} onClick={() => (onAct(), startFight(chatId, against.map((c) => c.id)), setFlipped([]))}>
          {sneaking ? "Sneak attack" : "Start combat"}
        </button>
      </div>
    ) : null;
  }

  const me = characters[chat.playerCharacterId ?? ""];
  const st = me && states[me.id];
  const down = !me || !st || isDown(me, st);
  const aim = fight.intent;
  const offering = fight.offer ? characters[fight.offer] : undefined;
  const AimIcon = aim ? AIM_ICON[aim.aim] : undefined;
  const busy = !!generating;
  const now = generating?.messageId ? chat.messages.find((m) => m.id === generating.messageId)?.characterId : undefined;
  // Whoever is still being written hasn't finished their turn.
  const waiting = left.length + (now && now !== me?.id ? 1 : 0);
  const mine = !busy && !waiting;
  const foe = [...up, ...near].find((f) => f.id === foeId) ?? up[0];
  const friend = party.find((p) => p.id === friendId) ?? me;
  const moves = me && st ? movesOf(me, st, aim, freeMoves(aim, fight.moves)) : [];
  const score = scoreIn(fight, { party, foes });
  const warned = moves.find((m) => m.key === armed && m.raises);

  const targetOf = (m: Move) => (m.at === "foe" && !(m.open && inward) ? foe : m.at === "self" ? me : friend);

  const act = (m: Move) => {
    if (!me || !st) return;
    if (m.raises && armed !== m.key) return setArmed(m.key);
    setArmed(undefined);
    const target = targetOf(m);
    if (!target) return;
    setInward(false);
    const how = detail.trim();
    const plain = m.action(target.id);
    const action = how && plain.kind === "cast" ? { ...plain, detail: how } : plain;
    const on = target.id === me.id ? "" : ` on ${target.name}`;
    const spell = action.kind === "cast" ? me.spells.find((s) => s.name === action.spell) : undefined;
    const text = m.kind === "free" ? `${me.name} tries this on ${target.name}: ${m.name}${how ? "" : m.about ? ` (${m.about.charAt(0).toLowerCase()}${m.about.slice(1)})` : ""}.` : spell ? castText(me, spell, target, how) : m.kind === "attack" ? `${me.name} attacks ${target.name} with ${m.key === "w:bare hands" ? "bare hands" : `the ${m.name}`}.` : `${me.name} uses ${action.kind === "use_item" ? action.item : m.name}${on}.`;
    onAct();
    setDetail("");
    // An action's line already holds your words.
    void castOnSomeone(chatId, action, how && !spell ? `${text.replace(/\.$/, "")}: ${how.replace(/[.\s]+$/, "")}.` : text);
  };

  return (
    <motion.section
      aria-label="Combat"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      className="mb-2 overflow-hidden rounded-2xl border border-rose-400/25 bg-ink-950/90 shadow-[0_8px_40px_-12px_rgba(0,0,0,0.9)]"
    >
      <header className="flex items-center gap-2 border-b border-white/5 px-3 py-1.5">
        <Swords size={14} className="text-rose-300" />
        <span className="font-display text-sm text-parchment">Round {roundOf(fight, waiting) - fight.before}{score && (roundOf(fight, waiting) - fight.before > roundsOf(fight) ? ", the tie-break" : ` of ${roundsOf(fight)}`)}</span>
        {aim && AimIcon && (
          <button
            className="inline-flex max-w-72 min-w-0 items-center gap-1.5 rounded-md border border-ember/30 bg-ember/10 px-1.5 py-0.5 text-xs text-amber-100 transition hover:bg-ember/20 disabled:opacity-60"
            title={`${AIMS[aim.aim].about}${aim.detail ? ` (${aim.detail})` : ""}. Click to change it.`}
            aria-expanded={choosing}
            disabled={busy}
            onClick={() => setChoosing((v) => !v)}
          >
            <AimIcon size={11} className="shrink-0" />
            <span className="shrink-0">{fight.called && aim.aim === "spar" ? fight.called : aimName(aim)}</span>
            {aim.detail && <span className="truncate text-amber-100/60">{aim.detail}</span>}
          </button>
        )}
        {score && (
          <span className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 text-xs text-parchment tabular-nums" title={`Moves won, yours first.${fight.ends ? ` It ends with this: ${fight.ends}. Failing that, whoever` : " Whoever"} has won more after ${roundsOf(fight)} rounds wins, sooner if the lead can't be caught. Level, one more round decides.`}>
            {score[0]} : {score[1]}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-muted">
          {now && now !== me?.id ? `${characters[now]?.name ?? "Someone"} acts…` : busy ? "The dice are falling…" : offering ? "Waiting for your answer" : left.length ? "The round was stopped partway" : down ? `${me?.name ?? "You"} can't act` : "Your turn"}
        </span>
        <button
          className="btn-ghost shrink-0 px-2 py-0.5 text-xs"
          title={aim?.aim === "spar" ? "Leave it at that. In a contest they always agree." : fight.asked === fight.turns ? "You asked this round already" : "The fight ends only if they agree: likelier the worse they fare, and harder with dangerous creatures. It takes no turn, and you can ask once a round. If this isn't a fight, leave them out with the × on their card."}
          disabled={busy || down || !!offering || fight.asked === fight.turns}
          onClick={() => (onAct(), void offerTruce(chatId))}
        >
          <Handshake size={12} /> {aim?.aim === "spar" ? "Stop here" : "Offer truce"}
        </button>
        <button className="icon-btn" title={folded ? "Unfold" : "Fold"} aria-expanded={!folded} onClick={() => setFolded((f) => !f)}>
          <ChevronDown size={14} className={`transition ${folded ? "rotate-180" : ""}`} />
        </button>
      </header>

      {offering && !busy && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ember/20 bg-ember/10 px-3 py-2 text-xs text-amber-100">
          <Handshake size={14} className="shrink-0" />
          <span className="min-w-0 flex-1">{offering.name} offers a truce.</span>
          <button className="btn-primary px-2.5 py-1 text-xs" onClick={() => (onAct(), void answerOffer(chatId, true))}>
            Accept
          </button>
          <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => (onAct(), void answerOffer(chatId, false))}>
            Refuse
          </button>
        </div>
      )}
      {choosing && !busy && <IntentRow intent={aim} onPick={(k, detail) => (setIntent(chatId, k, detail), setChoosing(false))} />}
      <div className="flex flex-wrap items-stretch gap-1.5 px-3 py-2">
        {party.map((c) => (
          <Fighter key={c.id} vague={strangers.get(c.id)?.depth === 0} c={c} st={states[c.id]} acted={fight.acted.has(c.id) && !mine} now={now === c.id} picked={!folded && !down && friend?.id === c.id} hint={`Aim actions and items at ${c.id === me?.id ? "yourself" : c.name}. Attacks still go to a foe.`} onPick={() => (setFriend(c.id), setInward(!(inward && friend?.id === c.id)))} />
        ))}
        <span className="mx-0.5 self-center font-display text-xs text-muted">vs</span>
        {foes.map((c) => (
          <Fighter key={c.id} vague={strangers.get(c.id)?.depth === 0} c={c} st={states[c.id]} acted={fight.acted.has(c.id) && !mine} now={now === c.id} picked={!folded && !down && foe?.id === c.id} hint={`Aim attacks at ${c.name}`} foe onPick={() => (setFoe(c.id), setInward(false))} onLeave={busy || !fight.foes ? undefined : () => (onAct(), leaveOut(chatId, c.id))} />
        ))}
        {near.length > 0 && (
          <span className="flex basis-full flex-wrap items-center gap-1 text-[11px] text-muted">
            Not in the fight:
            {near.map((c) => (
              <button
                key={c.id}
                aria-pressed={foe?.id === c.id}
                title={`Aim attacks at ${c.name}. A blow brings them into the fight.`}
                onClick={() => (setFoe(foe?.id === c.id ? undefined : c.id), setInward(false))}
                className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 transition ${foe?.id === c.id ? "border-rose-400/50 bg-rose-500/10 text-rose-100" : "border-white/8 hover:text-parchment"}`}
              >
                {foe?.id === c.id && <Crosshair size={9} />} {c.name}
              </button>
            ))}
          </span>
        )}
      </div>

      {!folded && (
        <div className="flex max-h-40 flex-wrap items-center gap-1.5 overflow-y-auto border-t border-white/5 px-3 py-2">
          {!down &&
            !waiting &&
            moves.map((m) => {
              const Icon = ICON[m.kind];
              const target = targetOf(m);
              return (
                <button
                  key={m.key}
                  disabled={busy || !!m.blocked}
                  title={veil.hide([m.blocked, m.raises && `Real harm: it makes this ${RAISED[m.raises]}`, `On ${target?.id === me?.id ? "yourself" : target?.name}`, m.about].filter(Boolean).join(" · "))}
                  onClick={() => act(m)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition disabled:pointer-events-none disabled:opacity-40 ${TINT[m.kind]} ${m.raises ? "border-dashed" : ""} ${warned?.key === m.key ? "ring-1 ring-rose-300/70" : ""}`}
                >
                  {m.raises ? <TriangleAlert size={12} /> : <Icon size={12} />} {veil.hide(m.name)}
                  {(m.dice || m.cost) && <span className="font-mono text-[10px] opacity-60">{[m.dice, m.cost].filter(Boolean).join(" · ")}</span>}
                  {target && ((m.open && inward) || (m.at === "friend" && target.id !== me?.id)) && <span className="text-[10px] opacity-70">→ {target.id === me?.id ? "you" : target.name}</span>}
                </button>
              );
            })}
          {!down && !waiting && moves.some((m) => m.kind === "free") && (
            <button className="icon-btn" title="Other moves" aria-label="Other moves" disabled={busy} onClick={() => void otherMoves(chatId)}>
              <RefreshCw size={12} />
            </button>
          )}
          {warned && mine && (
            <span role="alert" className="flex basis-full items-center gap-1.5 text-xs text-rose-200">
              <TriangleAlert size={12} className="shrink-0" /> {warned.name} does real harm, and makes this {RAISED[warned.raises!]}. Click it again to go ahead.
            </span>
          )}
          {!down && !waiting && moves.length > 0 && (
            <input
              className="field order-last basis-full px-2 py-1 text-xs"
              aria-label="Details for your next move"
              placeholder="Details (optional): what exactly you do or say, then pick a move"
              title="Goes with the next move you pick, and then clears. For an action that is resisted, it decides what happens when it takes hold."
              value={detail}
              disabled={busy}
              onChange={(e) => setDetail(e.target.value)}
            />
          )}
          <span className="ml-auto flex gap-1">
            {!down && !waiting && (
              <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} title="Dexterity against the quickest foe. If it fails, your turn is spent." onClick={() => (onAct(), void escapeFight(chatId))}>
                <Footprints size={12} /> Escape
              </button>
            )}
            <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} title={left.length ? "The others take their turns" : "Do nothing this turn"} onClick={() => (onAct(), void endTurn(chatId))}>
              <Play size={12} /> {left.length ? "Continue round" : down ? "Let it go on" : "End turn"}
            </button>
          </span>
        </div>
      )}
    </motion.section>
  );
}

function Fighter({ vague, c, st, acted, now, picked, hint, foe, onPick, onLeave }: { /** Nobody has made out how much they have left. */ vague?: boolean; c: Character; st?: ParticipantState; acted: boolean; now: boolean; picked: boolean; hint: string; foe?: boolean; onPick: () => void; onLeave?: () => void }) {
  if (!st) return null;
  const def = resourceDef(c, HP);
  const max = def ? Math.max(1, barMax(def, st)) : 0;
  const hp = def ? Math.max(0, st.resources[HP] ?? max) : 0;
  const down = isDown(c, st);
  const words = st.conditions.filter((x) => !/^(dead|unconscious)$/i.test(x));
  return (
    <span className="group/fighter relative flex">
    <button
      title={down ? `${c.name} is down` : hint}
      aria-pressed={picked}
      disabled={down && !!foe}
      onClick={onPick}
      className={`relative flex w-40 items-center gap-2 rounded-xl border p-1.5 text-left transition ${
        now ? "border-ember/70 bg-ember/10" : picked ? (foe ? "border-rose-400/50 bg-rose-500/10" : "border-emerald-400/40 bg-emerald-500/5") : "border-white/8 bg-white/[0.03] hover:bg-white/[0.06]"
      } ${down ? "opacity-45 grayscale" : acted ? "opacity-65" : ""}`}
    >
      {isMonsterCharacter(c) ? <MonsterPortrait image={c.avatar} size={30} className="rounded-lg" /> : <Avatar name={c.name} color={c.color} src={c.avatar} size={30} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-xs text-parchment">
          <span className="truncate">{c.name}</span>
          {down ? <Skull size={10} className="shrink-0 text-rose-300" /> : acted ? <Check size={10} className="shrink-0 text-muted" /> : picked && foe ? <Crosshair size={10} className="shrink-0 text-rose-300" /> : null}
        </span>
        {def && vague ? (
          <span className="block text-[10px] text-muted">{holdsUp(hp, max)}</span>
        ) : def && (
          <span className="mt-1 flex items-center gap-1.5">
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/8">
              <motion.span className="block h-full rounded-full bg-rose-500" initial={false} animate={{ width: `${(hp / max) * 100}%` }} transition={{ type: "spring", stiffness: 160, damping: 24 }} />
            </span>
            <span className="text-[10px] text-muted tabular-nums">
              {hp}/{max}
            </span>
          </span>
        )}
        {words.length > 0 && <span className="block truncate text-[10px] text-amber-200/80">{words.join(", ")}</span>}
      </span>
    </button>
      {onLeave && !down && (
        <button className="icon-btn absolute -top-1.5 -right-1.5 size-5 border border-white/10 bg-ink-900 opacity-0 transition group-hover/fighter:opacity-100 focus-visible:opacity-100" title={`Leave ${c.name} out of the fight`} onClick={onLeave}>
          <X size={10} />
        </button>
      )}
    </span>
  );
}

const OUTCOME = {
  victory: { title: "Victory", icon: Trophy, cls: "border-ember/35 text-amber-200" },
  defeat: { title: "Defeat", icon: Skull, cls: "border-rose-400/35 text-rose-200" },
  escaped: { title: "You got away", icon: Footprints, cls: "border-sky-300/30 text-sky-200" },
  seized: { title: "Captured", icon: Link, cls: "border-rose-400/35 text-rose-200" },
  robbed: { title: "Robbed", icon: HandCoins, cls: "border-rose-400/35 text-rose-200" },
  truce: { title: "Truce", icon: Handshake, cls: "border-emerald-300/30 text-emerald-200" },
  over: { title: "The fight is over", icon: DoorOpen, cls: "border-white/15 text-parchment" },
};

/** How a friendly match ends. */
const SPORT: Partial<Record<keyof typeof OUTCOME, (typeof OUTCOME)["victory"]>> = {
  victory: { title: "You won", icon: Medal, cls: "border-ember/35 text-amber-200" },
  defeat: { title: "You lost", icon: Medal, cls: "border-white/15 text-parchment" },
  over: { title: "A draw", icon: Medal, cls: "border-white/15 text-parchment" },
  truce: { title: "On good terms", icon: Handshake, cls: "border-emerald-300/30 text-emerald-200" },
};

/** How they came to stop: not every truce is a friendly one. */
const TERMS = {
  forced: { title: "They give in", icon: Handshake, cls: "border-amber-300/30 text-amber-100" },
  uneasy: { title: "An uneasy truce", icon: Handshake, cls: "border-white/15 text-parchment" },
};

/** The card in the story where a fight begins, and where it ends. */
/** `children`: what a fight earned, under its end. */
export function CombatBanner({ event, fresh, children }: { event: Extract<GameEvent, { type: "combat" }>; fresh: boolean; children?: ReactNode }) {
  const start = event.change === "start";
  const o = start ? { title: event.caught ? "Caught off guard" : event.unseen ? "Ambush" : event.intent?.aim === "spar" ? "A contest" : "Combat begins", icon: Swords, cls: "border-rose-400/35 text-rose-200" } : event.unseen ? { title: "Silent kill", icon: EyeOff, cls: "border-ember/35 text-amber-200" } : event.intent?.join ? (event.outcome === "victory" ? { ...SPORT.victory!, title: "Talked round" } : { ...SPORT.defeat!, title: "Not convinced" }) : event.terms ? TERMS[event.terms] : (event.intent?.aim === "spar" && SPORT[event.outcome ?? "over"]) || OUTCOME[event.outcome ?? "over"];
  const why = event.intent?.join ? event.intent.detail : event.intent && `${aimName(event.intent)}${event.intent.detail ? `: ${event.intent.detail}` : ""}`;
  const line = start ? [`Against ${event.foes.join(", ")}`, why].filter(Boolean).join(" · ") : [`${event.rounds ?? 1} ${event.rounds === 1 ? "round" : "rounds"}`, event.foes.length && `Slain: ${event.foes.join(", ")}`, event.met, event.intent?.join ? why : !!event.beaten?.length && `Beaten: ${event.beaten.join(", ")}`, event.outcome === "seized" && event.intent?.detail, event.unseen && "Nobody noticed"].filter(Boolean).join(" · ");
  return (
    <AnimatePresence>
      <motion.div initial={fresh ? { opacity: 0, scale: 0.94, y: 8 } : false} animate={{ opacity: 1, scale: 1, y: 0 }} className={`mx-auto mt-3 w-full max-w-sm rounded-xl border bg-ink-950/70 px-4 py-2.5 text-left not-italic ${o.cls}`}>
        <span className="flex items-center gap-3">
          <o.icon size={20} className="shrink-0" />
          <span className="min-w-0">
            <span className="block font-display text-base">{o.title}</span>
            <span className="block font-sans text-xs text-muted">{line}</span>
          </span>
        </span>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

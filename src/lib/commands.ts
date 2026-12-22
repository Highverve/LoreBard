/**
 * Slash commands: the list, the suggestions shown while typing one, and the
 * name matching used to run them. /action, /item and /check work on the
 * character you're playing, exactly like the buttons in the party panel.
 */
import { callName } from "./callname";
import type { Ability, Character, Chat, Settings } from "../types";
import { ABILITIES, abilityMod, fmtMod, resourceDef, spellCostKey, type States } from "./mechanics";
import { playerOf } from "./prompt";
import { isPresent } from "./scene";

export const COMMANDS = [
  { cmd: "/action", args: "<action> [@who] [details]", hint: "Use one of your character's actions or spells, e.g. /action Convince @Serra hand over the ledger" },
  { cmd: "/item", args: "<item> [@who] [details]", hint: "Use, wield, put on or take off an item" },
  { cmd: "/check", args: "<ability>", hint: "Make an ability check, e.g. /check dex" },
  { cmd: "/trade", args: "@who", hint: "See what someone has for sale, and buy or sell with them" },
  { cmd: "/roll", args: "<dice> [label]", hint: "Roll dice, e.g. /roll 1d20+3 Perception" },
  { cmd: "/narrate", args: "[instruction]", hint: "Ask the narrator to describe what happens (blank = continue the scene)" },
  { cmd: "/describe", args: "<thing>", hint: "Narrator describes a place, item, creature or person" },
] as const;

/** Other spellings that run the same command. */
export const ALIASES: Record<string, string> = {
  actions: "action",
  a: "action",
  cast: "action",
  items: "item",
  i: "item",
  use: "item",
  checks: "check",
  c: "check",
  r: "roll",
  shop: "trade",
  buy: "trade",
  sell: "trade",
  n: "narrate",
  d: "describe",
};

export const ABILITY_NAMES: Record<Ability, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

export interface Suggestion {
  /** What the box holds after picking it. */
  fill: string;
  label: string;
  /** Short grey text beside the label (arguments, cost, quantity). */
  detail?: string;
  hint?: string;
  /** Why it can't be used right now, if it can't. */
  disabled?: string;
}

const norm = (s: string) => s.trim().toLowerCase();

/** Finds by name: exact, then starting with, then containing. */
export function findByName<T extends { name: string }>(list: T[], query: string): T | undefined {
  const q = norm(query);
  if (!q) return undefined;
  return list.find((x) => norm(x.name) === q) ?? list.find((x) => norm(x.name).startsWith(q)) ?? list.find((x) => norm(x.name).includes(q));
}

/**
 * Splits "/action" arguments into the action, who it's aimed at, and the
 * player's details: "Convince @Serra Ashworth hand over the ledger" (the
 * longest name, full or first, that follows the @), "Dash: to the gate", or
 * the older "Cure Wounds on Lyra".
 */
export function parseAction(rest: string, targets: Character[]): { what: string; who?: string; target?: Character; detail?: string } {
  const at = rest.indexOf("@");
  if (at >= 0) {
    const what = rest.slice(0, at).trim().replace(/[:,]$/, "").trim();
    const after = rest.slice(at + 1);
    const low = after.toLowerCase();
    let best: { c: Character; len: number } | undefined;
    for (const c of targets)
      for (const form of [c.name, callName(c.name)]) {
        const f = form.toLowerCase();
        const next = low.charAt(f.length);
        if (f && low.startsWith(f) && (!next || /[\s,.:;!?'-]/.test(next)) && (!best || f.length > best.len)) best = { c, len: f.length };
      }
    if (best) {
      const detail = after.slice(best.len).replace(/^['’]s\b/, "").replace(/^[\s,:;-]+/, "").trim();
      return { what, who: best.c.name, target: best.c, detail: detail || undefined };
    }
    return { what, who: after.trim().split(/\s+/)[0] || "" };
  }
  const colon = rest.indexOf(":");
  if (colon >= 0) return { what: rest.slice(0, colon).trim(), detail: rest.slice(colon + 1).trim() || undefined };
  return splitTarget(rest);
}

/** Splits "Cure Wounds on Lyra" into the thing and who it's for. */
export function splitTarget(rest: string): { what: string; who?: string } {
  const m = rest.match(/^(.*?)\s+(?:on|at|to)\s+(.+)$/i);
  return m ? { what: m[1].trim(), who: m[2].trim() } : { what: rest.trim() };
}

export function findAbility(query: string): Ability | undefined {
  const q = norm(query);
  if (!q) return undefined;
  return ABILITIES.find((a) => a === q.slice(0, 3) || norm(ABILITY_NAMES[a]).startsWith(q));
}

/** Who you can aim an action at: your character and the others present. */
export function targetsFor(chat: Chat, characters: Record<string, Character>): Character[] {
  return chat.participants.filter(isPresent).map((p) => characters[p.characterId]).filter(Boolean);
}

/**
 * Suggestions for what's typed so far: command names while typing the first
 * word, then your actions, items or abilities after /action, /item or /check.
 * Null when the menu shouldn't show.
 */
export function suggest(text: string, ctx: { chat: Chat; characters: Record<string, Character>; settings: Settings; states: States }): Suggestion[] | null {
  if (!text.startsWith("/") || text.includes("\n")) return null;
  const word = text.match(/^\/(\w*)$/);
  if (word) {
    const typed = word[1].toLowerCase();
    const list = COMMANDS.filter((c) => c.cmd.slice(1).startsWith(typed) || ALIASES[typed] === c.cmd.slice(1));
    return list.map((c) => ({ fill: `${c.cmd} `, label: c.cmd, detail: c.args, hint: c.hint }));
  }

  const m = text.match(/^\/(\w+)\s+(.*)$/);
  if (!m) return null;
  const name = ALIASES[m[1].toLowerCase()] ?? m[1].toLowerCase();
  if (name === "trade") {
    // Who to trade with: anyone else in the scene.
    const { character } = playerOf(ctx.chat, ctx.characters, ctx.settings);
    const q = norm(m[2].replace(/^@/, ""));
    return targetsFor(ctx.chat, ctx.characters)
      .filter((c) => c.id !== character?.id && (!q || norm(c.name).split(/\s+/).some((w) => w.startsWith(q)) || norm(c.name).startsWith(q)))
      .map((c) => ({ fill: `/trade @${c.name}`, label: c.name, detail: "trade with" }));
  }
  if (!["action", "item", "check"].includes(name)) return null;
  const { character } = playerOf(ctx.chat, ctx.characters, ctx.settings);
  if (!character) return [{ fill: text, label: "You aren't playing a character in this adventure", disabled: "Pick who you play in the party panel" }];
  const st = ctx.states[character.id];
  const rest = m[2];
  const targets = targetsFor(ctx.chat, ctx.characters);
  const aim = (c: Character) => (c.id === character.id ? `${c.name} (yourself)` : c.name);
  if (name !== "check") {
    const at = rest.lastIndexOf("@");
    if (at >= 0) {
      const what = rest.slice(0, at).trim();
      const typed = rest.slice(at + 1);
      // A whole name and a space: they're on to the details. (After a first name alone,
      // keep offering names while what follows could still be the rest of one.)
      const low = typed.toLowerCase();
      const done = targets.find((c) => {
        const full = c.name.toLowerCase();
        if (low.startsWith(full + " ")) return true;
        const first = callName(full);
        const rest = full.slice(full.indexOf(first) + first.length + 1);
        if (!low.startsWith(first + " ")) return false;
        const more = low.slice(first.length + 1);
        return !rest.startsWith(more) || (more.length > 0 && !full.includes(" " + more.split(/\s+/)[0]));
      });
      if (done) return [{ fill: text, label: `Aimed at ${done.name}`, detail: "details (optional), then Enter", disabled: "Type what exactly you do, or press Enter" }];
      const q = norm(typed);
      return targets
        .filter((c) => !q || norm(c.name).startsWith(q) || norm(c.name).split(/\s+/).some((w) => w.startsWith(q)))
        .map((c) => ({ fill: `/${name} ${what} @${c.name} `, label: aim(c), detail: "target" }));
    }
    // A finished action name and a space: offer who to aim it at.
    const list: { name: string }[] = name === "action" ? character.spells : (st?.inventory ?? []);
    if (/\s$/.test(rest) && list.some((x) => norm(x.name) === norm(rest)))
      return [
        ...targets.map((c) => ({ fill: `/${name} ${rest.trim()} @${c.name} `, label: `@${aim(c)}`, detail: "aim it" })),
        { fill: text, label: "Or: details after a colon", detail: `/${name} ${rest.trim()}: what you do`, disabled: "Type : and what you do, or press Enter" },
      ];
  }
  // Older form: once a target is being typed ("… on Ly"), suggest who.
  const { what, who } = splitTarget(rest);
  if (who !== undefined && name !== "check") {
    return targetsFor(ctx.chat, ctx.characters)
      .filter((c) => norm(c.name).split(/\s+/).some((w) => w.startsWith(norm(who))) || norm(c.name).startsWith(norm(who)))
      .map((c) => ({ fill: `/${name} ${what} on ${c.name}`, label: c.id === character.id ? `${c.name} (yourself)` : c.name, detail: "target" }));
  }
  const q = norm(rest);
  const match = (s: string) => !q || norm(s).includes(q);

  if (name === "action") {
    if (!character.spells.length) return [{ fill: text, label: `${character.name} has no actions`, disabled: "Add some in the character editor" }];
    return character.spells.filter((s) => match(s.name)).map((s) => {
      const key = spellCostKey(s);
      const cost = resourceDef(character, key);
      const short = s.manaCost > 0 && (st?.resources[key] ?? 0) < s.manaCost;
      return {
        fill: `/action ${s.name} `,
        label: s.name,
        detail: [s.dice, s.manaCost ? `${s.manaCost} ${cost?.name ?? key}` : "free"].filter(Boolean).join(" · "),
        hint: s.description,
        disabled: short ? `Needs ${s.manaCost} ${cost?.name ?? key}` : undefined,
      };
    });
  }
  if (name === "item") {
    const inv = st?.inventory ?? [];
    if (!inv.length) return [{ fill: text, label: `${character.name}'s pockets are empty`, disabled: "Nothing to use" }];
    return inv.filter((i) => match(i.name)).map((i) => ({
      fill: `/item ${i.name} `,
      label: i.name,
      detail: [i.kind === "armor" || i.kind === "weapon" ? (i.equipped ? "equipped" : "unequipped") : "", i.dice, `×${i.quantity}`].filter(Boolean).join(" · "),
      hint: [i.effect, i.description].filter(Boolean).join(" — "),
    }));
  }
  return ABILITIES.filter((a) => match(a) || match(ABILITY_NAMES[a])).map((a) => ({
    fill: `/check ${a}`,
    label: ABILITY_NAMES[a],
    detail: fmtMod(abilityMod(character.stats.abilities[a])),
  }));
}

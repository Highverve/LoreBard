/**
 * Slash commands: the list, the suggestions shown while typing one, and the
 * name matching used to run them. /action, /item and /check work on the
 * character you're playing, exactly like the buttons in the party panel.
 */
import type { Ability, Character, Chat, Settings } from "../types";
import { ABILITIES, abilityMod, fmtMod, resourceDef, spellCostKey, type States } from "./mechanics";
import { playerOf } from "./prompt";
import { isPresent } from "./scene";

export const COMMANDS = [
  { cmd: "/action", args: "<action> [on <who>]", hint: "Use one of your character's actions or spells" },
  { cmd: "/item", args: "<item> [on <who>]", hint: "Use, wield, put on or take off an item" },
  { cmd: "/check", args: "<ability>", hint: "Make an ability check, e.g. /check dex" },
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
  if (!["action", "item", "check"].includes(name)) return null;
  const { character } = playerOf(ctx.chat, ctx.characters, ctx.settings);
  if (!character) return [{ fill: text, label: "You aren't playing a character in this adventure", disabled: "Pick who you play in the party panel" }];
  const st = ctx.states[character.id];
  const rest = m[2];
  // Once a target is being typed ("… on Ly"), suggest who.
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
        fill: `/action ${s.name}`,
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
      fill: `/item ${i.name}`,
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

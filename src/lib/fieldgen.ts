/**
 * The Generate buttons on single fields (a character's description, a place's
 * description, a quest's hook…). Each writes one field from what the editor
 * already holds. Text already in the field is treated as a draft: its ideas
 * are kept and written out properly.
 */
import { loreOf, loreText } from "./lore";
import type { CatalogItem, GatherSpot, Character, ID, Location, LoreEntry, Monster, Quest, QuestStep, Rarity, Settings, World } from "../types";
import { completeJSON } from "./llm";
import { rarityOf } from "./items";
import { ITEM_PICTURE_RULE, PORTRAIT_PICTURE_RULE } from "./generate";
import { threatOf } from "./monsters";
import { withFeel } from "./worldgen";
import { STEP_KINDS, stepKind, tierInfo } from "./quests";

const str = { type: "string" } as const;

const worldBlock = (world?: World) => (world ? `## World: ${world.name}\n${world.description}${loreOf(world) ? `\n\n${loreOf(world).slice(0, 1500)}` : ""}` : "");

/**
 * Writes one field. `key` names it in the reply ("description"), `rules` say
 * what it should be, `context` is everything known so far. `min`: shorter
 * replies (a bare name) are tried once more.
 */
async function writeText(
  settings: Settings,
  o: { key: string; what: string; rules: string; context: string; draft?: string; maxTokens: number; temperature?: number; min?: number; signal?: AbortSignal },
  retry = true,
): Promise<string> {
  const draft = o.draft?.trim();
  const r = await completeJSON<Record<string, string>>({
    profile: settings.chatModel,
    signal: o.signal,
    schemaName: "field",
    maxTokens: o.maxTokens,
    temperature: o.temperature ?? 0.85,
    schema: { type: "object", properties: { [o.key]: str }, required: [o.key] },
    messages: [
      {
        role: "system",
        content: `You help write a tabletop-style fantasy roleplay game. Write the ${o.what}.\n${o.rules}\nFit everything given below; never contradict it. Plain text only: no headings, no labels, no quotes around the whole thing.${
          draft ? `\nThere is a draft: keep its ideas and details, and write it out properly.` : ""
        }`,
      },
      { role: "user", content: `${o.context.trim()}${draft ? `\n\n## Draft\n${draft}` : ""}\n\nWrite the ${o.what}.` },
    ],
  });
  const text = r[o.key]?.trim() ?? "";
  if (retry && text.length < (o.min ?? 40)) return writeText(settings, { ...o, temperature: Math.min(1, (o.temperature ?? 0.85) + 0.1) }, false);
  return text;
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export type CharacterField = "description" | "personality" | "greeting";

/** Personality builds from the description; the greeting from both. */
export function writeCharacterField(settings: Settings, c: Character, field: CharacterField, worlds: Record<ID, World>, signal?: AbortSignal): Promise<string> {
  const home = c.homes?.[0];
  const world = home ? worlds[home.worldId] : undefined;
  const places = home?.locationIds.map((id) => world?.locations.find((l) => l.id === id)).filter(Boolean) as Location[] | undefined;
  const sheet = [
    `## ${c.name || "Unnamed"}${c.stats.className ? `, ${c.stats.className}` : ""}, level ${c.stats.level}`,
    c.tags.length ? `Tags: ${c.tags.join(", ")}` : "",
    places?.length ? `Usually found at: ${places.map((l) => `${l.name} (${l.description.split(/(?<=[.!?])\s/)[0]})`).join("; ")}` : "",
    field !== "description" && c.description.trim() ? `Description: ${c.description.trim()}` : "",
    field === "greeting" && c.personality.trim() ? `Personality: ${c.personality.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const context = [worldBlock(world), sheet].filter(Boolean).join("\n\n");
  const draft = c[field];
  switch (field) {
    case "description":
      return writeText(settings, {
        key: "description",
        what: `description of ${c.name || "this character"}`,
        rules: "One paragraph of 2-4 sentences: how they look (including what they wear), their background and history, rooted in the world. Third person.",
        context,
        draft,
        maxTokens: 300,
        signal,
      });
    case "personality":
      return writeText(settings, {
        key: "personality",
        what: `personality of ${c.name || "this character"}`,
        rules: "One paragraph of 2-3 sentences (no more) on how they think, talk and behave: temperament, manner of speech, what they want, what they fear or hate. It must follow from who they are in the description. Third person.",
        context,
        draft,
        maxTokens: 220,
        signal,
      });
    case "greeting":
      return writeText(settings, {
        key: "greeting",
        what: `greeting of ${c.name || "this character"}`,
        rules: `Their opening roleplay message when the player first meets them: 2-4 sentences, actions in *asterisks* and dialogue in "quotes", in their own voice and manner, set${places?.length ? ` at ${places[0].name}` : " somewhere fitting"}. It ends with something the player can answer. Never speak or act for the player.`,
        context,
        draft,
        maxTokens: 300,
        temperature: 0.9,
        signal,
      });
  }
}

// ---------------------------------------------------------------------------
// Places, items, creatures
// ---------------------------------------------------------------------------

export function writeLocationDescription(settings: Settings, world: World, loc: Location, signal?: AbortSignal): Promise<string> {
  const parent = world.locations.find((l) => l.id === loc.parentId);
  const inside = world.locations.filter((l) => l.parentId === loc.id).map((l) => l.name);
  const near = world.locations.filter((l) => l.parentId === loc.parentId && l.id !== loc.id).map((l) => l.name);
  return writeText(settings, {
    key: "description",
    what: `description of the place "${loc.name}"`,
    rules: "One paragraph of 2-4 full sentences in present tense (not just its name): what it looks, sounds and smells like, what it's for, and who is usually here. Vivid and concrete, ready for a narrator to set a scene with.",
    context: [
      worldBlock(world),
      parent ? `## It lies in ${parent.name}\n${parent.description}` : "## It's a top-level place of the world",
      inside.length ? `Places inside it: ${inside.join(", ")}` : "",
      near.length ? `Nearby: ${near.slice(0, 12).join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    draft: loc.description,
    maxTokens: 280,
    signal,
  });
}

/** One entry of a world's lore: about its title, set in everything else the lore says. */
export function writeLoreEntry(settings: Settings, world: World, entry: LoreEntry, signal?: AbortSignal): Promise<string> {
  const title = entry.title.trim();
  const others = loreText(world.lore.filter((e) => e.id !== entry.id)).slice(0, 6000);
  return writeText(settings, {
    key: "text",
    what: `lore entry titled "${title}"`,
    rules: `One paragraph of 3-6 sentences entirely about "${title}": that is the subject, and every sentence tells something about it. The rest of the lore is the setting it belongs to: connect to it where it matters, but don't retell or sum it up. Concrete, with proper names of people, places and things a player could meet.`,
    context: [`## World: ${world.name}\n${withFeel(world).description}`, others && `# The rest of its lore (the setting)\n${others}`, `# The entry to write\n${title}`].filter(Boolean).join("\n\n"),
    draft: entry.text,
    maxTokens: 450,
    signal,
  });
}

export function writeItemDescription(settings: Settings, item: Pick<CatalogItem, "name" | "kind" | "rarity" | "value" | "dice" | "effect" | "description">, world?: World, signal?: AbortSignal): Promise<string> {
  return writeText(settings, {
    key: "description",
    what: `description of the item "${item.name}"`,
    rules: "1-3 full sentences: the first says plainly what it is and what it looks like (it guides the item's icon), then what's special about it or its history. Match its rarity: common things are plain.",
    context: [
      worldBlock(world),
      `## ${item.name}\nKind: ${item.kind}. Rarity: ${rarityOf(item.rarity).label}. Worth ${item.value} coins.${item.dice ? ` Dice: ${item.dice}.` : ""}${item.effect ? ` Effect: ${item.effect}.` : ""}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    draft: item.description,
    maxTokens: 220,
    signal,
  });
}

/** What a gathering spot looks like as it stands there. */
export function writeSpotDescription(settings: Settings, spot: Pick<GatherSpot, "name" | "description" | "gives" | "placeIds">, type: string, gives: string[], rarity: Rarity, world: World, signal?: AbortSignal): Promise<string> {
  const places = spot.placeIds.map((id) => world.locations.find((l) => l.id === id)?.name).filter(Boolean);
  return writeText(settings, {
    key: "description",
    what: `description of "${spot.name}", something people gather from`,
    rules: `1-2 full sentences: what it looks like as it stands there, and what ${rarity === "common" ? "tells it from others of its sort: bark, colour, shape, smell. An ordinary thing of nature with nothing magical about it" : "makes it special in this world"}. Say nothing of anyone gathering from it.`,
    context: [rarity !== "common" && worldBlock(world), `## ${spot.name}\nSort: ${type}.${gives.length ? ` People get from it: ${gives.join(", ")}.` : ""}${places.length ? ` Found in: ${places.join(", ")}.` : ""}`].filter(Boolean).join("\n\n"),
    draft: spot.description,
    maxTokens: 160,
    signal,
  });
}

/** An item's picture words (see ITEM_PICTURE_RULE), from its name, kind and description. */
export async function writeItemPicture(settings: Settings, item: { name: string; kind: string; description: string }, signal?: AbortSignal): Promise<string> {
  const r = await completeJSON<{ picture: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "item_picture",
    maxTokens: 100,
    temperature: 0.5,
    schema: { type: "object", properties: { picture: { type: "string" } }, required: ["picture"] },
    messages: [
      { role: "system", content: `You describe fantasy items for a picture model that draws their icons.\n- ${ITEM_PICTURE_RULE}` },
      { role: "user", content: `${item.name} (${item.kind}): ${item.description}` },
    ],
  });
  return r.picture?.trim() ?? "";
}

/** A character's portrait words (see PORTRAIT_PICTURE_RULE), from their description. */
export async function writeCharacterPicture(settings: Settings, c: Pick<Character, "name" | "description">, signal?: AbortSignal): Promise<string> {
  const r = await completeJSON<{ picture: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "character_picture",
    maxTokens: 120,
    temperature: 0.5,
    schema: { type: "object", properties: { picture: { type: "string" } }, required: ["picture"] },
    messages: [
      { role: "system", content: `You describe people for a picture model that draws head-and-shoulders portraits.\n- ${PORTRAIT_PICTURE_RULE}` },
      { role: "user", content: `${c.name}: ${c.description}` },
    ],
  });
  return r.picture?.trim() ?? "";
}

export type MonsterField = "description" | "behavior";

/** Behavior builds from the description. */
export function writeMonsterField(settings: Settings, m: Monster, field: MonsterField, world?: World, signal?: AbortSignal): Promise<string> {
  const t = threatOf(m.threat);
  const context = [
    worldBlock(world),
    `## ${m.name || "Unnamed"}\n${t.label} ${m.type}, level ${m.level}. ${m.speaks ? (m.mind ? "It talks straight into minds, without a sound." : "It can talk.") : "It can't talk."}${m.attacks.length ? ` Attacks: ${m.attacks.map((a) => a.name).filter(Boolean).join(", ")}.` : ""}`,
    field === "behavior" && m.description.trim() ? `Description: ${m.description.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return field === "description"
    ? writeText(settings, {
        key: "description",
        what: `description of the creature "${m.name}"`,
        rules: `2-3 full sentences: what it looks like (its body first: shape, size, covering) and what it is, fitting a ${t.label.toLowerCase()} threat (${t.look}).`,
        context,
        draft: m.description,
        maxTokens: 240,
        signal,
      })
    : writeText(settings, {
        key: "behavior",
        what: `behavior of the creature "${m.name}"`,
        rules: `1-3 sentences on how it acts and fights, for a game master to play it by: how it attacks, what it wants, when it flees, what it fears.${m.speaks ? " Include how it talks." : ""} It must follow from the description.`,
        context,
        draft: m.behavior,
        maxTokens: 200,
        signal,
      });
}

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------

export interface QuestNamesLookup {
  place: (id?: ID) => string | undefined;
  person: (id?: ID) => Character | undefined;
  item: (id?: ID) => string | undefined;
  creature: (id?: ID) => string | undefined;
}

function questContext(q: Quest, world: World | undefined, n: QuestNamesLookup, except: "title" | "hook" | "notes" | "step"): string {
  const giver = n.person(q.giverId);
  const steps = q.steps.filter((s) => s.goal.trim());
  return [
    worldBlock(world),
    `## The quest: ${except !== "title" && q.title.trim() ? q.title.trim() : "(untitled)"} (${tierInfo(q.tier).label})`,
    giver ? `Given by ${giver.name}, ${giver.stats.className}: ${giver.description.split(/(?<=[.!?])\s/).slice(0, 2).join(" ")}` : "Not given by anyone: it's found.",
    n.place(q.locationId) ? `Starts at ${n.place(q.locationId)}.` : "",
    except !== "hook" && q.hook.trim() ? `Hook: ${q.hook.trim()}` : "",
    except !== "notes" && q.notes.trim() ? `DM notes: ${q.notes.trim()}` : "",
    steps.length && except !== "step" ? `Steps:\n${steps.map((s, i) => `${i + 1}. ${s.goal}`).join("\n")}` : "",
    q.reward.coins || q.reward.xp ? `Reward: ${q.reward.coins} coins${q.reward.itemIds.length ? `, ${q.reward.itemIds.map(n.item).filter(Boolean).join(", ")}` : ""}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export type QuestField = "title" | "hook" | "notes";

export function writeQuestField(settings: Settings, q: Quest, field: QuestField, world: World | undefined, n: QuestNamesLookup, signal?: AbortSignal): Promise<string> {
  const context = questContext(q, world, n, field);
  switch (field) {
    case "title":
      return writeText(settings, {
        key: "title",
        min: 3,
        what: "quest's title",
        rules: "2-6 words, Title Case, evocative but clear about what the quest is. Only the title.",
        context,
        draft: q.title,
        maxTokens: 40,
        signal,
      }).then((t) => t.replace(/^["'“]|["'”.]$/g, "").trim());
    case "hook":
      return writeText(settings, {
        key: "hook",
        what: "quest's hook",
        rules:
          "1-2 sentences (no more): what the giver wants and why it matters to them, as the player first hears it. It must set up THIS quest: the steps and notes below are where it leads, so the hook asks for (or stumbles onto) their start. Don't reveal the secrets in the notes.",
        context,
        draft: q.hook,
        maxTokens: 160,
        signal,
      });
    case "notes":
      return writeText(settings, {
        key: "notes",
        what: "quest's notes for the DM",
        rules: "One paragraph of 2-4 sentences only the DM sees: what's really going on, a twist or complication, how it can fail softly (it goes on another way) and what would make it fail outright.",
        context,
        draft: q.notes,
        maxTokens: 260,
        signal,
      });
  }
}

/** One step: its goal and known ways through, following the steps before it. */
export async function writeQuestStep(settings: Settings, q: Quest, index: number, world: World | undefined, n: QuestNamesLookup, signal?: AbortSignal): Promise<Pick<QuestStep, "goal" | "approaches">> {
  const s = q.steps[index];
  const k = stepKind(s.kind);
  const before = q.steps.slice(0, index).filter((x) => x.goal.trim());
  const after = q.steps.slice(index + 1).filter((x) => x.goal.trim());
  const points = [n.place(s.locationId) && `place: ${n.place(s.locationId)}`, n.person(s.characterId) && `person: ${n.person(s.characterId)!.name}`, n.item(s.itemId) && `item: ${n.item(s.itemId)}`, n.creature(s.monsterId) && `creature: ${n.creature(s.monsterId)}`].filter(Boolean);
  const draft = [s.goal.trim(), s.approaches.length ? `Ways: ${s.approaches.join("; ")}` : ""].filter(Boolean).join("\n");
  const r = await completeJSON<{ goal: string; approaches: string[] }>({
    profile: settings.chatModel,
    signal,
    schemaName: "quest_step",
    maxTokens: 220,
    temperature: 0.8,
    schema: { type: "object", properties: { goal: str, approaches: { type: "array", maxItems: 4, items: str } }, required: ["goal", "approaches"] },
    messages: [
      {
        role: "system",
        content: `You write quests for a tabletop-style fantasy roleplay game. Write step ${index + 1} of the quest below, a "${k.label.toLowerCase()}" step (kinds: ${STEP_KINDS.map((x) => x.label.toLowerCase()).join(", ")}).
${s.bonus ? "This one is a bonus step: a side matter the heroes may come across on the way, which the quest never needs.\n" : ""}- goal: what has to happen, not how, in a few words ("Get into the Vault", "Learn who forged the seal", "Bring the ledger to Mira"). It follows from the steps before it and leads to the ones after.${points.length ? ` It's about the ${points.join(", ")}.` : ""}
- approaches: when there's more than one way through (getting in, getting past someone, finding something out, winning someone over), 2-4 different ways, each 2-8 words ("bribe a junior clerk", "search her quarters at night"). Empty when there's one obvious way.${
          draft ? "\nThere is a draft: keep its ideas." : ""
        }`,
      },
      {
        role: "user",
        content: `${questContext(q, world, n, "step")}\n\n${before.length ? `Steps before:\n${before.map((x, i) => `${i + 1}. ${x.goal}`).join("\n")}\n` : "This is the first step.\n"}${
          after.length ? `Steps after:\n${after.map((x) => `- ${x.goal}`).join("\n")}\n` : ""
        }${draft ? `\n## Draft\n${draft}\n` : ""}\nWrite step ${index + 1}.`,
      },
    ],
  });
  return { goal: r.goal?.trim() || s.goal, approaches: (r.approaches ?? []).map((a) => a.trim()).filter(Boolean).slice(0, 4) };
}

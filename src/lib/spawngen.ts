/** Fills in, for places and creatures that have none yet, what lib/spawns goes by. */
import type { Density, Homes, ID, Location, Monster, PlaceThreat, Settings, Threat, World } from "../types";
import { completeJSON } from "./llm";
import { threatOf } from "./monsters";
import { HABITATS, PLACE_THREATS, isPlaceThreat, kindsOf, threatAt } from "./spawns";
import { inParallel } from "./pool";

export const THREAT_GUIDE = `the strongest creature someone could run into there: none = safe, nothing hostile ever turns up (a home, a shop, a tavern, a temple, a guarded town); harmless = only timid animals (a garden, farmland, a park); minion = weak vermin and small beasts (a cellar, a back road); standard = real danger (a wild forest, a ruin); elite = for the hardened (a deep cave, a cursed crypt); boss = the seat of something mighty (a dragon's lair, a warlord's keep); legendary = the most terrible place in the world, very rare`;

/** Deep places full of what lives there: more of it turns up than on a road. */
export const usualDensity = (places: Location[], place: Location): Density | undefined => {
  const kinds = kindsOf(places, place);
  return place.threat && place.threat !== "none" && place.threat !== "harmless" && ["dungeons", "crypts"].some((k) => kinds.has(k)) ? "high" : undefined;
};

/** How dangerous each of these places is, going by what is written of them. */
export async function judgeThreats({ settings, places, all, signal, onDone }: { settings: Settings; places: Location[]; all: Location[]; signal: AbortSignal; onDone?: (n: number) => void }): Promise<Map<ID, PlaceThreat>> {
  const out = new Map<ID, PlaceThreat>();
  // One by one: in a list, the model mixes them up.
  await inParallel(places, 3, async (l) => {
    const around = all.find((x) => x.id === l.parentId);
    const res = await completeJSON<{ what: string; strongest: string }>({
      profile: settings.chatModel,
      signal,
      schemaName: "place_threat",
      maxTokens: 60,
      temperature: 0,
      schema: { type: "object", properties: { what: { type: "string", maxLength: 50 }, strongest: { type: "string", enum: PLACE_THREATS.map((t) => t.key) } }, required: ["what", "strongest"] },
      messages: [
        { role: "system", content: `Say of a place in a roleplay world:\n- what: what kind of place it is, in 1 to 5 words.\n- strongest: ${THREAT_GUIDE}. Places where people live and work in peace are "none", also when the land around them is dangerous.` },
        { role: "user", content: `${l.name}${around ? ` (in ${around.name})` : ""}. ${l.description.slice(0, 400)}` },
      ],
    });
    if (isPlaceThreat(res.strongest)) out.set(l.id, res.strongest);
    onDone?.(out.size);
  }, signal);
  return out;
}

const ABOUT: Record<string, string> = {
  forest: "woods, jungle; plants, deer, moths, most woodland beasts",
  plains: "grassland, hills, farmland; grazers, wolves, wanderers",
  mountains: "peaks, cliffs, canyons; giants, stone creatures, big flyers",
  caves: "caverns, tunnels; crystal creatures, burrowers, things that shun light",
  water: "sea, coast, rivers, lakes; fish, eels, drifters",
  swamp: "marsh; oozes, rot, vines",
  desert: "sand, wasteland; sand and heat creatures, scavengers",
  snow: "ice, tundra",
  ruins: "only what is bound to old buildings, such as guardians and constructs left there",
  crypts: "graves, tombs; the undead, mourners",
  dungeons: "vaults, prisons, strongholds; guards, fiends, prisoners",
  sewers: "cellars, drains; rats, vermin, slime",
  roads: "trails, bridges, camps; bandits, raiders, travelers",
  towns: "streets, markets; strays, pests, thieves",
};
/** In another order each time: the model leans toward whatever it reads first. */
const shuffled = <T,>(list: T[]): T[] => list.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

/** The kinds of place this world has, where something of this threat could turn up, that have the fewest creatures so far. */
export function thinKinds(world: World | undefined, others: Monster[], threat: Threat, most = 4): string[] {
  const rank = (k: string | undefined) => PLACE_THREATS.findIndex((t) => t.key === k);
  const places = world?.locations ?? [];
  const here = new Set<string>();
  for (const l of places) {
    const t = threatAt(places, l.id);
    if (t === undefined || (t !== "none" && rank(t) >= rank(threat))) for (const k of kindsOf(places, l)) here.add(k);
  }
  const living = (k: string) => others.filter((m) => m.homes?.kinds?.includes(k)).length;
  return shuffled([...here]).sort((a, b) => living(a) - living(b)).slice(0, most);
}

/**
 * Where a creature lives and when it is about, from its sheet. The model picks
 * the home that suits it best; a second one only from the kinds of place that
 * are short of creatures, or everything ends up in the same ruins.
 */
export async function writeHome(settings: Settings, m: Pick<Monster, "name" | "type" | "threat" | "description" | "behavior">, world: World | undefined, others: Monster[], signal?: AbortSignal): Promise<{ homes?: Homes; active?: Monster["active"] }> {
  const thin = thinKinds(world, others, m.threat);
  const list = (keys: string[]) => keys.map((k) => `  ${k} = ${ABOUT[k]}`).join("\n");
  const kinds = shuffled(HABITATS.map((h) => h.key));
  const r = await completeJSON<{ best: string; also?: string; about: string }>({
    profile: settings.chatModel,
    signal,
    schemaName: "creature_home",
    maxTokens: 60,
    temperature: 0.2,
    schema: {
      type: "object",
      properties: { best: { type: "string", enum: kinds }, ...(thin.length && { also: { type: "string", enum: [...thin, "nowhere else"] } }), about: { type: "string", enum: ["day and night", "day", "night"] } },
      required: ["best", ...(thin.length ? ["also"] : []), "about"],
    },
    messages: [
      {
        role: "system",
        content: `Say where a creature of a roleplay world is at home. Go by what it is and how it feeds, moves and hides, not by how old or magical it sounds.
- best: the kind of place that suits it best:
${list(kinds)}${thin.length ? `\n- also: which of ${thin.join(", ")} it could be met in as well, or "nowhere else" if none of them is possible for it.` : ""}
- about: when it goes about. "night" for what hunts in the dark or shuns light, "day" for what sleeps at night, otherwise "day and night".`,
      },
      { role: "user", content: `${world ? `World: ${world.name}\n` : ""}${m.name} (${threatOf(m.threat).label} ${m.type}): ${m.description} ${m.behavior}` },
    ],
  });
  const found = [...new Set([r.best, r.also])].filter((k): k is string => HABITATS.some((h) => h.key === k));
  return { ...(found.length && { homes: { kinds: found } }), ...((r.about === "day" || r.about === "night") && { active: r.about }) };
}

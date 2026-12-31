/** Writes the small quests that wait at a place (see lib/errands.ts). */
import type { Location, Settings, World } from "../types";
import type { RawErrand } from "./errands";
import { completeJSON } from "./llm";
import { withFeel } from "./worldgen";

const str = { type: "string" } as const;

/** Writes the errands of a place: the people, objects and quests to put there. */
export async function writeErrands(a: { settings: Settings; world: World; places: Location[]; place: Location; count: number; people: boolean; crowd: string[]; avoid: string[]; now: string; /** Nobody fights in this adventure. */ peace?: boolean; signal?: AbortSignal }): Promise<RawErrand[]> {
  const parent = a.places.find((l) => l.id === a.place.parentId);
  const near = a.places.filter((l) => !l.between && l.id !== a.place.id && (l.parentId === a.place.id || (!!parent && (l.id === parent.id || l.parentId === parent.id)))).slice(0, 10);
  const kinds = [...(a.people ? ["person"] : []), "notice", "item"];
  const res = await completeJSON<{ errands: RawErrand[] }>({
    profile: a.settings.chatModel,
    signal: a.signal,
    schemaName: "errands",
    maxTokens: 60 + 230 * a.count,
    temperature: 0.9,
    schema: {
      type: "object",
      properties: {
        errands: {
          type: "array",
          minItems: a.count,
          maxItems: a.count,
          items: {
            type: "object",
            properties: { found: { type: "string", enum: kinds }, name: { ...str, maxLength: 40 }, looks: { ...str, maxLength: 110 }, title: { ...str, maxLength: 50 }, hook: { ...str, maxLength: 220 }, steps: { type: "array", minItems: 1, maxItems: 2, items: { ...str, maxLength: 100 } }, coins: { type: "integer" } },
            required: ["found", "name", "looks", "title", "hook", "steps", "coins"],
          },
        },
      },
      required: ["errands"],
    },
    messages: [
      {
        role: "system",
        content: `You write small errands for a roleplay world: little troubles of ordinary people that a passer-by could settle within the hour, not the fate of the land. Write ${a.count === 1 ? "one" : `${a.count} (${a.people ? "the first with a person, the others on a notice or an item" : "found in different ways"})`} for the place given.
- found: how someone comes across it. ${a.people ? `person: someone there has a worry and may speak of it. ` : ""}notice: something in plain sight that says it (a posted bill, a scratched message, a sign). item: something tucked away that hints at it (a letter, a labelled key, a torn page).
- name: ${a.people ? `for a person, what a stranger would call them, by work or looks, never a proper name ("anxious ferryman"); else ` : ""}the thing in 1-3 plain words, capitalized ("Bounty Notice", "Suspicious Letter").
- looks: one short phrase on how ${a.people ? "they or it" : "it"} looks, 4-12 words, without giving the errand away.
- title: 2-5 words.
- hook: one or two sentences: what is wrong and what is wanted, by whom.
- steps: 1 or 2 goals in order, each a plain thing to do in at most 12 words ("Find the missing cat in the loft"). Never "talk to" whoever asks or "report back". They happen here or at a place listed as near; no far journeys, nothing that needs an army.
- coins: a small reward, 3 to 20; 0 when nobody would pay.
Fit the place as it is described, and vary the trouble: something lost, broken, owed, hidden, misheard, stuck or feuded over. ${a.peace ? "Nobody and nothing has to be fought, driven off or killed. " : ""}Not another missing shipment, and nothing already going on in the story.`,
      },
      {
        role: "user",
        content: [
          `## World: ${a.world.name}\n${withFeel(a.world).description.slice(0, 700)}`,
          `## The place: ${a.place.name}${parent ? ` (in ${parent.name})` : ""}\n${a.place.description || "(no description)"}`,
          near.length > 0 && `## Near\n${near.map((l) => l.name).join(", ")}`,
          a.people && a.crowd.length > 0 && `## People there already (use one of them, by this name, if it fits)\n${a.crowd.join(", ")}`,
          a.now.trim() && `## Going on in the story (don't repeat)\n${a.now.trim().slice(-700)}`,
          a.avoid.length > 0 && `## Quests there are already (make something different)\n${a.avoid.slice(-20).join(", ")}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });
  // "A young woman with a chart" is no notice, whatever it's called.
  const someone = /^(a|an|the)\s+([\p{L}'’-]+,?\s+){0,3}(wom[ae]n|m[ae]n|girl|boy|child|person|figure|fellow|lady|youth)\b/iu;
  const all = (res.errands ?? []).map((e) => (e.found !== "person" && someone.test(e.looks ?? "") ? { ...e, found: "person" as const } : e));
  return all.filter((e) => e.name?.trim() && e.title?.trim() && e.hook?.trim() && e.steps?.some((s) => s.trim()) && kinds.includes(e.found));
}

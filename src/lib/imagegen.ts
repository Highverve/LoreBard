/**
 * What each kind of picture shows. These turn story things (a library tag set,
 * a character sheet, a place, a moment in a chat) into prompts, run them
 * through the ComfyUI queue and store the result.
 */
import type { ArtStyle, Character, Chat, CrowdMember, ID, LibraryEntry, LibraryKind, Location, LoreEntry, Message, Settings, StyleKind, World } from "../types";
import { generateImage } from "./comfy";
import { makeBackdrop, resizeImage, saveImage } from "./images";
import { completeJSON } from "./llm";
import { genderOf, withPerson } from "./looks";
import { activeText, authorName } from "./prompt";
import { newId } from "./defaults";
import { loreOf } from "./lore";
import { drawForGallery, sizeKind, STYLE_OF } from "./gallery";
import { STYLE_TESTS, styled } from "./styles";
import { portraitPrompt } from "./library";
import { calendarOf, chatTime, timeOfDayLabel } from "./calendar";
import { callName } from "./callname";
import { chatSky, isInterior } from "./climate";
import { sceneAtMessage } from "./fork";
import { childHere, isMinor, soundsYoung } from "./minors";
import { chatPlaces, crowdHere, isPresent, placeOf } from "./scene";
import { useStore } from "../store";

/** No picture shows anyone bare (see comfy.ts); one with a child keeps off anything suggestive too. */
const clean = (settings: Settings, child: boolean): Settings => (child ? { ...settings, images: { ...settings.images, avoid: `${settings.images.avoid}, revealing clothes, cleavage, bare skin, romance, kissing` } } : settings);

const worldOf = (id?: ID): World | undefined => (id ? useStore.getState().worlds[id] : undefined);

/** Makes a library entry from a portrait or icon spec. */
export async function makeLibraryEntry(
  base: Settings,
  spec: { kind: LibraryKind; tags: string[]; label: string; prompt: string; words?: string; worldId?: ID },
  signal?: AbortSignal,
): Promise<LibraryEntry> {
  const settings = styled(base, worldOf(spec.worldId), STYLE_OF[spec.kind]);
  const { image, full } = spec.words
    ? await drawForGallery(settings, spec.kind, spec.words, signal)
    : await generateImage(settings, { kind: sizeKind(spec.kind), prompt: spec.prompt, signal });
  return {
    id: newId(),
    kind: spec.kind,
    image: await saveImage(image),
    ...(spec.kind === "location" && { backdrop: await saveImage(await makeBackdrop(full)) }),
    tags: spec.tags,
    label: spec.label,
    words: spec.words,
    worldId: spec.worldId,
    style: settings.images.style,
    createdAt: Date.now(),
  };
}

/** A short visual summary of free text, so prompts stay under the CLIP limit and free of story noise. */
async function visualize(settings: Settings, what: string, text: string, signal?: AbortSignal): Promise<string> {
  const res = await completeJSON<{ prompt: string }>({
    profile: settings.dmModel ?? settings.chatModel,
    signal,
    schemaName: "image_prompt",
    maxTokens: 400,
    temperature: 0.3,
    schema: { type: "object", properties: { prompt: { type: "string", maxLength: 600 } }, required: ["prompt"] },
    messages: [
      {
        role: "system",
        content:
          `You write prompts for an image generator. Describe ${what} as one comma-separated list of concrete visual details: ` +
          "who or what is seen, looks, clothing, pose, setting, lighting, mood. Under 50 words. No names, no story, no sounds or smells, no text in the image. " +
          "Describe things in everyday words, never by their names: a \"Terraweave Excavator's Cloak\" is \"a brown hooded work cloak\" (the word \"excavator\" draws a digging machine). " +
          "No art style, medium or quality words (photo, photorealistic, realistic, painting, digital art, 8k, detailed): the style is added separately.",
      },
      { role: "user", content: text },
    ],
  });
  return res.prompt.trim().replace(/\.$/, "");
}

/*
 * Characters, places and worlds are drawn in two parts: the language model
 * writes what to draw (`…Looks`), then the picture model draws it (`draw…`).
 * Many at once can write every prompt first and then draw them all, so the
 * graphics card changes hands once instead of for every picture.
 */

/** What a character's portrait shows: their picture words, or written by the language model from the description. */
export const characterLooks = async (settings: Settings, c: Character, signal?: AbortSignal) =>
  withPerson(
    c.picture?.trim() ? c.picture.trim().replace(/[.!?,]$/, "") : await visualize(settings, "the head and shoulders of this character", `${c.name}\n${c.description}`, signal),
    genderOf(`${c.description} ${c.personality}`),
  );

/** A portrait for a saved character, from their description. */
export async function characterPortrait(settings: Settings, c: Character, signal?: AbortSignal): Promise<string> {
  return drawCharacterPortrait(settings, c, await characterLooks(settings, c, signal), signal);
}

/** The full prompt for a head and shoulders portrait of someone who looks like `looks`. */
export const framePortrait = (looks: string) => `head and shoulders portrait, ${looks}, looking at the viewer, plain dark background, centered face`;

/** Draws a character's portrait from `looks` (see `characterLooks`), keeping it in the Gallery too. */
export async function drawCharacterPortrait(base: Settings, c: Character, looks: string, signal?: AbortSignal): Promise<string> {
  const world = worldOf(c.homes?.[0]?.worldId);
  const settings = clean(styled(base, world, "characters"), isMinor(c, world));
  const { image } = await generateImage(settings, {
    kind: "portrait",
    prompt: framePortrait(looks),
    signal,
  });
  const ref = await saveImage(image);
  addToGallery(ref, `${c.name}: ${looks}`, ["character"], settings.images.style, "portrait", c.homes?.[0]?.worldId);
  return ref;
}

/** Keeps a portrait in the Gallery too, so it can be reused (drawn for a character, or uploaded). */
export function addToGallery(image: string, label: string, tags: string[], style?: string, kind: "portrait" | "icon" = "portrait", worldId?: ID) {
  useStore.getState().saveLibraryEntry({ id: newId(), kind, image, tags, label, style, worldId, createdAt: Date.now() });
}

/** A new portrait for a crowd figure, from what the story has said about them. */
export async function crowdPortrait(settings: Settings, m: CrowdMember, world?: World, signal?: AbortSignal): Promise<string> {
  const known = [m.name, ...m.details].join(". ");
  const looks = m.details.length
    ? await visualize(settings, "the head and shoulders of this person", known, signal)
    : portraitPrompt(m.tags ?? ["man", "adult", "human", "commoner"]);
  const { image } = await generateImage(clean(styled(settings, world, "characters"), soundsYoung(known)), {
    kind: "portrait",
    prompt: framePortrait(looks),
    signal,
  });
  return saveImage(image);
}

/** What a place's picture shows, written by the language model. */
export const locationLooks = (settings: Settings, place: Location, worldText: string, signal?: AbortSignal) =>
  visualize(
    settings,
    "this place as an establishing shot with no people in focus",
    `${place.name}: ${place.description || "(no description)"}\nWorld: ${worldText.slice(0, 600)}`,
    signal,
  );

/** A picture of a place, plus the dimmed, blurred backdrop shown behind the chat. */
export async function paintLocation(
  settings: Settings,
  place: Location,
  worldText: string,
  world?: World,
  signal?: AbortSignal,
): Promise<{ image: string; backdrop: string }> {
  return drawLocation(settings, await locationLooks(settings, place, worldText, signal), world, signal);
}

/** Draws a place from `looks` (see `locationLooks`), plus its backdrop. */
export async function drawLocation(settings: Settings, looks: string, world?: World, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  const { image, full } = await generateImage(styled(settings, world, "places"), { kind: "location", prompt: `wide establishing shot, ${looks}, no people`, signal });
  const [img, bd] = await Promise.all([saveImage(image), makeBackdrop(full).then(saveImage)]);
  return { image: img, backdrop: bd };
}

/** How many messages before a moment are read to understand it. */
const LEAD_UP = 3;

/**
 * What a moment in a chat shows, written by the language model from the message
 * and the few before it: "I nod and take it" says little on its own. What
 * happens is written first, since the picture model minds the first words most.
 */
export async function momentLooks(settings: Settings, chat: Chat, message: Message, characters: Record<ID, Character>, world?: World, signal?: AbortSignal): Promise<string> {
  const at = chat.messages.findIndex((m) => m.id === message.id);
  const then = sceneAtMessage(chat, at, characters, world);
  const told = (m: Message, most: number) => `${authorName(m, characters, settings)}: ${activeText(m).slice(-most)}`;
  const before = then.messages.slice(0, -1).filter((m) => m.role !== "system" && activeText(m).trim()).slice(-LEAD_UP);
  const place = placeOf(then, world, then.currentLocationId);
  const outside = !place || !isInterior(chatPlaces(then, world), place.id);
  const sky = outside ? chatSky(then, world) : undefined;
  const story = [...before, message].map((m) => told(m, 1500)).join("\n").toLowerCase();
  const people = then.participants
    .filter(isPresent)
    .map((p) => characters[p.characterId])
    .filter(Boolean)
    // Those the story has been about come first; someone merely around needn't be in it.
    .map((c) => ({ c, named: story.includes(callName(c.name).toLowerCase()) }))
    .sort((a, b) => Number(b.named) - Number(a.named))
    .map(({ c, named }) => `- ${c.name}${named ? "" : " (in the background)"}: ${(c.picture?.trim() || c.description).slice(0, 260)}`);
  const figures = crowdHere(then).slice(0, 6).map((m) => `- ${m.name}: ${m.details.slice(-2).join("; ").slice(0, 160)}`);
  const field = (maxLength: number) => ({ type: "string", maxLength });
  // Names mean nothing to a picture model. Any that slip through become what the person is.
  const unnamed = (text: string) =>
    then.participants.filter(isPresent).reduce((s, p) => {
      const c = characters[p.characterId];
      if (!c) return s;
      const gender = genderOf(`${c.description} ${c.personality}`);
      const who = p.monster ? "the creature" : gender === "female" ? "the woman" : gender === "male" ? "the man" : "the person";
      return [c.name, callName(c.name)].reduce((t, n) => t.replace(new RegExp(`(?<!\\p{L})${n.replace(/[^\p{L}\p{N} ]/gu, ".")}(?!\\p{L})`, "giu"), who), s);
    }, text);
  const res = await completeJSON<{ happening: string; people: string; setting: string; light: string }>({
    profile: settings.dmModel ?? settings.chatModel,
    signal,
    schemaName: "moment_picture",
    maxTokens: 400,
    temperature: 0.2,
    schema: {
      type: "object",
      properties: { happening: field(260), people: field(420), setting: field(240), light: field(120) },
      required: ["happening", "people", "setting", "light"],
    },
    messages: [
      {
        role: "system",
        content: `You describe one moment of a story for an illustrator who has not read it. Draw THE MOMENT; use WHAT LED UP TO IT to know who is there, where they are, what they hold and what "it" or "there" means.
- happening: what THE MOMENT itself shows, never something from what led up to it, however striking that was: the one visible action or exchange it turns on, who does what to whom. If it shows a thing, a creature or a view, that comes first and people second. Write it in one plain sentence of at most 20 words. If the moment is mostly talk, show the speaker, their pose and expression, and what they talk over, never what is said.
- people: only the 1 to 3 people who take part in it, each with sex, age, hair, clothing and pose as short visual details, at most 15 words each, separated by ";". Leave out anyone else.
- setting: where they are at this moment and the objects that matter to it, in at most 15 words.
- light: the light and mood, in at most 6 words.
Things only remembered, told about, planned or feared are not there: never draw them. Never use names of people or places: say what they look like ("a young woman in a diving tunic"). Use everyday words for invented things. No sounds, smells, art style or quality words, and no text in the image.`,
      },
      {
        role: "user",
        content: `Place: ${place ? `${place.name}. ${place.description.slice(0, 400)}` : "unknown"}
${world ? `Time: ${timeOfDayLabel(calendarOf(world), chatTime(then, world))}${sky ? `. Weather: ${sky.weather.name}` : ""}\n` : ""}
People here:
${[...people, ...figures].join("\n") || "nobody"}

WHAT LED UP TO IT:
${before.map((m) => told(m, 350)).join("\n\n") || "(the story starts here)"}

THE MOMENT:
${told(message, 1500)}`,
      },
    ],
  });
  return [res.happening, res.people, res.setting, res.light].map((x) => unnamed(x?.trim() ?? "").replace(/[.,;]+$/, "")).filter(Boolean).join(", ");
}

/** A picture of one moment in a chat (see `momentLooks`). */
export async function pictureMoment(settings: Settings, chat: Chat, message: Message, characters: Record<ID, Character>, world?: World, signal?: AbortSignal): Promise<string> {
  const looks = await momentLooks(settings, chat, message, characters, world, signal);
  const { image } = await generateImage(clean(styled(settings, world, "scenes"), childHere(sceneAtMessage(chat, chat.messages.findIndex((m) => m.id === message.id), characters, world), characters, world)), { kind: "scene", prompt: `illustration of a scene, ${looks}`, signal });
  return saveImage(image);
}

/** A picture of a whole world (a wide vista), plus its backdrop. Places without a picture of their own fall back to it. */
export async function paintWorld(settings: Settings, world: Pick<World, "name" | "description" | "lore" | "art">, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  return drawWorld(settings, await worldLooks(settings, world, signal), world, signal);
}

/** What a world's picture shows, written by the language model. */
export const worldLooks = (settings: Settings, world: { name: string; description: string; lore: LoreEntry[] }, signal?: AbortSignal) =>
  visualize(settings, "a sweeping landscape that captures this world, no people in focus", `${world.name}: ${world.description}\n${loreOf(world).slice(0, 600)}`, signal);

/** Draws a world's vista from `looks` (see `worldLooks`), plus its backdrop. */
export async function drawWorld(settings: Settings, looks: string, world?: Pick<World, "art">, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  const { image, full } = await generateImage(styled(settings, world, "places"), { kind: "location", prompt: `epic wide landscape vista, ${looks}, no people`, signal });
  const [img, bd] = await Promise.all([saveImage(image), makeBackdrop(full).then(saveImage)]);
  return { image: img, backdrop: bd };
}

/** Your own picture for a place or world: stored at the place size, plus a backdrop from the full file. */
export async function placePictureFromFile(settings: Settings, file: Blob): Promise<{ image: string; backdrop: string }> {
  const size = settings.images.sizes.location;
  const [img, bd] = await Promise.all([resizeImage(file, size.width, size.height).then(saveImage), makeBackdrop(file).then(saveImage)]);
  return { image: img, backdrop: bd };
}

/** Draws a test picture in a style, square and small. */
export async function testStyle(settings: Settings, { style, avoid }: ArtStyle, kind: StyleKind, signal?: AbortSignal): Promise<Blob> {
  const { image } = await generateImage(
    { ...settings, images: { ...settings.images, style, avoid } },
    {
      kind: kind === "items" ? "icon" : kind === "places" ? "location" : kind === "scenes" ? "scene" : "portrait",
      prompt: STYLE_TESTS[kind],
      size: { width: 384, height: 384 },
      signal,
      ...(kind === "creatures" && { creature: { avoid: "human, person, clothes" } }),
    },
  );
  return image;
}

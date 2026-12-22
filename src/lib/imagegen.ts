/**
 * What each kind of picture shows. These turn story things (a library tag set,
 * a character sheet, a place, a moment in a chat) into prompts, run them
 * through the ComfyUI queue and store the result.
 */
import type { Character, Chat, CrowdMember, ID, LibraryEntry, LibraryKind, Location, LoreEntry, Message, Settings } from "../types";
import { generateImage } from "./comfy";
import { makeBackdrop, resizeImage, saveImage } from "./images";
import { completeJSON } from "./llm";
import { genderOf, withPerson } from "./looks";
import { activeText, authorName } from "./prompt";
import { newId } from "./defaults";
import { loreOf } from "./lore";
import { drawForGallery, sizeKind } from "./gallery";
import { portraitPrompt } from "./library";
import { isPresent } from "./scene";
import { useStore } from "../store";

/** Makes a library entry from a portrait or icon spec. */
export async function makeLibraryEntry(
  settings: Settings,
  spec: { kind: LibraryKind; tags: string[]; label: string; prompt: string; words?: string; worldId?: ID },
  signal?: AbortSignal,
): Promise<LibraryEntry> {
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
export async function drawCharacterPortrait(settings: Settings, c: Character, looks: string, signal?: AbortSignal): Promise<string> {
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
export async function crowdPortrait(settings: Settings, m: CrowdMember, signal?: AbortSignal): Promise<string> {
  const known = [m.name, ...m.details].join(". ");
  const looks = m.details.length
    ? await visualize(settings, "the head and shoulders of this person", known, signal)
    : portraitPrompt(m.tags ?? ["man", "adult", "human", "commoner"]);
  const { image } = await generateImage(settings, {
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
  signal?: AbortSignal,
): Promise<{ image: string; backdrop: string }> {
  return drawLocation(settings, await locationLooks(settings, place, worldText, signal), signal);
}

/** Draws a place from `looks` (see `locationLooks`), plus its backdrop. */
export async function drawLocation(settings: Settings, looks: string, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  const { image, full } = await generateImage(settings, { kind: "location", prompt: `wide establishing shot, ${looks}, no people`, signal });
  const [img, bd] = await Promise.all([saveImage(image), makeBackdrop(full).then(saveImage)]);
  return { image: img, backdrop: bd };
}

/** A picture of one moment in a chat: the message and who is there. */
export async function pictureMoment(
  settings: Settings,
  chat: Chat,
  message: Message,
  characters: Record<ID, Character>,
  placeText: string,
  signal?: AbortSignal,
): Promise<string> {
  const people = chat.participants
    .filter(isPresent)
    .map((p) => characters[p.characterId])
    .filter(Boolean)
    .map((c) => `${c.name}: ${c.description.slice(0, 300)}`)
    .join("\n");
  const looks = await visualize(
    settings,
    "this moment as a single illustration",
    `Place: ${placeText}\nPeople here:\n${people}\n\nThe moment (${authorName(message, characters, settings)}):\n${activeText(message).slice(0, 1500)}`,
    signal,
  );
  const { image } = await generateImage(settings, { kind: "scene", prompt: `illustration of a scene, ${looks}`, signal });
  return saveImage(image);
}

/** A picture of a whole world (a wide vista), plus its backdrop. Places without a picture of their own fall back to it. */
export async function paintWorld(settings: Settings, world: { name: string; description: string; lore: LoreEntry[] }, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  return drawWorld(settings, await worldLooks(settings, world, signal), signal);
}

/** What a world's picture shows, written by the language model. */
export const worldLooks = (settings: Settings, world: { name: string; description: string; lore: LoreEntry[] }, signal?: AbortSignal) =>
  visualize(settings, "a sweeping landscape that captures this world, no people in focus", `${world.name}: ${world.description}\n${loreOf(world).slice(0, 600)}`, signal);

/** Draws a world's vista from `looks` (see `worldLooks`), plus its backdrop. */
export async function drawWorld(settings: Settings, looks: string, signal?: AbortSignal): Promise<{ image: string; backdrop: string }> {
  const { image, full } = await generateImage(settings, { kind: "location", prompt: `epic wide landscape vista, ${looks}, no people`, signal });
  const [img, bd] = await Promise.all([saveImage(image), makeBackdrop(full).then(saveImage)]);
  return { image: img, backdrop: bd };
}

/** Your own picture for a place or world: stored at the place size, plus a backdrop from the full file. */
export async function placePictureFromFile(settings: Settings, file: Blob): Promise<{ image: string; backdrop: string }> {
  const size = settings.images.sizes.location;
  const [img, bd] = await Promise.all([resizeImage(file, size.width, size.height).then(saveImage), makeBackdrop(file).then(saveImage)]);
  return { image: img, backdrop: bd };
}

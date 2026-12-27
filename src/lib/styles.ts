/**
 * Picture style presets. Picking one fills in the style (added to every
 * prompt) and what to avoid (added to the negative prompt); both stay
 * editable. Thumbnails live in public/styles/<id>.webp.
 */
import type { ArtStyle, Settings, StyleKind, World } from "../types";

export interface StylePreset {
  id: string;
  title: string;
  style: string;
  avoid: string;
}

const MODERN = "light bulb, electric light, modern clothing, glasses";

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: "oil",
    title: "Oil painting",
    style: "oil painting, visible brushstrokes, fantasy concept art, medieval, warm muted earthy palette",
    avoid: `photograph, photo, photorealistic, 3d render, ${MODERN}`,
  },
  {
    id: "watercolor",
    title: "Watercolor storybook",
    style: "watercolor storybook illustration, soft washes, delicate ink outlines, gentle colors, paper texture, whimsical fairy tale",
    avoid: `photograph, photorealistic, 3d render, harsh contrast, ${MODERN}`,
  },
  {
    id: "sepia",
    title: "Ink & sepia",
    style: "ink and sepia wash sketch, pen hatching, aged parchment paper, an adventurer's journal drawing, monochrome brown tones",
    avoid: `photograph, photorealistic, 3d render, vivid colors, saturated, ${MODERN}`,
  },
  {
    id: "grimdark",
    title: "Grimdark",
    style: "grimdark fantasy art, heavy shadows, gritty and weathered, desaturated colors, high contrast chiaroscuro, bleak atmosphere",
    avoid: `photograph, photorealistic, cheerful, bright colors, cartoon, ${MODERN}`,
  },
  {
    id: "anime",
    title: "Anime",
    style: "anime style fantasy illustration, cel shading, clean line art, vibrant colors, expressive eyes",
    avoid: `photograph, photorealistic, 3d render, western cartoon, ${MODERN}`,
  },
  {
    id: "paperback",
    title: "70s paperback",
    style: "1970s fantasy paperback cover art, pulp illustration, airbrushed, bold saturated colors, dramatic lighting, retro",
    avoid: `photograph, photorealistic, 3d render, anime, ${MODERN}`,
  },
  {
    id: "manuscript",
    title: "Illuminated manuscript",
    style: "medieval illuminated manuscript illustration, flat colors, gold leaf, tempera on vellum, gothic, stylized figures",
    avoid: `photograph, photorealistic, 3d render, perspective depth, shading, ${MODERN}`,
  },
  {
    id: "cinematic",
    title: "Cinematic realism",
    style: "cinematic film still, photorealistic, 35mm film, natural lighting, shallow depth of field, period costume drama",
    avoid: `painting, drawing, illustration, cartoon, anime, 3d render, ${MODERN}`,
  },
  {
    id: "scifi",
    title: "Retro sci-fi",
    style: "1970s science fiction concept art, gouache painting, sleek spacecraft design, clean geometric shapes, teal and orange palette, vast scale",
    avoid: "photograph, photorealistic, 3d render, medieval, fantasy armor, castle",
  },
  {
    id: "cyberpunk",
    title: "Cyberpunk",
    style: "cyberpunk digital painting, neon lights, rain-slick reflections, magenta and cyan glow, high-tech low-life, moody night atmosphere",
    avoid: "photograph, 3d render, medieval, fantasy armor, pastoral",
  },
  {
    id: "noir",
    title: "Film noir",
    style: "1950s film noir, black and white, hard shadows, venetian blind light, cigarette smoke haze, high contrast, film grain",
    avoid: "color, vivid colors, cartoon, anime, 3d render, medieval, fantasy armor",
  },
  {
    id: "comic",
    title: "Comic book",
    style: "comic book art, bold ink outlines, flat colors, halftone shading, dynamic composition",
    avoid: "photograph, photorealistic, 3d render, speech bubble, text, panels",
  },
];

/** The kinds of picture a world can draw in a style of their own. */
export const STYLE_KINDS: { key: StyleKind; label: string }[] = [
  { key: "characters", label: "Characters" },
  { key: "creatures", label: "Creatures" },
  { key: "items", label: "Items" },
  { key: "places", label: "Places" },
  { key: "scenes", label: "Scenes" },
];

/** The style a world draws a kind of picture in: the kind's own, else the world's, else the one in Settings. */
export const styleFor = (settings: Settings, world: Pick<World, "art"> | undefined, kind: StyleKind): ArtStyle => world?.art?.[kind] ?? world?.art?.base ?? settings.images;

/** The settings with the picture style a world uses for a kind of picture: what draws only reads the settings. */
export function styled(settings: Settings, world: Pick<World, "art"> | undefined, kind: StyleKind): Settings {
  const { style, avoid } = styleFor(settings, world, kind);
  return { ...settings, images: { ...settings.images, style, avoid } };
}

/** The subject every thumbnail shows, so the styles compare fairly. */
export const STYLE_SAMPLE = "head and shoulders portrait of an adult human woman, a wandering bard with a lute on her back, looking at the viewer, plain dark background";

/** What a test of a style draws, for each kind of picture. Plain things, at home in any world. */
export const STYLE_TESTS: Record<StyleKind, string> = {
  characters: STYLE_SAMPLE,
  creatures: "portrait of a large grey wolf, a wild animal, alert, facing the viewer, plain dark background",
  items: "a single old brass lantern, one object, centered, plain dark background",
  places: "a harbor town at dusk, boats at the quay, lit windows, no people in focus",
  scenes: "illustration of a scene, two adult travellers talking beside a campfire at night, one standing, one seated",
};

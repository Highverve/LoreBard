/**
 * Picture style presets. Picking one fills in the style (added to every
 * prompt) and what to avoid (added to the negative prompt); both stay
 * editable. Thumbnails live in public/styles/<id>.webp.
 */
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
];

/** The subject every thumbnail shows, so the styles compare fairly. */
export const STYLE_SAMPLE = "head and shoulders portrait of an adult human woman, a wandering bard with a lute on her back, looking at the viewer, plain dark background";

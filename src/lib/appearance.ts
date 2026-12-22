/** How the story looks: message colours and the CSS variables the Appearance settings drive. */
import type { CSSProperties } from "react";
import type { Appearance } from "../types";

/** The gray that looks as bright as a "#rrggbb" color. */
export function grayOf(hex: string): string {
  const m = hex.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i);
  if (!m) return "#a1a1aa";
  const [r, g, b] = m.slice(1).map((x) => {
    const v = parseInt(x, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const v = Math.round((y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055) * 255);
  const h = v.toString(16).padStart(2, "0");
  return `#${h}${h}${h}`;
}

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

/** A message card: a dark ground as solid as the setting, tinted with the speaker's color. */
export function bubbleStyle(color: string, look: Appearance, right = false): CSSProperties {
  const c = look.neutralColors ? grayOf(color) : color;
  const ground = `rgb(${look.neutralColors ? "14 14 14" : "16 14 21"} / ${look.messageOpacity})`;
  // The tint fades out with the ground, so 0 leaves only the outline.
  const tint = (a: number) => `${c}${hex2(a * Math.min(1, look.messageOpacity / 0.1))}`;
  return {
    background: `linear-gradient(${right ? "225deg" : "135deg"}, ${tint(0x14)}, ${tint(0x07)} 60%, ${tint(0x04)}), ${ground}`,
    borderColor: `${c}21`,
    boxShadow: `0 12px 30px -26px ${c}80, inset 0 1px 0 ${c}12`,
  };
}

/** Put on whatever holds the messages, with `storyClass`. */
export const storyVars = (look: Appearance) =>
  ({
    "--story-size": `${look.textSize}px`,
    "--story-font": look.font === "sans" ? "var(--font-sans)" : "var(--font-serif)",
  }) as CSSProperties;

export const storyClass = (look: Appearance) => (look.neutralColors ? "neutral-story" : "");

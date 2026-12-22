/**
 * The weather behind the story: a small particle engine on one canvas. Each
 * effect has its own behavior (how things fall, drift, sway or glow); a
 * weather type's look tunes it with a few numbers (see WeatherLook).
 */
import type { WeatherEffect, WeatherLook } from "../types";

type Shape = "streak" | "soft" | "glow" | "leaf" | "none";

interface Behavior {
  label: string;
  shape: Shape;
  /** Particles per million square pixels. */
  count: number;
  /** Pixels a second. */
  speed: number;
  size: number;
  /** Degrees off straight down that it leans by itself (90 = sideways, 180 = up). */
  lean: number;
  /** Side to side drift, in pixels. */
  sway: number;
  alpha: number;
  color: string;
  /** Big slow patches of mist or cloud. */
  patches?: number;
  patchColor?: string;
}

export const BEHAVIORS: Record<WeatherEffect, Behavior> = {
  none: { label: "Nothing (no sky)", shape: "none", count: 0, speed: 0, size: 0, lean: 0, sway: 0, alpha: 0, color: "#a8a29a" },
  clear: { label: "Nothing (clear sky)", shape: "none", count: 0, speed: 0, size: 0, lean: 0, sway: 0, alpha: 0, color: "#ffffff" },
  clouds: { label: "Clouds", shape: "none", count: 0, speed: 14, size: 1, lean: 90, sway: 0, alpha: 0, color: "#aab4c4", patches: 6, patchColor: "#aab4c4" },
  fog: { label: "Mist", shape: "none", count: 0, speed: 9, size: 1, lean: 90, sway: 0, alpha: 0, color: "#c9d2dc", patches: 11, patchColor: "#c9d2dc" },
  rain: { label: "Rain", shape: "streak", count: 165, speed: 900, size: 1, lean: 0, sway: 0, alpha: 0.42, color: "#b9d2ee" },
  storm: { label: "Storm", shape: "streak", count: 210, speed: 1150, size: 1.15, lean: 0, sway: 0, alpha: 0.36, color: "#b4c8e6" },
  snow: { label: "Snow", shape: "soft", count: 135, speed: 62, size: 2.6, lean: 0, sway: 22, alpha: 0.75, color: "#f4f8ff" },
  hail: { label: "Hail", shape: "soft", count: 60, speed: 780, size: 2, lean: 0, sway: 0, alpha: 0.7, color: "#e8f1fb" },
  dust: { label: "Dust", shape: "soft", count: 190, speed: 330, size: 1.5, lean: 84, sway: 14, alpha: 0.5, color: "#d9b27a", patches: 5, patchColor: "#b98f58" },
  ash: { label: "Ash", shape: "soft", count: 115, speed: 34, size: 2.1, lean: 0, sway: 26, alpha: 0.55, color: "#a9a5a0" },
  embers: { label: "Embers", shape: "glow", count: 75, speed: 52, size: 1.9, lean: 180, sway: 20, alpha: 0.9, color: "#ff9a4a" },
  leaves: { label: "Leaves on the wind", shape: "leaf", count: 30, speed: 190, size: 4.2, lean: 72, sway: 34, alpha: 0.6, color: "#c08a4e" },
  motes: { label: "Glowing motes", shape: "glow", count: 65, speed: 12, size: 2, lean: 180, sway: 34, alpha: 0.85, color: "#b9a2ff" },
  heat: { label: "Heat", shape: "none", count: 0, speed: 16, size: 1, lean: 180, sway: 0, alpha: 0, color: "#ffb35c", patches: 6, patchColor: "#ff9d4a" },
};

/** Whether there is anything to draw. */
export const hasScene = (look: WeatherLook) => {
  const b = BEHAVIORS[look.effect] ?? BEHAVIORS.clear;
  return look.amount > 0 && (b.count > 0 || !!b.patches) ? true : look.haze > 0 || look.flashes > 0;
};

interface Particle {
  x: number;
  y: number;
  /** 0 far to 1 near: near ones are bigger, faster and clearer. */
  z: number;
  /** Its own difference in speed, -1 to 1. */
  own: number;
  phase: number;
}
interface Patch {
  x: number;
  y: number;
  r: number;
  speed: number;
  alpha: number;
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "ffffff", 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(",")},${a})`;

/** A soft round spot, drawn once and stamped from then on. */
function spot(color: string, size: number, core: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  const fill = g.createRadialGradient(r, r, 0, r, r, r);
  fill.addColorStop(0, rgba(color, 1));
  fill.addColorStop(core, rgba(color, core > 0.3 ? 0.9 : 0.75));
  fill.addColorStop(1, rgba(color, 0));
  g.fillStyle = fill;
  g.fillRect(0, 0, size, size);
  return c;
}

/**
 * How sharp and how often it's drawn. Every frame makes the page put the whole
 * story together again, so this is kept to what the eye needs: mist and cloud
 * barely move and have no edges, rain and snow want a little more.
 */
const detail = (b: Behavior) => (b.shape === "none" ? { scale: 0.25, fps: 12 } : b.speed > 150 ? { scale: 0.6, fps: 30 } : { scale: 0.6, fps: 24 });

/** Runs a look on a canvas until stopped. */
export function runWeather(canvas: HTMLCanvasElement, look: WeatherLook): () => void {
  const ctx = canvas.getContext("2d");
  const b = BEHAVIORS[look.effect] ?? BEHAVIORS.clear;
  if (!ctx) return () => {};
  const color = look.color ?? b.color;
  const patchColor = look.color ?? b.patchColor ?? b.color;
  const uneven = Math.max(0, look.variability);
  const sprite = b.shape === "soft" ? spot(color, 24, 0.45) : b.shape === "glow" ? spot(color, 40, 0.18) : null;
  const mist = b.patches || look.haze > 0 ? spot(patchColor, 256, 0.25) : null;

  let w = 0;
  let h = 0;
  let particles: Particle[] = [];
  let patches: Patch[] = [];
  const { scale, fps } = detail(b);
  let frame = 0;
  // How long the page takes to show a frame with new weather in it, on average. When that's long, it's drawn less often.
  let cost = 8;
  let drew = 0;
  let last = 0;
  let clock = Math.random() * 1000;
  let flash = 0;
  let nextFlash = 3 + Math.random() * 8;

  const resize = () => {
    const box = canvas.getBoundingClientRect();
    // The page may be scaled or sliding in; the layout size is what counts.
    const nw = canvas.clientWidth || Math.round(box.width);
    const nh = canvas.clientHeight || Math.round(box.height);
    if (!nw || !nh || (nw === w && nh === h)) return;
    for (const p of particles) {
      p.x *= nw / (w || nw);
      p.y *= nh / (h || nh);
    }
    w = nw;
    h = nh;
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    // Small panes (the editor's preview) still need enough to see.
    const area = Math.max(0.16, (w * h) / 1e6);
    const want = Math.min(900, Math.round(b.count * look.amount * area));
    while (particles.length < want) particles.push({ x: Math.random() * w, y: Math.random() * h, z: Math.random(), own: Math.random() * 2 - 1, phase: Math.random() * 6.28 });
    particles.length = want;
    const mists = Math.min(24, Math.round((b.patches ?? 0) * look.amount + look.haze * 5));
    patches = Array.from({ length: mists }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: (0.35 + Math.random() * 0.4) * Math.max(w, h) * 0.6 * Math.max(0.3, look.size),
      speed: 0.5 + Math.random(),
      alpha: 0.05 + Math.random() * 0.07,
    }));
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    if (drew) cost += (Math.min(60, now - drew) - cost) * 0.1;
    drew = 0;
    if (now - last < 1000 / (cost > 18 ? fps * 0.7 : fps) - 2) return;
    drew = now;
    const dt = Math.min(0.1, (now - (last || now)) / 1000);
    last = now;
    clock += dt;
    if (!w || !h) return;
    // Gusts: a slow, uneven rise and fall shared by everything.
    const gust = (Math.sin(clock * 0.37) + Math.sin(clock * 0.83 + 2) * 0.6 + Math.sin(clock * 0.13 + 5)) / 2.6;
    const up = b.lean > 135;
    const lean = ((b.lean + (up ? -look.angle : look.angle) + gust * uneven * 10) * Math.PI) / 180;
    const pace = b.speed * look.speed * (1 + gust * uneven * 0.3);
    const vx = Math.sin(lean) * pace;
    const vy = Math.cos(lean) * pace;

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    if (look.haze > 0) {
      ctx.fillStyle = rgba(patchColor, look.haze * 0.16);
      ctx.fillRect(0, 0, w, h);
    }
    if (mist && patches.length) {
      for (const m of patches) {
        // Mist that only comes with rain or snow drifts at its own pace.
        const drift = b.patches ? pace : 12 * look.speed;
        m.x += Math.sin(lean) * drift * m.speed * dt + (b.patches ? 0 : drift * 0.5 * dt);
        if (b.lean !== 90) m.y += Math.cos(lean) * Math.min(drift, 20) * m.speed * dt;
        if (m.x - m.r > w) m.x = -m.r;
        else if (m.x + m.r < 0) m.x = w + m.r;
        if (m.y - m.r > h) m.y = -m.r;
        else if (m.y + m.r < 0) m.y = h + m.r;
        ctx.globalAlpha = m.alpha * (1 + 0.35 * Math.sin(clock * 0.2 * m.speed + m.r));
        // Wider than tall, as cloud is.
        ctx.drawImage(mist, m.x - m.r, m.y - m.r * 0.55, m.r * 2, m.r * 1.1);
      }
      ctx.globalAlpha = 1;
    }

    // Moves a particle and brings it back in on the other side.
    const step = (p: Particle) => {
      const own = (0.55 + p.z * 0.6) * (1 + p.own * uneven * 0.35);
      p.x += vx * own * dt;
      p.y += vy * own * dt;
      const edge = 40;
      if (p.y > h + edge) (p.y = -edge * Math.random()), (p.x = Math.random() * (w + edge * 2) - edge);
      else if (p.y < -edge) (p.y = h + edge * Math.random()), (p.x = Math.random() * w);
      if (p.x > w + edge) p.x = -edge;
      else if (p.x < -edge) p.x = w + edge;
      return own;
    };
    const swayOf = (p: Particle) => (b.sway ? Math.sin(clock * (0.5 + p.z * 0.7) + p.phase) * b.sway * (0.3 + uneven) : 0);

    if (b.shape === "streak") {
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      // Three depths, each drawn in one go.
      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        for (const p of particles) {
          if (Math.min(2, Math.floor(p.z * 3)) !== layer) continue;
          const own = step(p);
          const len = 0.018 * own * look.size * b.size;
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - vx * len, p.y - vy * len);
        }
        ctx.globalAlpha = b.alpha * (0.45 + layer * 0.27);
        ctx.lineWidth = (0.6 + layer * 0.35) * look.size * b.size;
        ctx.stroke();
      }
    } else if (sprite) {
      if (b.shape === "glow") ctx.globalCompositeOperation = "lighter";
      for (const p of particles) {
        step(p);
        const glow = b.shape === "glow";
        const r = b.size * look.size * (0.5 + p.z) * (glow ? 3.2 : 1.25);
        const twinkle = glow ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * (0.8 + p.z) + p.phase * 3)) : 1;
        ctx.globalAlpha = Math.min(1, b.alpha * (0.35 + p.z * 0.65) * twinkle);
        ctx.drawImage(sprite, p.x + swayOf(p) - r, p.y - r, r * 2, r * 2);
      }
    } else if (b.shape === "leaf") {
      ctx.fillStyle = color;
      for (const p of particles) {
        step(p);
        const r = b.size * look.size * (0.6 + p.z * 0.7);
        const y = p.y + swayOf(p);
        ctx.globalAlpha = b.alpha * (0.4 + p.z * 0.6);
        ctx.beginPath();
        // Tumbling: it turns as it flies, and shows its edge and its face by turns.
        ctx.ellipse(p.x, y, r, r * (0.15 + 0.4 * Math.abs(Math.sin(clock * 2.2 + p.phase))), clock * (0.8 + p.own) + p.phase, 0, 6.29);
        ctx.fill();
      }
    }

    if (look.flashes > 0) {
      nextFlash -= dt;
      if (nextFlash <= 0) {
        flash = 0.12 + Math.random() * 0.14;
        // Now and then a second flicker right after the first.
        nextFlash = Math.random() < 0.35 ? 0.18 : (4 + Math.random() * 16) / Math.max(0.1, look.flashes);
      }
      if (flash > 0.004) {
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = flash;
        ctx.fillStyle = "#dfe8ff";
        ctx.fillRect(0, 0, w, h);
        flash *= Math.exp(-dt * 6);
      }
    }
  };

  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(canvas);
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
  };
}

import { useEffect, useRef, useState } from "react";

const CAN_BLUR = typeof CanvasRenderingContext2D !== "undefined" && "filter" in CanvasRenderingContext2D.prototype;

/**
 * A place's picture filling its parent, blurred once and kept that way. A CSS
 * blur would be worked out again on every frame anything over it moves, which
 * with weather is all the time.
 */
export function Backdrop({ src, blur }: { src: string; blur: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const baked = blur > 0 && CAN_BLUR;

  useEffect(() => {
    if (!baked) return;
    let live = true;
    const i = new Image();
    i.onload = () => live && setImg(i);
    i.src = src;
    return () => void (live = false);
  }, [src, baked]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !img || !baked) return;
    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const ctx = canvas.getContext("2d");
      if (!w || !h || !ctx) return;
      // Blurred detail doesn't need every pixel.
      const s = blur >= 3 ? 0.5 : 1;
      canvas.width = Math.round(w * s);
      canvas.height = Math.round(h * s);
      ctx.filter = `blur(${blur * s}px)`;
      // Like background-size: cover, and a little past the edges so the blur doesn't fade them.
      const fit = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight) * (1 + (4 * blur * s) / Math.min(canvas.width, canvas.height));
      const iw = img.naturalWidth * fit;
      const ih = img.naturalHeight * fit;
      ctx.drawImage(img, (canvas.width - iw) / 2, (canvas.height - ih) / 2, iw, ih);
    };
    draw();
    let timer = 0;
    const watch = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(draw, 120);
    });
    watch.observe(canvas);
    return () => {
      clearTimeout(timer);
      watch.disconnect();
    };
  }, [img, blur, baked]);

  if (baked) return <canvas ref={ref} className="absolute inset-0 size-full" />;
  return <div className="absolute -inset-8 bg-cover bg-center" style={{ backgroundImage: `url(${src})`, filter: blur > 0 ? `blur(${blur}px)` : undefined }} />;
}

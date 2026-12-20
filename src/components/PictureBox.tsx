import { useRef, useState } from "react";
import { ImagePlus, Loader2, Paintbrush, Trash2, Upload } from "lucide-react";
import { useImage } from "../lib/images";
import { useStore } from "../store";

/**
 * A square picture with paint / upload / remove on hover. With no picture of
 * its own it can show an inherited one (a parent place's), dimmed and labeled.
 */
export function PictureBox({
  image,
  inherited,
  inheritedFrom,
  busy,
  size = 112,
  onPaint,
  onUpload,
  onRemove,
}: {
  image?: string;
  inherited?: string;
  inheritedFrom?: string;
  busy?: boolean;
  size?: number;
  onPaint: () => void;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const own = useImage(image);
  const parent = useImage(image ? undefined : inherited);
  const url = own ?? parent;
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const file = useRef<HTMLInputElement>(null);
  const [zoom, setZoom] = useState(false);
  // Three 24px buttons need about 80px across.
  const compact = size < 90;

  return (
    <div className="group relative shrink-0" style={{ width: size, height: size }}>
      <div className="absolute inset-0 overflow-hidden rounded-xl bg-ink-950/60 ring-1 ring-white/8">
        {url ? (
          <img
            src={url}
            alt=""
            onClick={() => own && setZoom(true)}
            className={`size-full object-cover ${own ? "cursor-zoom-in" : "opacity-45 grayscale-[40%]"}`}
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted/60">
            <ImagePlus size={22} />
          </div>
        )}
        {!own && parent && inheritedFrom && (
          <div
            className="absolute inset-x-0 bottom-0 truncate bg-ink-950/80 px-1.5 py-0.5 text-center text-[10px] text-muted"
            title={`Using ${inheritedFrom}'s picture`}
          >
            from {inheritedFrom}
          </div>
        )}
        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-ink-950/70 text-[11px] text-muted">
            <Loader2 size={18} className="animate-spin text-ember" /> Painting…
          </div>
        )}
      </div>
      {!busy && (
        // Small boxes can't fit the buttons inside, so they sit in a row just below it
        // (the top padding bridges the gap, so moving the mouse over doesn't lose the hover).
        <div className={`absolute z-10 hidden group-hover:flex ${compact ? "top-full left-1/2 -translate-x-1/2 pt-1" : "top-1 right-1"}`}>
          <div className={`flex gap-0.5 rounded-lg bg-ink-950/90 p-0.5 ${compact ? "shadow-lg ring-1 ring-white/10" : ""}`}>
            {imagesOn && (
              <button className="icon-btn size-6" title={image ? "Paint again" : "Paint"} onClick={onPaint}>
                <Paintbrush size={12} />
              </button>
            )}
            <button className="icon-btn size-6" title="Upload a picture" onClick={() => file.current?.click()}>
              <Upload size={12} />
            </button>
            {image && (
              <button className="icon-btn size-6" title="Remove the picture" onClick={onRemove}>
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUpload(f);
          e.target.value = "";
        }}
      />
      {zoom && own && (
        <div className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/85 p-8" onClick={() => setZoom(false)}>
          <img src={own} alt="" className="max-h-full max-w-full rounded-xl shadow-2xl" />
        </div>
      )}
    </div>
  );
}

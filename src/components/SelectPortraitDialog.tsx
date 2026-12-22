import { useRef } from "react";
import { Loader2, Paintbrush, Upload, X } from "lucide-react";
import { useStore } from "../store";
import { resizeImage, saveImage } from "../lib/images";
import { Avatar } from "./Avatar";
import { addToGallery } from "../lib/imagegen";
import { Modal, PortraitGrid } from "./PortraitGrid";

/**
 * Choose a character's portrait: any library portrait (filterable), your own
 * picture, or a new one drawn from their description.
 */
export function SelectPortraitDialog({
  open,
  name,
  color,
  current,
  drawing,
  worldId,
  onPick,
  onDraw,
  onClose,
}: {
  open: boolean;
  name: string;
  color: string;
  /** The world the character lives in, kept on an uploaded portrait in the Gallery. */
  worldId?: string;
  current?: string;
  drawing: boolean;
  onPick: (ref: string | undefined) => void;
  onDraw: () => void;
  onClose: () => void;
}) {
  const imagesOn = useStore((s) => s.settings.images.enabled);
  const file = useRef<HTMLInputElement>(null);
  const pick = (ref: string | undefined) => {
    onPick(ref);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose}>
      <header className="flex items-center gap-3 border-b border-white/5 p-4">
        <Avatar name={name || "?"} color={color} src={current} size={44} />
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg text-parchment">Select portrait</div>
          <div className="truncate text-xs text-muted">for {name || "this character"}</div>
        </div>
        <button className="icon-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </header>

      <div className="flex flex-wrap gap-2 border-b border-white/5 px-4 py-3">
        <button className="btn-ghost" onClick={() => file.current?.click()}>
          <Upload size={14} /> Upload my own
        </button>
        {imagesOn && (
          <button
            className="btn-ghost"
            disabled={drawing}
            title="Draw a portrait from the character's description"
            onClick={() => {
              onDraw();
              onClose();
            }}
          >
            {drawing ? <Loader2 size={14} className="animate-spin" /> : <Paintbrush size={14} />}
            {drawing ? "Drawing…" : "Draw from description"}
          </button>
        )}
        {current && (
          <button className="btn-ghost" onClick={() => pick(undefined)}>
            No portrait
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const size = useStore.getState().settings.images.sizes.portrait;
            const ref = await saveImage(await resizeImage(f, size.width, size.height));
            // Also keep it in the Gallery, so it can be picked again.
            addToGallery(ref, `${name || "Character"}: uploaded portrait (${f.name.replace(/\.[^.]+$/, "")})`, ["uploaded"], undefined, "portrait", worldId);
            pick(ref);
          }}
        />
      </div>

      <PortraitGrid selected={current} onPick={(e) => pick(e.image)} />
    </Modal>
  );
}

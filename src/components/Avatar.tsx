import { useImage } from "../lib/images";

export function Avatar({ name, color, src, size = 36 }: { name: string; color: string; src?: string; size?: number }) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const url = useImage(src);
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-full font-display font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `radial-gradient(circle at 30% 25%, ${color}55, ${color}18 70%)`,
        boxShadow: `0 0 0 1px ${color}55, 0 0 18px -6px ${color}`,
        color,
      }}
    >
      {url ? (
        <img src={url} alt={name} className="size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center">{initial}</span>
      )}
    </div>
  );
}

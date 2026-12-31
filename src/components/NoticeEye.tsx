import { Eye, EyeOff, View } from "lucide-react";
import type { Notice } from "../types";

const LOOKS: Record<Notice, { icon: typeof Eye; cls: string; title: string }> = {
  unaware: { icon: EyeOff, cls: "text-emerald-300", title: "Hasn't noticed you" },
  suspicious: { icon: View, cls: "text-amber-300", title: "Suspicious" },
  aware: { icon: Eye, cls: "text-zinc-400", title: "Aware of you" },
};

/** Whether they have noticed you. */
export function NoticeEye({ now, size = 13 }: { now: Notice; size?: number }) {
  const { icon: Icon, cls, title } = LOOKS[now];
  return (
    <span className={`inline-flex shrink-0 ${cls}`} title={title} aria-label={title}>
      <Icon size={size} />
    </span>
  );
}

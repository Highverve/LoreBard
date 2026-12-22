import { motion } from "motion/react";
import { PartyPopper } from "lucide-react";
import type { HolidayEvent } from "../lib/culture";

/** A holiday is kept here today. */
export function HolidayCard({ event: e, fresh }: { event: HolidayEvent; fresh: boolean }) {
  return (
    <motion.div
      data-holiday={e.holidayId}
      initial={fresh ? { opacity: 0, y: 8, scale: 0.97 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="mt-2 flex w-fit max-w-md items-center gap-3 rounded-2xl border border-ember/25 bg-ink-950/60 bg-linear-to-r from-ember/12 to-transparent to-65% px-4 py-3 text-left font-sans"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ember/15 text-ember">
        <PartyPopper size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-muted">{e.days > 1 ? `Holiday · day ${e.nth} of ${e.days}` : "Holiday · today"}</div>
        <div className="font-display text-lg leading-tight text-parchment">{e.name}</div>
        {e.about && <div className="mt-0.5 text-xs text-parchment/65">{e.about}</div>}
      </div>
    </motion.div>
  );
}

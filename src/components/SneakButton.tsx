import { useMemo } from "react";
import { EyeOff } from "lucide-react";
import type { Chat } from "../types";
import { awarenessOf } from "../lib/awareness";
import { fightOf } from "../lib/combat";
import { startSneaking, stopSneaking } from "../lib/engine";
import { crowdHere } from "../lib/scene";

/** Starts and stops sneaking, alone or with the group. */
export function SneakButton({ chat, busy, onAct }: { chat: Chat; busy: boolean; onAct: () => void }) {
  const now = useMemo(() => awarenessOf(chat), [chat]);
  if (!chat.playerCharacterId || fightOf(chat)) return null;
  const on = now.sneaking;
  const others = chat.participants.some((p) => p.status === "group" && p.characterId !== chat.playerCharacterId);
  const here = [...chat.participants.filter((p) => p.status === "scene").map((p) => p.characterId), ...crowdHere(chat).map((m) => m.id)];
  const go = (group: boolean) => {
    onAct();
    void startSneaking(chat.id, group);
  };
  const wait = now.tried ? "Do something first" : undefined;
  return (
    <span className="inline-flex items-center">
      <button className={`btn-ghost px-2 py-1 text-xs ${on ? "text-emerald-300" : ""}`} aria-pressed={!!on} disabled={busy || (!on && now.tried)} title={on ? "Stop sneaking" : (wait ?? "Dexterity against the Wisdom of everyone here")} onClick={() => (on ? (onAct(), stopSneaking(chat.id)) : go(false))}>
        <EyeOff size={13} /> {on ? "Sneaking" : "Sneak"}
      </button>
      {on && here.some((x) => now.of(x) !== "unaware") && (
        <button className="btn-ghost px-2 py-1 text-xs" disabled={busy || now.tried} title={wait ?? "Roll again against everyone here"} onClick={() => go(on.group)}>
          Hide again
        </button>
      )}
      {on && others && (
        <button className="btn-ghost px-2 py-1 text-xs" disabled={busy || now.tried} title={wait ?? (on.group ? "Go on alone" : "Bring the group along: the worst sneaker counts")} onClick={() => go(!on.group)}>
          {on.group ? "Group" : "Alone"}
        </button>
      )}
    </span>
  );
}

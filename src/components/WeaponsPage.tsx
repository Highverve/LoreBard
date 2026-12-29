import { Plus, RotateCcw } from "lucide-react";
import type { WeaponKind, World } from "../types";
import { newId } from "../lib/defaults";
import { attributeOf, attributesOf, rulesOf } from "../lib/rules";
import { weaponKindsOf } from "../lib/weapons";
import { ConfirmButton, DeleteIcon } from "./form";
import { changeRules } from "./RulesView";

/** A world's kinds of weapons, and the attributes each is wielded with (the best of them). */
export function WeaponsPage({ world }: { world: World }) {
  const rules = rulesOf(world);
  const all = weaponKindsOf(rules);
  const change = (fn: (l: WeaponKind[]) => WeaponKind[]) => changeRules(world.id, (r) => ({ ...r, weaponKinds: fn(weaponKindsOf(r)) }));
  const update = (key: string, p: Partial<WeaponKind>) => change((l) => l.map((k) => (k.key === key ? { ...k, ...p } : k)));
  return (
    <div className="space-y-2">
      {all.map((k) => {
        // The built-in ones speak of the classic six, which a world's own attributes stand in for.
        const by = new Set(k.abilities.map((a) => attributeOf(a, rules)?.key ?? a));
        return (
          <div key={k.key} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-ink-950/30 px-4 py-2.5">
            <input className="field w-48" aria-label="Weapon type" value={k.name} onChange={(e) => update(k.key, { name: e.target.value })} />
            <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {attributesOf(rules).map((a) => (
                <button key={a.key} aria-pressed={by.has(a.key)} onClick={() => update(k.key, { abilities: by.has(a.key) ? [...by].filter((x) => x !== a.key) : [...by, a.key] })} disabled={by.has(a.key) && by.size === 1} className={`rounded-full border px-2.5 py-0.5 text-xs transition ${by.has(a.key) ? "border-ember/30 bg-ember/10 text-ember" : "border-white/8 text-muted hover:text-parchment"}`}>
                  {a.name}
                </button>
              ))}
            </div>
            {all.length > 1 && <DeleteIcon onConfirm={() => change((l) => l.filter((x) => x.key !== k.key))} />}
          </div>
        );
      })}
      <div className="flex gap-2">
        <button className="btn-ghost" onClick={() => change((l) => [...l, { key: `weapon_${newId().slice(0, 8)}`, name: "New type", abilities: [attributeOf("dex", rules)?.key ?? "dex"] }])}>
          <Plus size={14} /> Type
        </button>
        {!!rules.weaponKinds?.length && (
          <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, weaponKinds: undefined }))} confirmLabel="Click again to reset">
            <RotateCcw size={13} /> Reset
          </ConfirmButton>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { Plus, RotateCcw, UsersRound } from "lucide-react";
import type { CrowdRole, ID, World } from "../types";
import { DEFAULT_ROLES, newRole, rolesOf } from "../lib/crowdroles";
import { rulesOf } from "../lib/rules";
import { RuleCard, changeRules } from "./RulesView";
import { ConfirmButton, Field } from "./form";

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** The roles of a world's background figures. The one without words is for everyone else, and stays. */
export function CrowdPage({ world }: { world: World }) {
  const [open, setOpen] = useState<ID | null>(null);
  const roles = rolesOf(rulesOf(world));
  const save = (fn: (l: CrowdRole[]) => CrowdRole[]) => changeRules(world.id, (r) => ({ ...r, crowdRoles: fn(rolesOf(r)) }));
  const update = (id: ID, p: Partial<CrowdRole>) => save((l) => l.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const rest = roles.find((r) => !r.words.length)?.id;
  return (
    <div className="space-y-2">
      <div className="flex items-center">
        <h2 className="label">Crowd roles</h2>
        <span className="ml-auto flex gap-2">
          {JSON.stringify(roles) !== JSON.stringify(DEFAULT_ROLES) && (
            <ConfirmButton onConfirm={() => changeRules(world.id, (r) => ({ ...r, crowdRoles: undefined }))} confirmLabel="Click again to go back to the usual">
              <RotateCcw size={13} /> The usual
            </ConfirmButton>
          )}
          <button
            className="btn-ghost"
            onClick={() => {
              const r = { ...newRole(), words: ["new role"] };
              save((l) => [r, ...l]);
              setOpen(r.id);
            }}
          >
            <Plus size={14} /> Role
          </button>
        </span>
      </div>
      {roles.map((r) => (
        <RuleCard
          key={r.id}
          open={open === r.id}
          onToggle={() => setOpen(open === r.id ? null : r.id)}
          icon={<UsersRound size={15} />}
          name={r.name}
          line={`Watchfulness ${signed(r.watch)} · ${r.id === rest ? "Everyone else" : r.words.join(", ")}`}
          onDelete={r.id === rest ? undefined : () => save((l) => l.filter((x) => x.id !== r.id))}
        >
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Name" className="w-52">
              <input className="field" value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} />
            </Field>
            <Field label="Watchfulness" className="w-32">
              <input className="field" type="number" min={-20} max={20} value={r.watch} onChange={(e) => update(r.id, { watch: Math.max(-20, Math.min(20, Math.round(Number(e.target.value) || 0))) })} />
            </Field>
            {r.id !== rest && <WordsField key={r.id} role={r} onChange={(words) => update(r.id, { words })} />}
          </div>
        </RuleCard>
      ))}
    </div>
  );
}

/** Kept as typed until you leave it, so a comma can be written. Emptied, it goes back to what it was. */
function WordsField({ role, onChange }: { role: CrowdRole; onChange: (words: string[]) => void }) {
  const [text, setText] = useState(role.words.join(", "));
  const done = () => {
    const words = [...new Set(text.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean))];
    if (words.length && words.join() !== role.words.join()) onChange(words);
    setText((words.length ? words : role.words).join(", "));
  };
  return (
    <Field label="Called" className="min-w-64 flex-1">
      <input className="field" value={text} placeholder="guard, sentry" onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && done()} />
    </Field>
  );
}

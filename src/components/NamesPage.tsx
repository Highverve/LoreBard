import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, Dices, GripVertical, Plus, Signature, X } from "lucide-react";
import type { ID, NamePart, NamePartKind, NameType, World } from "../types";
import { useStore } from "../store";
import { newId } from "../lib/defaults";
import { NAMING } from "../lib/worldgen";
import { NUMBER_FORMATS, PARTS, PART_KINDS, STRUCTURES, WEIGHTS, blankNameType, generateNameTypes, isUsable, listOf, namesAt, rollNumber, sampleNames, structureOf } from "../lib/names";
import { MakeBar, PlaceTags, placeNames, useCultureRun } from "./cultureParts";
import type { CultureRunner } from "./HistoryPage";
import { moved } from "./Sortable";
import { DeleteIcon, Field, TextArea } from "./form";

/** The Names page of the Characters tab: the kinds of names a world's people have, where, and how often. */
export function NamesPage({ world }: { world: World }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const names = world.names ?? [];
  const run = useCultureRun();
  const [open, setOpen] = useState<ID | null>(null);
  const add = (made: NameType[]) => {
    const w = useStore.getState().worlds[world.id];
    if (w) saveWorld({ ...w, names: [...(w.names ?? []), ...made] });
  };
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <MakeBar
        run={run}
        title="Names"
        line={names.length ? `${names.length} ${names.length === 1 ? "kind" : "kinds"} of names` : "None set"}
        note={names.length ? "Everyone new is named by these: generated characters, and people met in adventures." : `Until there are some, names follow the world's overall style${world.feel?.naming ? ` (${world.feel.naming})` : ""}, first name and last name.`}
        many={{ label: names.length ? "Generate 2 more" : "Generate 4 kinds", count: names.length ? 2 : 4 }}
        placeholder="An idea: desert nobles with long titles…"
        onMake={(count, idea) =>
          run.start("Deciding how people are named…", async (signal) => {
            const made = await generateNameTypes({ settings, world: useStore.getState().worlds[world.id], count, idea, signal });
            if (signal.aborted) return;
            add(made);
            if (count === 1 && made[0]) setOpen(made[0].id);
          })
        }
        addLabel="Kind of name"
        onAdd={() => {
          const t = blankNameType();
          add([t]);
          setOpen(t.id);
        }}
      />
      <NameCards world={world} run={run} open={open} setOpen={setOpen} />
    </div>
  );
}

/** The kinds of names with their own state, for the world generator. */
export function NameList({ world, run }: { world: World; run: CultureRunner }) {
  const [open, setOpen] = useState<ID | null>(null);
  return <NameCards world={world} run={run} open={open} setOpen={setOpen} />;
}

/** How many of the people where it's used have this kind of name, in percent. */
function share(world: World, t: NameType) {
  const here = t.placeIds?.find((id) => world.locations.some((l) => l.id === id));
  const peers = namesAt(world.names, world.locations, here);
  const total = peers.reduce((n, x) => n + x.weight, 0);
  return peers.some((x) => x.id === t.id) && total ? Math.max(1, Math.round((t.weight / total) * 100)) : 0;
}

function NameCards({ world, run, open, setOpen }: { world: World; run: CultureRunner; open: ID | null; setOpen: (id: ID | null) => void }) {
  const saveWorld = useStore((s) => s.saveWorld);
  const settings = useStore((s) => s.settings);
  const [trying, setTrying] = useState<ID | null>(null);
  // Always onto the world as it is by then: a card can be edited while names are being written.
  const change = (fn: (l: NameType[]) => NameType[]) => {
    const w = useStore.getState().worlds[world.id];
    if (!w) return;
    const names = fn(w.names ?? []);
    saveWorld({ ...w, names: names.length ? names : undefined, updatedAt: Date.now() });
  };
  const update = (id: ID, patch: Partial<NameType>) => change((l) => l.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const sample = (t: NameType) => {
    setTrying(t.id);
    void run
      .start(`Trying ${t.name || "names"}…`, async (signal) => {
        const samples = await sampleNames(settings, world, t, signal);
        if (!signal.aborted) update(t.id, { samples });
      })
      .finally(() => setTrying(null));
  };
  return (
    <div className="space-y-2">
      {(world.names ?? []).map((t) => {
        const pct = share(world, t);
        const nameless = !isUsable(t);
        return (
          <section key={t.id} className={`rounded-2xl border bg-ink-950/30 ${open === t.id ? "border-ember/25" : "border-white/5"}`}>
            <div className="flex items-center">
              <button className="flex min-w-0 flex-1 items-center gap-3 py-3 pr-1 pl-4 text-left" onClick={() => setOpen(open === t.id ? null : t.id)}>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-muted">
                  <Signature size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-lg leading-tight text-parchment">{t.name || "Unnamed"}</span>
                  <span className="block truncate text-xs text-muted">
                    {t.parts.map((p) => (p.kind === "word" ? listOf(p.text).join("/") || "…" : PARTS[p.kind].label)).join(" ")} · {placeNames(world, t.placeIds) || "Everywhere"}
                    {t.who?.trim() ? ` · Only ${t.who.trim()}` : ""}
                  </span>
                  {!!t.samples?.length && <span className="mt-1 block truncate text-sm text-parchment/75">{t.samples.join(", ")}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted tabular-nums" title="How many of the people there have such a name">{pct ? `${pct}%` : "unused"}</span>
                <ChevronDown size={15} className={`shrink-0 text-muted transition ${open === t.id ? "rotate-180" : ""}`} />
              </button>
              <button className="icon-btn mr-2 shrink-0" title="Try it: write a few names of this kind" disabled={!!run.running || nameless} onClick={() => sample(t)}>
                <Dices size={14} className={trying === t.id ? "animate-spin text-ember" : ""} />
              </button>
            </div>
            {open === t.id && (
              <div className="space-y-4 border-t border-white/5 px-4 py-4">
                <div className="flex items-end gap-3">
                  <Field label="Kind" className="flex-1">
                    <input className="field" value={t.name} onChange={(e) => update(t.id, { name: e.target.value })} />
                  </Field>
                  <DeleteIcon className="icon-btn mb-1" title="Delete this kind of name" onConfirm={() => change((l) => l.filter((x) => x.id !== t.id))} />
                </div>
                <Field
                  label="Structure"
                  hint="Drag the parts into order. Click one to say more about it: titles or words to pick from, what sort of place, how a number is written."
                  action={
                    <select className="field w-auto py-1 text-xs" value="" onChange={(e) => e.target.value && update(t.id, { parts: structureOf(e.target.value) })}>
                      <option value="">Start from…</option>
                      {STRUCTURES.map((s) => (
                        <option key={s.label}>{s.label}</option>
                      ))}
                    </select>
                  }
                >
                  <PartPills parts={t.parts} onChange={(parts) => update(t.id, { parts })} />
                  {nameless && <p className="mt-1 text-xs text-rose-300">It needs a name, or a number with a format, before it can be used.</p>}
                </Field>
                <Field
                  label="Sound"
                  hint="How the first, middle and last names sound: the language they resemble, typical endings. The other parts follow their own notes."
                  action={
                    <select className="field w-auto py-1 text-xs" value="" onChange={(e) => e.target.value && update(t.id, { style: e.target.value })}>
                      <option value="">Start from…</option>
                      {NAMING.filter((n) => n !== "Mixed").map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  }
                >
                  <TextArea serif minRows={1} value={t.style} onChange={(style) => update(t.id, { style })} placeholder="Slavic-inspired, soft, family names in -ov and -ava…" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label={t.who?.trim() ? "How many people are these" : "How often"}
                    hint={
                      !pct
                        ? "Not used: other names take over, or it's set to never."
                        : t.who?.trim()
                          ? `When anyone could turn up, about ${pct}% are ${t.who.trim()}. Asking for them when generating brings more.`
                          : `About ${pct}% of people there.`
                    }
                  >
                    <div className="flex items-center gap-3">
                      <input type="range" className="min-w-0 flex-1 accent-ember" min={0} max={10} step={1} value={t.weight} aria-label="How often" onChange={(e) => update(t.id, { weight: Number(e.target.value) })} />
                      <span className="w-24 text-sm text-parchment">{t.weight === 0 ? "Never" : t.weight === 10 ? "Very common" : (WEIGHTS.find((w) => t.weight >= w.weight)?.label ?? "Rare")}</span>
                    </div>
                  </Field>
                  <Field label="Only for" hint="Nobody else gets such a name. Leave empty for anyone.">
                    <input className="field" value={t.who ?? ""} placeholder="nobles and heirs" onChange={(e) => update(t.id, { who: e.target.value || undefined })} />
                  </Field>
                </div>
                <Field label="Used in" hint="Tick none for the whole world. A place includes everywhere inside it.">
                  <PlaceTags world={world} ids={t.placeIds} onChange={(placeIds) => update(t.id, { placeIds })} />
                </Field>
                {!!placeNames(world, t.placeIds) && <Mixing world={world} type={t} onChange={(mixes) => update(t.id, { mixes })} />}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** For names that belong to a place: whether the world's usual ones are found there too, and what that comes to. */
function Mixing({ world, type: t, onChange }: { world: World; type: NameType; onChange: (mixes: boolean | undefined) => void }) {
  const wide = namesAt(world.names, world.locations).filter((x) => !placeNames(world, x.placeIds));
  const here = (t.placeIds ?? []).filter((id) => world.locations.some((l) => l.id === id));
  return (
    <Field label="Other names there">
      <div className="flex w-fit gap-1 rounded-lg bg-ink-950/50 p-1 text-sm">
        {[
          { on: !t.mixes, label: "None, only names made for the place", set: undefined },
          { on: !!t.mixes, label: "The world's usual names too", set: true },
        ].map((o) => (
          <button key={o.label} type="button" className={`rounded-md px-3 py-1 transition ${o.on ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`} onClick={() => onChange(o.set)}>
            {o.label}
          </button>
        ))}
      </div>
      <div className="mt-1.5 space-y-0.5 text-xs text-muted">
        {here.slice(0, 3).map((id) => {
          const at = namesAt(world.names, world.locations, id);
          const total = at.reduce((n, x) => n + x.weight, 0) || 1;
          return (
            <p key={id}>
              In {world.locations.find((l) => l.id === id)!.name}: {at.map((x) => `${x.name || "Unnamed"} ${Math.round((x.weight / total) * 100)}%`).join(", ") || "nothing yet"}
            </p>
          );
        })}
        {!wide.length && <p>This world has no usual names yet: add a kind with no places ticked.</p>}
      </div>
    </Field>
  );
}

/** Several short texts as pillboxes: a comma or Enter ends one. Kept as one text with commas. */
function Choices({ value, placeholder, onChange }: { value?: string; placeholder: string; onChange: (v: string | undefined) => void }) {
  const list = listOf(value);
  const [typed, setTyped] = useState("");
  const set = (l: string[]) => onChange([...new Set(l)].join(", ") || undefined);
  const add = (text: string) => {
    if (listOf(text).length) set([...list, ...listOf(text)]);
    setTyped("");
  };
  return (
    <div className="field flex min-w-0 flex-1 flex-wrap items-center gap-1 py-1">
      {list.map((x) => (
        <span key={x} className="flex items-center gap-1 rounded-full bg-white/8 py-0.5 pr-1.5 pl-2.5 text-sm text-parchment">
          {x}
          <button type="button" className="opacity-60 hover:opacity-100" title={`Remove ${x}`} onClick={() => set(list.filter((y) => y !== x))}>
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        className="min-w-24 flex-1 bg-transparent py-0.5 text-sm outline-none placeholder:text-muted/60"
        autoFocus
        value={typed}
        placeholder={list.length ? "Or…" : placeholder}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setTyped(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") add(typed);
          else if (e.key === "Backspace" && !typed && list.length) set(list.slice(0, -1));
        }}
        onBlur={() => add(typed)}
      />
    </div>
  );
}

/** How a number is written, with an example of what it gives. */
function NumberFormat({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const known = rollNumber(value) !== undefined;
  // New ones only when the format changes, not on every render.
  const likes = useMemo(() => [...new Set(Array.from({ length: 4 }, () => rollNumber(value) ?? ""))].filter(Boolean), [value]);
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <input className="field min-w-40 flex-1" autoFocus value={value ?? ""} placeholder="II-VII" onChange={(e) => onChange(e.target.value || undefined)} />
        {NUMBER_FORMATS.map((f) => (
          <button key={f} type="button" className={`rounded-full px-2.5 py-1 text-xs ${(value || "II-VII") === f ? "bg-white/10 text-parchment" : "text-muted hover:text-parchment"}`} onClick={() => onChange(f)}>
            {f}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">
        {known ? `Gives ${likes.join(", ")}. ` : "Taken as a description, for the model to follow. "}
        A range, or a pattern with # for a digit and @ for a letter. Commas give several to pick from.
      </p>
    </div>
  );
}

/** A name's structure as pillboxes: drag to reorder, click to edit, + to add. */
function PartPills({ parts, onChange }: { parts: NamePart[]; onChange: (p: NamePart[]) => void }) {
  const [picked, setPicked] = useState<ID | null>(null);
  const [dragging, setDragging] = useState<ID | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(parts);
  latest.current = parts;
  const part = parts.find((p) => p.id === picked);

  // Moves while dragging, as the pointer crosses the others. A press without a move is a click.
  const press = (e: ReactPointerEvent, id: ID) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = { x: e.clientX, y: e.clientY };
    let moving = false;
    const move = (ev: PointerEvent) => {
      if (!moving && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return;
      moving = true;
      setDragging(id);
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-part]");
      if (!over || !box.current?.contains(over) || over.dataset.part === id) return;
      const list = latest.current;
      const a = list.findIndex((p) => p.id === id);
      const b = list.findIndex((p) => p.id === over.dataset.part);
      const r = over.getBoundingClientRect();
      // Only past its middle, or a wide neighbour would swap back and forth.
      if (a < 0 || b < 0 || (b > a ? ev.clientX < r.left + r.width / 2 : ev.clientX > r.left + r.width / 2)) return;
      latest.current = moved(list, a, b);
      onChange(latest.current);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setDragging(null);
      if (!moving) setPicked((p) => (p === id ? null : id));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const edit = (id: ID, text: string | undefined) => onChange(latest.current.map((p) => (p.id === id ? { ...p, text } : p)));
  // Each part comes once, except words.
  const free = PART_KINDS.filter((k) => k === "word" || !parts.some((p) => p.kind === k));

  return (
    <div className="space-y-2">
      <div ref={box} className="flex flex-wrap items-center gap-1.5">
        {parts.map((p) => (
          <span
            key={p.id}
            data-part={p.id}
            className={`flex touch-none items-center rounded-full border text-sm transition select-none ${
              p.kind === "word" ? "border-dashed border-white/20 text-parchment/80" : "border-ember/30 bg-ember/12 text-ember"
            } ${picked === p.id ? "ring-1 ring-parchment/50" : ""} ${dragging === p.id ? "opacity-60" : ""}`}
          >
            <button type="button" className="flex cursor-grab items-center gap-1 py-1 pl-1.5 active:cursor-grabbing" title="Drag to move, click to edit" onPointerDown={(e) => press(e, p.id)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setPicked(picked === p.id ? null : p.id)}>
              <GripVertical size={12} className="shrink-0 opacity-50" />
              {p.kind === "word" ? listOf(p.text).join(" / ") || "words" : PARTS[p.kind].label}
              {p.kind !== "word" && p.text?.trim() && <span className="max-w-36 truncate text-xs text-parchment/60">{p.text.trim()}</span>}
            </button>
            <button type="button" className="px-1.5 py-1 opacity-60 hover:opacity-100" title="Remove" onClick={() => onChange(parts.filter((x) => x.id !== p.id))}>
              <X size={11} />
            </button>
          </span>
        ))}
        <span className="relative flex items-center">
          <Plus size={12} className="pointer-events-none absolute left-2 text-muted" />
          <select
            className="field w-auto rounded-full py-1 pl-6 text-xs"
            value=""
            aria-label="Add a part"
            onChange={(e) => {
              if (!e.target.value) return;
              const p: NamePart = { id: newId(), kind: e.target.value as NamePartKind, ...(e.target.value === "word" && { text: "of the" }) };
              onChange([...parts, p]);
              setPicked(p.id);
            }}
          >
            <option value="">Part</option>
            {free.map((k) => (
              <option key={k} value={k}>
                {PARTS[k].label}
              </option>
            ))}
          </select>
        </span>
      </div>
      {part && (
        // By part, so another one's editor starts fresh.
        <div key={part.id} className="flex items-start gap-3 text-sm text-muted">
          <span className="w-24 shrink-0 pt-2">{{ word: "Any one of", title: "Any one of", number: "Written as" }[part.kind as string] ?? `${PARTS[part.kind].label} is`}</span>
          {part.kind === "word" || part.kind === "title" ? (
            <Choices value={part.text} placeholder={part.kind === "word" ? "of the, from the…" : "King, Queen, Dame… (empty: any that fit)"} onChange={(text) => edit(part.id, text)} />
          ) : part.kind === "number" ? (
            <NumberFormat value={part.text} onChange={(text) => edit(part.id, text)} />
          ) : (
            <input className="field flex-1" autoFocus value={part.text ?? ""} placeholder={PARTS[part.kind].note} onChange={(e) => edit(part.id, e.target.value || undefined)} />
          )}
        </div>
      )}
      {part?.kind === "word" && <p className="text-xs text-muted">Each name gets one of them. A mark such as . or - joins the parts without spaces.</p>}
    </div>
  );
}

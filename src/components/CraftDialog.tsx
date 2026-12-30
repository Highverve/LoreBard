import { useMemo, useState, type ReactNode } from "react";
import { ChevronsUp, Clock, Coins, Dices, Gem, Hammer, Lightbulb, MapPin, Wrench, X } from "lucide-react";
import type { CatalogItem, EffectUse, ID, Item, Recipe, World } from "../types";
import { useStore } from "../store";
import { performAction } from "../lib/engine";
import { fightOf } from "../lib/combat";
import { deriveStates, describeEvent } from "../lib/mechanics";
import { iconOf, itemsForWorld, rarityOf } from "../lib/items";
import { barText, tileBars } from "./ItemBars";
import { attributeOf, attributeShort, effectDoes, effectOf, idOfUse, itemRules, rulesOf } from "../lib/rules";
import { addedTo, drawable, enchantDc, enchanted, extractDc, holderPart, nextUpgrade, slotsFor, upgradeDc, upgradeParts, wordOf, workText } from "../lib/enchant";
import { craftingOf, gather, knownRecipes, makesOf, packsOf, partName, pondered, recipeAbility, recipeDc, repairable, repairPart, stationOf, stationsToRepair, takesLine, timesOver, type Pack } from "../lib/recipes";
import { deriveThings, thingsAt } from "../lib/things";
import { spanLabel, calendarOf } from "../lib/calendar";
import { ItemIconBox } from "./ItemDialog";
import { ItemTile } from "./ItemTile";
import { Modal } from "./PortraitGrid";
import { NumberField } from "./NumberField";
import { useChatCharacters } from "./useChatCharacters";
import { useVeil } from "./useVeil";

type Tab = "make" | "repair" | "upgrade" | "enchant" | "discover";
const TABS: { key: Tab; label: string; icon: typeof Hammer }[] = [
  { key: "make", label: "Make", icon: Hammer },
  { key: "repair", label: "Repair", icon: Wrench },
  { key: "upgrade", label: "Upgrade", icon: ChevronsUp },
  { key: "enchant", label: "Enchanting", icon: Gem },
  { key: "discover", label: "Discover", icon: Lightbulb },
];

/** What someone can make, repair and find out, at a workstation (by key) or with what's around. */
export function CraftDialog({ chatId, who, station, open, onClose }: { chatId: ID; who?: ID; station?: string; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} width="max-w-3xl" height="h-[min(620px,100%)]">
      {open && who && <Craft key={`${who}${station ?? ""}`} chatId={chatId} who={who} station={station} onClose={onClose} />}
    </Modal>
  );
}

function Craft({ chatId, who, station, onClose }: { chatId: ID; who: ID; station?: string; onClose: () => void }) {
  const chat = useStore((s) => s.chats[chatId]);
  const world = useStore((s) => (chat?.worldId ? s.worlds[chat.worldId] : undefined));
  const items = useStore((s) => s.items);
  const busy = useStore((s) => s.generating !== null);
  const characters = useChatCharacters(chatId);
  const catalog = useMemo(() => itemsForWorld(Object.values(items), world?.id), [items, world?.id]);
  const crafting = craftingOf(world);
  const rules = rulesOf(world);
  const [tab, setTab] = useState<Tab>("make");
  const [since] = useState(() => chat?.messages.length ?? 0);
  const { packs, here } = useMemo(() => {
    if (!chat) return { packs: [] as Pack[], here: new Set<string>() };
    const all = thingsAt(deriveThings(chat, world), chat.currentLocationId).filter((t) => !t.broken && !t.gone);
    return { packs: packsOf(chat, who, deriveStates(chat, characters)), here: new Set(all.flatMap((t) => stationOf(t.thing, craftingOf(world))?.key ?? [])) };
  }, [chat, characters, world, who]);
  if (!chat) return null;
  const actor = characters[who];
  const at = crafting.stations.find((s) => s.key === station);
  const act = (action: Parameters<typeof performAction>[1], text: string) => performAction(chatId, action, text);
  const icon = (i: Pick<Item, "name" | "icon" | "base">) => iconOf(i, chat.itemIcons);
  const blocked = busy || !!fightOf(chat);
  // What came of the last thing done in here.
  const last = [...chat.messages.slice(since)].reverse().find((m) => m.action && ["craft", "fix", "upgrade", "enchant", "extract", "discover"].includes(m.action.kind));
  const came = last && (last.swipes[last.activeSwipe]?.events ?? []).filter((e) => e.type !== "time" && e.type !== "sky" && !(e.type === "item" && e.delta < 0)).map((e) => describeEvent(e, characters)).filter(Boolean);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-white/5 px-5 py-3">
        <Hammer size={17} className="text-ember" />
        <h2 className="font-display text-xl text-parchment">{at?.name ?? "Crafting"}</h2>
        <span className="truncate text-sm text-muted">{actor?.name}</span>
        <button className="icon-btn ml-auto" title="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="flex gap-1 px-5 pt-3">
        {TABS.filter((t) => (t.key !== "upgrade" || crafting.upgrades) && (t.key !== "enchant" || crafting.enchanting)).map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${tab === key ? "bg-white/8 text-parchment" : "text-muted hover:text-parchment"}`}>
            <Icon size={13} /> {(key === "enchant" && crafting.enchantName) || label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {tab === "make" && <Make {...{ recipes: knownRecipes(chat, world).filter((r) => !station || r.station === station || !r.station), packs, here, catalog, blocked, world, rules, crafting, icon }} purse={deriveStates(chat, characters)[who]?.coins ?? 0} onMake={(r, times) => act({ kind: "craft", actor: who, recipe: r.id, times }, `${actor.name} sets to work on ${times * r.count > 1 ? `${times * r.count} × ` : "the "}${r.name}.`)} />}
        {tab === "repair" && <Repair {...{ chatId, packs, here: station ? new Set([station]) : here, catalog, blocked, world, rules, crafting, icon }} names={characters} onFix={(of, i) => act({ kind: "fix", actor: who, item: i.name, of }, `${actor.name} sets to repairing ${of === who ? "the" : `${characters[of].name}'s`} ${i.name}.`)} />}
        {tab === "upgrade" && <Upgrade {...{ chatId, packs, here: station ? new Set([station]) : here, catalog, blocked, world, rules, crafting, icon }} names={characters} onUpgrade={(of, i) => act({ kind: "upgrade", actor: who, item: i.name, of }, `${actor.name} sets to upgrading ${of === who ? "the" : `${characters[of].name}'s`} ${i.name}.`)} />}
        {tab === "enchant" && (
          <Enchant
            {...{ chatId, packs, here: station ? new Set([station]) : here, catalog, blocked, world, rules, crafting, icon }}
            names={characters}
            onEnchant={(of, i, gem, over) => act({ kind: "enchant", actor: who, item: i.name, of, gem: gem.name, over }, `${actor.name} sets the ${gem.name} into ${of === who ? "the" : `${characters[of].name}'s`} ${i.name}.`)}
            onExtract={(of, i, u) => act({ kind: "extract", actor: who, item: i.name, of, effect: idOfUse(u) }, `${actor.name} tries to draw ${wordOf(u, rules, i.base ?? i.name)} out of ${of === who ? "the" : `${characters[of].name}'s`} ${i.name}.`)}
          />
        )}
        {tab === "discover" && <Discover {...{ chatId, blocked, icon }} pack={packs[0]?.items ?? []} waits={pondered(chat, world, who)} onStudy={(i) => act({ kind: "discover", actor: who, item: i.name }, `${actor.name} studies the ${i.name}, looking for a use for it.`)} />}
      </div>
      {!!came?.length && (
        <footer className="border-t border-white/5 px-5 py-2.5 text-xs text-parchment">
          {came.map((line, n) => (
            <div key={n}>{line}</div>
          ))}
        </footer>
      )}
    </div>
  );
}

type Shared = { packs: Pack[]; here: Set<string>; catalog: CatalogItem[]; blocked: boolean; world: World | undefined; rules: ReturnType<typeof rulesOf>; crafting: ReturnType<typeof craftingOf>; icon: (i: Pick<Item, "name" | "icon">) => string | undefined };

function Make({ recipes, packs, here, catalog, blocked, rules, crafting, icon, purse, onMake }: Shared & { recipes: Recipe[]; purse: number; onMake: (r: Recipe, times: number) => void }) {
  const list = recipes
    .flatMap((r) => {
      const makes = makesOf(r, catalog);
      if (!makes) return [];
      const away = !!r.station && !here.has(r.station);
      return [{ r, makes, away, most: timesOver(r.parts, packs, catalog) }];
    })
    .sort((a, b) => Number(a.away) - Number(b.away) || Number(!a.most) - Number(!b.most) || a.r.name.localeCompare(b.r.name));
  const [picked, setPicked] = useState<ID | null>(null);
  const [times, setTimes] = useState(1);
  const one = list.find((x) => x.r.id === picked) ?? list[0];
  if (!one) return <Nothing>No recipes known for this yet.</Nothing>;
  const { r, makes, away, most } = one;
  const n = Math.max(1, Math.min(times, Math.max(1, most)));
  const got = gather(r.parts, packs, catalog, n);
  const fee = (r.coins ?? 0) * n;
  const roll = crafting.rolls && makes.rarity !== "common";
  const kind = crafting.stations.find((s) => s.key === r.station);
  const leaves = r.leaves && makesOf(r.leaves, catalog);
  return (
    <div className="grid gap-4 sm:grid-cols-[15rem_1fr]">
      <div className="space-y-1 sm:max-h-96 sm:overflow-y-auto sm:pr-1">
        {list.map((x) => (
          <button key={x.r.id} onClick={() => (setPicked(x.r.id), setTimes(1))} className={`flex w-full items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition ${x === one ? "border-ember/40 bg-ember/10" : "border-transparent hover:bg-white/5"} ${x.away || !x.most ? "opacity-50" : ""}`}>
            <ItemIconBox icon={icon(x.makes)} size={30} />
            <span className={`min-w-0 flex-1 truncate text-sm ${rarityOf(x.makes.rarity).text}`}>{x.makes.name}</span>
            {x.most > 0 && !x.away && <span className="text-xs text-muted tabular-nums">{x.most * x.r.count}</span>}
          </button>
        ))}
      </div>
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <ItemIconBox icon={icon(makes)} size={56} />
          <div className="min-w-0">
            <div className={`font-display text-lg leading-tight ${rarityOf(makes.rarity).text}`}>
              {r.count > 1 ? `${r.count} × ` : ""}
              {makes.name}
            </div>
            <div className="text-xs text-muted">{[rarityOf(makes.rarity).label, makes.kind, makes.dice, makes.effect].filter(Boolean).join(" · ")}</div>
            {makes.description && <p className="mt-1 font-serif text-xs text-parchment/80">{makes.description}</p>}
          </div>
        </div>
        <div className="space-y-1" title={got.ok ? `Uses ${takesLine(got.takes)}` : undefined}>
          {got.lines.map((l, k) => (
            <div key={k} className="flex items-center gap-2 rounded-lg bg-white/3 px-2.5 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-parchment first-letter:uppercase">{partName(l.part)}</span>
              <span className={`tabular-nums ${l.have >= l.need ? "text-emerald-300" : "text-rose-300"}`} title="At hand, with everyone in the group, and needed">
                {l.have}/{l.need}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <span className="flex items-center gap-1">
            <Clock size={12} /> {spanLabel(calendarOf(), r.minutes * n)}
          </span>
          {roll && (
            <span className="flex items-center gap-1" title="Falling short spoils half the materials, never anything the recipe asks for by name. A very good roll makes one more, or a sturdier one.">
              <Dices size={12} /> {attributeShort(recipeAbility(r, rules), rules)} vs {recipeDc(r, makes)}
            </span>
          )}
          {kind && (
            <span className={`flex items-center gap-1 ${away ? "text-rose-300" : ""}`}>
              <MapPin size={12} /> {kind.name}
            </span>
          )}
          {fee > 0 && (
            <span className={`flex items-center gap-1 ${fee > purse ? "text-rose-300" : ""}`}>
              <Coins size={12} /> {fee.toLocaleString()}
            </span>
          )}
          {leaves && <span>Leaves {r.leaves!.count * n > 1 ? `${r.leaves!.count * n} ` : ""}{leaves.name}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-primary" disabled={blocked || away || !got.ok || fee > purse} onClick={() => onMake(r, n)}>
            <Hammer size={14} /> Make
          </button>
          {most > 1 && <NumberField aria-label="Times" className="field w-16 px-2 py-1 text-center tabular-nums" integer min={1} max={most} value={n} onChange={setTimes} />}
        </div>
      </div>
    </div>
  );
}

function Repair({ chatId, packs, here, catalog, blocked, world, rules, crafting, icon, names, onFix }: Shared & { chatId: ID; names: Record<ID, { name: string }>; onFix: (of: ID, i: Item) => void }) {
  const veil = useVeil(chatId);
  const list = packs.flatMap(({ who, items }) =>
    repairable(items, rules).flatMap((i) => {
      const at = stationsToRepair(i, crafting);
      return at.length && !veil.hides(i.name) ? [{ who, i, at, away: !at.some((s) => here.has(s.key)) }] : [];
    }),
  ).sort((a, b) => Number(a.away) - Number(b.away));
  if (!list.length) return <Nothing>Nothing needs repairing.</Nothing>;
  return (
    <div className="space-y-1.5">
      {list.map(({ who, i, at, away }) => {
        const part = repairPart(i, world, catalog);
        const have = gather([part], packs, catalog).lines[0].have;
        return (
          <div key={`${who}${i.name}`} className="flex items-center gap-3 rounded-lg bg-white/3 px-2.5 py-2">
            <ItemIconBox icon={icon(i)} size={34} />
            <div className="min-w-0 flex-1">
              <div className={`truncate text-sm ${rarityOf(i.rarity).text}`}>
                {i.name}
                {who !== packs[0].who && <span className="text-muted"> · {names[who]?.name}</span>}
              </div>
              <div className="truncate text-xs text-muted">{barText(i, rules)}</div>
            </div>
            <span className="text-xs text-parchment">{partName(part)}</span>
            <span className={`text-xs tabular-nums ${have >= part.count ? "text-emerald-300" : have ? "text-amber-300" : "text-rose-300"}`} title={have && have < part.count ? "Enough for a part of it" : "At hand, and needed"}>
              {have}/{part.count}
            </span>
            {away ? (
              <span className="text-xs text-rose-300">{at.map((s) => s.name).join(" / ")}</span>
            ) : (
              <button className="btn-ghost border border-white/8 px-2.5 py-1 text-xs" disabled={blocked || !have} onClick={() => onFix(who, i)}>
                <Wrench size={12} /> Repair
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** How a line of something to be worked on starts: its picture, its name, whose it is, and a word about it. */
function Named({ i, owner, line, icon }: { i: Item; owner?: string; line?: ReactNode; icon: Shared["icon"] }) {
  return (
    <>
      <ItemIconBox icon={icon(i)} size={34} />
      <div className="min-w-0 flex-1">
        <div className={`truncate text-sm ${rarityOf(i.rarity).text}`}>
          {i.name}
          {owner && <span className="text-muted"> · {owner}</span>}
        </div>
        <div className="truncate text-xs text-muted">{line}</div>
      </div>
    </>
  );
}
const Roll = ({ by, dc, rules, title }: { by: string; dc: number; rules: Shared["rules"]; title: string }) => (
  <span className="flex items-center gap-1 text-xs text-muted" title={title}>
    <Dices size={12} /> {attributeShort(attributeOf(by, rules)?.key ?? by, rules)} vs {dc}
  </span>
);
const rowCls = "flex items-center gap-3 rounded-lg bg-white/3 px-2.5 py-2";
const smallBtn = "btn-ghost border border-white/8 px-2.5 py-1 text-xs";

function Upgrade({ chatId, packs, here, catalog, blocked, world, rules, crafting, icon, names, onUpgrade }: Shared & { chatId: ID; names: Record<ID, { name: string }>; onUpgrade: (of: ID, i: Item) => void }) {
  const veil = useVeil(chatId);
  const list = packs
    .flatMap(({ who, items }) => items.flatMap((i) => (nextUpgrade(i, crafting) && !veil.hides(i.name) ? [{ who, i, at: stationsToRepair(i, crafting) }] : [])))
    .filter((x) => x.at.length)
    .map((x) => ({ ...x, away: !x.at.some((s) => here.has(s.key)) }))
    .sort((a, b) => Number(a.away) - Number(b.away));
  if (!list.length) return <Nothing>Nothing to upgrade.</Nothing>;
  return (
    <div className="space-y-1.5">
      {list.map(({ who, i, at, away }) => {
        const got = gather(upgradeParts(i, world, catalog), packs, catalog);
        const n = nextUpgrade(i, crafting)!;
        return (
          <div key={`${who}${i.name}`} className={rowCls}>
            <Named {...{ i, icon }} owner={who !== packs[0].who ? names[who]?.name : undefined} line={i.kind === "weapon" ? `+${n} to hit and damage` : `+${n} armor`} />
            <span className="flex flex-col items-end text-xs" title={got.ok ? `Uses ${takesLine(got.takes)}` : undefined}>
              {got.lines.map((l, k) => (
                <span key={k} className="text-parchment">
                  {partName(l.part)} <span className={`tabular-nums ${l.have >= l.need ? "text-emerald-300" : "text-rose-300"}`}>{l.have}/{l.need}</span>
                </span>
              ))}
            </span>
            {crafting.rolls && <Roll by="dex" dc={upgradeDc(i)} rules={rules} title="Falling short costs the materials, never the item" />}
            {away ? (
              <span className="text-xs text-rose-300">{at.map((s) => s.name).join(" / ")}</span>
            ) : (
              <button className={smallBtn} disabled={blocked || !got.ok} onClick={() => onUpgrade(who, i)}>
                <ChevronsUp size={12} /> Upgrade
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Enchant({ chatId, packs, here, catalog, blocked, rules, crafting, icon, names, onEnchant, onExtract }: Shared & { chatId: ID; names: Record<ID, { name: string }>; onEnchant: (of: ID, i: Item, gem: Item, over?: ID) => void; onExtract: (of: ID, i: Item, u: EffectUse) => void }) {
  const veil = useVeil(chatId);
  const [out, setOut] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [which, setWhich] = useState<Record<string, ID>>({});
  const [sure, setSure] = useState<string | null>(null);
  const all = packs.flatMap(({ who, items }) => items.filter((i) => i.quantity > 0 && !i.out && i.veiled !== "all" && !veil.hides(i.name)).map((i) => ({ who, i, key: `${who}|${i.name}` })));
  const gems = all.filter(({ i }) => i.bears);
  const gem = (gems.find((g) => g.key === picked) ?? gems[0])?.i;
  const stations = crafting.stations.filter((s) => s.enchants);
  const away = !stations.some((s) => here.has(s.key));
  const place = <span className="text-xs text-rose-300">{stations.map((s) => s.name).join(" / ") || "No workstation"}</span>;
  const owner = (who: ID) => (who !== packs[0].who ? names[who]?.name : undefined);
  /** One of several effects, picked by id. */
  const pick = (key: string, list: EffectUse[], label: string, from: Item) =>
    list.length > 1 && (
      <select className="field w-auto px-2 py-1 text-xs" aria-label={label} value={which[key] ?? idOfUse(list[0])} onChange={(e) => (setWhich((w) => ({ ...w, [key]: e.target.value })), setSure(null))}>
        {list.map((u) => (
          <option key={idOfUse(u)} value={idOfUse(u)}>
            {wordOf(u, rules, from.base ?? from.name)}
          </option>
        ))}
      </select>
    );
  const fits = gem ? all.flatMap((x) => { const made = enchanted(x.i, gem.bears!, rules, crafting, which[x.key]); return made ? [{ ...x, made }] : []; }) : [];
  const source = all.flatMap((x) => { const list = drawable(x.i, rules); return list.length ? [{ ...x, list }] : []; });
  const plain = holderPart(crafting);
  const uses = plain.map((p) => gather([p], packs, catalog)).find((g) => g.ok);
  const have = plain.reduce((n, p) => n + gather([p], packs, catalog).lines[0].have, 0);
  return (
    <div className="space-y-3">
      {crafting.extract && (
        <div className="flex w-fit rounded-lg bg-ink-950/70 p-0.5 text-xs">
          {[false, true].map((x) => (
            <button key={String(x)} aria-pressed={out === x} onClick={() => (setOut(x), setSure(null))} className={`rounded-md px-3 py-1 transition-colors ${out === x ? "bg-white/12 text-parchment" : "text-muted hover:text-parchment"}`}>
              {x ? "Extract" : "Enchant"}
            </button>
          ))}
        </div>
      )}
      {!out && !gem && <Nothing>No gem with an effect in it.</Nothing>}
      {!out && gem && (
        <>
          <div className="grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
            {gems.map(({ i, key }) => (
              <ItemTile key={key} item={{ ...i, state: workText(i, rules) }} icon={icon(i)} n={i === gem ? 1 : 0} onAdd={(d) => d > 0 && setPicked(key)} blocked={false} />
            ))}
          </div>
          <div className="text-xs text-muted">{workText(gem, rules)}</div>
          {!fits.length && <Nothing>Nothing here can hold it.</Nothing>}
          <div className="space-y-1.5">
            {fits.map(({ who, i, key, made }) => (
              <div key={key} className={rowCls}>
                <Named {...{ i, icon }} owner={owner(who)} line={`${addedTo(i).length}/${slotsFor(i, crafting)} ${slotsFor(i, crafting) === 1 ? "slot" : "slots"}${made.lost ? ` · loses ${made.lost.word ?? effectOf(made.lost, rules)?.name}` : ""}`} />
                {made.lost && pick(key, addedTo(i), "Replace", i)}
                {crafting.rolls && <Roll by={crafting.enchantAbility} dc={enchantDc(i)} rules={rules} title={`Falling short costs the gem${crafting.enchantFlaws ? ". A natural 1 leaves a defect" : ""}`} />}
                {away ? place : (
                  <button className={smallBtn} disabled={blocked} onClick={() => onEnchant(who, i, gem, made.lost && idOfUse(made.lost))}>
                    <Gem size={12} /> {made.lost ? "Replace" : "Enchant"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {out && !source.length && <Nothing>Nothing here has an effect to extract.</Nothing>}
      {out && !!source.length && (
        <div className="space-y-1.5">
          <div className="text-xs text-muted">
            Needs {plain.map(partName).join(" or ")} <span className={`tabular-nums ${have ? "text-emerald-300" : "text-rose-300"}`}>{have}/1</span>
            {uses && ` · ${takesLine(uses.takes)}`}
          </div>
          {source.map(({ who, i, key, list }) => {
            const u = list.find((x) => idOfUse(x) === which[key]) ?? list[0];
            return (
              <div key={key} className={rowCls}>
                <Named {...{ i, icon }} owner={owner(who)} line={`${wordOf(u, rules, i.base ?? i.name)}: ${effectDoes(effectOf(u, rules)!, rules)}`} />
                {pick(key, list, "Effect", i)}
                {crafting.rolls && <Roll by={crafting.enchantAbility} dc={extractDc(i, crafting)} rules={rules} title={`Falling short ${crafting.extractFail === "lose" ? "destroys the item and the gem" : "costs the gem and half the item's durability"}`} />}
                {away ? place : (
                  <button className={smallBtn} disabled={blocked || !have} title={`Destroys the item${uses ? `, uses ${takesLine(uses.takes)}` : ""}`} onClick={() => (sure === key ? (setSure(null), onExtract(who, i, u)) : setSure(key))}>
                    {sure === key ? "Destroy it?" : "Extract"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Discover({ chatId, pack, waits, blocked, icon, onStudy }: { chatId: ID; pack: Item[]; waits: boolean; blocked: boolean; icon: Shared["icon"]; onStudy: (i: Item) => void }) {
  const veil = useVeil(chatId);
  const rules = rulesOf(undefined);
  const [picked, setPicked] = useState<string | null>(null);
  // What could go into something: not what they wear, nor what nobody has identified, nor a recipe.
  const list = pack.filter((i) => !i.equipped && i.quantity > 0 && i.veiled !== "all" && i.kind !== "quest" && !i.recipe && !itemRules(i).teaches);
  const one = list.find((i) => i.name === picked);
  if (!list.length) return <Nothing>Nothing in the pack to study.</Nothing>;
  return (
    <div className="space-y-4">
      <div className="grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
        {list.map((i) => (
          <ItemTile key={i.id} item={{ ...i, quantity: 1, ...(veil.hides(i.name) && { as: veil.item(i).name }), strip: tileBars(i, rules) }} icon={icon(i)} n={picked === i.name ? 1 : 0} onAdd={(d) => setPicked(d > 0 ? i.name : null)} />
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={blocked || waits || !one} onClick={() => one && onStudy(one)}>
          <Lightbulb size={14} /> Study
        </button>
        <span className="text-xs text-muted">{waits ? "Again tomorrow, or after a long rest" : "Takes an hour"}</span>
      </div>
    </div>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="py-16 text-center text-sm text-muted">{children}</p>;

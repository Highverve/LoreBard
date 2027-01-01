/**
 * Whose a thing really is: what was stolen keeps the name of the one it was
 * stolen from, however often it changes hands after that. Back with them, it's
 * simply theirs again. In a stack, so many of it belong to each.
 */
import type { ID, Owned } from "../types";

type Thing = { quantity: number; owners?: Owned[] };
const count = (list: Owned[] = []) => list.reduce((n, o) => n + o.n, 0);

/** How many of these were stolen from them. */
export const ownedBy = (i: { owners?: Owned[] }, id: ID): number => i.owners?.find((o) => o.id === id)?.n ?? 0;

/** The same thing with these owners, or none. */
export function withOwners<T extends { owners?: Owned[] }>(i: T, owners?: Owned[]): T {
  const { owners: _, ...rest } = i;
  return (owners?.length ? { ...rest, owners } : rest) as T;
}

/** Whose go when so many do: those nobody misses first. Handed to someone (`to`), what is theirs comes first. */
export function goingOwners(i: Thing, n: number, to?: ID): Owned[] | undefined {
  if (!i.owners?.length) return undefined;
  const out: Owned[] = [];
  let left = n;
  const take = (o: Owned) => {
    const k = Math.min(o.n, left);
    if (k > 0) out.push({ ...o, n: k });
    left -= Math.max(0, k);
  };
  const theirs = i.owners.filter((o) => o.id === to);
  theirs.forEach(take);
  left -= Math.min(left, Math.max(0, i.quantity - count(i.owners)));
  i.owners.filter((o) => o.id !== to).forEach(take);
  return out.length ? out : undefined;
}

/** What is left of them once these are gone, never more than there are things. */
export function lessOwners(owners: Owned[] | undefined, gone: Owned[] | undefined, quantity: number): Owned[] | undefined {
  let room = quantity;
  const out = (owners ?? []).flatMap((o) => {
    const n = Math.min(room, o.n - ownedBy({ owners: gone }, o.id));
    room -= Math.max(0, n);
    return n > 0 ? [{ ...o, n }] : [];
  });
  return out.length ? out : undefined;
}

/** Both together, in the hands of `holder`: what was stolen from them isn't any more. */
export function moreOwners(owners: Owned[] | undefined, came: Owned[] | undefined, holder?: ID): Owned[] | undefined {
  const out = (owners ?? []).map((o) => ({ ...o }));
  for (const o of came ?? []) {
    const has = out.find((x) => x.id === o.id);
    if (has) has.n += o.n;
    else out.push({ ...o });
  }
  const kept = out.filter((o) => o.id !== holder);
  return kept.length ? kept : undefined;
}

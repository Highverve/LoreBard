/**
 * What kinds of background figures a world has, and how watchful each is.
 * A figure has no sheet: its role is read from what it's called.
 */
import type { CrowdMember, CrowdRole, Rules } from "../types";
import { newId } from "./defaults";

/** The last one is for everyone the others don't name. */
export const DEFAULT_ROLES: CrowdRole[] = [
  { id: "guard", name: "Guard", watch: 4, words: ["guard", "watchman", "watch", "sentry", "sentinel", "soldier", "patrol", "warden", "officer", "constable", "sheriff", "police", "bouncer", "captain", "sergeant", "knight", "security", "gatekeeper", "bodyguard"] },
  { id: "merchant", name: "Merchant", watch: 2, words: ["merchant", "vendor", "shopkeeper", "trader", "seller", "peddler", "clerk", "innkeeper", "barkeep", "bartender", "barmaid", "tavernkeeper", "smith", "jeweler", "banker", "fence", "pawnbroker"] },
  { id: "commoner", name: "Commoner", watch: 0, words: [] },
];

/** Never none. */
export const rolesOf = (rules: Pick<Rules, "crowdRoles">): CrowdRole[] => (rules.crowdRoles?.length ? rules.crowdRoles : DEFAULT_ROLES);
export const newRole = (): CrowdRole => ({ id: newId(), name: "New role", watch: 0, words: [] });

const has = (text: string, word: string) => {
  const w = word.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !!w && new RegExp(`(?<![\\p{L}])${w}(?:s|es)?(?![\\p{L}])`, "iu").test(text);
};

/** Which one a figure is: by its name, else by what is known of it, else the one without words. */
export function roleOf(m: Pick<CrowdMember, "name" | "details">, rules: Pick<Rules, "crowdRoles">): CrowdRole {
  const roles = rolesOf(rules);
  const by = (text: string) => roles.find((r) => r.words.some((w) => has(text, w)));
  return by(m.name) ?? by(m.details.join("\n")) ?? roles.find((r) => !r.words.length) ?? { id: "", name: "", watch: 0, words: [] };
}

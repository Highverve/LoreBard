/** Words a message has to have in it for some things to have happened: what isn't in them isn't asked about, nor believed. */

/** You asking to buy or sell, in your own words. */
export const ASKS_TO_TRADE = /\b(trad(e|ing)|barter|haggl\w*|buy(ing)?|purchas\w*|sell(ing)?|wares|for sale|shop(ping)?|brows(e|ing)|merchandise|goods|in stock|prices?|how much (is|are|for|do)|costs?)\b|\bwhat (do|have) you (have|got|offer|carry)\b|\bshow me what\b/i;
/** Words of rest. */
export const RESTS = /\b(sleep\w*|slept|asleep|doz(e|es|ed|ing)|nap(s|ped|ping)?|slumber\w*|bed(s|ded|ding|rolls?)?|camp(s|ed|ing|fire)?|rest(s|ed|ing)?|breather|break|bandag\w*|meal|eat(s|ing)?|ate|hours?|nights?|dream\w*)\b/i;
/** Words of time going by. */
export const HOURS = /\b(minutes?|hours?|days?|nights?|weeks?|months?|later|until|till|dawn|daybreak|sunrise|morning|noon|midday|afternoon|dusk|sunset|sundown|evening|midnight|tomorrow|wait(s|ed|ing)?)\b/i;
/** Money, and what it's given for. */
export const MONEY = /\b(coins?|gold|silver|coppers?|money|pay\w*|paid|price|tips?|fee|wages?|reward|purse|cost\w*|bribe\w*|b(uys?|ought)|s(ells?|old)|loan\w*|debts?)\b/i;
/** Agreeing to come along. */
export const JOINS = /\b(join|come with|coming with|come along|travel(?:ling|ing)? with|go with|with you|follow|accompany|tag along|count me in|i'?m in|lead the way)\b/i;
/** A sum, in digits or in words. */
export const SUM = /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(thir|four|fif|six|seven|eigh|nine)teen|(twen|thir|for|fif|six|seven|eigh|nine)ty|hundred)\b/i;

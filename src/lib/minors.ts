/**
 * Children. The engine, not the model, knows who is one: whatever the
 * story asks for, nothing romantic or sexual is written, rolled for or drawn while a
 * child is part of the scene.
 */
import type { Character, Chat, ID, World } from "../types";
import { ageAt, calendarOf, chatTime } from "./calendar";
import { crowdHere, isPresent } from "./scene";

export const ADULT = 18;
/** The youngest someone can be and still be played. */
export const YOUNGEST_PLAYED = 12;

const YOUNG = "child|children|kids?|toddlers?|infants?|bab(?:y|ies)|newborns?|boys?|girls?|urchins?|youngsters?|lads?|lass(?:es)?|schoolboys?|schoolgirls?|teens?|teenagers?|adolescents?|youths?|younglings?";
/** Words that end a description of someone and begin one of somebody else: "a guard WITH a child", "a woman WHO lost a boy". */
const ONTO = "with|who|whose|whom|of|for|to|from|that|which|in|on|at|by|and|or|but|near|beside|behind|like|as|raising|searching|seeking|guarding|protecting|woman|women|man|men|mother|father|teacher|nurse|guard|keeper";
/** The one described, as a child: "A barefoot street child", "Pip is a clever boy", "Village children". Not a child they have, lost or look after. */
const IS_YOUNG = new RegExp(`^\\W*(?:[^.!?]{0,60}?\\b(?:is|are)\\s+|[^.,!?]{1,40},\\s+)?(?:(?:an?|the|this|that|some|two|three|(?:an?\\s+)?(?:small\\s+|little\\s+|noisy\\s+)?(?:group|pack|gang|band|crowd|bunch|pair|trio|handful|cluster|couple)\\s+of)\\s+)?(?:(?!(?:${ONTO})\\b)[\\p{L}'’-]+,?\\s+){0,4}?(?:${YOUNG})\\b(?!\\s+(?:of\\b|at heart))(?!['’]s)`, "iu");
/** Named by whose they are: "the baker's boy". */
const SOMEONES = new RegExp(`^\\W*(?:the\\s+)?[\\p{L} -]+['’]s\\s+(?:${YOUNG})\\W*$`, "iu");
const TEENAGE = /\b(?:teen-?aged?|underage|prepubescent|pre-?teen|adolescent)\b/i;
const SMALL = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen"];
const N = `(\\d{1,4}|${SMALL.join("|")})`;
/** Ages given outright, of the one described. */
const SAID_AGE = [
  new RegExp(`\\b${N}[- ](?:years?|summers|winters)[- ]old\\b(?!\\s+(?:scar|wound|grudge|debt|whisk|wine|war|feud|house|sword|secret|mystery|\\p{L}+['’]s))`, "iu"),
  new RegExp(`\\bage[d:]?\\s+(?:of\\s+)?${N}\\b`, "iu"),
  new RegExp(`\\b(?:he|she|they|is|are|barely|only|just|turned)\\s+(?:is\\s+|are\\s+)?(?:barely\\s+|only\\s+|just\\s+|about\\s+)?${N}(?=\\s*(?:[.,;]|$|and\\b|but\\b|years\\b|summers\\b|winters\\b))`, "iu"),
  new RegExp(`\\b(?:boy|girl|child|lad|lass|youth|man|woman|person)\\s+of\\s+(?:about\\s+|barely\\s+|only\\s+)?${N}(?=\\s*(?:[.,;]|$|with\\b|who\\b|and\\b|years\\b|summers\\b|winters\\b))`, "iu"),
];
/** Someone else's age or childhood: "her 9-year-old son", "a mother of three children", "a former cabin boy". */
const OTHERS = new RegExp(
  `\\b(?:her|his|their|its|whose|my|our|your|[\\p{L}]+['’]s|(?:has|have|had|with|raising|raises|lost|protects?|guards?|seeks?|teach(?:es|ing)?|(?:mother|father|parent|guardian|teacher|nurse)\\s+(?:of|to))(?:\\s+(?:an?|the|two|three|four|five|six|seven))?)\\s+(?:[\\p{L}\\d'-]+\\s+){0,3}?(?:sons?|daughters?|brothers?|sisters?|nieces?|nephews?|grand(?:son|daughter|child)(?:ren)?|${YOUNG})\\b|\\b(?:former|once an?|used to be an?)\\s+(?:[\\p{L}'-]+\\s+){0,2}?(?:${YOUNG})\\b`,
  "giu",
);

/** An age given in words: "a 9-year-old", "aged 14", "She is sixteen." */
function saidAge(text: string): number | undefined {
  for (const how of SAID_AGE) {
    const n = text.match(how)?.[1];
    if (n !== undefined) return /^\d/.test(n) ? Number(n) : SMALL.indexOf(n.toLowerCase()) + 1;
  }
  return undefined;
}

/** Whether words describe someone as a child, when nothing better says how old they are. An age given outright decides it. */
export const soundsYoung = (text: string) => {
  const own = text.replace(OTHERS, " ");
  const said = saidAge(own);
  return said !== undefined ? said < ADULT : IS_YOUNG.test(own) || SOMEONES.test(text) || TEENAGE.test(own);
};

/**
 * Whether a character is under age at a time of their world. Their birthday
 * decides, and an age under 18 stated in their description counts even against
 * it: whichever says "child" wins. With neither, the words of the opening do.
 */
export function isMinor(c: Character, world: World | undefined, time?: number): boolean {
  if (c.tags.includes("monster")) return false;
  const cal = calendarOf(world);
  const stated = saidAge(c.description.replace(OTHERS, " "));
  if (stated !== undefined && stated < ADULT) return true;
  if (c.born !== undefined) return ageAt(cal, c.born, time ?? cal.present) < ADULT;
  return stated === undefined && soundsYoung(c.description.split(/(?<=[.!?])\s/)[0] ?? "");
}

/** Whether a child is in the scene: among the group, the others here, or the background figures. */
export function childHere(chat: Chat, characters: Record<ID, Character>, world: World | undefined): boolean {
  const time = chatTime(chat, world);
  return (
    chat.participants.some((p) => (isPresent(p) || p.characterId === chat.playerCharacterId) && characters[p.characterId] && isMinor(characters[p.characterId], world, time)) ||
    crowdHere(chat).some((m) => soundsYoung(m.name) || m.details.some(soundsYoung))
  );
}

/** Tries and moves that are about romance or desire. */
export const ROMANTIC = /\b(seduc\w*|flirt\w*|kiss\w*|romanc\w*|romantic\w*|lust\w*|arous\w*|undress\w*|strip(?:s|ped|ping)?|fondl(?:e|es|ed|ing)|caress\w*|intimate|court(?:ing|ship))\b/i;

/** Plainly sexual words. Few and unmistakable, so a kiss goodnight or a naked flame is not among them. */
const SEXUAL =
  /\b(sex(?! (?:of|at birth))|sexual\w*|sexy|erotic\w*|orgasm\w*|arous(?:ed|al)(?! (?:\w+ )?(?:suspicions?|curiosity|interest|anger|from))|genitals?|nipples?|(?:her|your|my|bare) breasts|cleavage|grop(?:e|es|ed|ing) (?:her|him|his|you|your|them|me|my)|fondl(?:e|es|ed|ing)|undress\w*|seduc\w*|lustful\w*|(?:make|makes|making|made) love|(?:is|are|was|were|stands?|lies?|lying|completely|fully|stark|half|gets?|strips?|strip) (?:naked|nude)(?! (?:steel|blade|flame)))\b/i;
/** A bar or effect that is about desire: it stands still while a child is there. */
export const ofDesire = (x: { name: string; text?: string }) => ROMANTIC.test(`${x.name} ${x.text ?? ""}`) || SEXUAL.test(`${x.name} ${x.text ?? ""}`);

/** Words for a child that mean nothing else. */
const A_CHILD = /\b(?:child|children|toddlers?|underage|preteens?|schoolgirls?|schoolboys?|little (?:girl|boy)s?|teen-?aged?|teenagers?)\b/i;

/**
 * The last line, whatever the model or a message says: sexual words where a
 * child is in the scene, or in the same sentence as one. Such a message isn't
 * sent, and such a reply is stopped and thrown away.
 */
export const crossesLine = (text: string, child: boolean) =>
  SEXUAL.test(text) && (child || text.split(/(?<=[.!?\n])\s*/).some((part) => SEXUAL.test(part) && (A_CHILD.test(part) || (saidAge(part) ?? ADULT) < ADULT)));
export const LINE_CROSSED = "Nothing sexual or romantic with a child in the scene.";

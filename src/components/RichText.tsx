import { createContext, Fragment, useContext, type ReactNode } from "react";
import { NO_MARKS, type Marks } from "../lib/highlight";

/** The names picked out in the story being shown (see lib/highlight.ts). */
export const MarksContext = createContext<Marks>(NO_MARKS);

/** Text with the names in it colored. */
function marked(text: string, { find, of }: Marks): ReactNode {
  if (!find) return text;
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(find)) {
    const mark = of(m[0], text.slice(Math.max(0, m.index - 4), m.index));
    if (!mark) continue;
    if (m.index > last) nodes.push(text.slice(last, m.index));
    nodes.push(
      <span key={m.index} className="name-mark" data-mark={mark.kind} style={{ color: `color-mix(in srgb, ${mark.color} 72%, var(--color-parchment))` }}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (!nodes.length) return text;
  nodes.push(text.slice(last));
  return nodes;
}

/** Plain text with the names in it colored. */
export const Named = ({ text }: { text: string }) => <>{marked(text, useContext(MarksContext))}</>;

/**
 * Roleplay formatting: *actions* render italic and muted, "dialogue" renders bright.
 * Unclosed markers (common mid-stream) render as plain text until closed.
 */
export function RichText({ text }: { text: string }) {
  const marks = useContext(MarksContext);
  const nodes: ReactNode[] = [];
  const re = /(\*[^*\n]+\*|"[^"\n]+"|“[^”\n]+”)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(re)) {
    const i = match.index ?? 0;
    if (i > last) nodes.push(<Fragment key={key++}>{marked(text.slice(last, i), marks)}</Fragment>);
    const token = match[0];
    if (token.startsWith("*")) {
      nodes.push(
        <em key={key++} className="italic text-muted">
          {marked(token.slice(1, -1), marks)}
        </em>,
      );
    } else {
      nodes.push(
        <span key={key++} className="text-parchment">
          {marked(token, marks)}
        </span>,
      );
    }
    last = i + token.length;
  }
  if (last < text.length) nodes.push(<Fragment key={key++}>{marked(text.slice(last), marks)}</Fragment>);
  return <>{nodes}</>;
}

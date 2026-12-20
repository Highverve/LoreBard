import { Fragment, type ReactNode } from "react";

/**
 * Roleplay formatting: *actions* render italic and muted, "dialogue" renders bright.
 * Unclosed markers (common mid-stream) render as plain text until closed.
 */
export function RichText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  const re = /(\*[^*\n]+\*|"[^"\n]+"|“[^”\n]+”)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(re)) {
    const i = match.index ?? 0;
    if (i > last) nodes.push(<Fragment key={key++}>{text.slice(last, i)}</Fragment>);
    const token = match[0];
    if (token.startsWith("*")) {
      nodes.push(
        <em key={key++} className="italic text-muted">
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(
        <span key={key++} className="text-parchment">
          {token}
        </span>,
      );
    }
    last = i + token.length;
  }
  if (last < text.length) nodes.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  return <>{nodes}</>;
}

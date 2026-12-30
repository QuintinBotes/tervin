/**
 * A whole sentence with a control or a piece of code drawn inside it.
 *
 * The sentence stays one key, so a language puts the piece where its own word order wants it
 * and ends the sentence itself. Each name of `nodes` is the text it takes the place of: a
 * `{placeholder}` that `t` was given nothing for, or the words themselves.
 */

import { createElement, Fragment, type ReactNode } from "react";

export function withNodes(sentence: string, nodes: Record<string, ReactNode>): ReactNode[] {
  let parts: ReactNode[] = [sentence];
  for (const [text, node] of Object.entries(nodes)) {
    parts = parts.flatMap((part): ReactNode[] =>
      typeof part === "string"
        ? part.split(text).flatMap((piece, i): ReactNode[] => (i === 0 ? [piece] : [createElement(Fragment, { key: `${text}${i}` }, node), piece]))
        : [part],
    );
  }
  return parts;
}

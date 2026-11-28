/**
 * Owns the state one parse threads through its readers: the line cursor that
 * block readers advance, and the parse context (normalized options plus link
 * reference definitions) that block and inline readers share.
 */

import { normalizeResourceProtocol, type MentionTarget } from "@/document";
import { lineFeed, type MarkdownOptions } from "../shared";

export type MarkdownParseContext = {
  // Keyed by normalized label, and the first definition wins.
  linkReferences: Map<string, LinkReferenceDefinition>;
  // Longest name first, so the longest bare mention wins.
  mentionTargets: readonly MentionTarget[] | null;
  resourceProtocols: ReadonlySet<string> | null;
};

export type LinkReferenceDefinition = {
  title: string | null;
  url: string;
};

export function createMarkdownParseContext({
  mentionTargets,
  resourceProtocols,
}: MarkdownOptions): MarkdownParseContext {
  return {
    linkReferences: new Map(),
    mentionTargets: mentionTargets?.length
      ? [...mentionTargets].sort((left, right) => right.name.length - left.name.length)
      : null,
    resourceProtocols: resourceProtocols?.length
      ? new Set(
          resourceProtocols.map(normalizeResourceProtocol).filter((protocol) => protocol !== null),
        )
      : null,
  };
}

// --- Line cursor ---

export type MarkdownLineCursor = {
  index: number;
  lines: string[];
};

export function createCursor(source: string): MarkdownLineCursor {
  const normalized = source.includes("\r") ? source.replace(/\r\n/g, lineFeed) : source;

  return {
    index: 0,
    lines: normalized.split(lineFeed),
  };
}

export function currentLine(cursor: MarkdownLineCursor) {
  return cursor.lines[cursor.index] ?? "";
}

export function isBlankLine(line: string) {
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (character !== " " && character !== "\t") {
      return false;
    }
  }

  return true;
}

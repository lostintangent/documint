/**
 * Owns the trailing comment directive that persists comment threads in
 * markdown files, in both directions. The wire format is:
 *
 * ```
 * :::documint-comments
 * [
 *   { "anchor": {...}, "comments": [...], "quote": "...", "resolvedAt": "..." }
 * ]
 * :::
 * ```
 *
 * The body is a JSON array of `CommentThread`-shaped objects (see
 * `src/document/comments`). Runtime-only fields (`id`) are stripped on emit
 * and re-derived on parse from the thread's anchor + first-comment timestamp,
 * so persisted markdown stays stable across sessions. An anchor whose quote
 * and context appear more than once saves an `occurrence` (1-based) naming
 * which copy it sits on, and the parser drops one that isn't a positive
 * integer.
 */

import {
  parseCommentThread,
  type Block,
  type CommentThread,
  type DirectiveBlock,
} from "@/document";
import { renderDirective } from "./shared";

const commentDirectiveName = "documint-comments";

export function extractCommentDirective(blocks: Block[]) {
  // Only the trailing comment directive is parsed as comments; comment
  // directives anywhere else in the document are silently dropped from output
  // rather than rendered as content. That asymmetry is why we capture-then-
  // filter instead of doing both in one pass.
  const lastBlock = blocks.at(-1);
  const trailingCommentBlock = lastBlock && isCommentDirectiveBlock(lastBlock) ? lastBlock : null;
  const contentBlocks = blocks.filter((block) => !isCommentDirectiveBlock(block));

  return {
    blocks: contentBlocks,
    comments: trailingCommentBlock ? parseCommentThreads(trailingCommentBlock.body) : [],
  };
}

export function serializeCommentAppendix(comments: readonly CommentThread[]) {
  return renderDirective({
    attributes: "",
    body: JSON.stringify(comments.map(serializeCommentThread), null, 2),
    name: commentDirectiveName,
  });
}

// Soft-fails to an empty array on any malformed input — invalid JSON, a
// non-array root, or array entries that don't shape-check as comment threads.
function parseCommentThreads(body: string): CommentThread[] {
  let parsed: unknown;

  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed.flatMap((candidate) => {
    const thread = parseCommentThread(candidate);
    return thread ? [thread] : [];
  });
}

function isCommentDirectiveBlock(block: Block): block is DirectiveBlock {
  return block.type === "directive" && block.name === commentDirectiveName;
}

function serializeCommentThread({ id: _id, ...thread }: CommentThread) {
  return thread;
}

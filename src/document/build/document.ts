// Canonical document construction and incremental edits. Builders own semantic
// node canonicalization (`plainText`, mark order, and default values), so this
// layer preserves block and metadata identity while sealing comment-thread IDs.
// The public surface is intentionally tiny: three operations cover every
// document-altering edit the editor, markdown layer, and host can express.

import type { CommentThread } from "../comments";
import { sealCommentThreadIds } from "../comments/threads";
import type { Block, Document, DocumentMetadata } from "../model/types";

export function createDocument(
  blocks: Block[],
  comments: CommentThread[] = [],
  metadata: DocumentMetadata | null = null,
): Document {
  return {
    blocks: [...blocks],
    comments: sealCommentThreadIds(comments),
    metadata,
  };
}

// Replace `count` root-level blocks at `rootIndex` with `replacements`,
// returning a new document. Roots outside the replacement range keep their
// object identity (`===`) even when their structural path shifts; paths are
// index-time runtime addresses, not fields stamped onto semantic nodes.
export function spliceDocument(
  document: Document,
  rootIndex: number,
  count: number,
  replacements: Block[],
): Document {
  return {
    blocks: [
      ...document.blocks.slice(0, rootIndex),
      ...replacements,
      ...document.blocks.slice(rootIndex + count),
    ],
    comments: document.comments,
    metadata: document.metadata,
  };
}

export function spliceCommentThreads(
  document: Document,
  index: number,
  count: number,
  threads: CommentThread[],
): Document {
  const comments = [
    ...document.comments.slice(0, index),
    ...threads,
    ...document.comments.slice(index + count),
  ];

  return {
    blocks: document.blocks,
    comments: sealCommentThreadIds(comments),
    metadata: document.metadata,
  };
}

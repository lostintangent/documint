/**
 * Immutable CRUD operations and queries for comment threads.
 */

import {
  FNV_OFFSET_BASIS,
  HASH_SEPARATOR_CHAR_CODE,
  finishHash,
  mixByteIntoHash,
  mixStringIntoHash,
} from "../model/fnv";
import type { TextAnchor, TextAnchorCapture } from "../query/anchors/text";
import type { Comment, CommentThread } from "./types";

export function createCommentThread(options: {
  quote: string;
  body: string;
  anchor: TextAnchor;
  createdAt?: string;
}): CommentThread {
  const createdAt = options.createdAt ?? new Date().toISOString();
  const comment = createComment({
    body: options.body,
    updatedAt: createdAt,
  });

  // Keys follow the parser's order, so a new thread saves the same bytes a
  // reload of it does.
  return {
    id: createCommentThreadId(options.anchor, options.quote, options.body, createdAt),
    quote: options.quote,
    anchor: options.anchor,
    comments: [comment],
  };
}

export function replyToCommentThread(
  thread: CommentThread,
  options: {
    body: string;
    updatedAt?: string;
  },
): CommentThread {
  const comment = createComment(options);

  return {
    ...thread,
    comments: [...thread.comments, comment],
  };
}

export function editCommentInThread(
  thread: CommentThread,
  commentIndex: number,
  body: string,
  updatedAt = new Date().toISOString(),
): CommentThread {
  const normalizedBody = body.trim();
  if (normalizedBody.length === 0) {
    return thread;
  }

  let didChange = false;
  const comments = thread.comments.map((comment, index) => {
    if (index !== commentIndex || comment.body === normalizedBody) {
      return comment;
    }

    didChange = true;

    return {
      ...comment,
      body: normalizedBody,
      updatedAt,
    };
  });

  if (!didChange) {
    return thread;
  }

  return {
    ...thread,
    comments,
  };
}

export function deleteCommentFromThread(
  thread: CommentThread,
  commentIndex: number,
): CommentThread | null {
  const comments = thread.comments.filter((_, index) => index !== commentIndex);

  if (comments.length === thread.comments.length) {
    return thread;
  }

  if (comments.length === 0) {
    return null;
  }

  return {
    ...thread,
    comments,
  };
}

export function markCommentThreadAsResolved(
  thread: CommentThread,
  resolved: boolean,
  resolvedAt = new Date().toISOString(),
): CommentThread {
  if (isResolvedCommentThread(thread) === resolved) {
    return thread;
  }

  return {
    ...thread,
    resolvedAt: resolved ? resolvedAt : undefined,
  };
}

// Write a re-captured anchor and quote back to a thread, returning the same
// thread when neither changed so unchanged comment arrays keep identity.
export function repairCommentThread(
  thread: CommentThread,
  { anchor, quote }: TextAnchorCapture,
): CommentThread {
  const unchanged =
    quote === thread.quote &&
    (anchor.kind ?? null) === (thread.anchor.kind ?? null) &&
    (anchor.prefix ?? null) === (thread.anchor.prefix ?? null) &&
    (anchor.suffix ?? null) === (thread.anchor.suffix ?? null);

  return unchanged ? thread : { ...thread, anchor, quote };
}

export function isResolvedCommentThread(thread: CommentThread): boolean {
  return thread.resolvedAt != null;
}

// Threads always hold at least one comment: creation adds the first, parsing
// rejects empty threads, and deleting the last comment deletes the thread.
export function getCommentThreadUpdatedAt(thread: CommentThread): string {
  return thread.comments.reduce(
    (latest, comment) => (comment.updatedAt > latest ? comment.updatedAt : latest),
    thread.comments[0]!.updatedAt,
  );
}

// Comment threads arriving without an `id` (the markdown layer parsed them, or
// a host constructed one ad-hoc) get sealed with the same comment-owned recipe
// `createCommentThread` uses for in-process construction. If persisted content
// contains identical ID-less threads, there is no durable identity signal left;
// duplicates are made unique deterministically by list order within the snapshot.
export function sealCommentThreadIds(threads: CommentThread[]): CommentThread[] {
  const seenIds = new Set<string>();
  const collisionCounts = new Map<string, number>();

  return threads.map((thread) => {
    const firstComment = thread.comments[0];
    const baseId =
      thread.id ||
      createCommentThreadId(
        thread.anchor,
        thread.quote,
        firstComment?.body ?? "",
        firstComment?.updatedAt ?? "",
      );
    const id = nextUniqueCommentThreadId(baseId, seenIds, collisionCounts);

    return id === thread.id ? thread : { ...thread, id };
  });
}

function nextUniqueCommentThreadId(
  baseId: string,
  seenIds: Set<string>,
  collisionCounts: Map<string, number>,
) {
  if (!seenIds.has(baseId)) {
    seenIds.add(baseId);
    return baseId;
  }

  let collisionCount = collisionCounts.get(baseId) ?? 1;
  let id = `${baseId}.${collisionCount}`;

  while (seenIds.has(id)) {
    collisionCount += 1;
    id = `${baseId}.${collisionCount}`;
  }

  collisionCounts.set(baseId, collisionCount + 1);
  seenIds.add(id);
  return id;
}

// Markdown persistence omits thread IDs, so the generated handle is derived
// only from persisted comment content.
function createCommentThreadId(
  anchor: TextAnchor,
  quote: string,
  body: string,
  updatedAt: string,
): string {
  const seed = `${anchor.kind ?? ""}:${anchor.prefix ?? ""}:${anchor.suffix ?? ""}:${quote}:${body}:${updatedAt}`;
  let hash = mixStringIntoHash(FNV_OFFSET_BASIS, "commentThread");
  hash = mixByteIntoHash(hash, HASH_SEPARATOR_CHAR_CODE);
  hash = mixStringIntoHash(hash, seed);

  return `commentThread-${finishHash(hash).toString(36)}`;
}

function createComment(options: { body: string; updatedAt?: string }): Comment {
  return {
    body: options.body,
    updatedAt: options.updatedAt ?? new Date().toISOString(),
  };
}

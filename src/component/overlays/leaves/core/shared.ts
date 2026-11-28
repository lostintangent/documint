// Type vocabulary and shared resolvers for the leaf system. Document leaves
// are contextual surfaces anchored to editor layout geometry. Fixed leaves
// are viewport chrome and do not extend `DocumentAnchorTarget`.
//
//   1. Hooks (useCursor / useSelection / usePointer) emit a
//      `DocumentAnchorTarget` subtype — the declarative "I attach here,
//      render this kind of leaf" candidate.
//   2. Documint resolves each candidate's anchor against the prepared
//      layout into a `DocumentAnchorResolution` — the geometric form
//      `DocumentAnchor` consumes.
//   3. `DocumentAnchor` renders the resolution; the kind discriminator picks
//      the leaf-specific React component (LinkLeaf, AnnotationLeaf, …).

import {
  isCanvasDirectActivationTarget,
  type EditorCommentState,
  type EditorHoverTarget,
  type EditorPresence,
  type EditorSelectionPoint,
  type EditorSelectionRange,
  type SelectionFormatting,
} from "@/editor";
import type { CompletionLeafProps } from "../../../completions/useCompletions";

// Declarative anchoring intent emitted by leaf-producing hooks. Every
// document-backed leaf candidate kind extends this target.
export type DocumentAnchorTarget = {
  // Document point the leaf attaches to. The host derives the line-bottom
  // y (`top`), caret-x (`left`), and line height (`anchorHeight`) from it.
  anchor: EditorSelectionPoint;
  // Override the anchor line's document-space y range, which the leaf sits
  // below or flips above. Table leaves use the cell's border box.
  extentOverride?: { bottom: number; top: number };
  // Override `left` when the leaf's x doesn't come from the anchor — e.g.
  // table leaves (cell text-left) or selection-annotation (range-start).
  leftOverride?: number;
  // Extra vertical breathing room from the anchor, applied symmetrically
  // above or below. Selection-annotation uses 2 to clear the highlight.
  paddingY?: number;
};

// Reference-stable comparison hooks use to skip leaf re-renders when the
// underlying anchor target hasn't moved.
export function areDocumentAnchorTargetsEqual(
  previous: DocumentAnchorTarget,
  next: DocumentAnchorTarget,
) {
  return (
    previous.anchor.path === next.anchor.path &&
    previous.anchor.offset === next.anchor.offset &&
    previous.extentOverride?.bottom === next.extentOverride?.bottom &&
    previous.extentOverride?.top === next.extentOverride?.top &&
    previous.leftOverride === next.leftOverride &&
    previous.paddingY === next.paddingY
  );
}

// The fully-resolved geometric form of a `DocumentAnchorTarget`. Hooks emit
// the target (declarative); Documint resolves it against the prepared
// layout, then adds the cross-cutting presentation flags.
export type DocumentAnchorResolution = {
  // Height of the anchor line, or of the target's extent override. The
  // above-flip uses this plus the shell's own height to clear it.
  anchorHeight: number;
  // True for hover leaves (renders the bridge child as the pointer
  // hand-off surface). False for cursor and selection leaves — the
  // wrapper also becomes pointer-event-transparent (see styles.css).
  bridge: boolean;
  // Coordinates relative to the `DocumentAnchor` origin, or document-absolute
  // when it has none.
  left: number;
  top: number;
  // Hover-bridge handlers — set only when `bridge: true`. The handlers
  // don't read the event payload, so they're typed as no-arg callbacks
  // compatible with both React synthetic events and native `addEventListener`
  // (the anchor uses native listeners to bypass shadow-DOM event retargeting).
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  // Extra vertical breathing room from the anchor, applied symmetrically
  // above or below (CSS variable `--leaf-padding-y`).
  paddingY: number;
};

// Leaf shown when the caret sits on an empty top-level paragraph — the
// block-insertion menu (heading, list, table, …).
export type InsertionLeaf = DocumentAnchorTarget & {
  kind: "insertion";
};

// Leaf shown when the caret sits inside a table cell — the table-editing
// menu (insert/delete row/column, delete table).
export type TableLeaf = DocumentAnchorTarget & {
  columnCount: number;
  kind: "table";
  rowCount: number;
};

// Leaf shown when there's an active text selection — the annotation
// toolbar (formatting marks + add-comment trigger). Promoting this leaf
// after a comment is added produces a `ThreadLeaf`.
export type AnnotationLeaf = DocumentAnchorTarget & {
  formatting: SelectionFormatting;
  kind: "annotation";
  selection: EditorSelectionRange;
};

// Leaf shown when hover or caret lands on a link span.
export type LinkLeaf = DocumentAnchorTarget & {
  endOffset: number;
  kind: "link";
  path: string;
  startOffset: number;
  title: string | null;
  url: string;
};

// Leaf showing a comment thread. Produced by two paths:
//   - usePointer / useCursor when hover or caret lands on a commented span.
//   - useSelection when a selection-annotation leaf is promoted post-submit.
// Both paths emit this same shape so the renderer doesn't normalize.
export type ThreadLeaf = DocumentAnchorTarget & {
  // Plays the entry animation for a freshly-promoted thread; false for
  // hover/cursor-derived threads.
  animateInitialComment: boolean;
  kind: "thread";
  // Set when the commented span is also a link (hover/cursor path); null
  // for selection-promoted threads.
  link: { title: string | null; url: string } | null;
  thread: EditorCommentState["threads"][number];
  threadIndex: number;
};

// Leaf shown while the caret is positioned after a completion trigger (e.g.
// `:` for emoji, `@` for mentions) — the inline suggestion list. The anchor
// points to the trigger character so `DocumentAnchor` positions the popover
// at that line's bottom, with the normal above/below flip.
export type CompletionLeaf = DocumentAnchorTarget &
  CompletionLeafProps & {
    kind: "completion";
  };

export type SearchLeaf = {
  activeMatchNumber: number;
  canNavigate: boolean;
  caseSensitive: boolean;
  kind: "search";
  matchCount: number;
  onChange: (query: string) => void;
  onClose: () => void;
  onDismiss: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onToggleCaseSensitive: () => void;
  query: string;
};

// Resolves an editor hover/selection-point target into the leaf candidate
// that should appear for it. Shared between usePointer (hover) and
// useCursor (caret-on-annotated-span) since the discrimination is the
// same in both contexts.
export function resolveContextualLeaf(
  target: EditorHoverTarget | null,
  threads: EditorCommentState["threads"],
  ranges: EditorCommentState["ranges"],
): ThreadLeaf | LinkLeaf | null {
  if (!target || isCanvasDirectActivationTarget(target)) {
    return null;
  }

  if (target.commentThreadIndex !== null) {
    const thread = threads[target.commentThreadIndex] ?? null;
    // Comment leaves anchor to the start of the comment range, not the
    // hover point.
    const range = ranges.find((entry) => entry.threadIndex === target.commentThreadIndex);
    if (!thread || !range) {
      return null;
    }

    return {
      anchor: { path: range.path, offset: range.startOffset },
      animateInitialComment: false,
      kind: "thread",
      link:
        target.kind === "link"
          ? {
              title: target.title,
              url: target.url,
            }
          : null,
      thread,
      threadIndex: target.commentThreadIndex,
    };
  }

  if (target.kind !== "link") {
    return null;
  }

  return {
    anchor: { path: target.path, offset: target.startOffset },
    endOffset: target.endOffset,
    kind: "link",
    path: target.path,
    startOffset: target.startOffset,
    title: target.title,
    url: target.url,
  };
}

export function resolvePresenceName(presence: EditorPresence) {
  return (presence.fullName ?? presence.username).trim() || "Presence";
}

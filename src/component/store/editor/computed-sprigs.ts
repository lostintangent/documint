import {
  getCommentState,
  getSelectionFormatting,
  getSelectionRange,
  measureCaretTarget,
  measureInlineImageBounds,
  measureVisualCaret,
  normalizeSelection,
  resolveActiveCommentIndex,
  resolveCursorViewportStatus,
  resolveImageAtSelection,
  resolveIndexedBlockContainingPath,
  type EditorLayoutState,
  type IndexedInline,
  type EditorSelectionRange,
  type EditorState,
  type CaretTarget,
  type LayoutRect,
  type NormalizedEditorSelection,
  type SelectionFormatting,
  type DocumentResources,
} from "@/editor";
import { createComputedSprig, createParameterizedSprig } from "../core/computed";
import {
  equalArraysByIdentity,
  equalCommentRanges,
  equalCommentStates,
  equalNullableBy,
  equalNormalizedSelections,
} from "../core/equality";
import { renderedLayoutSprig } from "../layout/sprigs";
import { documentIndexSprig, editorStateSprig } from "./sprigs";

// Two-point bounding box for a non-collapsed selection. Sprig output is
// nullable (collapsed selections produce no handles); consumers handle
// the null case explicitly.
export type SelectionHandles = {
  end: { left: number; top: number };
  start: { left: number; top: number };
};

export type ImageAtCursor = {
  bounds: LayoutRect;
  inline: IndexedInline;
  maxWidth: number | null;
};

const equalSelectionRanges = equalNullableBy<EditorSelectionRange>((range) => [
  range.path,
  range.startOffset,
  range.endOffset,
]);

const equalSelectionHandles = equalNullableBy<SelectionHandles>((handles) => [
  handles.start.left,
  handles.start.top,
  handles.end.left,
  handles.end.top,
]);

const equalCaretTargets = equalNullableBy<CaretTarget>((target) => [
  target.blockPath,
  target.path,
  target.height,
  target.left,
  target.offset,
  target.top,
]);

const equalImageAtCursors = equalNullableBy<ImageAtCursor>((target) => [
  target.maxWidth,
  target.bounds.left,
  target.bounds.top,
  target.bounds.width,
  target.bounds.height,
]);

// Exported because the overlay leaf equality (`equalAnnotationLeaf`) reuses
// it. Identity works on `marks` because marks are immutable in this codebase.
export function equalSelectionFormatting(a: SelectionFormatting, b: SelectionFormatting) {
  return a.supported === b.supported && equalArraysByIdentity(a.marks, b.marks);
}

// Depends on `documentIndexSprig` rather than `editorStateSprig` so selection-
// only transitions don't trigger a `getCommentState` walk. Comment state is
// purely a function of the document; the selection-side change has no effect.
const commentStateSprig = createComputedSprig(
  [documentIndexSprig],
  (_store, documentIndex) => getCommentState(documentIndex),
  equalCommentStates,
);

// Exported because overlay leaf sprigs depend on it (the comment-thread
// leaf needs the thread list to look up by index).
export const commentThreadsSprig = createComputedSprig(
  [commentStateSprig],
  (_store, commentState) => commentState.threads,
  equalArraysByIdentity,
);

// Exported because overlay leaf sprigs depend on it (cursor and pointer
// leaves need ranges to detect commented spans under the caret/hover).
export const commentRangesSprig = createComputedSprig(
  [commentStateSprig],
  (_store, commentState) => commentState.ranges,
  equalCommentRanges,
);

/* Selection */

export const normalizedSelectionSprig = createComputedSprig(
  [editorStateSprig],
  (_store, state) => normalizeSelection(state),
  equalNormalizedSelections,
);

// These three are exported because overlay leaf sprigs depend on them to
// build selection-leaf / annotation-leaf view models.
export const selectionRangeSprig = createComputedSprig(
  [editorStateSprig],
  (_store, state) => getSelectionRange(state),
  equalSelectionRanges,
);

export const selectionFormattingSprig = createComputedSprig(
  [editorStateSprig],
  (_store, state) => getSelectionFormatting(state),
  equalSelectionFormatting,
);

export const selectionHandlesSprig = createComputedSprig(
  [normalizedSelectionSprig, renderedLayoutSprig],
  (_store, normalizedSelection, layout): SelectionHandles | null => {
    if (!layout) {
      return null;
    }

    return resolveSelectionHandles(layout, normalizedSelection);
  },
  equalSelectionHandles,
);

// `normalizedSelectionSprig` already covers selection + documentIndex via
// its own deps, so it's the right subscription target. The rendered layout
// ties the resolution to the painted frame.
export const caretInViewportSprig = createComputedSprig(
  [normalizedSelectionSprig, renderedLayoutSprig],
  (_store, normalizedSelection, layout): boolean => {
    if (!layout) {
      return true;
    }

    const status = resolveCursorViewportStatus(layout, normalizedSelection.end);
    return status !== "above" && status !== "below";
  },
);

export const caretTargetSprig = createComputedSprig(
  [normalizedSelectionSprig, renderedLayoutSprig],
  (_store, normalizedSelection, layout): CaretTarget | null => {
    if (!layout) {
      return null;
    }

    return measureCaretTarget(layout.layout, normalizedSelection.end);
  },
  equalCaretTargets,
);

/* Host */

export const activeBlockPathSprig = createComputedSprig(
  [editorStateSprig],
  (_store, state) =>
    resolveIndexedBlockContainingPath(state.documentIndex, state.selection.focus.path)?.path ??
    null,
);

/* Images */

export const imageAtCursorSprig = createParameterizedSprig(
  [editorStateSprig, normalizedSelectionSprig, renderedLayoutSprig],
  (
    _store,
    [resources]: readonly [DocumentResources | null],
    state,
    normalizedSelection,
    layout,
  ) => {
    if (!resources || !layout) {
      return null;
    }

    return resolveImageAtCursor(state, layout, normalizedSelection, resources);
  },
  equalImageAtCursors,
);

function resolveImageAtCursor(
  state: EditorState,
  layout: EditorLayoutState,
  normalizedSelection: NormalizedEditorSelection,
  resources: DocumentResources,
): ImageAtCursor | null {
  if (!normalizedSelection.collapsed) {
    return null;
  }

  const imageInline = resolveImageAtSelection(state);

  if (!imageInline) {
    return null;
  }

  const bounds = measureInlineImageBounds(layout.layout, {
    offset: imageInline.start,
    path: state.selection.anchor.path,
  });
  const maxWidth =
    imageInline.node.type === "image"
      ? (resources.images.get(imageInline.node.url)?.intrinsicWidth ?? null)
      : null;

  return bounds ? { bounds, inline: imageInline, maxWidth } : null;
}

function resolveSelectionHandles(
  layout: EditorLayoutState,
  selection: NormalizedEditorSelection,
): SelectionHandles | null {
  if (selection.collapsed) {
    return null;
  }

  const startCaret = measureVisualCaret(layout.layout, selection.start)?.caret;
  const endCaret = measureVisualCaret(layout.layout, selection.end)?.caret;

  if (!startCaret || !endCaret) {
    return null;
  }

  return {
    end: {
      left: endCaret.left,
      top: endCaret.top + endCaret.height,
    },
    start: {
      left: startCaret.left,
      top: startCaret.top,
    },
  };
}

export const activeCommentIndexSprig = createParameterizedSprig(
  [editorStateSprig, commentRangesSprig],
  (_store, [readOnly]: readonly [boolean], state, ranges) =>
    readOnly ? null : resolveActiveCommentIndex(state, ranges),
);

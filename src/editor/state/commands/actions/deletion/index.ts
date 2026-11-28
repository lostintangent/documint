import { rootBlockPath, type ListBlock } from "@/document";
import type { DocumentIndex } from "../../../index/types";
import type { DeletionDirection } from "../../../effects";
import type { EditorState, EditorStateAction } from "../../../types";
import { resolveAdjacentEditorPathWithTextInFlow, resolveRootBlock } from "../../../index/query";
import { isSelectionCollapsed, target, type EditorSelectionPoint } from "../../../selection";
import { resolveSelectionTextReplacement } from "../insertion/replace";
import { areCompatibleLists } from "../shared";
import {
  joinLists,
  resolveBoundaryPathContext,
  resolveInFlowBoundaryDelete,
  shiftedBlockPathTarget,
  type BoundaryPathContext,
} from "./boundary-collapse";
import { resolveBlockDemotion } from "./block-demote";
import { resolveCharacterDelete } from "./character";

export { resolveWordDeletion } from "./word";

type AdjacentLists = {
  next: ListBlock;
  previous: ListBlock;
};

// Caret-driven deletion has three semantic modes:
//
//   - character (`character.ts`) removes one grapheme inside a text path;
//   - structural (`boundary-collapse.ts` and `block-demote.ts`) handles
//     Backspace/Delete at path and wrapper boundaries;
//   - word (`word.ts`) reuses shared local word offsets, then applies its own
//     conservative policy before spanning root blocks.
//
// `resolveDeletion` composes character deletion with its structural fallback.
// Word commands enter through `resolveWordDeletion` because they resolve a
// larger range before dispatching the same text-replacement action.
//
// Structural deletion also has one small private adjacent-list seam-merge
// override below. It doesn't fit the demote shape (it operates on an empty
// paragraph between two compatible lists rather than at the start of
// a wrapper) but is delete-only and lives here rather than carving
// out a fourth peer file for ~30 lines.
//
// Backward and forward delete share the boundary-collapse rule.
// Forward delete has no overrides today; the asymmetry is intentional
// — there's no forward-direction analog of "demote the wrapper at the
// start" or "join the two lists you're sitting between."
export function resolveDeletion(
  state: EditorState,
  direction: DeletionDirection,
): EditorStateAction | null {
  return (
    resolveExpandedSelectionDelete(state) ??
    resolveCharacterDelete(state, direction) ??
    resolveStructuralDelete(state.documentIndex, state.selection.focus, direction)
  );
}

// Table cells have no structural deletion: their boundaries are handled by
// character delete and same-path splices upstream.
function resolveStructuralDelete(
  documentIndex: DocumentIndex,
  { offset, path }: EditorSelectionPoint,
  direction: DeletionDirection,
): EditorStateAction | null {
  const current = resolveBoundaryPathContext(documentIndex, path);

  if (
    !current ||
    current.blockPath !== path ||
    offset !== (direction === "backward" ? 0 : current.text.length)
  ) {
    return null;
  }

  return (
    (direction === "backward" ? resolveBackwardOverride(documentIndex, current) : null) ??
    resolveInFlowBoundaryDelete(documentIndex, current, direction)
  );
}

function resolveExpandedSelectionDelete(state: EditorState): EditorStateAction | null {
  return isSelectionCollapsed(state.selection)
    ? null
    : resolveSelectionTextReplacement(state.documentIndex, state.selection, "");
}

function resolveBackwardOverride(
  documentIndex: DocumentIndex,
  current: BoundaryPathContext,
): EditorStateAction | null {
  return (
    resolveBlockDemotion(documentIndex, current.path, current.rootIndex) ??
    mergeAdjacentListsAroundEmptyParagraph(documentIndex, current)
  );
}

// Backspace on an empty paragraph sandwiched between two compatible
// lists merges them into a single list, with the cursor landing at
// the deepest-last path of the now-leading items — wherever the
// universal in-flow rule would have left the caret, the override
// matches. Structurally beyond what the in-flow rule produces (it
// would just delete the paragraph and leave the two lists side-by-
// side without joining them), so it's a list-shaped override on the
// root paragraph case.
function mergeAdjacentListsAroundEmptyParagraph(
  documentIndex: DocumentIndex,
  current: BoundaryPathContext,
): EditorStateAction | null {
  const isEmptyRootParagraph =
    current.blockPath === rootBlockPath(current.rootIndex) &&
    current.block.type === "paragraph" &&
    current.text.length === 0;
  const lists = isEmptyRootParagraph
    ? resolveAdjacentCompatibleLists(documentIndex, current.rootIndex)
    : null;

  return lists ? mergeAdjacentLists(documentIndex, current, lists) : null;
}

function resolveAdjacentCompatibleLists(
  documentIndex: DocumentIndex,
  rootIndex: number,
): AdjacentLists | null {
  const previous = resolveRootBlock(documentIndex, rootIndex - 1);
  const next = resolveRootBlock(documentIndex, rootIndex + 1);

  if (!previous || previous.type !== "list" || !next || next.type !== "list") {
    return null;
  }

  return areCompatibleLists(previous, next) ? { next, previous } : null;
}

function mergeAdjacentLists(
  documentIndex: DocumentIndex,
  ctx: BoundaryPathContext,
  lists: AdjacentLists,
): EditorStateAction {
  // Land the caret where the universal in-flow rule would: at the end
  // of the previous in-flow path (the deepest-last leaf of the
  // previous list, which may be inside a nested item rather than at
  // the top-level item's leading paragraph). The path is stable
  // through this splice — the previous list's items get prepended
  // unchanged into the merged list, and the next list's items get
  // appended after, so nothing shifts indices in the previous list's
  // subtree.
  const previousInFlow = resolveAdjacentEditorPathWithTextInFlow(documentIndex, ctx.path, -1);
  const cursorTarget = previousInFlow
    ? shiftedBlockPathTarget(previousInFlow, ctx.rootIndex - 1, "end")
    : target.blockPath(rootBlockPath(ctx.rootIndex - 1), "end");

  return {
    kind: "splice-blocks",
    count: 3,
    blocks: [joinLists(lists.previous, lists.next)],
    rootIndex: ctx.rootIndex - 1,
    selection: cursorTarget,
  };
}

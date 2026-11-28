// Navigation
export {
  moveCaretByViewport,
  moveCaretByWord,
  moveCaretHorizontally,
  moveCaretToDocumentBoundary,
  moveCaretToLineBoundary,
  moveCaretVertically,
  extendSelectionToPoint,
  isCanvasDirectActivationTarget,
  resolveEditorSearchMatches,
  resolveHoverTarget,
  resolveTargetAtOffset,
  resolveWordSelection,
  setSelectionAtPoint,
  updateSelectionFromDrag,
  type EditorHoverTarget,
  type EditorNavigationMode,
} from "./navigation";

// Layout
export {
  measureCaretTarget,
  measureVisualCaret,
  measureInlineImageBounds,
  createEditorLayoutState,
  hasActiveResourcesInViewport,
  type EditorPoint,
  type EditorLayoutState,
  type CaretTarget,
  type LayoutRect,
} from "./layout";

export { hasActiveCommentHighlightsInViewport } from "./anchors";
export type {
  TextDecoration,
  TextDecorationIndex,
  TextDecorationRootUpdate,
} from "./text/decorations";
export type { WordMovement } from "./text/words";
export {
  hasAnimatedDecorationsInViewport,
  reconcileTextDecorationIndex,
  remapTextDecorationIndex,
} from "./text/decorations";
export { createLayoutCache } from "./layout/state/cache";
export {
  createResourceIconSignature,
  createResourceReference,
  type DocumentImageResource,
  type DocumentResourceIcon,
  type DocumentResourceIconNode,
  type DocumentResourceProtocol,
  type DocumentResourceReference,
  type DocumentResourceRegistry,
  type DocumentResources,
  type DocumentResourceVectorIcon,
} from "./resources";

// State lifecycle, selection, and commands
export {
  createEditorState,
  getCaretTextContext,
  getSelectionFormatting,
  getSelectionRange,
  isMetadataPath,
  isRootIndexedBlock,
  normalizeSelection,
  resolveEditorTextAtPath,
  resolveIndexedBlock,
  resolveIndexedBlockContainingPath,
  resolveIndexedTableCell,
  resolveImageAtSelection,
  setSelection,
  takeEditorEffects,
  type DocumentIndex,
  type EditorEffect,
  type IndexedInline,
  type EditorSelection,
  type EditorSelectionPoint,
  type EditorSelectionRange,
  type EditorState,
  type NormalizedEditorSelection,
  type SelectionFormatting,
} from "./state";

export * from "./state/commands";

// Annotations
export {
  getCommentState,
  resolveActiveCommentIndex,
  resolveCursorViewportStatus,
  resolvePresenceTargets,
  resolvePresenceViewport,
  type DocumentPresence,
  type DocumentUser,
  type DocumentUserPresence,
  type EditorCommentRange,
  type EditorCommentState,
  type EditorPresence,
} from "./anchors";

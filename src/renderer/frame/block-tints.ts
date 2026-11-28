// Owns active-block and document-change tints. Text blocks tint each line
// band, while code blocks and table cells tint from their extents in frame
// chrome so a tint never depends on which of their lines are in the window.

import type { Block } from "@/document";
import type { EditorLayoutState, LayoutRect } from "@/editor/layout";
import type { ResolvedEditorTheme } from "../theme";
import {
  resolveDocumentChangeBackgroundColor,
  type DocumentChangeFrameEntry,
} from "./document-changes";

const activeLineVerticalBleed = 2;

// A solid rect, with fade opacity while a live document change is introduced.
export type BlockBackgroundFrame = {
  color: string;
  opacity?: number;
  rect: LayoutRect;
};

export type BlockTintFrames = {
  activeBlockBackground: BlockBackgroundFrame | null;
  documentChangeBackground: BlockBackgroundFrame | null;
};

export const noBlockTints: BlockTintFrames = {
  activeBlockBackground: null,
  documentChangeBackground: null,
};

// Code blocks and table cells tint from their extents in frame chrome instead.
export function hasLineBlockTints(block: Block | null) {
  return block?.type !== "code" && block?.type !== "table";
}

export function resolveDocumentFrameLineBackgrounds({
  activeBlockPath,
  documentChange,
  line,
  theme,
  width,
}: {
  activeBlockPath: string | null;
  documentChange: DocumentChangeFrameEntry | null;
  line: EditorLayoutState["layout"]["lines"][number];
  theme: ResolvedEditorTheme;
  width: number;
}): BlockTintFrames {
  const isActiveBlock = line.blockPath !== null && line.blockPath === activeBlockPath;

  if (!isActiveBlock && !documentChange) {
    return noBlockTints;
  }

  return resolveBlockTints({
    documentChange,
    isActiveBlock,
    rect: { height: line.height, left: 0, top: line.top - activeLineVerticalBleed, width },
    theme,
  });
}

export function resolveBlockTints({
  documentChange,
  isActiveBlock,
  rect,
  theme,
}: {
  documentChange: DocumentChangeFrameEntry | null;
  isActiveBlock: boolean;
  rect: LayoutRect;
  theme: ResolvedEditorTheme;
}): BlockTintFrames {
  return {
    activeBlockBackground: isActiveBlock ? { color: theme.activeBlockBackground, rect } : null,
    documentChangeBackground: documentChange
      ? {
          color: resolveDocumentChangeBackgroundColor(documentChange, theme),
          opacity: documentChange.fade?.progress,
          rect,
        }
      : null,
  };
}

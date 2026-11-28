// Owns visible line, block, and table row range queries over a prepared
// `DocumentLayout`.

import type { DocumentResourceRegistry } from "@/editor/resources";
import { resolveInlinesAtPath } from "../../state/index/query";
import type { DocumentIndex } from "../../state/index/types";
import { findInterleavedVerticalRange, findVerticalRange } from "../lib/vertical-range";
import type { DocumentLayout, LayoutBlock, LayoutLine } from "../measure";
import type { EditorLayoutState } from "../state";

export function findDocumentLayoutBlockRange(layout: DocumentLayout, top: number, height: number) {
  return findVerticalRange(layout.blocks, top, top + height, blockTop, blockBottom);
}

export function findDocumentLayoutLineRange(layout: DocumentLayout, top: number, height: number) {
  return findInterleavedVerticalRange(
    layout.lines,
    top,
    top + height,
    layout.maxLineHeight,
    lineTop,
    lineBottom,
  );
}

// Every cell of a row shares the row's bounds, so a row's first cell places it.
export function findDocumentLayoutTableRowRange(
  layout: DocumentLayout,
  rows: TableRows,
  top: number,
  height: number,
) {
  const bounds = (row: TableRows[number]) => layout.pathBounds.get(row[0]!.path);

  return findVerticalRange(
    rows,
    top,
    top + height,
    (row) => bounds(row)?.top ?? -Infinity,
    (row) => bounds(row)?.bottom ?? -Infinity,
  );
}

export function someVisibleDocumentLayoutLine(
  viewport: EditorLayoutState,
  predicate: (line: LayoutLine, lineIndex: number) => boolean,
): boolean {
  const { layout } = viewport;
  const { height, top } = viewport.viewport;
  const { endIndex, startIndex } = findDocumentLayoutLineRange(layout, top, height);

  for (let lineIndex = startIndex; lineIndex < endIndex; lineIndex += 1) {
    const line = layout.lines[lineIndex]!;

    // Every line in the range starts above the window bottom, but the cells of
    // a table row can put lines that end above the window top inside it.
    if (lineBottom(line) > top && predicate(line, lineIndex)) {
      return true;
    }
  }

  return false;
}

export function hasActiveResourcesInViewport(
  documentIndex: DocumentIndex,
  viewport: EditorLayoutState,
  registry: DocumentResourceRegistry,
): boolean {
  if (registry.active.size === 0 || registry.protocols.size === 0) {
    return false;
  }

  return someVisibleDocumentLayoutLine(viewport, (line) => {
    const inlines = resolveInlinesAtPath(documentIndex, line.path);
    if (!inlines) {
      return false;
    }

    return inlines.some(
      (inline) =>
        inline.node.type === "resource" &&
        inline.end > line.start &&
        inline.start < line.end &&
        registry.active.has(inline.node.url) &&
        registry.protocols.has(inline.node.protocol),
    );
  });
}

type TableRows = readonly (readonly { path: string }[])[];

const blockTop = (block: LayoutBlock) => block.top;
const blockBottom = (block: LayoutBlock) => block.bottom;
const lineTop = (line: LayoutLine) => line.top;
const lineBottom = (line: LayoutLine) => line.top + line.height;

// Owns exact layout for a concrete set of indexed editor blocks. This module resolves
// local line, path, and block geometry without doing viewport virtualization
// or whole-document height estimation.
import { emptyDocumentResources, type DocumentResources } from "@/editor/resources";
import type { DocumentIndex, IndexedBlock } from "../../state";
import { createLayoutCache, type LayoutCache } from "../state/cache";
import { walkLayoutBlocks } from "../lib/block-walk";
import { resolveBlockPaddingY } from "../lib/code-block";
import {
  resolveBlockContentMetrics,
  resolveBlockSurfaceLeft,
  type LayoutContentMetrics,
} from "../lib/content-metrics";
import {
  resolveDocumentLayoutOptions,
  type DocumentLayoutOptions,
  type PartialDocumentLayoutOptions,
} from "../lib/options";
import { layoutTable } from "./table";
import { measureMetadataPrefix, type MetadataLayout } from "./metadata";
import {
  layoutTextContainerLines,
  resolveBlockTypography,
  type LayoutTextInput,
  type LineBoundary,
} from "./text";
import type { LayoutInlineReference } from "./inline-reference";
import { resolveBlockLayoutTextInput } from "./text-input";

export type { DocumentLayoutOptions } from "../lib/options";

export type { LayoutInlineReference } from "./inline-reference";
export type { LineBoundary } from "./text";

export type LayoutLine = {
  blockPath: string | null;
  path: string;
  start: number;
  end: number;
  top: number;
  left: number;
  width: number;
  height: number;
  contentInset: number;
  text: string;
  font: string;
  boundaries: LineBoundary[];
  inlineReferences: LayoutInlineReference[] | null;
};

export type LayoutRect = {
  height: number;
  left: number;
  top: number;
  width: number;
};

export type LayoutBlock = {
  bottom: number;
  blockPath: string;
  depth: number;
  top: number;
  type: DocumentIndex["blocks"][number]["block"]["type"];
};

export type PathBounds = {
  bottom: number;
  left: number;
  right: number;
  top: number;
};

export type DocumentLayout = {
  blocks: LayoutBlock[];
  pathBounds: Map<string, PathBounds>;
  pathLineIndices: Map<string, number[]>;
  height: number;
  lines: LayoutLine[];
  // Tallest line, which bounds how far above a window a line can start and
  // still reach into it.
  maxLineHeight: number;
  metadata: MetadataLayout | null;
  options: DocumentLayoutOptions;
  width: number;
};

export function measureLayoutSlice(
  documentIndex: DocumentIndex,
  options: PartialDocumentLayoutOptions,
  cache = createLayoutCache(),
  resources: DocumentResources | null = null,
): DocumentLayout {
  const bodyLayout = measureBodyLayoutSlice(documentIndex, options, cache, resources);
  const metadata = measureMetadataPrefix(
    documentIndex.document.metadata,
    bodyLayout.options,
    cache,
    resources ?? emptyDocumentResources,
  );

  return composeMetadataPrefix(bodyLayout, metadata);
}

export function measureBodyLayoutSlice(
  documentIndex: DocumentIndex,
  options: PartialDocumentLayoutOptions,
  cache = createLayoutCache(),
  resources: DocumentResources | null = null,
  // Seed for the body-relative running Y cursor. Defaults to
  // `options.paddingY`; metadata composition applies its document prefix
  // offset after body measurement.
  startY?: number,
  blockStartIndex = 0,
  blockEndIndex = documentIndex.blocks.length,
): DocumentLayout {
  const resolvedResources: DocumentResources = resources ?? emptyDocumentResources;
  const resolvedOptions = resolveDocumentLayoutOptions(options);
  const lines: LayoutLine[] = [];
  const pathBounds = new Map<string, PathBounds>();
  const boundedBlockStartIndex = clampBlockIndex(documentIndex, blockStartIndex);
  const boundedBlockEndIndex = clampBlockIndex(documentIndex, blockEndIndex);
  const layoutBlocks = resolveLayoutBlockScope(
    documentIndex,
    boundedBlockStartIndex,
    boundedBlockEndIndex,
  );

  // Layout walks blocks so inert leaves get a positioned geometry slot in
  // document order. Text/source blocks lay out their indexed text projection;
  // tables lay out their indexed cells in one pass; inert leaves reserve a
  // fixed-height extent without emitting any line. Container blocks
  // (blockquote, list, listItem) contribute no layout themselves — their leaf
  // descendants do — so the walk skips them.
  //
  // `blocks` is the per-leaf-block bounding-box index used by the hit-test gap
  // fallback and by the inert-block paint dispatch, in document (and so `top`)
  // order to support binary-search visibility scoping in the paint pass. Every
  // branch lays out contiguously from its starting `y` to its returned `y`.
  const blocks: LayoutBlock[] = [];
  const seedY = startY ?? resolvedOptions.paddingY;
  let y = seedY;
  // The previous laid-out block when it owns the gap below it.
  let gapOwner: LayoutBlock | null = null;
  for (const { gapBefore, indexedBlock, isInert } of walkLayoutBlocks(documentIndex, {
    blockGap: resolvedOptions.blockGap,
    layoutBlocks,
  })) {
    const block = indexedBlock.block;
    const top = y + gapBefore;

    // Extend the previous block over the gap so that clicks in heading
    // padding/rules still resolve to that block. Inert leaves are exempt —
    // their bounds reflect only their own geometry slot so paint can center
    // chrome (e.g. the divider's rule) symmetrically, and clicks in the gap
    // below them fall through to the next block.
    if (gapOwner) {
      gapOwner.bottom = top;
    }

    if (isInert) {
      y = top + resolvedOptions.lineHeight;
    } else if (block.type === "table") {
      y = layoutTable(
        lines,
        pathBounds,
        indexedBlock,
        cache,
        resolveBlockSurfaceLeft(documentIndex, indexedBlock, resolvedOptions),
        top,
        resolvedOptions,
        resolvedResources,
      );
    } else {
      const input = resolveBlockLayoutTextInput(indexedBlock);
      y = input
        ? layoutSingleContainer(
            lines,
            pathBounds,
            input,
            cache,
            indexedBlock,
            resolveBlockContentMetrics(documentIndex, indexedBlock, resolvedOptions),
            top,
            resolvedOptions,
            resolvedResources,
          )
        : top;
    }

    // Only a table without rows lays out nothing, and it gets no entry.
    gapOwner = null;
    if (y > top || isInert) {
      const layoutBlock = {
        bottom: y,
        blockPath: indexedBlock.path,
        depth: indexedBlock.depth,
        top,
        type: block.type,
      };
      blocks.push(layoutBlock);
      if (!isInert) gapOwner = layoutBlock;
    }
  }

  return {
    blocks,
    pathBounds,
    pathLineIndices: createPathLineIndices(lines),
    height: Math.max(y, seedY),
    lines,
    maxLineHeight: resolveMaxLineHeight(lines),
    metadata: null,
    options: resolvedOptions,
    width: resolvedOptions.width,
  };
}

export function composeMetadataPrefix(
  bodyLayout: DocumentLayout,
  metadata: MetadataLayout | null,
): DocumentLayout {
  if (!metadata) {
    return bodyLayout;
  }

  // Body lines are already sorted and indexed, and they all sit below the
  // metadata block, so only the metadata lines need sorting and the body
  // indices shift past them.
  const bodyOffset = metadata.bodyOffset;
  const lines: LayoutLine[] = [...metadata.lines];
  const pathLineIndices = createPathLineIndices(lines);

  for (const [path, indices] of bodyLayout.pathLineIndices) {
    pathLineIndices.set(
      path,
      indices.map((index) => index + metadata.lines.length),
    );
  }

  for (const line of bodyLayout.lines) {
    lines.push({ ...line, top: line.top + bodyOffset });
  }

  const pathBounds = new Map(metadata.pathBounds);

  for (const [path, bounds] of bodyLayout.pathBounds) {
    pathBounds.set(path, {
      bottom: bounds.bottom + bodyOffset,
      left: bounds.left,
      right: bounds.right,
      top: bounds.top + bodyOffset,
    });
  }

  return {
    ...bodyLayout,
    blocks: bodyLayout.blocks.map((block) => ({
      ...block,
      bottom: block.bottom + bodyOffset,
      top: block.top + bodyOffset,
    })),
    height: bodyLayout.height + bodyOffset,
    lines,
    maxLineHeight: Math.max(bodyLayout.maxLineHeight, resolveMaxLineHeight(metadata.lines)),
    metadata,
    pathBounds,
    pathLineIndices,
  };
}

function resolveLayoutBlockScope(
  documentIndex: DocumentIndex,
  blockStartIndex: number,
  blockEndIndex: number,
) {
  return blockStartIndex === 0 && blockEndIndex === documentIndex.blocks.length
    ? documentIndex.blocks
    : documentIndex.blocks.slice(blockStartIndex, blockEndIndex);
}

function clampBlockIndex(documentIndex: DocumentIndex, index: number) {
  return Math.max(0, Math.min(documentIndex.blocks.length, index));
}

function layoutSingleContainer(
  lines: LayoutLine[],
  pathBounds: DocumentLayout["pathBounds"],
  container: LayoutTextInput,
  cache: LayoutCache,
  indexedBlock: IndexedBlock,
  contentMetrics: LayoutContentMetrics,
  top: number,
  options: DocumentLayoutOptions,
  resources: DocumentResources,
) {
  const { block, path: blockPath } = indexedBlock;
  const typography = resolveBlockTypography(block, options.fontSize, options.lineHeight);
  const blockPaddingY = resolveBlockPaddingY(block);
  let y = top + blockPaddingY;
  const containerLines = layoutTextContainerLines(
    cache,
    container,
    contentMetrics.availableWidth,
    typography,
    resources,
    {
      blockPath,
      contentInset: contentMetrics.listInset,
      left: contentMetrics.contentLeft,
      top: y,
    },
  );

  for (const line of containerLines) {
    lines.push(line);
    updatePathBoundsFromLine(pathBounds, line);
    y += line.height;
  }

  return y + blockPaddingY;
}

function createPathLineIndices(lines: LayoutLine[]) {
  // Sort in place — table cell layout interleaves Y across the cells of a
  // row, so lines need one top order for the paint and hit-test searches.
  // Their bottoms stay unsorted within a row. Left only breaks ties for a
  // reading order, and metadata composition can tie tops without re-sorting,
  // so no search may rely on it. (Cloning + `lines.push(...sortedLines)` also
  // blows the call stack on long docs via spread-as-args.)
  lines.sort((left, right) => left.top - right.top || left.left - right.left);

  const entries = new Map<string, number[]>();
  for (let index = 0; index < lines.length; index += 1) {
    const path = lines[index]!.path;
    const current = entries.get(path);
    if (current) {
      current.push(index);
    } else {
      entries.set(path, [index]);
    }
  }

  return entries;
}

function resolveMaxLineHeight(lines: readonly LayoutLine[]) {
  let maxLineHeight = 0;

  for (const line of lines) {
    maxLineHeight = Math.max(maxLineHeight, line.height);
  }

  return maxLineHeight;
}

// Folds a single line's geometry into its path's running bounds. Called once
// per line as it is appended, replacing the prior pattern of a per-path
// `lines.filter(...)` (O(N) inside an N-path loop) plus a final full re-walk.
function updatePathBoundsFromLine(pathBounds: DocumentLayout["pathBounds"], line: LayoutLine) {
  const current = pathBounds.get(line.path);

  pathBounds.set(line.path, {
    bottom: Math.max(current?.bottom ?? -Infinity, line.top + line.height),
    left: Math.min(current?.left ?? Infinity, line.left),
    right: Math.max(current?.right ?? -Infinity, line.left + line.width),
    top: Math.min(current?.top ?? Infinity, line.top),
  });
}

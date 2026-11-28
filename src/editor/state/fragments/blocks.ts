// Shared structural fragment primitives.
//
// These helpers carve semantic `Block` trees by editor paths. Copy extraction
// and reducer range replacement both use them so they agree on what "the part
// of a block before/after this selection endpoint" means.

import {
  createTableCell,
  getBlockChildren,
  rebuildSourceBlock,
  rebuildTableBlock,
  rebuildTextBlock,
  replaceBlockChildren,
  type Block,
  type TableBlock,
  type TableCell,
} from "@/document";
import type { IndexedBlock, IndexedTableCell } from "../index/types";
import { sliceInlineChildren } from "../reducer/inlines";

export type LeafTrimTarget = {
  indexedBlock: IndexedBlock;
  offset: number;
  tableCell: IndexedTableCell | null;
  text: string;
};

// Returns the part of `block` before ("prefix") or after ("suffix") the
// target's offset, dropping siblings on the other side at every level. A
// block that keeps all of its content returns itself, so pasting at a block's
// edge leaves the original node in the document. Returns null if nothing
// remains. Like Enter, a cut gives empty links at its offset to the suffix,
// except at the end of the block, where they stay in the prefix. A table keeps
// its grid, so its part before or after a cell is the table with the other
// side's text cleared.
export function trimBlock(
  block: Block,
  target: LeafTrimTarget,
  side: "prefix" | "suffix",
): Block | null {
  if (block === target.indexedBlock.block) {
    return block.type === "table"
      ? trimTable(block, target, side)
      : trimLeafBlock(block, side, target.offset, target.text);
  }

  const children = getBlockChildren(block);
  const targetIndex = children?.findIndex((child) => blockContainsTrimTarget(child, target)) ?? -1;

  if (!children || targetIndex === -1) {
    return null;
  }

  const trimmedTarget = trimBlock(children[targetIndex]!, target, side);
  const kept = (
    side === "prefix"
      ? [...children.slice(0, targetIndex), trimmedTarget]
      : [trimmedTarget, ...children.slice(targetIndex + 1)]
  ).filter((child): child is Block => child !== null);

  return kept.length === children.length && trimmedTarget === children[targetIndex]
    ? block
    : replaceBlockChildren(block, kept);
}

// Whether `block` directly is or transitively contains the leaf identified by
// `target.indexedBlock`. Shared by trimming and fragment path narrowing.
export function blockContainsTrimTarget(block: Block, target: LeafTrimTarget): boolean {
  if (block === target.indexedBlock.block) {
    return true;
  }

  const children = getBlockChildren(block);
  return children !== null && children.some((child) => blockContainsTrimTarget(child, target));
}

// Clears a table's text between two points in reading order, where a null
// point is the table's start or end. The points sit in different cells, so a
// cell keeps all of its text, the part before `from`, the part after `to`, or
// none of it. Untouched cells, rows and tables keep their identity.
export function clearTableText(
  table: TableBlock,
  from: LeafTrimTarget | null,
  to: LeafTrimTarget | null,
): TableBlock {
  const rows = table.rows.map((row, rowIndex) => {
    const cells = row.cells.map((cell, cellIndex) =>
      clearCellText(cell, rowIndex, cellIndex, from, to),
    );

    return cells.every((cell, index) => cell === row.cells[index]) ? row : { ...row, cells };
  });

  return rows.every((row, index) => row === table.rows[index])
    ? table
    : rebuildTableBlock(table, rows);
}

// Whether a table point is at the table's very start or end, with none of the
// table before or after it.
export function isTableEdge(target: LeafTrimTarget, edge: "end" | "start"): boolean {
  const { cellIndex, rowIndex } = target.tableCell!;
  const { rows } = target.indexedBlock.block as TableBlock;

  return edge === "start"
    ? rowIndex === 0 && cellIndex === 0 && target.offset === 0
    : rowIndex === rows.length - 1 &&
        cellIndex === rows[rowIndex]!.cells.length - 1 &&
        target.offset === target.text.length;
}

function trimTable(table: TableBlock, target: LeafTrimTarget, side: "prefix" | "suffix") {
  return side === "prefix"
    ? isTableEdge(target, "start")
      ? null
      : clearTableText(table, target, null)
    : isTableEdge(target, "end")
      ? null
      : clearTableText(table, null, target);
}

// As in `trimLeafBlock`, empty links at a cut stay with the text after it,
// unless the cut ends the cell.
function clearCellText(
  cell: TableCell,
  rowIndex: number,
  cellIndex: number,
  from: LeafTrimTarget | null,
  to: LeafTrimTarget | null,
): TableCell {
  const fromOrder = from ? compareCell(rowIndex, cellIndex, from) : 1;
  const toOrder = to ? compareCell(rowIndex, cellIndex, to) : -1;

  if (fromOrder < 0 || toOrder > 0) {
    return cell;
  }

  if (fromOrder === 0) {
    return from!.offset === from!.text.length
      ? cell
      : createTableCell(sliceInlineChildren(cell.children, 0, from!.offset));
  }

  if (toOrder === 0) {
    return to!.offset === 0
      ? cell
      : createTableCell(sliceInlineChildren(cell.children, to!.offset));
  }

  return cell.children.length === 0 ? cell : createTableCell([]);
}

// Negative when the cell comes before the point's cell, 0 in it, positive after.
function compareCell(rowIndex: number, cellIndex: number, point: LeafTrimTarget) {
  const cell = point.tableCell!;
  return rowIndex - cell.rowIndex || cellIndex - cell.cellIndex;
}

function trimLeafBlock(
  block: Block,
  side: "prefix" | "suffix",
  offset: number,
  text: string,
): Block | null {
  // Checked first so a paragraph holding only empty links survives as a suffix.
  if (offset === 0) {
    return side === "suffix" && (text.length > 0 || hasInlineChildren(block)) ? block : null;
  }

  if (offset === text.length) {
    return side === "prefix" ? block : null;
  }

  const [start, end] = side === "prefix" ? [0, offset] : [offset, Infinity];

  switch (block.type) {
    case "heading":
    case "paragraph":
      return rebuildTextBlock(block, sliceInlineChildren(block.children, start, end));
    case "code":
    case "raw":
      return rebuildSourceBlock(block, text.slice(start, end));
    default:
      return null;
  }
}

function hasInlineChildren(block: Block) {
  return (block.type === "heading" || block.type === "paragraph") && block.children.length > 0;
}

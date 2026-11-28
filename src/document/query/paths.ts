// Structural path lookup for immutable document snapshots. Paths are
// snapshot-local coordinates, not durable identity.

import { blockPathCoordinates, getBlockChildren, type Block, type Document } from "../model";

export function resolveBlockByPath(document: Document, path: string): Block | null {
  const coordinates = blockPathCoordinates(path);
  if (!coordinates) {
    return null;
  }

  let block: Block | null = document.blocks[coordinates.rootIndex] ?? null;

  if (!block) {
    return null;
  }

  for (const childIndex of coordinates.childIndices) {
    const children = getBlockChildren(block);
    block = children?.[childIndex] ?? null;

    if (!block) {
      return null;
    }
  }

  return block;
}

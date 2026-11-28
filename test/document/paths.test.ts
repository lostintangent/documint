import { describe, expect, test } from "bun:test";
import {
  blockPathSiblingIndex,
  parentBlockPath,
  resolveBlockByPath,
  rootIndexForPath,
  tableCellPathContextFromPath,
} from "@/document";
import { parseDocument } from "@/markdown";

describe("document paths", () => {
  test("resolves root and nested block paths", () => {
    const document = parseDocument(`> parent
>
> child

outside
`);
    const root = document.blocks[0];

    if (root?.type !== "blockquote") {
      throw new Error("Expected blockquote root");
    }

    expect(resolveBlockByPath(document, "root.0")).toBe(root);
    expect(resolveBlockByPath(document, "root.0.children.0")).toBe(root.children[0]);
    expect(resolveBlockByPath(document, "root.1")).toBe(document.blocks[1]);
  });

  test("rejects malformed block paths", () => {
    const document = parseDocument("alpha\n");

    expect(resolveBlockByPath(document, "root")).toBeNull();
    expect(resolveBlockByPath(document, "root.-1")).toBeNull();
    expect(resolveBlockByPath(document, "root.0.children")).toBeNull();
    expect(resolveBlockByPath(document, "root.0.children.nope")).toBeNull();
    expect(resolveBlockByPath(document, "root.0.rows.0.cells.0")).toBeNull();
  });

  test("derives block parents and sibling indexes from paths", () => {
    expect(parentBlockPath("root.2")).toBeNull();
    expect(parentBlockPath("root.2.children.3")).toBe("root.2");
    expect(parentBlockPath("root.2.children.3.children.1")).toBe("root.2.children.3");
    expect(parentBlockPath("root.2.children.1.rows.3.cells.4")).toBe("root.2.children.1");

    expect(blockPathSiblingIndex("root.2")).toBe(2);
    expect(blockPathSiblingIndex("root.2.children.3")).toBe(3);
    expect(blockPathSiblingIndex("root.2.children.3.children.1")).toBe(1);
    expect(blockPathSiblingIndex("root.0.rows.0.cells.0")).toBeNull();
  });

  test("derives root indexes from document paths", () => {
    expect(rootIndexForPath("root.2")).toBe(2);
    expect(rootIndexForPath("root.2.children")).toBe(2);
    expect(rootIndexForPath("root.2.children.1.rows.3.cells.4")).toBe(2);

    expect(rootIndexForPath("root")).toBeNull();
    expect(rootIndexForPath("root.-1")).toBeNull();
    expect(rootIndexForPath("root.nope.children")).toBeNull();
    expect(rootIndexForPath("other.2")).toBeNull();
  });

  test("derives table-cell context from paths", () => {
    expect(tableCellPathContextFromPath("root.2.children.1.rows.3.cells.4")).toEqual({
      cellIndex: 4,
      rowIndex: 3,
      tablePath: "root.2.children.1",
    });
    expect(tableCellPathContextFromPath("root.2.children.1.rows.3.cells.nope")).toBeNull();
  });
});

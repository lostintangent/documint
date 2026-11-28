import { describe, expect, test } from "bun:test";
import {
  createCodeBlock,
  createHeadingBlock,
  createListBlock,
  createListItemBlock,
  createParagraphTextBlock,
  createTableBlock,
  createTableCell,
  createTableRow,
  createText,
  rebuildSourceBlock,
  rebuildListBlock,
  rebuildTableBlock,
  rebuildTextBlock,
} from "@/document";

describe("Document builders", () => {
  describe("text blocks", () => {
    test("creates paragraphs and headings from semantic text input", () => {
      const paragraph = createParagraphTextBlock("Alpha");
      const heading = createHeadingBlock({ children: [createText("Beta")], depth: 2 });
      const emptyParagraph = createParagraphTextBlock("");

      expect(paragraph.plainText).toBe("Alpha");
      expect(paragraph.children).toHaveLength(1);
      expect(heading.depth).toBe(2);
      expect(heading.plainText).toBe("Beta");
      expect(emptyParagraph.children).toEqual([]);
      expect(emptyParagraph.plainText).toBe("");
    });
  });

  describe("rebuilders", () => {
    test("rebuild semantic nodes while preserving non-derived fields", () => {
      const heading = createHeadingBlock({ children: [createText("Before")], depth: 3 });
      const rebuiltHeading = rebuildTextBlock(heading, [createText("After")]);
      const list = createListBlock({
        items: [
          createListItemBlock({
            checked: true,
            compact: false,
            children: [createParagraphTextBlock("first")],
          }),
        ],
        compact: false,
        ordered: true,
        start: 3,
      });
      const rebuiltList = rebuildListBlock(list, [
        createListItemBlock({
          checked: true,
          compact: false,
          children: [createParagraphTextBlock("renamed")],
        }),
      ]);
      const table = createTableBlock({
        align: ["center"],
        rows: [createTableRow([createTableCell([createText("one")])])],
      });
      const rebuiltTable = rebuildTableBlock(table, [
        createTableRow([createTableCell([createText("two")])]),
      ]);
      const code = createCodeBlock({
        language: "ts",
        meta: "title=demo.ts",
        source: "const before = true;",
      });
      const rebuiltCode = rebuildSourceBlock(code, "const after = true;");

      expect(rebuiltHeading.type).toBe("heading");
      if (rebuiltHeading.type !== "heading") {
        throw new Error("Expected rebuilt heading");
      }

      expect(rebuiltHeading.depth).toBe(3);
      expect(rebuiltHeading.plainText).toBe("After");
      expect(rebuiltList.ordered).toBe(true);
      expect(rebuiltList.start).toBe(3);
      expect(rebuiltList.compact).toBe(false);
      expect(rebuiltList.plainText).toBe("renamed");
      expect(rebuiltTable.align).toEqual(["center"]);
      expect(rebuiltTable.plainText).toBe("two");
      expect(rebuiltCode).toMatchObject({
        language: "ts",
        meta: "title=demo.ts",
        plainText: "const after = true;",
      });
    });
  });
});

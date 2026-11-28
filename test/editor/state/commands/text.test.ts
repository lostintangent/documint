import { indexedTextEntries } from "@test/editor/helpers";
import { describe, expect, test } from "bun:test";
import {
  createEditorState,
  deleteBackward,
  deleteForward,
  deleteSelection,
  insertText,
  readEditorEffects,
  replaceTextRange,
  resolveEditorTextAtPath,
  setSelection,
  type EditorSelection,
} from "@/editor/state";
import { parseDocument } from "@/markdown";
import { getPath, getPathByType, placeAt, selectIn, setup, toMarkdown } from "../../helpers";

describe("Text commands", () => {
  test("replaces and deletes selected text within a single canvas container", () => {
    let state = setup("Paragraph body.\n");
    const paragraph = indexedTextEntries(state)[0];

    if (!paragraph) {
      throw new Error("Expected paragraph container");
    }

    state = setSelection(state, {
      anchor: {
        path: paragraph.path,
        offset: 0,
      },
      focus: {
        path: paragraph.path,
        offset: "Paragraph".length,
      },
    });
    state = insertText(state, "Selected") ?? state;

    expect(toMarkdown(state)).toBe("Selected body.\n");

    const selectedBody = indexedTextEntries(state)[0];

    if (!selectedBody) {
      throw new Error("Expected updated paragraph container");
    }

    state = setSelection(state, {
      anchor: {
        path: selectedBody.path,
        offset: "Selected".length,
      },
      focus: {
        path: selectedBody.path,
        offset: "Selected body".length,
      },
    });
    state = deleteSelection(state);

    expect(toMarkdown(state)).toBe("Selected.\n");
  });

  test("replaces an explicit text range in one path", () => {
    const state = setup("Hello @Ja friend\n");
    const nextState = replaceTextRange(state, 6, 9, "@Jane ");

    if (!nextState) {
      throw new Error("Expected replaceTextRange to produce a new state");
    }

    expect(toMarkdown(nextState)).toBe("Hello @Jane  friend\n");
    expect(nextState.selection.anchor).toEqual({
      path: nextState.selection.focus.path,
      offset: "Hello @Jane ".length,
    });
  });

  test("replacing an explicit text range emits a text inserted effect", () => {
    const state = setup("alpha\n");
    const path = getPath(state, "alpha");
    const stateWithInsertion = insertText(placeAt(state, path, "end"), "x");

    if (!stateWithInsertion) {
      throw new Error("Expected insertText to produce a new state");
    }

    const nextState = replaceTextRange(stateWithInsertion, 0, 1, "A");

    if (!nextState) {
      throw new Error("Expected replaceTextRange to produce a new state");
    }

    expect(readEditorEffects(nextState)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          endOffset: 1,
          kind: "text-inserted",
          startOffset: 0,
          text: "A",
        }),
      ]),
    );
  });

  test("returns null when replacing an invalid explicit text range", () => {
    const state = setup("Hello @Ja\n");

    expect(replaceTextRange(state, 3, 0, "@Jane ")).toBeNull();
  });

  test("typing in a document with no text path is a no-op", () => {
    const state = createEditorState(parseDocument("---\n"));

    expect(state.selection.focus.path).toBe("root.0");
    expect(insertText(state, "x")).toBe(state);
  });

  test("keeps cached plain text canonical after a nested text edit", () => {
    const state = setup("> - alpha\n");
    const path = getPath(state, "alpha");
    const nextState = insertText(placeAt(state, path, "end"), " beta");

    if (!nextState) {
      throw new Error("Expected insertText to produce a new state");
    }

    const root = nextState.documentIndex.document.blocks[0];

    if (root?.type !== "blockquote") {
      throw new Error("Expected edited root to remain a blockquote");
    }

    const nestedList = root.children[0];
    const listItem = nestedList?.type === "list" ? nestedList.items[0] : null;
    const paragraph = listItem?.children[0];

    expect(root.plainText).toBe("alpha beta");
    expect(nestedList?.plainText).toBe("alpha beta");
    expect(listItem?.plainText).toBe("alpha beta");
    expect(paragraph?.plainText).toBe("alpha beta");
  });

  test("deleting all text within a single heading keeps the heading block", () => {
    let state = setup("# Heading\n");
    const heading = indexedTextEntries(state)[0];

    if (!heading) {
      throw new Error("Expected heading path");
    }

    state = selectIn(state, heading, 0, heading.text.length);
    state = deleteSelection(state);

    // Single-path deletes preserve block type — selecting the full contents
    // of a heading and deleting leaves an empty heading, not a paragraph.
    // This is the opposite of the cross-path case where a fully-consumed
    // boundary block drops.
    expect(toMarkdown(state)).toBe("#\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(indexedTextEntries(state)[0]?.block.type).toBe("heading");
  });

  test("merges two paragraphs when a cross-path selection is replaced with text", () => {
    let state = setup("alpha beta\n\ngamma delta\n");
    const [first, second] = indexedTextEntries(state);

    if (!first || !second) {
      throw new Error("Expected two paragraph paths");
    }

    state = setSelection(
      state,
      selectionBetween(first.path, "alpha ".length, second.path, "gamma ".length),
    );
    state = insertText(state, "X") ?? state;

    expect(toMarkdown(state)).toBe("alpha Xdelta\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(state.selection.anchor.offset).toBe("alpha X".length);
  });

  test("drops middle blocks when a cross-path selection spans three paragraphs", () => {
    let state = setup("alpha\n\nbeta\n\ngamma\n");
    const [first, , third] = indexedTextEntries(state);

    if (!first || !third) {
      throw new Error("Expected three paragraph paths");
    }

    state = setSelection(state, selectionBetween(first.path, 2, third.path, 3));
    state = insertText(state, "-") ?? state;

    expect(toMarkdown(state)).toBe("al-ma\n");
  });

  test.each([
    ["deleteBackward", deleteBackward],
    ["deleteForward", deleteForward],
    ["deleteSelection", deleteSelection],
  ] as const)(
    "%s collapses a cross-path selection into its prefix and suffix",
    (_name, command) => {
      let state = setup("alpha beta\n\ngamma delta\n");
      const [first, second] = indexedTextEntries(state);

      if (!first || !second) {
        throw new Error("Expected two paragraph paths");
      }

      state = setSelection(
        state,
        selectionBetween(first.path, "alpha ".length, second.path, "gamma ".length),
      );

      expect(toMarkdown(command(state) ?? state)).toBe("alpha delta\n");
    },
  );

  test("merges a heading with a paragraph using the start block's type and line", () => {
    let state = setup("# Heading\n\nParagraph body\nmore\n");
    const [heading, paragraph] = indexedTextEntries(state);

    if (!heading || !paragraph) {
      throw new Error("Expected heading and paragraph paths");
    }

    state = setSelection(
      state,
      selectionBetween(heading.path, "Headin".length, paragraph.path, "Paragraph ".length),
    );
    state = insertText(state, "/") ?? state;

    expect(toMarkdown(state)).toBe("# Headin/body<br>more\n");
  });

  test("drops a code block between two paragraphs during cross-path replacement", () => {
    let state = setup("alpha\n\n```\ncode\n```\n\ngamma\n");
    const paths = indexedTextEntries(state);
    const first = paths[0];
    const last = paths.at(-1);

    if (!first || !last) {
      throw new Error("Expected paragraph paths around the code block");
    }

    state = setSelection(state, selectionBetween(first.path, 2, last.path, 3));
    state = insertText(state, "!") ?? state;

    expect(toMarkdown(state)).toBe("al!ma\n");
  });

  test("trims a code block when it is an endpoint of a cross-path selection", () => {
    let state = setup("```\nabcdef\n```\n\nalpha\n");
    const codePath = getPathByType(state, "code");
    const paragraphPath = getPathByType(state, "paragraph");

    state = setSelection(state, selectionBetween(codePath.path, 3, paragraphPath.path, 2));
    state = deleteSelection(state);

    // Code-block prefix kept; paragraph suffix kept; no inline merge (not text-like on both sides).
    expect(toMarkdown(state)).toBe("```\nabc\n```\n\npha\n");
  });

  // Like Google Docs, a range that only partly covers a table clears the cell
  // text it covers and keeps the table, and the caret and any typed text land
  // where the range starts.
  test.each([
    [
      "Backspace within a table",
      ["one", 1],
      ["four", 2],
      "",
      "alpha\n\n| A | B |\n| --- | --- |\n| o |  |\n|  | ur |\n\nomega\n",
    ],
    [
      "typing within a table",
      ["one", 1],
      ["four", 2],
      "X",
      "alpha\n\n| A | B |\n| --- | --- |\n| oX |  |\n|  | ur |\n\nomega\n",
    ],
    [
      "Backspace from a cell into the paragraph after",
      ["three", 2],
      ["omega", 2],
      "",
      "alpha\n\n| A | B |\n| --- | --- |\n| one | two |\n| th |  |\n\nega\n",
    ],
    [
      "typing from the paragraph before into a cell",
      ["alpha", 2],
      ["one", 1],
      "X",
      "alX\n\n|  |  |\n| --- | --- |\n| ne | two |\n| three | four |\n\nomega\n",
    ],
  ] as const)("%s clears only the table text it covers", (_, from, to, text, expected) => {
    const state = setup(
      "alpha\n\n| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n\nomega\n",
    );
    const start = getPath(state, from[0]).path;
    const selected = setSelection(
      state,
      selectionBetween(start, from[1], getPath(state, to[0]).path, to[1]),
    );
    const next = text ? insertText(selected, text)! : deleteBackward(selected)!;
    const caret = { path: start, offset: from[1] + text.length };

    expect(toMarkdown(next)).toBe(expected);
    expect(next.selection).toEqual({ anchor: caret, focus: caret });
  });

  test("drops a table when a cross-path selection spans all of it", () => {
    let state = setup("alpha\n\n| A | B |\n| --- | --- |\n| one | two |\n\nbeta\n");
    const paragraphs = indexedTextEntries(state).filter((path) => path.block.type === "paragraph");
    const [first, second] = paragraphs;

    if (!first || !second) {
      throw new Error("Expected paragraphs surrounding the table");
    }

    state = setSelection(state, selectionBetween(first.path, 2, second.path, 2));
    state = insertText(state, "X") ?? state;

    expect(toMarkdown(state)).toBe("alXta\n");
  });

  test("drops a fully-selected list when a cross-path selection spans through it", () => {
    // The user-visible contract for range delete: any block fully covered
    // by the selection disappears. Boundary blocks get trimmed at the
    // selection endpoints and merged at the seam if both ends are
    // text-mergeable; here `alpha` and `beta` join into one paragraph.
    let state = setup("alpha\n\n- one\n- two\n\nbeta\n");
    const alpha = getPath(state, "alpha");
    const two = getPath(state, "two");

    state = setSelection(state, {
      anchor: { path: alpha.path, offset: alpha.text.length },
      focus: { path: two.path, offset: two.text.length },
    });
    state = deleteSelection(state);

    expect(toMarkdown(state)).toBe("alpha\n\nbeta\n");
  });

  test("normalizes an empty document to a single empty paragraph after replacing everything", () => {
    let state = setup("alpha\n\nbeta\n");
    const [first, second] = indexedTextEntries(state);

    if (!first || !second) {
      throw new Error("Expected two paragraph paths");
    }

    state = setSelection(state, selectionBetween(first.path, 0, second.path, second.text.length));
    state = deleteSelection(state);

    expect(toMarkdown(state)).toBe("\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(indexedTextEntries(state)[0]?.text).toBe("");
  });

  test("trims a list when a cross-path selection starts in one list item and ends in a later paragraph", () => {
    let state = setup("- alpha\n- beta\n- gamma\n\nafter\n");
    const listEntries = indexedTextEntries(state).filter(
      (path) => path.block.type === "listItem" || path.block.type === "paragraph",
    );
    const firstListItem = listEntries.find((path) => path.text === "alpha");
    const afterParagraph = listEntries.find((path) => path.text === "after");

    if (!firstListItem || !afterParagraph) {
      throw new Error("Expected list item and trailing paragraph paths");
    }

    state = setSelection(
      state,
      selectionBetween(firstListItem.path, "al".length, afterParagraph.path, "af".length),
    );
    state = insertText(state, "!") ?? state;

    // The first list item gets trimmed ("al"); later items are dropped. The
    // trimmed list is a container (not text-like), so it doesn't inline-merge
    // with the trailing paragraph — but since the trailing paragraph IS
    // text-like, the inserted text prepends into it rather than becoming a
    // standalone block. Result: list sibling + paragraph with typed text
    // prefixed onto the preserved tail.
    expect(toMarkdown(state)).toBe("- al\n\n!ter\n");

    // Caret lands inside the merged "!ter" paragraph, just after the typed
    // text — not at the start of the trimmed list.
    expect(resolveEditorTextAtPath(state.documentIndex, state.selection.focus.path)).toBe("!ter");
    expect(state.selection.focus.offset).toBe("!".length);
  });

  test("replaces the entire document with a single paragraph when every block is fully consumed", () => {
    let state = setup("# Heading\n\nalpha\n\n- one\n- two\n\ngamma\n");
    const firstPath = indexedTextEntries(state)[0];
    const lastPath = indexedTextEntries(state).at(-1);

    if (!firstPath || !lastPath) {
      throw new Error("Expected paths at both document ends");
    }

    state = setSelection(
      state,
      selectionBetween(firstPath.path, 0, lastPath.path, lastPath.text.length),
    );
    state = insertText(state, "x") ?? state;

    // Both the start heading and the end paragraph are fully consumed — their
    // types don't leak into the result. The replacement becomes a fresh
    // paragraph rather than inheriting the first block's heading type.
    expect(toMarkdown(state)).toBe("x\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(indexedTextEntries(state)[0]?.block.type).toBe("paragraph");
  });

  test("cross-path delete drops a trailing heading when it is fully consumed by the selection", () => {
    let state = setup("alpha paragraph\n\n# Trailing Heading\n");
    const [paragraph, heading] = indexedTextEntries(state);

    if (!paragraph || !heading) {
      throw new Error("Expected paragraph and heading paths");
    }

    // Select from mid-paragraph through the entire trailing heading.
    state = setSelection(
      state,
      selectionBetween(paragraph.path, "alpha".length, heading.path, heading.text.length),
    );
    state = deleteSelection(state);

    // The paragraph keeps its partial prefix ("alpha"). The trailing heading
    // was fully consumed and drops — its type doesn't leak into the result.
    expect(toMarkdown(state)).toBe("alpha\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(indexedTextEntries(state)[0]?.block.type).toBe("paragraph");

    // Caret lands at the end of the preserved prefix — where the cursor sat
    // before the selection extended — not at offset 0.
    expect(state.selection.focus.offset).toBe("alpha".length);
  });

  test("cross-path type with a trailing heading fully consumed absorbs into the preserved prefix", () => {
    let state = setup("alpha paragraph\n\n# Trailing Heading\n");
    const [paragraph, heading] = indexedTextEntries(state);

    if (!paragraph || !heading) {
      throw new Error("Expected paragraph and heading paths");
    }

    state = setSelection(
      state,
      selectionBetween(paragraph.path, "alpha".length, heading.path, heading.text.length),
    );
    state = insertText(state, "X") ?? state;

    // The trailing heading drops; the partial paragraph absorbs the typed
    // text at its end (start-block-wins since the start still has content).
    expect(toMarkdown(state)).toBe("alphaX\n");
    expect(state.selection.focus.offset).toBe("alphaX".length);
  });

  test("select-all + delete produces an empty paragraph even when the document starts with a heading", () => {
    let state = setup("# Heading\n\nalpha\n");
    const [first, second] = indexedTextEntries(state);

    if (!first || !second) {
      throw new Error("Expected heading and paragraph paths");
    }

    state = setSelection(state, selectionBetween(first.path, 0, second.path, second.text.length));
    state = deleteSelection(state);

    // The heading's type must not survive — the deletion consumed it entirely.
    expect(toMarkdown(state)).toBe("\n");
    expect(indexedTextEntries(state)).toHaveLength(1);
    expect(indexedTextEntries(state)[0]?.block.type).toBe("paragraph");
  });

  function selectionBetween(
    anchorPath: string,
    anchorOffset: number,
    focusPath: string,
    focusOffset: number,
  ): EditorSelection {
    return {
      anchor: { path: anchorPath, offset: anchorOffset },
      focus: { path: focusPath, offset: focusOffset },
    };
  }

  test("deletes adjacent images atomically with deleteBackward and deleteForward", () => {
    const state = setup("before ![alt](https://example.com/image.png) after\n");
    const path = indexedTextEntries(state)[0];

    if (!path) throw new Error("Expected paragraph path");

    const imageRun = (path.inlines ?? []).find((run) => run.node.type === "image");

    if (!imageRun) throw new Error("Expected image run");

    const backward = deleteBackward(placeAt(state, path, imageRun.end));
    const forward = deleteForward(placeAt(state, path, imageRun.start));

    expect(backward).not.toBeNull();
    expect(forward).not.toBeNull();
    expect(toMarkdown(backward!)).toBe("before  after\n");
    expect(toMarkdown(forward!)).toBe("before  after\n");
  });

  test("deletes emoji variation sequences as one character", () => {
    const state = setup("a ✈️b\n");
    const path = getPath(state, "a ✈️b");

    const backward = deleteBackward(placeAt(state, path, 4));
    const forward = deleteForward(placeAt(state, path, 2));

    expect(backward ? toMarkdown(backward) : null).toBe("a b\n");
    expect(forward ? toMarkdown(forward) : null).toBe("a b\n");
  });
});

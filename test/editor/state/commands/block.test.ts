import { indexedTextEntries } from "@test/editor/helpers";
import { describe, expect, test } from "bun:test";
import {
  dedent,
  deleteBackward,
  deleteForward,
  deleteSelection,
  indent,
  insertLineBreak,
  insertText,
  undo,
} from "@/editor/state";
import { getPath, getPathByType, placeAt, selectIn, setup, toMarkdown } from "../../helpers";

describe("Block commands", () => {
  test("demotes headings and unwraps single-line blockquotes on backspace at start", () => {
    // Heading and blockquote share the "block demotion" override: at the
    // start of a wrapped construct, backspace strips the wrapping in
    // favor of the underlying content. Both run before the universal
    // in-flow rule so they preempt any text-merge into the previous root.
    let headingState = setup("# Heading\n");
    const heading = getPath(headingState, "Heading");

    headingState = placeAt(headingState, heading, 0);
    headingState = deleteBackward(headingState) ?? headingState;

    expect(toMarkdown(headingState)).toBe("Heading\n");

    let quoteState = setup("> quoted line\n");
    const quoted = getPath(quoteState, "quoted line");

    quoteState = placeAt(quoteState, quoted, 0);
    quoteState = deleteBackward(quoteState) ?? quoteState;

    expect(toMarkdown(quoteState)).toBe("quoted line\n");
  });

  test.each([
    [
      "only its first item",
      "- alpha\n  - nested\n- bravo\n",
      "alpha",
      "alpha\n\n- nested\n- bravo\n",
    ],
    ["an item's later paragraph", "- a\n\n  second para\n- b\n", "a", "a\n\nsecond para\n\n- b\n"],
    ["an item's leading quote", "- > quoted\n- b\n", "quoted", "> quoted\n\n- b\n"],
    ["an empty item after a previous root", "Lead\n\n-\n- alpha\n", "", "Lead\n\n\n\n- alpha\n"],
    ["an ordered item, and the rest keep the list's start", "3. a\n4. b\n", "a", "a\n\n3. b\n"],
  ])("backspace at the start of a top-level list lifts %s", (_, source, text, expected) => {
    let state = setup(source);

    state = placeAt(state, getPath(state, text), 0);
    state = deleteBackward(state) ?? state;

    expect(toMarkdown(state)).toBe(expected);
    expect(state.selection.focus).toEqual({ offset: 0, path: getPath(state, text).path });
  });

  test("backspace at start of a single-item top-level list demotes it to a paragraph instead of merging upward", () => {
    let state = setup("Lead\n\n- alpha\n");
    const alpha = getPath(state, "alpha");

    state = placeAt(state, alpha, 0);
    state = deleteBackward(state) ?? state;

    const paragraph = indexedTextEntries(state).find((c) => c.text === "alpha");

    expect(toMarkdown(state)).toBe("Lead\n\nalpha\n");
    expect(state.selection.focus.path).toBe(paragraph!.path);
    expect(state.selection.focus.offset).toBe(0);
  });

  test("backspace at start of a non-empty first task item outdents and drops the task marker", () => {
    // Task markers are no longer specially removed on backspace; the
    // universal first-item outdent applies, and the marker simply isn't
    // part of the leading paragraph's plain text, so the resulting
    // paragraph contains only the item's content.
    let state = setup("- [ ] alpha\n");
    const alpha = getPath(state, "alpha");

    state = placeAt(state, alpha, 0);
    state = deleteBackward(state) ?? state;

    expect(toMarkdown(state)).toBe("alpha\n");
  });

  test("removes a blank paragraph when backspacing at its start", () => {
    let blankParagraphState = setup("First\n");
    const first = getPath(blankParagraphState, "First");

    blankParagraphState = placeAt(blankParagraphState, first, first.text.length);
    blankParagraphState = insertLineBreak(blankParagraphState) ?? blankParagraphState;

    const blankParagraph = getPath(blankParagraphState, "");

    blankParagraphState = placeAt(blankParagraphState, blankParagraph, 0);
    blankParagraphState = deleteBackward(blankParagraphState) ?? blankParagraphState;

    expect(toMarkdown(blankParagraphState)).toBe("First\n");
  });

  test("opens a paragraph after a heading through enter", () => {
    let headingState = setup("# Heading\n");
    const heading = indexedTextEntries(headingState)[0];

    if (!heading) {
      throw new Error("Expected heading container");
    }

    headingState = placeAt(headingState, heading, heading.text.length);
    headingState = insertLineBreak(headingState) ?? headingState;

    expect(toMarkdown(headingState)).toBe("# Heading\n\n");
  });

  test.each([
    ["paragraph", "Lead\n\nalpha\n", "Lead\n\n\n\nalpha\n"],
    ["quote paragraph", "> alpha\n", ">\n>\n> alpha\n"],
    ["list item", "- alpha\n- b\n", "-\n- alpha\n- b\n"],
    ["checked task", "- [x] alpha\n", "- [ ] \n- [x] alpha\n"],
  ])("enter at the start of a %s keeps the caret with its text", (_, source, expected) => {
    let state = setup(source);

    state = insertLineBreak(placeAt(state, getPath(state, "alpha"), 0)) ?? state;

    expect(toMarkdown(state)).toBe(expected);
    expect(state.selection.focus).toEqual({ offset: 0, path: getPath(state, "alpha").path });
  });

  test.each([
    ["plain text", "alpha\n", "alpha"],
    ["trailing space", "alpha \n", "alpha "],
    ["trailing backslash", "alpha\\\\\n", "alpha\\"],
    ["trailing backtick", "alpha`\n", "alpha`"],
    ["trailing block marker", "alpha>\n", "alpha>"],
    ["inline code", "`code`\n", "code"],
    ["bold text", "**bold**\n", "bold"],
    ["link text", "[link](https://example.com)\n", "link"],
    ["soft-break text", "alpha<br>\n", "alpha\n"],
    ["numeric space entity", "&#x20;alpha\n", " alpha"],
  ])("inserts a selected empty paragraph at paragraph end after %s", (_label, source, text) => {
    let state = setup(source);
    const paragraph = indexedTextEntries(state)[0];

    if (!paragraph) {
      throw new Error("Expected paragraph path");
    }

    expect(paragraph.text).toBe(text);

    state = placeAt(state, paragraph, "end");
    state = insertLineBreak(state) ?? state;

    const selected = indexedTextEntries(state).find(
      (path) => path.path === state.selection.focus.path,
    );

    expect(indexedTextEntries(state).map((path) => path.text)).toEqual([text, ""]);
    expect(selected?.text).toBe("");
    expect(state.selection.focus.offset).toBe(0);
  });

  test("reopens a paragraph split before leading whitespace without exposing the space entity", () => {
    let state = setup("Paragraph body.\n");
    const paragraph = getPath(state, "Paragraph body.");

    state = placeAt(state, paragraph, "Paragraph".length);
    state = insertLineBreak(state) ?? state;

    const markdown = toMarkdown(state);
    const reopened = setup(markdown);

    expect(markdown).toBe("Paragraph\n\n&#x20;body.\n");
    expect(indexedTextEntries(reopened).map((path) => path.text)).toEqual(["Paragraph", " body."]);
    expect(indexedTextEntries(reopened).some((path) => path.text.includes("&#x20;"))).toBe(false);
  });

  test.each([
    [
      "inside a bold run",
      "Hello **bold** world\n",
      "Hello bold world",
      8,
      "Hello **bo**\n\n**ld** world\n",
    ],
    [
      "inside a link",
      "See [the docs](https://example.com) now\n",
      "See the docs now",
      7,
      "See [the](https://example.com)\n\n[ docs](https://example.com) now\n",
    ],
    [
      "inside a heading",
      "## Hello **bold** world\n",
      "Hello bold world",
      8,
      "## Hello **bo**\n\n**ld** world\n",
    ],
    [
      "inside a blockquote paragraph",
      "> Hello **bold** world\n",
      "Hello bold world",
      8,
      "> Hello **bo**\n>\n> **ld** world\n",
    ],
    [
      "between an image and a mention",
      "See ![chart](chart.png) by @[Jane Doe](user-123)\n",
      "See \uFFFC by \uFFFC",
      7,
      "See ![chart](chart.png) b\n\ny @[Jane Doe](user-123)\n",
    ],
  ])(
    "enter %s keeps inline formatting on both halves",
    (_label, source, text, offset, expected) => {
      let state = setup(source);

      state = placeAt(state, getPath(state, text), offset);
      state = insertLineBreak(state) ?? state;

      const caret = indexedTextEntries(state).find(
        (path) => path.path === state.selection.focus.path,
      );

      expect(toMarkdown(state)).toBe(expected);
      expect(caret?.text).toBe(text.slice(offset));
      expect(state.selection.focus.offset).toBe(0);
      expect(toMarkdown(undo(state))).toBe(source);
    },
  );

  test("forward delete at end of a non-empty paragraph merges the next paragraph into it", () => {
    // Symmetric to backspace at the start of a non-empty block: the
    // universal in-flow rule folds the next path into the current
    // one. Cursor stays at the original end of the current path —
    // the merge point.
    let state = setup("First\n\nSecond\n");
    const first = getPath(state, "First");

    state = placeAt(state, first, first.text.length);
    state = deleteForward(state) ?? state;

    const merged = getPath(state, "FirstSecond");

    expect(toMarkdown(state)).toBe("FirstSecond\n");
    expect(merged.block).toMatchObject({ children: [{ text: "FirstSecond" }] });
    expect(state.selection.focus.path).toBe(merged.path);
    expect(state.selection.focus.offset).toBe("First".length);
  });

  test("forward delete at end of a paragraph followed by a list absorbs the first list item into the paragraph", () => {
    // Cross-root forward merge: the universal rule keeps the current
    // path as the absorber and removes the neighbor's containing
    // block. So `Lead` survives as a root paragraph (now carrying the
    // first item's text) and the list loses its first item — symmetric
    // with the paragraph + paragraph forward merge.
    let state = setup("Lead\n\n- alpha\n- bravo\n");
    const lead = getPath(state, "Lead");

    state = placeAt(state, lead, lead.text.length);
    state = deleteForward(state) ?? state;

    expect(toMarkdown(state)).toBe("Leadalpha\n\n- bravo\n");
    const merged = indexedTextEntries(state).find((c) => c.text === "Leadalpha");
    expect(state.selection.focus.path).toBe(merged!.path);
    expect(state.selection.focus.offset).toBe("Lead".length);
  });

  test("forward delete removes an empty paragraph and moves the caret to the next block", () => {
    let state = setup("First\n\nSecond\n");
    const second = getPath(state, "Second");

    state = placeAt(state, second, 0);
    state = insertLineBreak(state) ?? state;

    const emptyParagraph = indexedTextEntries(state).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph");
    }

    state = placeAt(state, emptyParagraph, 0);
    state = deleteForward(state) ?? state;

    const nextParagraph = getPath(state, "Second");

    expect(toMarkdown(state)).toBe("First\n\nSecond\n");
    expect(indexedTextEntries(state).filter((container) => container.text === "")).toHaveLength(0);
    expect(state.selection.focus.path).toBe(nextParagraph.path);
    expect(state.selection.focus.offset).toBe(0);
  });

  test("forward delete removes an empty heading and moves the caret to the next block", () => {
    let state = setup("# Heading\n\nAfter\n");
    const heading = getPath(state, "Heading");

    state = selectIn(state, heading, 0, heading.text.length);
    state = deleteSelection(state);

    const emptyHeading = indexedTextEntries(state).find(
      (container) => container.block.type === "heading" && container.text === "",
    );

    if (!emptyHeading) {
      throw new Error("Expected empty heading");
    }

    state = placeAt(state, emptyHeading, 0);
    state = deleteForward(state) ?? state;

    const after = getPath(state, "After");

    expect(toMarkdown(state)).toBe("After\n");
    expect(state.selection.focus.path).toBe(after.path);
    expect(state.selection.focus.offset).toBe(0);
  });

  test("forward delete is a no-op on the last empty paragraph in the document", () => {
    let state = setup("First\n");
    const first = getPath(state, "First");

    state = placeAt(state, first, first.text.length);
    state = insertLineBreak(state) ?? state;

    const emptyParagraph = indexedTextEntries(state).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph");
    }

    const placed = placeAt(state, emptyParagraph, 0);

    expect(deleteForward(placed)).toBeNull();
  });

  test("backspacing an empty paragraph after a list lands in the deepest-last path of the list", () => {
    let state = setup("- top\n  - nested\n\nstub\n");
    const stub = getPath(state, "stub");

    // Insert an empty paragraph above "stub" so the document becomes:
    //   - top
    //     - nested
    //   <empty paragraph>
    //   stub
    state = placeAt(state, stub, 0);
    state = insertLineBreak(state) ?? state;

    const emptyParagraph = indexedTextEntries(state).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph");
    }

    state = placeAt(state, emptyParagraph, 0);
    state = deleteBackward(state) ?? state;

    const nested = getPath(state, "nested");

    expect(toMarkdown(state)).toBe("- top\n  - nested\n\nstub\n");
    // The caret should land where the left arrow would take us — at the end
    // of the nested item, not the end of the top-level item.
    expect(state.selection.focus.path).toBe(nested.path);
    expect(state.selection.focus.offset).toBe(nested.text.length);
  });

  test("forward-deleting an empty paragraph above a list lands at the start of the first item", () => {
    let state = setup("stub\n\n- top\n  - nested\n");
    const stub = getPath(state, "stub");

    // Replace "stub" with an empty paragraph, leaving:
    //   <empty paragraph>
    //   - top
    //     - nested
    state = selectIn(state, stub, 0, stub.text.length);
    state = deleteSelection(state);

    const emptyParagraph = indexedTextEntries(state).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph");
    }

    state = placeAt(state, emptyParagraph, 0);
    state = deleteForward(state) ?? state;

    const top = getPath(state, "top");

    expect(toMarkdown(state)).toBe("- top\n  - nested\n");
    expect(state.selection.focus.path).toBe(top.path);
    expect(state.selection.focus.offset).toBe(0);
  });

  test("moves the caret into the newly inserted empty paragraph when pressing enter on an empty paragraph", () => {
    let paragraphState = setup("alpha\n");
    const paragraph = indexedTextEntries(paragraphState)[0];

    if (!paragraph) {
      throw new Error("Expected paragraph container");
    }

    paragraphState = placeAt(paragraphState, paragraph, paragraph.text.length);
    paragraphState = insertLineBreak(paragraphState) ?? paragraphState;

    const emptyParagraph = indexedTextEntries(paragraphState).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph container");
    }

    paragraphState = placeAt(paragraphState, emptyParagraph, 0);
    paragraphState = insertLineBreak(paragraphState) ?? paragraphState;

    expect(toMarkdown(paragraphState)).toBe("alpha\n\n\n\n");

    const nextParagraphs = indexedTextEntries(paragraphState).filter(
      (container) => container.block.type === "paragraph",
    );
    const insertedParagraph = nextParagraphs[2];

    if (!insertedParagraph) {
      throw new Error("Expected inserted empty paragraph");
    }

    expect(paragraphState.selection.focus.path).toBe(insertedParagraph.path);
    expect(paragraphState.selection.focus.offset).toBe(0);
  });

  test.each([
    ["blockquote", "> quoted text\n", "quoted text", "quoted", "> quoted\n>\n> &#x20;text\n"],
    [
      "code fence",
      "```ts\nconst x = 1;\n```\n",
      "const x = 1;",
      "const x = 1;",
      "```ts\nconst x = 1;\n\n```\n",
    ],
    [
      "HTML block in a list item",
      "- item\n\n  <div>\n  <b>hi</b></div>\n",
      "<div>\n<b>hi</b></div>",
      "<div>\n<b>hi</b>",
      "- item\n\n  <div>\n  <b>hi</b>\n  </div>\n",
    ],
  ])("preserves %s context on enter", (_label, source, text, before, markdown) => {
    let state = setup(source);

    state = placeAt(state, getPath(state, text), before.length);
    state = insertLineBreak(state) ?? state;

    expect(toMarkdown(state)).toBe(markdown);
  });

  test("pressing enter on an empty blockquote line exits to a paragraph", () => {
    let quoteState = setup("> alpha\n");
    const alpha = getPath(quoteState, "alpha");

    quoteState = placeAt(quoteState, alpha, alpha.text.length);
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    const empty = indexedTextEntries(quoteState).find((container) => container.text === "");

    if (!empty) {
      throw new Error("Expected empty quoted container");
    }

    quoteState = placeAt(quoteState, empty, 0);
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    expect(toMarkdown(quoteState)).toBe("> alpha\n\n");
  });

  test("re-enters the preceding blockquote when backspacing from the empty paragraph after exit", () => {
    let quoteState = setup("> alpha\n");
    const alpha = getPath(quoteState, "alpha");

    quoteState = placeAt(quoteState, alpha, alpha.text.length);
    quoteState = insertLineBreak(quoteState) ?? quoteState;
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    const emptyParagraph = indexedTextEntries(quoteState).find(
      (container) => container.block.type === "paragraph" && container.text === "",
    );

    if (!emptyParagraph) {
      throw new Error("Expected empty paragraph after blockquote exit");
    }

    quoteState = placeAt(quoteState, emptyParagraph, 0);
    quoteState = deleteBackward(quoteState) ?? quoteState;

    expect(toMarkdown(quoteState)).toBe("> alpha\n");
    expect(quoteState.selection.focus.path).toBe(alpha.path);
    expect(quoteState.selection.focus.offset).toBe(alpha.text.length);
  });

  test("backspacing on an empty quoted line removes it without unwrapping the blockquote", () => {
    let quoteState = setup("> alpha\n");
    const alpha = getPath(quoteState, "alpha");

    quoteState = placeAt(quoteState, alpha, alpha.text.length);
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    const empty = indexedTextEntries(quoteState).find((container) => container.text === "");

    if (!empty) {
      throw new Error("Expected empty quoted container");
    }

    quoteState = placeAt(quoteState, empty, 0);
    quoteState = deleteBackward(quoteState) ?? quoteState;

    expect(toMarkdown(quoteState)).toBe("> alpha\n");
    expect(quoteState.selection.focus.path).toBe(alpha.path);
    expect(quoteState.selection.focus.offset).toBe(alpha.text.length);
  });

  test("forward delete is a no-op on the last empty quoted line in the document", () => {
    // Forward delete with no next-in-flow neighbor is uniformly a no-op
    // under the universal in-flow rule — same as forward-delete on the
    // last empty paragraph at the document boundary. Backward delete
    // (covered by the test above) is what removes it.
    let quoteState = setup("> alpha\n");
    const alpha = getPath(quoteState, "alpha");

    quoteState = placeAt(quoteState, alpha, alpha.text.length);
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    const empty = indexedTextEntries(quoteState).find((container) => container.text === "");

    if (!empty) {
      throw new Error("Expected empty quoted container");
    }

    const placed = placeAt(quoteState, empty, 0);

    expect(deleteForward(placed)).toBeNull();
  });

  test("changes heading depth with tab and shift-tab", () => {
    let headingState = setup("## Heading\n");
    const heading = indexedTextEntries(headingState).find(
      (container) => container.block.type === "heading",
    );

    if (!heading) {
      throw new Error("Expected heading container");
    }

    headingState = placeAt(headingState, heading, 3);
    headingState = indent(headingState) ?? headingState;

    expect(toMarkdown(headingState)).toBe("### Heading\n");
    expect(headingState.selection.focus.offset).toBe(3);

    headingState = dedent(headingState) ?? headingState;

    expect(toMarkdown(headingState)).toBe("## Heading\n");
    expect(headingState.selection.focus.offset).toBe(3);

    let h1State = setup("# Heading\n");
    const h1 = getPathByType(h1State, "heading");

    h1State = placeAt(h1State, h1, 2);
    h1State = dedent(h1State) ?? h1State;

    expect(toMarkdown(h1State)).toBe("# Heading\n");

    let h6State = setup("###### Heading\n");
    const h6 = getPathByType(h6State, "heading");

    h6State = placeAt(h6State, h6, 2);
    h6State = indent(h6State) ?? h6State;

    expect(toMarkdown(h6State)).toBe("###### Heading\n");
  });

  test("keeps inline formatting when tab and shift-tab change heading depth", () => {
    const source = "## Hello **bold** [link](https://example.com)\n";
    let state = setup(source);

    state = placeAt(state, getPathByType(state, "heading"), 3);
    state = indent(state) ?? state;

    expect(toMarkdown(state)).toBe("### Hello **bold** [link](https://example.com)\n");

    state = dedent(state) ?? state;
    state = dedent(state) ?? state;

    expect(toMarkdown(state)).toBe("# Hello **bold** [link](https://example.com)\n");
    expect(state.selection.focus.offset).toBe(3);
  });

  test("indents a paragraph into a blockquote", () => {
    let state = setup("Alpha\n");
    const alpha = getPath(state, "Alpha");

    state = placeAt(state, alpha, 2);
    state = indent(state) ?? state;

    expect(toMarkdown(state)).toBe("> Alpha\n");
    expect(state.selection.focus.offset).toBe(2);
  });

  test("indents only the active paragraph into a blockquote", () => {
    let state = setup("Alpha\n\nBravo\n\nCharlie\n");
    const bravo = getPath(state, "Bravo");

    state = placeAt(state, bravo, "Bravo".length);
    state = indent(state) ?? state;

    expect(toMarkdown(state)).toBe("Alpha\n\n> Bravo\n\nCharlie\n");
    expect(state.selection.focus.offset).toBe("Bravo".length);
  });

  test("merges a non-empty quoted line with the previous line when backspacing at its start", () => {
    let quoteState = setup("> alpha\n");
    const alpha = getPath(quoteState, "alpha");

    quoteState = placeAt(quoteState, alpha, alpha.text.length);
    quoteState = insertLineBreak(quoteState) ?? quoteState;

    const empty = indexedTextEntries(quoteState).find((container) => container.text === "");

    if (!empty) {
      throw new Error("Expected empty quoted container");
    }

    quoteState = placeAt(quoteState, empty, 0);
    quoteState = insertText(quoteState, "beta") ?? quoteState;

    const beta = getPath(quoteState, "beta");

    quoteState = placeAt(quoteState, beta, 0);
    quoteState = deleteBackward(quoteState) ?? quoteState;

    expect(toMarkdown(quoteState)).toBe("> alphabeta\n");

    const merged = getPath(quoteState, "alphabeta");

    expect(quoteState.selection.focus.path).toBe(merged.path);
    expect(quoteState.selection.focus.offset).toBe("alpha".length);
  });

  test("places the cursor at the merge junction when backspacing past the first child of a blockquote", () => {
    // Same regression as the multi-item-list case in
    // commands/list/structure.test.ts — the merge-cursor target used to
    // walk the rebuilt tree by id and short-circuit on the outer
    // container, which cascaded primary-path resolution to the first
    // leaf (the wrong line). Now path-based targeting lands the cursor
    // at the seam in the actual merged child, regardless of how many
    // siblings precede it.
    let state = setup("> alpha\n>\n> bravo\n>\n> charlie\n");
    const charlie = getPath(state, "charlie");

    state = placeAt(state, charlie, 0);
    state = deleteBackward(state) ?? state;

    const merged = getPath(state, "bravocharlie");

    expect(toMarkdown(state)).toBe("> alpha\n>\n> bravocharlie\n");
    expect(state.selection.focus.path).toBe(merged.path);
    expect(state.selection.focus.offset).toBe("bravo".length);
  });

  test("unwraps one level of a nested blockquote on backspace at start", () => {
    let state = setup("> > alpha\n");

    state = placeAt(state, getPath(state, "alpha"), 0);
    state = deleteBackward(state) ?? state;

    expect(toMarkdown(state)).toBe("> alpha\n");
  });

  test.each([
    ["a block", "First\n\nSecond\n", "Second", "FirstSecond", "FirstSecond\n"],
    ["a nested quote", "> alpha\n>\n> > beta\n", "beta", "alphabeta", "> alphabeta\n"],
    [
      "a block after an empty quote",
      "alpha\n\n>\n\nbeta\n",
      "beta",
      "alphabeta",
      "alphabeta\n\n>\n",
    ],
  ])(
    "places cursor at the merge junction when backspacing at the start of %s",
    (_, markdown, victimText, mergedText, expected) => {
      let state = setup(markdown);

      state = placeAt(state, getPath(state, victimText), 0);
      state = deleteBackward(state) ?? state;

      expect(toMarkdown(state)).toBe(expected);
      expect(state.selection.focus.path).toBe(getPath(state, mergedText).path);
      expect(state.selection.focus.offset).toBe(mergedText.length - victimText.length);
    },
  );

  // Inert leaf blocks (divider today; image-as-block / embed /
  // display-math in the future) contribute no path. The universal
  // merge-collapse rule has nothing to merge into for these — the
  // dedicated inert-neighbor branch removes them as a unit and leaves
  // the caret where it was. Without this branch, backspace at the
  // boundary of a path next to an inert block would either no-op
  // (the pre-refactor empty-path world) or silently merge through the
  // inert block (the post-refactor world, since inert isn't a path).
  describe("Dividers", () => {
    test("backspace at start of paragraph after a divider removes the divider, caret stays put", () => {
      let state = setup("alpha\n\n---\n\nbeta\n");
      const beta = getPath(state, "beta");

      state = placeAt(state, beta, 0);
      state = deleteBackward(state) ?? state;

      expect(toMarkdown(state)).toBe("alpha\n\nbeta\n");
      const survivor = getPath(state, "beta");
      expect(state.selection.focus.path).toBe(survivor.path);
      expect(state.selection.focus.offset).toBe(0);
    });

    test("forward delete at end of paragraph before a divider removes the divider, caret stays put", () => {
      let state = setup("alpha\n\n---\n\nbeta\n");
      const alpha = getPath(state, "alpha");

      state = placeAt(state, alpha, "end");
      state = deleteForward(state) ?? state;

      expect(toMarkdown(state)).toBe("alpha\n\nbeta\n");
      const survivor = getPath(state, "alpha");
      expect(state.selection.focus.path).toBe(survivor.path);
      expect(state.selection.focus.offset).toBe("alpha".length);
    });

    test.each([
      ["backspace at start of", "alpha\n\n---\n\n<div>\n</div>\n", deleteBackward, "start"],
      ["forward delete at end of", "<div>\n</div>\n\n---\n\nalpha\n", deleteForward, "end"],
    ] as const)(
      "%s a raw block next to a divider removes the divider",
      (_, markdown, command, edge) => {
        let state = setup(markdown);

        state = placeAt(state, getPathByType(state, "raw"), edge);
        state = command(state) ?? state;

        expect(toMarkdown(state)).toBe(markdown.replace("---\n\n", ""));
      },
    );

    test("backspace through consecutive dividers removes one at a time", () => {
      let state = setup("alpha\n\n---\n\n---\n\nbeta\n");
      const beta = getPath(state, "beta");

      state = placeAt(state, beta, 0);
      state = deleteBackward(state) ?? state;
      expect(toMarkdown(state)).toBe("alpha\n\n---\n\nbeta\n");
      expect(state.selection.focus.offset).toBe(0);

      state = deleteBackward(state) ?? state;
      expect(toMarkdown(state)).toBe("alpha\n\nbeta\n");
      expect(state.selection.focus.offset).toBe(0);

      // After all dividers are gone, the next backspace performs the
      // normal text merge into the previous paragraph.
      state = deleteBackward(state) ?? state;
      expect(toMarkdown(state)).toBe("alphabeta\n");
    });
  });
});

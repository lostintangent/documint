// Clipboard command coverage: copy → markdown serialization, markdown →
// paste with structural seam-merge, and the round trips between them.
//
// Tests are grouped by `describe` blocks, ordered most-common to least:
//   1. By block kind: paragraphs → headings → lists → blockquotes → tables
//      → code → thematic breaks. Within each, copy comes before paste, and
//      common cases come before edge cases.
//   2. Cross-cutting concerns: cross-block selections, round-trips,
//      undo/redo, comment-thread repair.
//
// Tests assert by scenario, not by individual property: when a paste
// affects both the document and the caret, both go in one test next to
// each other rather than splitting into two. Helpers at the bottom
// (`copyWholePath`, `copySubstring`, `copyAcross`, `pasteInto`,
// `pasteIntoState`) capture the four common shapes so each test body
// reads like a one-line spec.

import { describe, expect, test } from "bun:test";
import {
  addComment,
  copySelection,
  deleteSelection,
  pasteFragment,
  redo,
  resolveEditorTextAtPath,
  setSelection,
  undo,
  type EditorState,
} from "@/editor/state";
import { getCommentState } from "@/editor";
import { parseFragment, serializeFragment } from "@/markdown";
import { getPath, placeAt, selectIn, selectSubstring, setup, toMarkdown } from "../../helpers";

describe("Paragraphs", () => {
  test("copy: collapsed selection returns null, even in an empty paragraph", () => {
    const state = setup("\n");
    const placed = placeAt(state, getPath(state, ""), 0);

    expect(copySelection(placed)).toBeNull();
  });

  test("copy: substring emits bare text", () => {
    const state = setup("Hello world\n");
    const selected = selectIn(state, getPath(state, "Hello world"), 0, 5);

    expect(copySelection(selected)).toEqual({ kind: "text", text: "Hello" });
  });

  test("copy: bold mark survives a whole-path selection", () => {
    expect(copyWholePath("**bold** plain\n", "bold plain")).toBe("**bold** plain");
  });

  test("copy: italic mark survives a substring selection", () => {
    // Block-level structure drops on partial selection but inline marks are
    // part of the slice itself — italic survives.
    expect(copySubstring("*italic content* trail\n", "italic content trail", "content")).toBe(
      "*content*",
    );
  });

  test("paste: plain text inserts inline at the caret", () => {
    expect(pasteInto("Hello\n", { text: "Hello", offset: "end" }, " world")).toBe("Hello world\n");
  });

  test("paste: italic markdown round-trips through the structural path", () => {
    expect(pasteInto("Hello \n", { text: "Hello ", offset: "end" }, "*world*")).toBe(
      "Hello *world*\n",
    );
  });

  test("paste: italic markdown mid-text absorbs at the front seam and lands the caret after it", () => {
    const next = pasteIntoState("Hello world\n", { text: "Hello world", offset: 6 }, "*X*");

    expect(toMarkdown(next)).toBe("Hello *X*world\n");
    expect(caret(next)).toEqual({ focusedText: "Hello Xworld", offset: 7 });
  });

  test("paste: empty source is a no-op", () => {
    const state = setup("Hello\n");
    const placed = placeAt(state, getPath(state, "Hello"), 0);

    expect(pasteFragment(placed, parseFragment(""))).toBeNull();
  });

  test("paste: two paragraphs into mid-text splits and absorbs at both seams", () => {
    expect(pasteInto("Hello world\n", { text: "Hello world", offset: 6 }, "first\n\nsecond")).toBe(
      "Hello first\n\nsecondworld\n",
    );
  });

  test("paste: paragraph + heading + paragraph absorbs around the heading", () => {
    // Front paragraph absorbs into prefix; trailing paragraph absorbs into
    // suffix; the heading remains structural between them.
    expect(pasteInto("Hello world\n", { text: "Hello world", offset: 6 }, "X\n\n# H\n\nY")).toBe(
      "Hello X\n\n# H\n\nYworld\n",
    );
  });

  test.each([
    ["an image", "First\n\nA ![cat picture](cat.png) B"],
    ["a mention", "First\n\nA @[Jane Doe](user-123) B"],
  ])("paste: two paragraphs ending in %s land the caret after the pasted content", (_, source) => {
    // References are one editor unit, so the caret can't be measured from
    // `plainText`, which spells out alt text and mention labels.
    const next = pasteIntoState("Hello world\n", { text: "Hello world", offset: 5 }, source);

    expect(caret(next)).toEqual({ focusedText: "A \uFFFC B world", offset: 5 });
  });
});

describe("Headings", () => {
  test("copy: whole-path selection carries the marker", () => {
    expect(copyWholePath("# Heading text\n", "Heading text")).toBe("# Heading text");
  });

  test("copy: partial selection drops the marker", () => {
    expect(copySubstring("## Heading\n", "Heading", "Head")).toBe("Head");
  });

  test("paste: into an empty paragraph replaces it", () => {
    expect(pasteInto("\n", { text: "", offset: "start" }, "## Hello\n")).toBe("## Hello\n");
  });

  test("paste: mid-paragraph splits the paragraph cleanly", () => {
    // The prefix paragraph keeps its trailing space; the structural break
    // around the heading survives.
    expect(pasteInto("alpha beta\n", { text: "alpha beta", offset: 6 }, "# H\n")).toBe(
      "alpha \n\n# H\n\nbeta\n",
    );
  });

  // A heading is one markdown line, so pasted lines land as line breaks.
  test("paste: lines join with line breaks", () => {
    expect(pasteInto("# one\n", { text: "one", offset: 2 }, "fish\nchips")).toBe(
      "# onfish<br>chipse\n",
    );
  });
});

describe("Lists", () => {
  test("copy: whole item produces a one-item list with bullet", () => {
    expect(copyWholePath("- one\n- two\n- three\n", "two")).toBe("- two");
  });

  test("copy: partial inside an item drops the bullet", () => {
    expect(copySubstring("- alpha beta\n", "alpha beta", "beta")).toBe("beta");
  });

  test("copy: cross-item whole-coverage selection produces all bullets", () => {
    expect(
      copyAcross(
        "- one\n- two\n- three\n",
        { text: "one", offset: "start" },
        { text: "three", offset: "end" },
      ),
    ).toBe("- one\n- two\n- three");
  });

  test("copy: cross-item partial selection trims endpoints, keeps middle", () => {
    expect(
      copyAcross(
        "- alpha\n- beta\n- gamma\n",
        { text: "alpha", offset: 2 },
        { text: "gamma", offset: 2 },
      ),
    ).toBe("- pha\n- beta\n- ga");
  });

  test("copy: ordered list preserves its marker", () => {
    expect(
      copyAcross(
        "1. one\n2. two\n",
        { text: "one", offset: "start" },
        { text: "two", offset: "end" },
      ),
    ).toBe("1. one\n2. two");
  });

  test("copy: task list preserves checkbox state", () => {
    expect(copyWholePath("- [x] done\n- [ ] todo\n", "done")).toBe("- [x] done");
  });

  test("copy: nested list preserves all levels of nesting", () => {
    expect(
      copyAcross(
        "- outer\n  - middle\n    - inner\n",
        { text: "outer", offset: "start" },
        { text: "inner", offset: "end" },
      ),
    ).toBe("- outer\n  - middle\n    - inner");
  });

  test("paste: deeply nested list into an empty paragraph preserves nesting", () => {
    expect(
      pasteInto("\n", { text: "", offset: "start" }, "- outer\n  - middle\n    - inner\n"),
    ).toBe("- outer\n  - middle\n    - inner\n");
  });

  test("paste: text into an empty item keeps the bullet", () => {
    expect(pasteInto("- \n", { text: "", offset: "start" }, "hello")).toBe("- hello\n");
  });

  test("paste: text into the middle of an item paragraph stays inline", () => {
    expect(pasteInto("- alpha beta\n", { text: "alpha beta", offset: 6 }, "X")).toBe(
      "- alpha Xbeta\n",
    );
  });

  test("paste: into an empty paragraph replaces it and lands the caret at end of the last item", () => {
    const next = pasteIntoState("\n", { text: "", offset: "start" }, "- one\n- two\n- three\n");

    expect(toMarkdown(next)).toBe("- one\n- two\n- three\n");
    expect(caret(next)).toEqual({ focusedText: "three", offset: 5 });
  });

  test("paste: list mid-paragraph splits the paragraph cleanly", () => {
    expect(pasteInto("alpha beta\n", { text: "alpha beta", offset: 6 }, "- item\n")).toBe(
      "alpha \n\n- item\n\nbeta\n",
    );
  });

  test("paste: single-item list into an empty item does not nest or duplicate", () => {
    expect(pasteInto("- \n", { text: "", offset: "start" }, "- hello\n")).toBe("- hello\n");
  });

  test("paste: multi-item list into an empty middle item flattens via container peel", () => {
    expect(pasteInto("- a\n- \n- b\n", { text: "", offset: "start" }, "- Y\n- Z\n")).toBe(
      "- a\n- Y\n- Z\n- b\n",
    );
  });

  test("paste: list at end of an existing list extends it via container peel", () => {
    const next = pasteIntoState("- a\n- b\n", { text: "b", offset: "end" }, "\n- c\n- d\n");

    expect(toMarkdown(next)).toBe("- a\n- b\n- c\n- d\n");
    expect(caret(next)).toEqual({ focusedText: "d", offset: 1 });
  });

  test("paste: heading into an item splits the surrounding list", () => {
    // Heading breaks out of the list; the remaining list item flows after.
    expect(pasteInto("- alpha\n- beta\n", { text: "alpha", offset: "end" }, "\n# H\n")).toBe(
      "- alpha\n\n# H\n\n- beta\n",
    );
  });

  test("paste: italic markdown inside an item stays inline within the item", () => {
    // Inline-kind fragments splice into the destination's leaf without
    // disturbing the surrounding container — the list stays a single item
    // and the marked content lands inline in it.
    expect(pasteInto("- alpha beta\n", { text: "alpha beta", offset: 6 }, "*X*")).toBe(
      "- alpha *X*beta\n",
    );
  });

  test("paste: marked inlines into an item preserve all marks", () => {
    expect(
      pasteInto("- alpha beta\n", { text: "alpha beta", offset: 6 }, "**bold** and *italic*"),
    ).toBe("- alpha **bold** and *italic*beta\n");
  });
});

describe("Blockquotes", () => {
  test("copy: whole-path selection carries the marker", () => {
    expect(copyWholePath("> quoted line\n", "quoted line")).toBe("> quoted line");
  });

  test("copy: partial selection drops the marker", () => {
    expect(copySubstring("> alpha beta\n", "alpha beta", "beta")).toBe("beta");
  });

  test("copy: cross-paragraph selection keeps the quote shape", () => {
    expect(
      copyAcross(
        "> first\n>\n> second\n",
        { text: "first", offset: "start" },
        { text: "second", offset: "end" },
      ),
    ).toBe("> first\n>\n> second");
  });

  test("paste: into an empty paragraph replaces it", () => {
    expect(pasteInto("\n", { text: "", offset: "start" }, "> quoted\n")).toBe("> quoted\n");
  });

  test("paste: text into a blockquote stays inline within the quote", () => {
    expect(pasteInto("> quoted\n", { text: "quoted", offset: "end" }, " more")).toBe(
      "> quoted more\n",
    );
  });

  test("paste: marked inlines into a blockquote stay inline within the quote", () => {
    expect(pasteInto("> quoted\n", { text: "quoted", offset: "end" }, " *more*")).toBe(
      "> quoted *more*\n",
    );
  });

  test("paste: into an existing blockquote merges children via container peel", () => {
    const next = pasteIntoState(
      "> existing\n",
      { text: "existing", offset: "end" },
      "\n> appended\n",
    );

    expect(toMarkdown(next)).toBe("> existing\n>\n> appended\n");
    expect(caret(next)).toEqual({ focusedText: "appended", offset: 8 });
  });
});

describe("Tables", () => {
  test("copy: whole cell content emits bare text — a single cell isn't markdown-shaped", () => {
    expect(copyWholePath("| A | B |\n| --- | --- |\n| one | two |\n", "one")).toBe("one");
  });

  test("copy: partial cell content emits the slice", () => {
    expect(
      copySubstring("| A | B |\n| --- | --- |\n| one fish | two |\n", "one fish", "fish"),
    ).toBe("fish");
  });

  test("copy: cross-cell selection covering the whole table emits the table", () => {
    expect(
      copyAcross(
        "| A | B |\n| --- | --- |\n| one | two |\n",
        { text: "A", offset: "start" },
        { text: "two", offset: "end" },
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one | two |");
  });

  test("copy: header plus full body rows emits a smaller table", () => {
    expect(
      copyAcross(
        "| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n| five | six |\n",
        { text: "A", offset: "start" },
        { text: "four", offset: "end" },
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one | two |\n| three | four |");
  });

  // Row-slice table copy only supports header-first full rows. Any other
  // cross-cell shape degrades rather than emitting an ambiguous fragment.
  test.each<[string, RangeAnchor, RangeAnchor]>([
    ["body rows only", { text: "one", offset: "start" }, { text: "four", offset: "end" }],
    ["mid-cell start", { text: "A", offset: 1 }, { text: "two", offset: "end" }],
    ["later-cell start", { text: "B", offset: "start" }, { text: "two", offset: "end" }],
    ["early-cell end", { text: "A", offset: "start" }, { text: "one", offset: "end" }],
    ["mid-cell end", { text: "A", offset: "start" }, { text: "two", offset: 1 }],
  ])("copy: cross-cell selection degrades to nothing (%s)", (_, from, to) => {
    const table = "| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n";
    expect(copyAcross(table, from, to)).toBeNull();
  });

  test("paste: into an empty paragraph replaces it", () => {
    expect(
      pasteInto("\n", { text: "", offset: "start" }, "| A | B |\n| --- | --- |\n| 1 | 2 |\n"),
    ).toBe("| A | B |\n| --- | --- |\n| 1 | 2 |\n");
  });

  test("paste: copied header-first row slice inserts as a smaller table", () => {
    const md = copyAcross(
      "| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n| five | six |\n",
      { text: "A", offset: "start" },
      { text: "four", offset: "end" },
    )!;

    expect(pasteInto("\n", { text: "", offset: "start" }, md)).toBe(
      "| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n",
    );
  });

  test("paste: plain text into a cell inserts inline", () => {
    expect(
      pasteInto(
        "| A | B |\n| --- | --- |\n| one | two |\n",
        { text: "one", offset: "end" },
        " fish",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one fish | two |\n");
  });

  test("paste: marked inlines into a cell stay inline with marks preserved", () => {
    // Table cells *are* inline paths — `inlines` fragments take the
    // single-path inline-splice path, not the structural fallback.
    expect(
      pasteInto(
        "| A | B |\n| --- | --- |\n| one | two |\n",
        { text: "one", offset: "end" },
        " *fish*",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one *fish* | two |\n");
  });

  test("paste: list into a cell flattens to plain text and preserves the table", () => {
    // The list flattens to its plain-text projection; the table stays intact.
    expect(
      pasteInto(
        "| A | B |\n| --- | --- |\n| one | two |\n",
        { text: "one", offset: "start" },
        "- item\n",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| itemone | two |\n");
  });

  test("paste: heading into a cell flattens to the heading text", () => {
    expect(
      pasteInto(
        "| A | B |\n| --- | --- |\n| one | two |\n",
        { text: "two", offset: "end" },
        "\n## sub",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one | twosub |\n");
  });

  // A table row is one markdown line, so pasted lines land as line breaks.
  test.each([
    ["lines", "[one](u)", "fish\nchips", "[onfish<br>chipse](u)"],
    ["paragraphs", "[one](u)", "fish\n\nchips", "[onfish<br>chipse](u)"],
    ["marked lines", "one", "*fish*\nchips", "on*fish*<br>chipse"],
  ])("paste: %s into a cell join with line breaks", (_, cell, source, pasted) => {
    expect(
      pasteInto(
        `| A | B |\n| --- | --- |\n| ${cell} | two |\n`,
        { text: "one", offset: 2 },
        source,
      ),
    ).toBe(`| A | B |\n| --- | --- |\n| ${pasted} | two |\n`);
  });

  test("paste: a range from a paragraph into a cell flattens the same way and keeps the table", () => {
    const state = setup("alpha\n\n| A | B |\n| --- | --- |\n| one | two |\n\nomega\n");
    const paragraph = getPath(state, "alpha");
    const cell = getPath(state, "one");
    const fragment = parseFragment("- x\n- y\n");
    const selected = setSelection(state, {
      anchor: { path: cell.path, offset: 1 },
      focus: { path: paragraph.path, offset: 2 },
    });
    const next = pasteFragment(selected, fragment, "- x\n- y\n");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("alx\ny\n\n|  |  |\n| --- | --- |\n| ne | two |\n\nomega\n");
  });

  test("paste: full table selection applies structural blocks", () => {
    const state = setup("intro\n\n| A | B |\n| --- | --- |\n| one | two |\n\nomega\n");
    const firstCell = getPath(state, "A");
    const lastCell = getPath(state, "two");
    const selected = setSelection(state, {
      anchor: { path: firstCell.path, offset: 0 },
      focus: { path: lastCell.path, offset: lastCell.text.length },
    });
    const next = pasteFragment(selected, parseFragment("# New\n\npara\n"), "# New\n\npara\n");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("intro\n\n# New\n\npara\n\nomega\n");
  });

  test("paste: text into a non-first row inserts inline", () => {
    expect(
      pasteInto(
        "| A | B |\n| --- | --- |\n| one | two |\n| three | four |\n",
        { text: "four", offset: "end" },
        "X",
      ),
    ).toBe("| A | B |\n| --- | --- |\n| one | two |\n| three | fourX |\n");
  });
});

describe("Code blocks", () => {
  test("copy: whole-path selection preserves the fence", () => {
    expect(copyWholePath("```ts\nconst x = 1;\n```\n", "const x = 1;")).toBe(
      "```ts\nconst x = 1;\n```",
    );
  });

  test("copy: partial source selection emits bare source text", () => {
    expect(copySubstring("```ts\nconst value = 1;\n```\n", "const value = 1;", "value")).toBe(
      "value",
    );
  });

  test("paste: full source selection applies structural blocks", () => {
    const state = setup("intro\n\n```\nold code\n```\n\nomega\n");
    const code = getPath(state, "old code");
    const selected = selectIn(state, code, 0, code.text.length);
    const next = pasteFragment(selected, parseFragment("# New\n\npara\n"), "# New\n\npara\n");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("intro\n\n# New\n\npara\n\nomega\n");
  });

  test("paste: into an empty paragraph replaces it", () => {
    expect(pasteInto("\n", { text: "", offset: "start" }, "```\nfoo\n```\n")).toBe(
      "```\nfoo\n```\n",
    );
  });

  test("paste: text into the middle of a code block inserts as source", () => {
    expect(pasteInto("```\nfoo bar\n```\n", { text: "foo bar", offset: 4 }, "X")).toBe(
      "```\nfoo Xbar\n```\n",
    );
  });

  test.each([
    ["```\nfoo\n```\n", "foo", "\n- item", "```\nfoo\n- item\n```\n"],
    ["```\n```\n", "", "- item", "```\n- item\n```\n"],
  ])(
    "paste: markdown structure into a code block stays literal source",
    (md, text, source, expected) => {
      // Inside a code block, markdown markers are just characters — the source
      // stays opaque to structural paste, even when the block is empty.
      expect(pasteInto(md, { text, offset: "end" }, source)).toBe(expected);
    },
  );

  test("paste: italic markdown into a code block keeps the asterisks literal", () => {
    expect(pasteInto("```\nx\n```\n", { text: "x", offset: "end" }, "*y*")).toBe(
      "```\nx*y*\n```\n",
    );
  });

  test.each([
    ["alpha", "al# H\n\npara\n\n\n```\nde\n```\n\nomega\n"],
    ["omega", "alpha\n\n```\nco\n```\n\n\\# H\n\npara\nega\n"],
  ])("paste: cross-path selection from a code block to %p stays literal", (focusText, expected) => {
    const state = setup("alpha\n\n```\ncode\n```\n\nomega\n");
    const paragraph = getPath(state, focusText);
    const code = getPath(state, "code");
    const fragment = parseFragment("# H\n\npara\n");
    const selected = setSelection(state, {
      anchor: { path: code.path, offset: 2 },
      focus: { path: paragraph.path, offset: 2 },
    });
    const next = pasteFragment(selected, fragment, "# H\n\npara\n");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe(expected);
  });
});

describe("Thematic breaks", () => {
  test("copy: cross-block selection through one round-trips", () => {
    expect(
      copyAcross(
        "alpha\n\n---\n\nbeta\n",
        { text: "alpha", offset: "start" },
        { text: "beta", offset: "end" },
      ),
    ).toBe("alpha\n\n---\n\nbeta");
  });

  test("paste: thematic break splits the paragraph cleanly", () => {
    expect(pasteInto("alpha beta\n", { text: "alpha beta", offset: 6 }, "---\n")).toBe(
      "alpha \n\n---\n\nbeta\n",
    );
  });
});

describe("Cross-block / multi-root", () => {
  test("copy: cross-paragraph partial selection trims both endpoints", () => {
    expect(
      copyAcross("alpha\n\nbeta\n", { text: "alpha", offset: 2 }, { text: "beta", offset: 2 }),
    ).toBe("pha\n\nbe");
  });

  test("copy: cross-block selection joins heading and paragraph", () => {
    expect(
      copyAcross(
        "# Heading\n\nParagraph body\n",
        { text: "Heading", offset: "start" },
        { text: "Paragraph body", offset: "end" },
      ),
    ).toBe("# Heading\n\nParagraph body");
  });

  test("copy: cross-root selection that ends mid-list trims the list", () => {
    expect(
      copyAcross(
        "Before\n\n- alpha\n- beta\n- gamma\n",
        { text: "Before", offset: "start" },
        { text: "beta", offset: "end" },
      ),
    ).toBe("Before\n\n- alpha\n- beta");
  });

  test("paste: an image over a cross-paragraph selection lands the caret after it", () => {
    const state = setup("Hello world\n\nNext para\n");
    const selected = setSelection(state, {
      anchor: { path: getPath(state, "Hello world").path, offset: 5 },
      focus: { path: getPath(state, "Next para").path, offset: 4 },
    });
    const next = pasteFragment(selected, parseFragment("A ![cat picture](cat.png) B"))!;

    expect(caret(next)).toEqual({ focusedText: "HelloA \uFFFC B para", offset: 10 });
  });
});

describe("Round trips", () => {
  test("whole list → empty doc", () => {
    const md = copyAcross(
      "- one\n- two\n- three\n",
      { text: "one", offset: "start" },
      { text: "three", offset: "end" },
    )!;

    expect(pasteInto("\n", { text: "", offset: "start" }, md)).toBe("- one\n- two\n- three\n");
  });

  test("whole heading → empty list item replaces the destination", () => {
    // The empty list-item destination is wholly trimmed away — the heading
    // takes the root slot.
    const md = copyWholePath("# Heading\n", "Heading")!;

    expect(pasteInto("- \n", { text: "", offset: "start" }, md)).toBe("# Heading\n");
  });

  test("whole table → end of a paragraph", () => {
    const md = copyAcross(
      "| A | B |\n| --- | --- |\n| one | two |\n",
      { text: "A", offset: "start" },
      { text: "two", offset: "end" },
    )!;

    expect(pasteInto("Before\n", { text: "Before", offset: "end" }, md)).toBe(
      "Before\n\n| A | B |\n| --- | --- |\n| one | two |\n",
    );
  });

  test("whole blockquote → end of a paragraph", () => {
    const md = copyAcross(
      "> first\n>\n> second\n",
      { text: "first", offset: "start" },
      { text: "second", offset: "end" },
    )!;

    expect(pasteInto("Before\n", { text: "Before", offset: "end" }, md)).toBe(
      "Before\n\n> first\n>\n> second\n",
    );
  });

  test("whole list item → empty list item collapses the destination", () => {
    // Single-item list pasted into an empty list-item destination collapses
    // — no nested bullet, no duplication.
    const md = copyWholePath("- alpha\n- beta\n", "alpha")!;

    expect(pasteInto("- \n", { text: "", offset: "start" }, md)).toBe("- alpha\n");
  });

  test("marked partial slice → mid-list-item preserves the mark inline", () => {
    // Verifies the inline-fragment round trip: copy emits an `inlines`
    // payload, paste applies it via the inline-splice path, the marks
    // survive without splitting the destination's container.
    const md = copySubstring(
      "Hello *italic world* trail\n",
      "Hello italic world trail",
      "italic world",
    )!;

    expect(pasteInto("- alpha beta\n", { text: "alpha beta", offset: 6 }, md)).toBe(
      "- alpha *italic world*beta\n",
    );
  });
});

describe("Undo / redo", () => {
  test("structural paste collapses to one history step", () => {
    const initial = setup("Hello\n");
    const placed = placeAt(initial, getPath(initial, "Hello"), "end");
    const pasted = pasteFragment(placed, parseFragment("\n- new\n"))!;

    expect(toMarkdown(pasted)).toBe("Hello\n\n- new\n");
    expect(toMarkdown(undo(pasted)!)).toBe("Hello\n");
    expect(toMarkdown(redo(undo(pasted)!)!)).toBe("Hello\n\n- new\n");
  });

  test("cross-path cut+paste round-trips through history", () => {
    const initial = setup("alpha\n\nbeta\n");
    const selected = setSelection(initial, {
      anchor: { path: getPath(initial, "alpha").path, offset: 0 },
      focus: { path: getPath(initial, "beta").path, offset: 4 },
    });
    const cut = deleteSelection(selected)!;

    expect(toMarkdown(cut)).toBe("\n");
    expect(toMarkdown(undo(cut)!)).toBe("alpha\n\nbeta\n");
  });
});

describe("Comments — clipboard repair", () => {
  test.each([
    ["paragraphs ending in an image", "Hello world\n", 5, "First\n\nA ![cat](cat.png) B"],
    ["list items into a list item", "- Hello world\n", 6, "- a\n- b"],
  ])("pasting %s before a commented word keeps its quote", (_, markdown, offset, source) => {
    const seeded = withCommentOn(setup(markdown), "Hello world", "world");
    const next = pasteFragment(placeCaret(seeded, "Hello world", offset), parseFragment(source))!;

    expect(resolvedCommentTexts(next)).toEqual(["world"]);
  });

  test("pasting over a context word and then into the quote keeps the comment", () => {
    const text = "Say hello world to the lazy dog.";
    const seeded = withCommentOn(setup(`${text}\n`), text, "world");
    const retyped = pasteFragment(
      selectSubstring(seeded, getPath(seeded, text), "hello"),
      parseFragment("hey"),
    )!;
    const next = pasteFragment(
      selectSubstring(retyped, getPath(retyped, "Say hey world to the lazy dog."), "rl"),
      parseFragment("r"),
    )!;

    expect(resolvedCommentTexts(next)).toEqual(["word"]);
  });

  test("a splitting paste leaves a comment before the paste point untouched", () => {
    const seeded = withCommentOn(setup("Hello world\n"), "Hello world", "Hello");
    const next = pasteFragment(
      placeCaret(seeded, "Hello world", 6),
      parseFragment("First\n\nA cat B"),
    )!;

    expect(next.documentIndex.document.comments).toEqual(seeded.documentIndex.document.comments);
    expect(getCommentState(next.documentIndex).ranges).toMatchObject([
      { endOffset: 5, path: getPath(next, "Hello First").path, startOffset: 0 },
    ]);
  });

  test("cross-path delete preserves a thread anchored before the cut range", () => {
    const seeded = withCommentOn(setup("alpha beta\n\ngamma delta\n"), "alpha beta", "alpha");
    const selected = setSelection(seeded, {
      anchor: { path: getPath(seeded, "alpha beta").path, offset: "alpha ".length },
      focus: { path: getPath(seeded, "gamma delta").path, offset: "gamma ".length },
    });
    const cut = deleteSelection(selected)!;

    expect(resolvedCommentTexts(cut)).toEqual(["alpha"]);
  });

  test("clipboard markdown does not carry comment threads", () => {
    // Comments are anchored annotations on the document, not part of the
    // copied fragment — pasting elsewhere never restores them.
    const seeded = withCommentOn(setup("Hello world\n"), "Hello world", "world");
    const path = getPath(seeded, "Hello world");
    const md = copyMarkdown(selectIn(seeded, path, 0, path.text.length))!;

    expect(md).toBe("Hello world");
    expect(md).not.toContain("comment");
  });
});

/* -------------------------------------------------------------------------- */
/* Helpers — capture the four shapes that almost every test above follows     */
/* -------------------------------------------------------------------------- */

type CaretPosition = number | "start" | "end";
type RangeAnchor = { offset: CaretPosition; text: string };

// Copy the entire content of a single path, identified by its text.
function copyWholePath(setupMd: string, text: string): string | null {
  const state = setup(setupMd);
  const path = getPath(state, text);
  return copyMarkdown(selectIn(state, path, 0, path.text.length));
}

// Copy a literal substring inside a single path.
function copySubstring(setupMd: string, text: string, substring: string): string | null {
  const state = setup(setupMd);
  return copyMarkdown(selectSubstring(state, getPath(state, text), substring));
}

// Copy a selection spanning two paths, with offsets that may be a number,
// "start" (0), or "end" (path.text.length).
function copyAcross(setupMd: string, from: RangeAnchor, to: RangeAnchor): string | null {
  const state = setup(setupMd);
  const fromPath = getPath(state, from.text);
  const toPath = getPath(state, to.text);
  const selected = setSelection(state, {
    anchor: { path: fromPath.path, offset: resolveOffset(fromPath, from.offset) },
    focus: { path: toPath.path, offset: resolveOffset(toPath, to.offset) },
  });
  return copyMarkdown(selected);
}

// Paste markdown source at a caret position and return the resulting
// document markdown. Throws if the paste returns null — assert no-op
// behavior with `pasteFragment` directly.
function pasteInto(setupMd: string, caret: RangeAnchor, source: string): string {
  return toMarkdown(pasteIntoState(setupMd, caret, source));
}

// Paste at a caret position and return the resulting state, for tests that
// need to inspect post-paste selection or comment state.
function pasteIntoState(setupMd: string, caret: RangeAnchor, source: string): EditorState {
  const state = setup(setupMd);
  const placed = placeAt(state, getPath(state, caret.text), caret.offset);
  const fragment = parseFragment(source);
  const next = pasteFragment(placed, fragment, source);

  if (!next) {
    throw new Error(
      `pasteFragment unexpectedly returned null for source ${JSON.stringify(source)}`,
    );
  }

  return next;
}

// Run the editor's copy command on a state and return its serialized
// markdown — the round-trip the component layer would put on the
// clipboard. Returns null when the selection has nothing to copy.
function copyMarkdown(state: EditorState): string | null {
  const fragment = copySelection(state);
  return fragment ? serializeFragment(fragment) : null;
}

// Read the focus selection back as `(focusedText, offset)` for caret-placement
// assertions.
function caret(state: EditorState): { focusedText: string | undefined; offset: number } {
  const text = resolveEditorTextAtPath(state.documentIndex, state.selection.focus.path);
  return { focusedText: text ?? undefined, offset: state.selection.focus.offset };
}

// Convenience: place a caret at a path and return the state with selection
// applied. Used by comment/cut tests that need the original state to add a
// comment before manipulating the selection.
function placeCaret(state: EditorState, text: string, position: CaretPosition): EditorState {
  return placeAt(state, getPath(state, text), position);
}

function resolveOffset(path: { text: string }, position: CaretPosition): number {
  if (position === "start") return 0;
  if (position === "end") return path.text.length;
  return position;
}

// Add a comment thread anchored at the first occurrence of `quote` inside
// the path with `text`. Throws if the quote isn't found.
function withCommentOn(state: EditorState, text: string, quote: string): EditorState {
  const path = getPath(state, text);
  const startOffset = path.text.indexOf(quote);

  if (startOffset === -1) {
    throw new Error(`Quote ${JSON.stringify(quote)} not found in path ${JSON.stringify(text)}`);
  }

  const next = addComment(
    state,
    { path: path.path, startOffset, endOffset: startOffset + quote.length },
    `comment-on-${quote}`,
  );

  if (!next) {
    throw new Error(`addComment failed for quote ${JSON.stringify(quote)}`);
  }

  return next;
}

// Quotes of the threads that currently resolve to a comment range in `state`,
// preserving thread order. Threads that no longer match any container are
// implicitly excluded — that's the "did the comment survive the edit?" check.
function resolvedCommentTexts(state: EditorState): string[] {
  const commentState = getCommentState(state.documentIndex);
  const rangesByIndex = new Map(commentState.ranges.map((range) => [range.threadIndex, range]));

  return commentState.threads
    .map((thread, index) => (rangesByIndex.has(index) ? thread.quote : null))
    .filter((quote): quote is string => quote !== null);
}

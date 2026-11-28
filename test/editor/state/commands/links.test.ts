import { describe, expect, test } from "bun:test";
import {
  copySelection,
  deleteBackward,
  deleteForward,
  insertLineBreak,
  insertLink,
  insertText,
  pasteFragment,
  removeLink,
  setSelection,
  toggleMark,
  updateLink,
  type EditorState,
} from "@/editor/state";
import { parseFragment, serializeFragment } from "@/markdown";
import { setup, getPath, indexedTextEntries, placeAt, selectIn, toMarkdown } from "../../helpers";

describe("Link commands", () => {
  test("removes a link while preserving its text", () => {
    const state = setup("See [docs](https://example.com) here.\n");
    const path = getPath(state, "See docs here.");
    const linkStart = path.text.indexOf("docs");
    const next = removeLink(state, {
      path: path.path,
      startOffset: linkStart,
      endOffset: linkStart + 4,
    });

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("See docs here.\n");
  });

  test("updates a link target outside the current selection", () => {
    const state = setup("See [docs](https://old.example.com) here.\n\nOther paragraph.\n");
    const linkPath = getPath(state, "See docs here.");
    const otherPath = getPath(state, "Other paragraph.");
    const linkStart = linkPath.text.indexOf("docs");
    const selectedElsewhere = placeAt(state, otherPath, "end");

    const next = updateLink(
      selectedElsewhere,
      { path: linkPath.path, startOffset: linkStart, endOffset: linkStart + 4 },
      "https://new.example.com",
    );

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe(
      "See [docs](https://new.example.com) here.\n\nOther paragraph.\n",
    );
  });

  test("replaces the links a wrapped selection covers instead of nesting them", () => {
    const state = setup("See [docs](https://a.com) and [more](https://b.com) now\n");
    const path = getPath(state, "See docs and more now");
    const next = insertLink(selectIn(state, path, 2, 15), "https://x.com");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("Se[e docs and mo](https://x.com)[re](https://b.com) now\n");
  });

  test("wraps a selection containing a line break without dropping the break", () => {
    const state = setup("one<br>two\n");
    const path = getPath(state, "one\ntwo");
    const next = insertLink(selectIn(state, path, 1, 6), "https://example.com");

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe("o[ne<br>tw](https://example.com)o\n");
  });

  test.each([
    ["an image", "See ![chart](chart.png) now\n", "See \uFFFC now"],
    ["a mention", "Hi @[Jane Doe](user-123) there\n", "Hi \uFFFC there"],
  ])("does not wrap a selection containing %s in a link", (_label, source, text) => {
    const state = setup(source);
    const path = getPath(state, text);

    expect(insertLink(selectIn(state, path, 0, text.length), "https://example.com")).toBeNull();
  });
});

// `[](#anchor)` spans no text. Edits keep it unless they delete text on both
// sides of it, typing at its offset goes before it, and a split there moves it
// into the new block with the text after it.
describe("Empty links", () => {
  test.each<[string, string, (state: EditorState) => EditorState | null, string]>([
    [
      "typing before two at the end of a paragraph keeps them in order",
      "a[](#x)[](#y)\n",
      (state) => insertText(caret(state, 1), "X"),
      "aX[](#x)[](#y)\n",
    ],
    [
      "typing after one in a table cell keeps it",
      "| x[](#a)y |\n| - |\n| z |\n",
      (state) => insertText(caret(state, 2), "X"),
      "| x[](#a)yX |\n| --------- |\n| z |\n",
    ],
    [
      "deleting the character before one keeps it",
      "foo[](#a)bar\n",
      (state) => deleteBackward(caret(state, 3)),
      "fo[](#a)bar\n",
    ],
    [
      "deleting the character after one keeps it",
      "foo[](#a)bar\n",
      (state) => deleteForward(caret(state, 3)),
      "foo[](#a)ar\n",
    ],
    [
      "deleting text on both sides of one removes it",
      "foo[](#a)bar\n",
      (state) => deleteBackward(selectIn(state, firstPath(state), 2, 4)),
      "foar\n",
    ],
    [
      "pressing Enter at its offset moves it into the new block",
      "foo[](#a)bar\n",
      (state) => insertLineBreak(caret(state, 3)),
      "foo\n\n[](#a)bar\n",
    ],
    [
      "bolding text across one keeps it",
      "foo[](#a)bar\n",
      (state) => toggleMark(selectIn(state, firstPath(state), 1, 5), "bold"),
      "f**oo[](#a)ba**r\n",
    ],
    [
      "linking text across one keeps it before the new link",
      "foo[](#a)bar\n",
      (state) => insertLink(selectIn(state, firstPath(state), 1, 5), "https://x.com"),
      "f[](#a)[ooba](https://x.com)r\n",
    ],
    [
      "deleting from an earlier paragraph into the text before one keeps it",
      "intro\n\nfoo[](#a)\n",
      (state) =>
        deleteBackward(
          setSelection(state, {
            anchor: { path: getPath(state, "intro").path, offset: 2 },
            focus: { path: getPath(state, "foo").path, offset: 1 },
          }),
        ),
      "inoo[](#a)\n",
    ],
    [
      "pasting paragraphs into a paragraph holding only one keeps it",
      "[](#a)\n",
      (state) => pasteFragment(caret(state, 0), parseFragment("one\n\ntwo\n"), "one\n\ntwo\n"),
      "one\n\ntwo[](#a)\n",
    ],
  ])("%s", (_label, source, edit, expected) => {
    const next = edit(setup(source));

    expect(next).not.toBeNull();
    expect(toMarkdown(next!)).toBe(expected);
  });

  test("copying text across one includes it", () => {
    const state = setup("foo[](#a)bar\n");

    expect(serializeFragment(copySelection(selectIn(state, firstPath(state), 1, 5))!)).toBe(
      "oo[](#a)ba",
    );
  });
});

function firstPath(state: EditorState) {
  return indexedTextEntries(state)[0]!;
}

function caret(state: EditorState, offset: number) {
  return placeAt(state, firstPath(state), offset);
}

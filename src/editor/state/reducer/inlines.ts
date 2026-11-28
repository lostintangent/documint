// Editor-inline manipulation: the low-level primitives for editing and slicing
// inline content by editor offsets.
//
// `editIndexedInlines` is the typing path. It edits the flat IndexedInline
// range map, where each record references its source document Inline node
// directly (with Link wrappers flattened to an orthogonal `link` field), so
// inserted text can inherit marks, link boundaries, and raw source. Inline text
// is derived from the node; it is not duplicated here.
//
// `sliceInlineChildren` is the pure-slicing path. It cuts document `Inline[]`
// trees directly, keeping marks, links, and references intact at the
// boundaries, for block splits, fragment trims, and structured inline commands.
//
// An empty link such as `[](#anchor)` spans no text, so the flat projection has
// no record of it. Edits keep it unless they delete text on both sides of it,
// and text typed at its offset goes before it. Slices give it to the side
// holding the text after it, so `[0, k)` and `[k, ∞)` split it out exactly once.

import {
  createLink as createDocumentLinkNode,
  createRaw as createDocumentUnsupportedInlineNode,
  createText as createDocumentTextNode,
  defragmentTextInlines,
  type Inline,
  type Link,
} from "@/document";
import { inlineNodesWithEditorRanges } from "../../text/inline-offsets";
import { indexedInlineText } from "../index/inlines";
import type { IndexedInline } from "../index/types";

type DraftEditorInline = Omit<IndexedInline, "end" | "start">;

type EditContext = {
  didInsert: boolean;
  replacementText: string;
};

/* Public entry points */

export function editIndexedInlines(
  children: readonly Inline[],
  inlines: readonly IndexedInline[],
  startOffset: number,
  endOffset: number,
  replacementText: string,
): Inline[] {
  const context: EditContext = {
    didInsert: false,
    replacementText,
  };
  const edited = editorInlinesToDocumentInlines(
    compactEditorInlines(editEditorInlines(inlines, startOffset, endOffset, context)),
  );

  return children.some(isEmptyLink)
    ? restoreEmptyLinks(children, edited, startOffset, endOffset, replacementText.length)
    : edited;
}

export function sliceInlineChildren(
  nodes: readonly Inline[],
  startOffset: number,
  endOffset = Infinity,
) {
  const sliced: Inline[] = [];

  for (const { node, start, end } of inlineNodesWithEditorRanges(nodes)) {
    if (start === end) {
      if (startOffset <= start && start < endOffset) {
        sliced.push(node);
      }
      continue;
    }

    if (endOffset <= start || startOffset >= end) {
      continue;
    }

    sliced.push(
      ...sliceInlineNode(
        node,
        Math.max(0, startOffset - start),
        Math.min(end - start, endOffset - start),
      ),
    );
  }

  return sliced;
}

export function sliceInlineNode(node: Inline, startOffset: number, endOffset: number): Inline[] {
  if (startOffset >= endOffset) {
    return [];
  }

  switch (node.type) {
    case "text": {
      const slicedText = node.text.slice(startOffset, endOffset);
      return slicedText.length > 0 ? [createDocumentTextNode(slicedText, node.marks)] : [];
    }
    case "link": {
      const children = defragmentTextInlines(
        sliceInlineChildren(node.children, startOffset, endOffset),
      );
      return children.length > 0 ? [{ ...node, children }] : [];
    }
    case "raw": {
      const slicedSource = node.source.slice(startOffset, endOffset);
      return slicedSource.length > 0
        ? [
            createDocumentUnsupportedInlineNode({
              originalType: node.originalType,
              source: slicedSource,
            }),
          ]
        : [];
    }
  }

  // References and line breaks are one-offset atoms, so any non-empty slice
  // covers them whole.
  return [node];
}

export function isEmptyLink(node: Inline) {
  return node.type === "link" && node.children.length === 0;
}

/* Document conversion */

function editorInlinesToDocumentInlines(inlines: readonly DraftEditorInline[]): Inline[] {
  const nodes: Inline[] = [];

  for (let index = 0; index < inlines.length; index += 1) {
    const inline = inlines[index]!;

    if (inline.link) {
      const children: Inline[] = [];
      const link = inline.link;

      while (index < inlines.length && sameLink(inlines[index]!.link, link)) {
        const child = editorInlineToDocumentInline(inlines[index]!);

        if (child) {
          children.push(child);
        }

        index += 1;
      }

      index -= 1;

      if (children.length > 0) {
        nodes.push(
          createDocumentLinkNode({
            children: defragmentTextInlines(children),
            title: link.title,
            url: link.url,
          }),
        );
      }

      continue;
    }

    const node = editorInlineToDocumentInline(inline);

    if (node) {
      nodes.push(node);
    }
  }

  return defragmentTextInlines(nodes);
}

/* Edit traversal */

function editEditorInlines(
  inlines: readonly IndexedInline[],
  startOffset: number,
  endOffset: number,
  context: EditContext,
): DraftEditorInline[] {
  const nextInlines: DraftEditorInline[] = [];

  for (const [index, inline] of inlines.entries()) {
    if (!context.didInsert && startOffset === endOffset && startOffset === inline.start) {
      pushGeneratedTextInline(
        nextInlines,
        context,
        resolveBoundaryLinkForInsertion(inlines[index - 1] ?? null, inline),
      );
    }

    if (endOffset <= inline.start || startOffset >= inline.end) {
      nextInlines.push(createDraftEditorInline(inline));
      continue;
    }

    const localStart = Math.max(0, startOffset - inline.start);
    const inlineText = indexedInlineText(inline);
    const localEnd = Math.min(inlineText.length, endOffset - inline.start);
    const replacement =
      !context.didInsert && context.replacementText.length > 0 ? context.replacementText : "";
    const nextForInline = replaceEditorInline(inline, localStart, localEnd, replacement);

    if (localStart !== localEnd || replacement.length > 0) {
      context.didInsert = true;
    }

    nextInlines.push(...nextForInline);
  }

  if (!context.didInsert) {
    pushGeneratedTextInline(
      nextInlines,
      context,
      resolveBoundaryLinkForInsertion(inlines.at(-1) ?? null, null),
    );
  }

  return nextInlines;
}

function replaceEditorInline(
  inline: IndexedInline,
  startOffset: number,
  endOffset: number,
  replacementText: string,
): DraftEditorInline[] {
  if (inline.node.type === "text" || inline.node.type === "raw") {
    const inlineText = indexedInlineText(inline);
    const nextText =
      inlineText.slice(0, startOffset) + replacementText + inlineText.slice(endOffset);

    return nextText.length > 0
      ? [{ link: inline.link, node: replaceInlineNodeText(inline.node, nextText) }]
      : [];
  }

  // Line breaks and references are one-offset atoms, so any overlapping edit
  // replaces them whole.
  return replacementText.length > 0
    ? [createGeneratedTextInline(replacementText, inline.link)]
    : [];
}

// Puts back the empty links that the edit kept, shifted past its replacement,
// in one walk that only splits the nodes they land inside.
function restoreEmptyLinks(
  children: readonly Inline[],
  edited: Inline[],
  startOffset: number,
  endOffset: number,
  insertedLength: number,
): Inline[] {
  const shift = insertedLength - (endOffset - startOffset);
  const kept: { link: Inline; offset: number }[] = [];

  for (const { node, start } of inlineNodesWithEditorRanges(children)) {
    if (isEmptyLink(node) && !(startOffset < start && start < endOffset)) {
      kept.push({
        link: node,
        offset: start < startOffset ? start : Math.max(start, endOffset) + shift,
      });
    }
  }

  const restored: Inline[] = [];
  let next = 0;

  for (const { node, start, end } of inlineNodesWithEditorRanges(edited)) {
    let cut = start;

    for (; next < kept.length && kept[next]!.offset < end; next++) {
      const { link, offset } = kept[next]!;
      restored.push(...sliceInlineNode(node, cut - start, offset - start), link);
      cut = offset;
    }

    restored.push(...(cut === start ? [node] : sliceInlineNode(node, cut - start, end - start)));
  }

  return [...restored, ...kept.slice(next).map(({ link }) => link)];
}

/* Generated inlines and boundary resolution */

function pushGeneratedTextInline(
  inlines: DraftEditorInline[],
  context: EditContext,
  link: Link | null,
) {
  if (context.replacementText.length === 0) {
    context.didInsert = true;
    return;
  }

  inlines.push(createGeneratedTextInline(context.replacementText, link));
  context.didInsert = true;
}

function createGeneratedTextInline(text: string, link: Link | null): DraftEditorInline {
  return {
    link,
    node: createDocumentTextNode(text),
  };
}

function resolveBoundaryLinkForInsertion(
  previousInline: IndexedInline | null,
  nextInline: IndexedInline | null,
) {
  return previousInline?.link && nextInline?.link && sameLink(previousInline.link, nextInline.link)
    ? previousInline.link
    : null;
}

/* Draft compaction */

function createDraftEditorInline(inline: IndexedInline): DraftEditorInline {
  return {
    link: inline.link,
    node: inline.node,
  };
}

function compactEditorInlines(inlines: DraftEditorInline[]): DraftEditorInline[] {
  const compacted: DraftEditorInline[] = [];

  for (const inline of inlines) {
    const previous = compacted.at(-1);

    if (previous && canMergeEditorInlines(previous, inline)) {
      compacted[compacted.length - 1] = {
        ...previous,
        node: replaceInlineNodeText(
          previous.node,
          indexedInlineText(previous) + indexedInlineText(inline),
        ),
      };
      continue;
    }

    compacted.push(inline);
  }

  return compacted;
}

// Only text with equal marks, or raw inlines of one original type, merge.
// References and line breaks keep their per-instance identity.
function canMergeEditorInlines(previous: DraftEditorInline, next: DraftEditorInline): boolean {
  const a = previous.node;
  const b = next.node;

  if (!sameLink(previous.link, next.link)) return false;
  if (a.type === "text" && b.type === "text") return a.marks.join(",") === b.marks.join(",");

  return a.type === "raw" && b.type === "raw" && a.originalType === b.originalType;
}

/* Node helpers */

// Indexed and generated nodes are already canonical document nodes, so only
// text that an edit emptied needs dropping.
function editorInlineToDocumentInline({ node }: DraftEditorInline): Inline | null {
  return node.type === "text" && node.text.length === 0 ? null : node;
}

function replaceInlineNodeText(node: IndexedInline["node"], text: string): IndexedInline["node"] {
  switch (node.type) {
    case "text":
      return createDocumentTextNode(text, node.marks);
    case "raw":
      return createDocumentUnsupportedInlineNode({
        originalType: node.originalType,
        source: text,
      });
    default:
      return node;
  }
}

function sameLink(left: Link | null, right: Link | null): boolean {
  return left?.url === right?.url && left?.title === right?.title;
}

// Link mutations within an InlineContainer: wrap, update URL, remove.
import {
  createLink as createDocumentLinkNode,
  defragmentTextInlines,
  isReferenceInlineNode,
  type Inline,
  type Link,
} from "@/document";
import { inlineNodesWithEditorRanges } from "@/editor/text/inline-offsets";
import { isEmptyLink, sliceInlineChildren } from "../../../reducer/inlines";
import {
  createInlineContainerReplacement,
  spliceInlineContainer,
  type InlineContainer,
  type InlineContainerReplacement,
} from "./shared";

// Markdown links can't nest, so the new link replaces any link in the range
// and takes its text. Empty links have no text to give, so they stay just
// before it.
export function wrapInlineLink(
  inlineContainer: InlineContainer,
  startOffset: number,
  endOffset: number,
  url: string,
): InlineContainerReplacement | null {
  const { children } = inlineContainer;
  const covered = sliceInlineChildren(children, startOffset, endOffset);
  const emptyLinks = covered.filter(isEmptyLink);
  const linkChildren = defragmentTextInlines(
    covered.flatMap((node) => (node.type === "link" ? node.children : [node])),
  );

  // Link text can't carry images, mentions, or resources in our markdown
  // dialect, so a range containing one isn't linkable.
  if (linkChildren.length === 0 || linkChildren.some(isReferenceInlineNode)) {
    return null;
  }

  const link = createDocumentLinkNode({ children: linkChildren, title: null, url });

  return createInlineContainerReplacement(
    inlineContainer,
    [
      ...sliceInlineChildren(children, 0, startOffset),
      ...emptyLinks,
      link,
      ...sliceInlineChildren(children, endOffset),
    ],
    endOffset,
    endOffset,
  );
}

export function updateInlineLinkUrl(
  inlineContainer: InlineContainer,
  startOffset: number,
  endOffset: number,
  url: string,
): InlineContainerReplacement | null {
  const link = findExactInlineLink(inlineContainer.children, startOffset, endOffset);

  if (!link) {
    return null;
  }

  return spliceInlineContainer(inlineContainer, startOffset, endOffset, [
    createDocumentLinkNode({
      children: link.children,
      title: link.title,
      url,
    }),
  ]);
}

export function removeInlineLink(
  inlineContainer: InlineContainer,
  startOffset: number,
  endOffset: number,
): InlineContainerReplacement | null {
  const link = findExactInlineLink(inlineContainer.children, startOffset, endOffset);

  if (!link) {
    return null;
  }

  return spliceInlineContainer(inlineContainer, startOffset, endOffset, link.children);
}

function findExactInlineLink(nodes: Inline[], startOffset: number, endOffset: number): Link | null {
  for (const { node, start, end } of inlineNodesWithEditorRanges(nodes)) {
    if (node.type === "link" && start === startOffset && end === endOffset) {
      return node;
    }
  }

  return null;
}

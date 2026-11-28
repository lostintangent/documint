// Semantic node builders and rebuild helpers. Builders return canonical
// semantic values: every derived field (`plainText` on blocks/cells,
// canonical mark order, default property values) is computed here.

import { extractPlainTextFromBlockNodes, extractPlainTextFromInlineNodes } from "../query/text";
import { canonicalizeMarks } from "../model/marks";
import { normalizeResourceProtocol, resolveResourceProtocol } from "../model/resources";
import { getBlockChildren } from "../model/types";
import type {
  Block,
  BlockquoteBlock,
  CodeBlock,
  DirectiveBlock,
  DividerBlock,
  HeadingBlock,
  Image,
  Inline,
  LineBreak,
  Link,
  ListBlock,
  ListItemBlock,
  Mark,
  Mention,
  MentionTarget,
  ParagraphBlock,
  Raw,
  RawBlock,
  Resource,
  TableBlock,
  TableCell,
  TableRow,
  Text,
} from "../model/types";

export function createParagraphBlock(children: Inline[]): ParagraphBlock {
  return {
    children,
    plainText: extractPlainTextFromInlineNodes(children),
    type: "paragraph",
  };
}

export function createParagraphTextBlock(text: string): ParagraphBlock {
  return createParagraphBlock(createTextChildren(text));
}

export function createHeadingBlock(options: {
  children: Inline[];
  depth: HeadingBlock["depth"];
}): HeadingBlock {
  const children = splitTextLineBreaks(options.children);

  return {
    children,
    depth: options.depth,
    plainText: extractPlainTextFromInlineNodes(children),
    type: "heading",
  };
}

export function createText(text: string, marks: readonly Mark[] = []): Text {
  return {
    marks: canonicalizeMarks(marks),
    text,
    type: "text",
  };
}

export function createLineBreak(): LineBreak {
  return {
    type: "lineBreak",
  };
}

export function createLink(options: {
  children: Inline[];
  title?: string | null;
  url: string;
}): Link {
  return {
    children: options.children,
    title: options.title ?? null,
    type: "link",
    url: options.url,
  };
}

export function createImage(options: {
  alt?: string | null;
  title?: string | null;
  url: string;
  width?: number | null;
}): Image {
  return {
    alt: options.alt ?? null,
    title: options.title ?? null,
    type: "image",
    url: options.url,
    width: options.width ?? null,
  };
}

export function createMention(target: MentionTarget): Mention {
  return {
    name: target.name,
    type: "mention",
    userId: target.userId,
  };
}

export function createResource(options: {
  label: string;
  protocol?: string;
  url: string;
}): Resource {
  const protocol =
    resolveResourceProtocol(options.url) ?? normalizeResourceProtocol(options.protocol ?? "") ?? "";

  return {
    label: options.label,
    protocol,
    type: "resource",
    url: options.url,
  };
}

export function createRaw(options: { originalType: string; source: string }): Raw {
  return {
    originalType: options.originalType,
    source: options.source,
    type: "raw",
  };
}

export function createListItemBlock(options: {
  checked?: boolean | null;
  children: Block[];
  compact?: boolean;
}): ListItemBlock {
  return {
    checked: options.checked ?? null,
    children: options.children,
    compact: options.compact ?? true,
    plainText: extractPlainTextFromBlockNodes(options.children),
    type: "listItem",
  };
}

export function createListBlock(options: {
  compact?: boolean;
  items: ListItemBlock[];
  ordered: boolean;
  start?: number | null;
}): ListBlock {
  return {
    compact: options.compact ?? true,
    items: options.items,
    ordered: options.ordered,
    plainText: options.items.map((item) => item.plainText).join("\n"),
    // Only ordered lists carry a start, and a start of 1 normalizes to `null`,
    // so typed and parsed lists compare equal.
    start: options.ordered && options.start !== 1 ? (options.start ?? null) : null,
    type: "list",
  };
}

export function createBlockquoteBlock(children: Block[]): BlockquoteBlock {
  return {
    children,
    plainText: extractPlainTextFromBlockNodes(children),
    type: "blockquote",
  };
}

export function createCodeBlock(options: {
  language?: string | null;
  meta?: string | null;
  source: string;
}): CodeBlock {
  return {
    language: options.language ?? null,
    meta: options.meta ?? null,
    plainText: options.source,
    source: options.source,
    type: "code",
  };
}

export function createTableCell(children: Inline[]): TableCell {
  const lineChildren = splitTextLineBreaks(children);

  return {
    children: lineChildren,
    plainText: extractPlainTextFromInlineNodes(lineChildren),
  };
}

export function createTableRow(cells: TableCell[]): TableRow {
  return {
    cells,
  };
}

export function createTableBlock(options: {
  align?: TableBlock["align"];
  rows: TableRow[];
}): TableBlock {
  return {
    align: options.align ?? [],
    plainText: options.rows
      .map((row) => row.cells.map((cell) => cell.plainText).join(" | "))
      .join("\n"),
    rows: options.rows,
    type: "table",
  };
}

export function createDividerBlock(): DividerBlock {
  return {
    plainText: "",
    type: "divider",
  };
}

export function createRawBlock(options: { originalType: string; source: string }): RawBlock {
  return {
    originalType: options.originalType,
    plainText: options.source,
    source: options.source,
    type: "raw",
  };
}

export function createDirectiveBlock(options: {
  attributes: string;
  body: string;
  name: string;
}): DirectiveBlock {
  return {
    attributes: options.attributes,
    body: options.body,
    name: options.name,
    plainText: options.body,
    type: "directive",
  };
}

export function rebuildTextBlock(block: HeadingBlock | ParagraphBlock, children: Inline[]) {
  return block.type === "heading"
    ? createHeadingBlock({
        children,
        depth: block.depth,
      })
    : createParagraphBlock(children);
}

export function rebuildListItemBlock(block: ListItemBlock, children: Block[]): ListItemBlock {
  return createListItemBlock({
    checked: block.checked,
    children,
    compact: block.compact,
  });
}

export function rebuildListBlock(block: ListBlock, items: ListItemBlock[]): ListBlock {
  return createListBlock({
    compact: block.compact,
    items,
    ordered: block.ordered,
    start: block.start,
  });
}

export function rebuildTableBlock(block: TableBlock, rows: TableRow[]): TableBlock {
  return createTableBlock({
    align: block.align,
    rows,
  });
}

export function rebuildSourceBlock(block: CodeBlock | RawBlock, source: string) {
  return block.type === "code"
    ? createCodeBlock({ language: block.language, meta: block.meta, source })
    : createRawBlock({ originalType: block.originalType, source });
}

// Rebuild a block container around a replacement child list with a fresh
// canonical `plainText`. Total over blocks: non-containers return unchanged, and
// empty child lists still rebuild (callers that want empty containers to collapse
// use `replaceBlockChildren`).
export function rebuildBlockChildren(block: Block, children: Block[]): Block {
  switch (block.type) {
    case "blockquote":
      return createBlockquoteBlock(children);
    case "listItem":
      return rebuildListItemBlock(block, children);
    case "list":
      return rebuildListBlock(block, children as ListItemBlock[]);
    default:
      return block;
  }
}

// Rebuild a block container, collapsing empty results to null: an empty
// structural container carries no visible content and drops out of the model.
// Returns null for non-container blocks (`getBlockChildren` is null for them).
export function replaceBlockChildren(block: Block, children: Block[]): Block | null {
  if (children.length === 0 || getBlockChildren(block) === null) {
    return null;
  }

  return rebuildBlockChildren(block, children);
}

// An equal block with fresh identity for itself and every nested block, row,
// and cell. Inlines stay shared. Inserting a fragment clones it so a document
// never holds the same node object twice.
export function cloneBlockTree<T extends Block>(block: T): T;
export function cloneBlockTree(block: Block): Block {
  switch (block.type) {
    case "blockquote":
    case "listItem":
      return { ...block, children: block.children.map(cloneBlockTree) };
    case "list":
      return { ...block, items: block.items.map(cloneBlockTree) };
    case "table":
      return {
        ...block,
        rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell })) })),
      };
    default:
      return { ...block };
  }
}

function createTextChildren(text: string): Text[] {
  return text.length > 0 ? [createText(text)] : [];
}

// A heading or table row is one markdown line, so a newline in its text
// becomes a line break, as Shift+Enter makes there. Saved as text, it would
// reload as a new block. Both are one `\n` of plain text, so offsets and
// anchors don't move.
function splitTextLineBreaks(nodes: Inline[]): Inline[] {
  if (!nodes.some(hasTextNewline)) {
    return nodes;
  }

  return nodes.flatMap((node): Inline[] => {
    if (node.type === "link") {
      return [{ ...node, children: splitTextLineBreaks(node.children) }];
    }

    if (node.type !== "text" || !node.text.includes("\n")) {
      return [node];
    }

    return node.text
      .split("\n")
      .flatMap((line, index) => [
        ...(index > 0 ? [createLineBreak()] : []),
        ...(line.length > 0 ? [createText(line, node.marks)] : []),
      ]);
  });
}

function hasTextNewline(node: Inline): boolean {
  return node.type === "text"
    ? node.text.includes("\n")
    : node.type === "link" && node.children.some(hasTextNewline);
}

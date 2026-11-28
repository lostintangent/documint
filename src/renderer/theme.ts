// The host theme contract and its built-in presets. Hosts pass an
// `EditorTheme` with the four tier-1 colors, and `resolveEditorTheme` derives
// the optional tokens into a `ResolvedEditorTheme`. Paint is its lowest
// reader. The component also maps chrome tokens to CSS variables and forwards
// metrics to layout options.

import { resolveOptionalCanvasColor } from "./effects/colors";

export type CodeTokenKind =
  // Source-language tokens.
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "function"
  | "type"
  // Named primitive/singleton literal values like `true`, `null`, and
  // `undefined`; strings and numbers keep their own syntax-specific tokens.
  | "atom"
  | "punctuation"
  // Markup/document tokens for languages like Markdown and HTML-like sources.
  | "heading"
  | "emphasis"
  | "strong"
  | "link"
  // Built-in tokens cover shared syntax categories. Hosts can use custom token
  // names for domain-specific code fences; unresolved custom tokens fall back
  // to `codeText` unless the theme provides `codeTokens[token]`.
  | (string & {});

export type EditorTheme = {
  // Tier-1 required tokens that
  // everything else is derived from
  accent: string;
  background: string;
  muted: string;
  text: string;

  // Tier-2 tokens that are optional
  // and have sensible defaults when omitted.
  activeBlockBackground?: string;
  activeBlockFlash?: string;
  blockquoteRule?: string;
  blockquoteRuleActive?: string;
  blockquoteText?: string;
  caret?: string;
  checkboxCheckmark?: string;
  checkboxCheckedFill?: string;
  checkboxUncheckedFill?: string;
  checkboxUncheckedStroke?: string;
  codeBackground?: string;
  codeTokens?: Partial<Record<CodeTokenKind, string>>;
  codeText?: string;
  commentHighlight?: string;
  commentHighlightActive?: string;
  commentHighlightResolved?: string;
  commentHighlightResolvedActive?: string;
  dividerRule?: string;
  externalChangeAdditionBackground?: string;
  externalChangeDeletionBackground?: string;
  externalChangeModificationBackground?: string;
  fontSize?: number;
  headingRule?: string;
  headingText?: string;
  imageLoadingOverlay?: string;
  imagePlaceholderIcon?: string;
  imagePlaceholderText?: string;
  imageSurfaceBackground?: string;
  imageSurfaceBorder?: string;
  inlineCodeBackground?: string;
  inlineCodeText?: string;
  insertHighlightText?: string;
  leafAccent?: string;
  leafBackground?: string;
  leafBorder?: string;
  leafInputBackground?: string;
  leafButtonText?: string;
  leafSecondaryText?: string;
  leafShadow?: string;
  leafText?: string;
  linkText?: string;
  listMarkerText?: string;
  mentionBackground?: string;
  mentionText?: string;
  paddingX?: number;
  paddingY?: number;
  paragraphText?: string;
  selectionBackground?: string;
  selectionHandleBackground?: string;
  selectionHandleBorder?: string;
  scrollbar?: string;
  tableBodyBackground?: string;
  tableBorder?: string;
  tableHeaderBackground?: string;
};

export type ResolvedEditorTheme = Required<EditorTheme>;

const DEFAULT_THEME_PADDING_X = 16;
const DEFAULT_THEME_PADDING_Y = 18;
const DEFAULT_THEME_FONT_SIZE = 16;

// Semantic comment colors split by mode. Light mode uses solid pastels that
// read well against light surfaces; dark mode uses translucent saturated
// colors that composite naturally over dark surfaces. These are convention-
// driven defaults (yellow for active highlight, green for resolved) — themes
// that want accent-tinted comment chrome override explicitly.
const SEMANTIC_COMMENT_DEFAULTS = {
  light: {
    active: "#f4d35e",
    resolved: "#cfe9d8",
    resolvedActive: "#8dc4a0",
  },
  dark: {
    active: "#facc15",
    resolved: "rgba(74, 222, 128, 0.24)",
    resolvedActive: "#4ade80",
  },
} as const;

// Semantic inline code colors follow the "warm code highlight" convention:
// a warm-tinted background patch with warm-orange text, distinct from prose.
// Light themes derive the background from `text` at 8% alpha so the patch
// adapts to slate / orange / green theme families; dark themes hardcode an
// amber patch because near-white dark-mode text alpha'd onto dark backgrounds
// produces a flat cool haze instead of the warm pop the convention calls for.
// The text color is hardcoded warm-orange in both modes — themes whose accent
// or text family clashes (e.g. midnight's violet/pink) override explicitly.
const SEMANTIC_INLINE_CODE_DEFAULTS = {
  light: { text: "#7c2d12" },
  dark: { background: "rgba(251, 191, 36, 0.16)", text: "#fdba74" },
} as const;

// External document changes use the green / blue / red convention from VS Code
// source-control chrome. Dark-mode hues are brighter so their translucent
// backgrounds retain the same visual weight after compositing.
const SEMANTIC_EXTERNAL_CHANGE_DEFAULTS = {
  light: {
    addition: "#2ea043",
    deletion: "#f85149",
    modification: "#005fb8",
  },
  dark: {
    addition: "#3fb950",
    deletion: "#ff5370",
    modification: "#58a6ff",
  },
} as const;

// Code token colors, split by the brightness of the resolved code surface (not
// the editor background — built-in code blocks are dark in both modes). A
// grammar emits token kinds; the resolver maps them to these defaults so hosts
// get highlighting without authoring a palette. Unknown kinds fall back to
// `codeText` at read time.
const CODE_TOKEN_DEFAULTS = {
  dark: {
    keyword: "#c792ea",
    string: "#c3e88d",
    comment: "#7a8499",
    number: "#f78c6c",
    atom: "#ffcb6b",
    function: "#82aaff",
    type: "#ffcb6b",
    punctuation: "#89ddff",
    heading: "#82aaff",
    strong: "#f78c6c",
    emphasis: "#c792ea",
    link: "#82aaff",
  },
  light: {
    keyword: "#9c27b0",
    string: "#388e3c",
    comment: "#9aa3b0",
    number: "#e65100",
    atom: "#9a6700",
    function: "#1565c0",
    type: "#9a6700",
    punctuation: "#0097a7",
    heading: "#1565c0",
    strong: "#e65100",
    emphasis: "#9c27b0",
    link: "#1565c0",
  },
} as const;

export const lightTheme: EditorTheme = {
  accent: "#3b82f6",
  activeBlockBackground: "#fff1c7",
  activeBlockFlash: "rgba(245, 158, 11, 0.28)",
  background: "#fcfbf7",
  blockquoteText: "#334155",
  caret: "#111827",
  codeText: "#e2e8f0",
  commentHighlight: "#d7e3fc",
  leafShadow: "0 14px 40px rgba(15, 23, 42, 0.16)",
  muted: "#64748b",
  selectionBackground: "rgba(125, 211, 252, 0.35)",
  tableBodyBackground: "rgba(248, 250, 252, 0.98)",
  tableHeaderBackground: "rgba(226, 232, 240, 0.95)",
  text: "#1f2937",
};

export const darkTheme: EditorTheme = {
  accent: "#4d93f8",
  activeBlockBackground: "rgba(125, 211, 252, 0.12)",
  activeBlockFlash: "rgba(226, 232, 240, 0.12)",
  background: "#0b1220",
  blockquoteText: "#cbd5e1",
  caret: "#f8fafc",
  codeText: "#dbeafe",
  commentHighlight: "rgba(77, 147, 248, 0.32)",
  leafShadow: "0 18px 44px rgba(2, 6, 23, 0.42), 0 0 0 1px rgba(148, 163, 184, 0.06)",
  muted: "#64748b",
  selectionBackground: "rgba(56, 189, 248, 0.28)",
  tableHeaderBackground: "rgba(30, 41, 59, 0.96)",
  text: "#dbe4f0",
};

export function resolveEditorTheme(theme: EditorTheme): ResolvedEditorTheme {
  const { accent, background, muted, text } = theme;
  const resolvedFontSize = theme.fontSize ?? DEFAULT_THEME_FONT_SIZE;
  const linkText = theme.linkText ?? accent;
  const headingRule = theme.headingRule ?? `color-mix(in srgb, ${text} 20%, transparent)`;
  const leafBorder = theme.leafBorder ?? `color-mix(in srgb, ${muted} 55%, transparent)`;
  const leafText = theme.leafText ?? text;
  const checkboxUncheckedStroke = theme.checkboxUncheckedStroke ?? muted;
  const isLight = isLightThemeBackground(background);
  const mode = isLight ? "light" : "dark";
  const commentDefaults = SEMANTIC_COMMENT_DEFAULTS[mode];
  // Resolve inline code background first because mentionBackground falls back
  // to it: reading `theme.inlineCodeBackground` directly would yield undefined
  // for themes that omit it and rely on the mode-aware default.
  const inlineCodeBackground =
    theme.inlineCodeBackground ??
    (isLight
      ? `color-mix(in srgb, ${text} 8%, transparent)`
      : SEMANTIC_INLINE_CODE_DEFAULTS.dark.background);
  const inlineCodeText = theme.inlineCodeText ?? SEMANTIC_INLINE_CODE_DEFAULTS[mode].text;
  // Resolve the code surface first so the scope palette keys off the code
  // background's brightness, not the editor background's.
  const codeBackground =
    theme.codeBackground ??
    (isLight
      ? `color-mix(in srgb, ${text} 60%, #000)`
      : `color-mix(in srgb, ${text} 8%, ${background})`);
  const codeTokenDefaults =
    CODE_TOKEN_DEFAULTS[isLightThemeBackground(codeBackground) ? "light" : "dark"];
  const commentHighlight =
    theme.commentHighlight ?? `color-mix(in srgb, ${accent} 38%, transparent)`;
  const commentHighlightActive = theme.commentHighlightActive ?? commentDefaults.active;
  const commentHighlightResolved = theme.commentHighlightResolved ?? commentDefaults.resolved;
  const commentHighlightResolvedActive =
    theme.commentHighlightResolvedActive ?? commentDefaults.resolvedActive;
  const externalChangeDefaults = SEMANTIC_EXTERNAL_CHANGE_DEFAULTS[mode];
  const externalChangeTint = isLight ? 18 : 30;

  return {
    ...theme,
    accent,
    activeBlockBackground:
      theme.activeBlockBackground ?? `color-mix(in srgb, ${accent} 12%, transparent)`,
    activeBlockFlash: theme.activeBlockFlash ?? `color-mix(in srgb, ${accent} 22%, transparent)`,
    // Blockquote rules tint with accent. Dark themes need higher alpha because
    // alpha'd colors composite weaker over dark backgrounds — a 22% accent
    // would barely register on a near-black bg. The active variant bumps
    // alpha further to mark the cursor-containing blockquote.
    blockquoteRule:
      theme.blockquoteRule ??
      `color-mix(in srgb, ${accent} ${isLight ? "22" : "34"}%, transparent)`,
    blockquoteRuleActive:
      theme.blockquoteRuleActive ??
      `color-mix(in srgb, ${accent} ${isLight ? "38" : "50"}%, transparent)`,
    blockquoteText: theme.blockquoteText ?? text,
    caret: theme.caret ?? text,
    checkboxCheckedFill: theme.checkboxCheckedFill ?? accent,
    checkboxCheckmark: theme.checkboxCheckmark ?? background,
    checkboxUncheckedFill: theme.checkboxUncheckedFill ?? background,
    checkboxUncheckedStroke,
    // Code block backgrounds split by mode. Light themes use a theme-tinted
    // very-dark surface (`text 60% + black`) — this preserves the "inverted
    // dark code on light editor" convention while picking up the theme's hue
    // family (slate-900 for blue/slate themes, orange-950 for warm themes,
    // green-950 for green themes, etc.). Dark themes lift slightly from
    // background (`text 8% + background`) to create a subtle code-block
    // surface that stays in the editor's tonal family.
    codeBackground,
    codeTokens: { ...codeTokenDefaults, ...theme.codeTokens },
    codeText: theme.codeText ?? text,
    commentHighlight,
    commentHighlightActive,
    commentHighlightResolved,
    commentHighlightResolvedActive,
    dividerRule: theme.dividerRule ?? headingRule,
    externalChangeAdditionBackground:
      theme.externalChangeAdditionBackground ??
      backgroundTint(externalChangeDefaults.addition, externalChangeTint),
    externalChangeDeletionBackground:
      theme.externalChangeDeletionBackground ??
      backgroundTint(externalChangeDefaults.deletion, externalChangeTint),
    externalChangeModificationBackground:
      theme.externalChangeModificationBackground ??
      backgroundTint(externalChangeDefaults.modification, externalChangeTint),
    fontSize: resolvedFontSize,
    headingRule,
    headingText: theme.headingText ?? text,
    // Image placeholder chrome — these surfaces appear briefly while images
    // load and rarely warrant per-theme tuning. The defaults form a small
    // accent-tinted surface (faint bg fill + accent border + accent-colored
    // icon) that fades the live image behind a background-colored overlay
    // while it resolves.
    imageLoadingOverlay:
      theme.imageLoadingOverlay ?? `color-mix(in srgb, ${background} 40%, transparent)`,
    imagePlaceholderIcon:
      theme.imagePlaceholderIcon ?? `color-mix(in srgb, ${accent} 42%, transparent)`,
    imagePlaceholderText:
      theme.imagePlaceholderText ?? `color-mix(in srgb, ${text} 55%, transparent)`,
    imageSurfaceBackground:
      theme.imageSurfaceBackground ?? `color-mix(in srgb, ${accent} 4%, ${background})`,
    imageSurfaceBorder:
      theme.imageSurfaceBorder ?? `color-mix(in srgb, ${accent} 25%, transparent)`,
    inlineCodeBackground,
    inlineCodeText,
    // Insert-highlight pulses fade newly-inserted text from this color to
    // transparent. Defaults to `accent` directly: it ties the pulse to the
    // theme's brand hue, and stays as a plain canvas-parseable color so
    // paint effects that JS-blend the value (list marker pop, etc.) can read it.
    // Themes whose accent doesn't pop enough as a pulse override explicitly.
    insertHighlightText: theme.insertHighlightText ?? accent,
    leafAccent: theme.leafAccent ?? accent,
    leafBackground: theme.leafBackground ?? background,
    leafBorder,
    leafButtonText: theme.leafButtonText ?? text,
    leafInputBackground:
      theme.leafInputBackground ?? `color-mix(in srgb, ${text} 12%, ${background})`,
    leafSecondaryText: theme.leafSecondaryText ?? `color-mix(in srgb, ${text} 60%, ${muted})`,
    leafShadow: theme.leafShadow ?? `0 14px 40px color-mix(in srgb, ${leafText} 16%, transparent)`,
    leafText,
    linkText,
    listMarkerText: theme.listMarkerText ?? muted,
    mentionBackground: theme.mentionBackground ?? inlineCodeBackground,
    // Mention pills read against a subtle background tint, so the text needs
    // to stay legible without shouting. Light themes leave it at linkText
    // (already well-contrasted against light bg). Dark themes mix linkText
    // toward `text` to soften the saturated accent — pure accent on the
    // mention pill's faint background reads heavier than a link should.
    // mentionText is consumed via direct `fillStyle`, never JS-blended, so
    // a color-mix() string is safe here.
    mentionText:
      theme.mentionText ?? (isLight ? linkText : `color-mix(in srgb, ${linkText} 80%, ${text})`),
    paddingX: theme.paddingX ?? DEFAULT_THEME_PADDING_X,
    paddingY: theme.paddingY ?? DEFAULT_THEME_PADDING_Y,
    paragraphText: theme.paragraphText ?? text,
    selectionBackground:
      theme.selectionBackground ?? `color-mix(in srgb, ${accent} 28%, transparent)`,
    selectionHandleBackground: theme.selectionHandleBackground ?? background,
    selectionHandleBorder: theme.selectionHandleBorder ?? accent,
    scrollbar: theme.scrollbar ?? leafBorder,
    tableBodyBackground:
      theme.tableBodyBackground ?? `color-mix(in srgb, ${text} 3%, ${background})`,
    tableBorder: theme.tableBorder ?? leafBorder,
    tableHeaderBackground:
      theme.tableHeaderBackground ?? `color-mix(in srgb, ${text} 12%, ${background})`,
    text,
  };
}

// Classifies a theme as light or dark by the background's perceived
// brightness, driving mode-aware semantic defaults (pastel vs alpha'd
// comments, warm-orange inline code text, dark vs slightly-lifted code
// blocks, etc.). Recognizes hex, rgb()/rgba(), and OKLCH; other formats
// fall back to dark defaults.
function isLightThemeBackground(background: string): boolean {
  const trimmed = background.trim();
  const oklchLightness = resolveOklchLightness(trimmed);
  if (oklchLightness !== null) {
    // Neutral OKLCH L=0.6 is approximately the sRGB midpoint used below.
    return oklchLightness > 0.6;
  }

  const color = resolveOptionalCanvasColor(trimmed);
  // Rec. 601 luma weights; threshold at the midpoint of [0, 255].
  return color !== null && color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114 > 128;
}

function resolveOklchLightness(color: string): number | null {
  const match = /^oklch\(\s*([+-]?(?:\d+\.?\d*|\.\d+))(%?)(?:\s|$)/i.exec(color);
  if (!match) return null;
  const lightness = Number(match[1]);
  return Number.isFinite(lightness) ? lightness / (match[2] ? 100 : 1) : null;
}

function backgroundTint(color: string, alphaPercent: number): string {
  return `color-mix(in srgb, ${color} ${alphaPercent}%, transparent)`;
}

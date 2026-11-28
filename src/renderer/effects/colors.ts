// Owns canvas color math: blending two colors by progress and nudging text
// toward WCAG contrast over a fill, plus the numeric mix, formatting, parsing,
// and caching that make repeated calls cheap. Visual effects and painters
// compose their resolved colors on top of these.

const contrastStep = 0.05;
const transparentCanvasColor = "rgba(0, 0, 0, 0)";

type CanvasColor = readonly [number, number, number, number];

// Preserve Documint's established straight-alpha interpolation for colors we
// can resolve numerically. CSS color-mix premultiplies alpha, which would
// visibly change existing fades; use it only as the native fallback for modern
// CSS color formats such as OKLCH.
export function blendCanvasColors(fromColor: string, toColor: string, progress: number) {
  const from = resolveOptionalCanvasColor(fromColor);
  const to = resolveOptionalCanvasColor(toColor);

  if (!from || !to) {
    const toPercentage = progress * 100;
    return `color-mix(in srgb, ${fromColor} ${100 - toPercentage}%, ${toColor} ${toPercentage}%)`;
  }

  return formatCanvasColor(mixCanvasColor(from, to, progress));
}

export function fadeCanvasColor(color: string, progress: number) {
  return blendCanvasColors(color, transparentCanvasColor, progress);
}

// Mixes `textColor` toward black or white, whichever contrasts more with
// `backgroundColor`, until it reaches `minimumContrast`. Colors that can't be
// resolved numerically pass through unchanged.
export function resolveContrastingCanvasColor(
  textColor: string,
  backgroundColor: string,
  minimumContrast: number,
) {
  const text = resolveOptionalCanvasColor(textColor);
  const background = resolveOptionalCanvasColor(backgroundColor);

  if (!text || !background || contrastRatio(text, background) >= minimumContrast) {
    return textColor;
  }

  const black: CanvasColor = [0, 0, 0, text[3]];
  const white: CanvasColor = [255, 255, 255, text[3]];
  const target =
    contrastRatio(black, background) >= contrastRatio(white, background) ? black : white;

  for (let progress = contrastStep; progress <= 1; progress += contrastStep) {
    const adjusted = mixCanvasColor(text, target, progress);

    if (contrastRatio(adjusted, background) >= minimumContrast) {
      return formatCanvasColor(adjusted);
    }
  }

  return formatCanvasColor(target);
}

function mixCanvasColor(from: CanvasColor, to: CanvasColor, progress: number): CanvasColor {
  return [
    mixColorChannel(from[0], to[0], progress),
    mixColorChannel(from[1], to[1], progress),
    mixColorChannel(from[2], to[2], progress),
    mixColorChannel(from[3], to[3], progress),
  ];
}

function formatCanvasColor(color: CanvasColor) {
  return `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${color[3]})`;
}

const colorCache = new Map<string, CanvasColor | null>([[transparentCanvasColor, [0, 0, 0, 0]]]);

export function resolveOptionalCanvasColor(color: string): CanvasColor | null {
  const cached = colorCache.get(color);

  if (cached !== undefined) {
    return cached;
  }

  const parsed = parseHexCanvasColor(color) ?? parseRgbCanvasColor(color);

  colorCache.set(color, parsed);

  return parsed;
}

function parseHexCanvasColor(color: string) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())?.[1];

  if (!hex) {
    return null;
  }

  const value = hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex;

  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
    1,
  ] satisfies CanvasColor;
}

// Reads `rgb()` and `rgba()` with comma or CSS Color 4 space syntax, including
// a `/ alpha` that may be a percentage.
function parseRgbCanvasColor(color: string): CanvasColor | null {
  const parts = /^rgba?\(([^)]+)\)$/i
    .exec(color.trim())?.[1]!
    .split(/[\s,/]+/)
    .filter(Boolean);

  if (!parts || (parts.length !== 3 && parts.length !== 4)) {
    return null;
  }

  const [r, g, b, a = 1] = parts.map((part, index) =>
    index === 3 && part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part),
  );

  return [r, g, b, a].every(Number.isFinite) ? [r!, g!, b!, a] : null;
}

function mixColorChannel(from: number, to: number, progress: number) {
  return from + (to - from) * progress;
}

function contrastRatio(a: CanvasColor, b: CanvasColor) {
  const aLuminance = relativeLuminance(a);
  const bLuminance = relativeLuminance(b);

  return (Math.max(aLuminance, bLuminance) + 0.05) / (Math.min(aLuminance, bLuminance) + 0.05);
}

function relativeLuminance([r, g, b]: CanvasColor) {
  return (
    0.2126 * linearizeRgbChannel(r) +
    0.7152 * linearizeRgbChannel(g) +
    0.0722 * linearizeRgbChannel(b)
  );
}

function linearizeRgbChannel(value: number) {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

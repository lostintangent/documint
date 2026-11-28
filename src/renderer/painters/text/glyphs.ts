// Owns the low-level primitives every text painter draws through. Text runs,
// decorations, and effects all paint into glyph space; they share three jobs:
//   - splitting text runs at range edges (`forEachTextRangeSpan`)
//   - drawing a colored background behind glyph rows
//     (`paintTextBackground`)
//   - re-drawing text glyphs at a new color clipped to a sub-range, with
//     optional glyph erase first (`paintClippedTextOverlay`)
// Keeping these here means a new text effect (squiggles, etc.) has a single
// place to reach for instead of re-deriving each primitive.

import { resolveFontMetrics } from "@/editor/text/measure";
import { collectRangeBoundaries, rangeOverlapsSegment, type TextRange } from "@/editor/text/ranges";
import type { DocumentFrameLine } from "@/renderer/frame";
import { isTextRunSegment, type TextRunSegment } from "@/renderer/frame/line/text-segments";
import { resolveLineSegmentBounds } from "@/renderer/frame/line/text-geometry";

const textBackgroundBottomPadding = 1;
const textBackgroundHorizontalPadding = 1;
const textBackgroundTopPadding = 2;
const textBackgroundVerticalNudge = -1;

// Splits each text run on the line at range edges and visits every span with
// the first range covering it. Span bounds come from layout, which snaps an
// edge inside a grapheme to that grapheme's left side, so each grapheme paints
// with the range covering its last code unit.
export function forEachTextRangeSpan<TRange extends TextRange>(
  context: CanvasRenderingContext2D,
  lineFrame: DocumentFrameLine,
  ranges: readonly TRange[] | null,
  visit: (textSegment: TextRunSegment, range: TRange, left: number, right: number) => void,
) {
  if (!ranges?.length) {
    return;
  }

  const { layoutLine } = lineFrame;
  const lineRanges = ranges.filter((range) =>
    rangeOverlapsSegment(range, layoutLine.start, layoutLine.end),
  );

  if (lineRanges.length === 0) {
    return;
  }

  for (const textSegment of lineFrame.segments) {
    if (!isTextRunSegment(textSegment) || textSegment.text.length === 0) {
      continue;
    }

    const { start, end } = textSegment;
    const segmentRanges = lineRanges.filter((range) => rangeOverlapsSegment(range, start, end));

    if (segmentRanges.length === 0) {
      continue;
    }

    context.font = textSegment.font;

    let spanStart = start;

    for (const spanEnd of collectRangeBoundaries(start, end, segmentRanges)) {
      if (spanEnd === spanStart) {
        continue;
      }

      for (const range of segmentRanges) {
        if (rangeOverlapsSegment(range, spanStart, spanEnd)) {
          const { left, right } = resolveLineSegmentBounds(
            layoutLine,
            lineFrame.textLeft,
            spanStart,
            spanEnd,
          );

          visit(textSegment, range, left, right);
          break;
        }
      }

      spanStart = spanEnd;
    }
  }
}

export function paintTextBackground(
  context: CanvasRenderingContext2D,
  left: number,
  right: number,
  textBaseline: number,
  color: string,
) {
  const { ascent, descent } = resolveFontMetrics(context.font);
  const paddedLeft = left - textBackgroundHorizontalPadding;
  const paddedRight = right + textBackgroundHorizontalPadding;

  context.fillStyle = color;
  context.fillRect(
    paddedLeft,
    textBaseline - ascent - textBackgroundTopPadding + textBackgroundVerticalNudge,
    Math.max(0, paddedRight - paddedLeft),
    ascent + descent + textBackgroundTopPadding + textBackgroundBottomPadding,
  );
}

// Redraws `text` at `(textLeft, textBaseline)` clipped to the rectangle
// `(left, top, width, height)`. With `eraseExistingGlyphs`, the first pass
// uses `destination-out` to subtract the existing glyphs from the canvas
// before re-filling at the new color — so the new color replaces (rather
// than blends with) any glyphs already painted underneath.
export function paintClippedTextOverlay(
  context: CanvasRenderingContext2D,
  {
    alpha = 1,
    color,
    eraseExistingGlyphs = false,
    height,
    left,
    text,
    textBaseline,
    textLeft,
    top,
    width,
  }: {
    alpha?: number;
    color: string;
    eraseExistingGlyphs?: boolean;
    height: number;
    left: number;
    text: string;
    textBaseline: number;
    textLeft: number;
    top: number;
    width: number;
  },
) {
  if (width <= 0 || alpha <= 0) {
    return;
  }

  context.save();
  context.beginPath();
  context.rect(left, top, width, height);
  context.clip();

  if (eraseExistingGlyphs) {
    context.globalCompositeOperation = "destination-out";
    context.fillText(text, textLeft, textBaseline);
  }

  context.globalCompositeOperation = "source-over";
  context.globalAlpha *= alpha;
  context.fillStyle = color;
  context.fillText(text, textLeft, textBaseline);
  context.restore();
}

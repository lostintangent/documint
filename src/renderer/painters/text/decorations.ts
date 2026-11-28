// Owns paint for the host-supplied text decoration index (spell-check
// hints, search matches, AI suggestions — anything that decorates a text
// span without owning a marked-up document range). Decorations paint in two
// phases: backgrounds run before the text runs so glyph color stays on top;
// color overlays run after the text runs so they replace base glyph fills.
// The orchestrator drives the two phases through two separate entry points
// (`paintTextDecorationBackgrounds`, `paintTextDecorationOverlays`) so the
// phase isn't a runtime branch.

import type { DocumentFrameLine } from "@/renderer/frame";
import type { TextDecoration } from "@/editor/text/decorations";
import { blendCanvasColors, resolveContrastingCanvasColor } from "../../effects/colors";
import { paintAmbientlyPulsing, resolveRestingPulseProgress } from "../../effects/pulse";
import { forEachTextRangeSpan, paintClippedTextOverlay, paintTextBackground } from "./glyphs";

const decorationPulseTextMaximumBaseBlend = 0.72;
const minimumDecorationTextContrast = 4.5;

type DecorationPaintEnvironment = {
  ambientTime: number;
  context: CanvasRenderingContext2D;
};

export function paintTextDecorationBackgrounds(
  lineFrame: DocumentFrameLine,
  { ambientTime, context }: DecorationPaintEnvironment,
) {
  forEachTextRangeSpan(
    context,
    lineFrame,
    lineFrame.textDecorations,
    (textSegment, decoration, left, right) => {
      if (!decoration.backgroundColor) {
        return;
      }

      paintDecorationBackground(context, {
        color: decoration.backgroundColor,
        decorationTime: ambientTime,
        left,
        pulse: decoration.pulse === true,
        right,
        textBaseline: textSegment.baseline,
      });
    },
  );
}

export function paintTextDecorationOverlays(
  lineFrame: DocumentFrameLine,
  { ambientTime, context }: DecorationPaintEnvironment,
) {
  forEachTextRangeSpan(
    context,
    lineFrame,
    lineFrame.textDecorations,
    (textSegment, decoration, left, right) => {
      if (!decoration.color && !decoration.backgroundColor) {
        return;
      }

      paintClippedTextOverlay(context, {
        color: resolveDecorationTextColor(decoration, ambientTime, textSegment.color),
        eraseExistingGlyphs: true,
        height: lineFrame.layoutLine.height,
        left,
        text: textSegment.text,
        textBaseline: textSegment.baseline,
        textLeft: textSegment.left,
        top: lineFrame.layoutLine.top,
        width: Math.max(0, right - left),
      });
    },
  );
}

function paintDecorationBackground(
  context: CanvasRenderingContext2D,
  {
    color,
    decorationTime,
    left,
    pulse,
    right,
    textBaseline,
  }: {
    color: string;
    decorationTime: number;
    left: number;
    pulse: boolean;
    right: number;
    textBaseline: number;
  },
) {
  if (!pulse) {
    paintTextBackground(context, left, right, textBaseline, color);
    return;
  }

  paintAmbientlyPulsing(context, decorationTime, () => {
    paintTextBackground(context, left, right, textBaseline, color);
  });
}

function resolveDecorationTextColor(
  decoration: TextDecoration,
  decorationTime: number,
  baseTextColor: string,
) {
  const textColor = decoration.color ?? baseTextColor;
  const restingColor = decoration.backgroundColor
    ? resolveContrastingCanvasColor(
        textColor,
        decoration.backgroundColor,
        minimumDecorationTextContrast,
      )
    : textColor;

  if (!decoration.pulse || !decoration.backgroundColor) {
    return restingColor;
  }

  const pulseProgress = resolveRestingPulseProgress(decorationTime);
  const blendProgress = (1 - pulseProgress) * decorationPulseTextMaximumBaseBlend;

  return blendCanvasColors(restingColor, baseTextColor, blendProgress);
}

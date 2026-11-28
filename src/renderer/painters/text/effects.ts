// Owns transient text effects: insert highlights (a flash that fades over
// freshly typed text), text fades (ghost text for deletions), and text
// pulses (a radial ping at a punctuation insertion point). Each effect
// reads its descriptor list from the orchestrator, filters to the current
// line, and paints its overlay. All three sit on top of the settled text
// runs so they paint last in the foreground sub-pipeline.

import { resolveFontMetrics } from "@/editor/text/measure";
import type { DocumentFrameLine } from "@/renderer/frame";
import { resolveLineSegmentBounds } from "@/renderer/frame/line/text-geometry";
import type { EffectEnvironment, PaintEffect } from "../../effects";
import { fadeCanvasColor } from "../../effects/colors";
import { forEachTextRangeSpan, paintClippedTextOverlay } from "./glyphs";

const textPulseBaseRadius = 4;
const textPulseRadiusGrowth = 4;
const textPulseStrokeWidth = 1.5;
const textHighlightMinimumVisibleAlpha = 0.02;

export function paintTextHighlights(
  lineFrame: DocumentFrameLine,
  environment: EffectEnvironment & { paintEffect: PaintEffect },
) {
  const { context, paintEffect, theme } = environment;
  const { layoutLine } = lineFrame;

  forEachTextRangeSpan(
    context,
    lineFrame,
    lineFrame.textHighlights,
    (textSegment, highlight, left, right) => {
      const alpha = 1 - highlight.progress;

      // Near-transparent overlays are visually indistinguishable from settled
      // text, so skip the extra clipped full-run redraw at the fade tail.
      if (alpha <= textHighlightMinimumVisibleAlpha) {
        return;
      }

      paintEffect(
        highlight,
        {
          anchor: {
            x: left,
            y: textSegment.baseline,
          },
          contentKind: highlight.contentKind,
          progress: highlight.progress,
          text: highlight.text,
        },
        ({ context }) => {
          paintClippedTextOverlay(context, {
            alpha,
            color: theme.insertHighlightText,
            height: layoutLine.height,
            left,
            text: textSegment.text,
            textBaseline: textSegment.baseline,
            textLeft: textSegment.left,
            top: layoutLine.top,
            width: Math.max(0, right - left),
          });
        },
      );
    },
  );
}

export function paintTextFades(
  lineFrame: DocumentFrameLine,
  environment: EffectEnvironment & { paintEffect: PaintEffect },
) {
  const { paintEffect } = environment;
  const { layoutLine } = lineFrame;

  for (const fade of lineFrame.textFades) {
    // A deletion at the line end still ghosts after the last glyph.
    if (fade.startOffset < layoutLine.start || fade.startOffset > layoutLine.end) {
      continue;
    }

    const { left: ghostLeft } = resolveLineSegmentBounds(
      layoutLine,
      lineFrame.textLeft,
      fade.startOffset,
      fade.startOffset,
    );

    const color = fadeCanvasColor(lineFrame.defaultTextColor, fade.progress);

    paintEffect(
      fade,
      {
        color,
        contentKind: fade.contentKind,
        font: layoutLine.font,
        left: ghostLeft,
        progress: fade.progress,
        text: fade.text,
        textBaseline: lineFrame.textBaseline,
      },
      ({ color, context, left, text, textBaseline }) => {
        context.fillStyle = color;
        context.fillText(text, left, textBaseline);
      },
    );
  }
}

export function paintTextPulses(
  lineFrame: DocumentFrameLine,
  environment: EffectEnvironment & { paintEffect: PaintEffect },
) {
  const { paintEffect, theme } = environment;
  const { layoutLine } = lineFrame;

  for (const pulse of lineFrame.textPulses) {
    if (pulse.startOffset < layoutLine.start || pulse.startOffset >= layoutLine.end) {
      continue;
    }

    const { left, right } = resolveLineSegmentBounds(
      layoutLine,
      lineFrame.textLeft,
      pulse.startOffset,
      pulse.startOffset + 1,
    );
    const radius = Math.max(
      textPulseBaseRadius,
      (right - left) / 2 + textPulseBaseRadius + textPulseRadiusGrowth * pulse.progress,
    );
    const { ascent, descent } = resolveFontMetrics(layoutLine.font);
    const glyphCenterY =
      lineFrame.textBaseline - Math.max(1, ascent * 0.42) + Math.max(0.5, descent * 0.15);
    const color = fadeCanvasColor(theme.insertHighlightText, pulse.progress);

    paintEffect(
      pulse,
      {
        anchor: {
          x: left,
          y: lineFrame.textBaseline,
        },
        contentKind: pulse.contentKind,
        progress: pulse.progress,
        text: pulse.text,
      },
      ({ context }) => {
        context.strokeStyle = color;
        context.lineWidth = textPulseStrokeWidth;
        context.beginPath();
        context.arc((left + right) / 2, glyphCenterY, radius, 0, Math.PI * 2);
        context.stroke();
      },
    );
  }
}

// Shared layout measurement policy for document reference inlines. Each
// reference still owns its own visual semantics, but text layout can consume
// one normalized measurement shape instead of branching on every reference
// kind in every measurement phase.

import type { Mention } from "@/document";
import {
  createResourceIconSignature,
  resolveResource,
  type DocumentResourceIcon,
  type DocumentResources,
} from "@/editor/resources";
import { inlineMarks, type IndexedInline } from "../../state";
import { resolveInlineTextStyle } from "../../text/fonts";
import { resolveInlineImageDimensions, resolveInlineImageSignature } from "./inline-image";
import type { BlockTypography, LayoutTextInput } from "./text";

// Mentions and resources render as pills that occupy one object-replacement
// character in editor text, so layout measures each pill's visual width for
// that single reference coordinate. Paint shares the padding and icon size.
export const mentionHorizontalPadding = 4;
const mentionMinimumWidth = 18;
export const resourceHorizontalPadding = 7;
const resourceIconSegmentHorizontalPadding = 5;
const resourceMinimumIconSegmentWidth = 22;
const resourceMinimumWidth = 30;
export const resourceVectorIconSize = 13;

type MeasureContext = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

type InlineReferenceMeasurement = {
  height: number;
  inlineReference: LayoutInlineReference;
};

export type LayoutInlineReference =
  | {
      end: number;
      height: number;
      kind: "image";
      start: number;
      width: number;
    }
  | {
      end: number;
      kind: "mention";
      start: number;
      width: number;
    }
  | {
      end: number;
      iconSegmentWidth: number;
      kind: "resource";
      start: number;
      width: number;
    };

type InlineReferenceSignature = {
  hasMutableResourceDependency: boolean;
  signature: string;
};

export function resolveInlineReferenceMeasurement(
  run: IndexedInline,
  context: MeasureContext,
  {
    availableWidth,
    container,
    typography,
    resources,
  }: {
    availableWidth: number;
    container: LayoutTextInput;
    typography: BlockTypography;
    resources: DocumentResources;
  },
): InlineReferenceMeasurement | null {
  if (run.node.type === "image") {
    const dimensions = resolveInlineImageDimensions(run.node, resources, {
      availableWidth,
      emSize: typography.baseFontSize,
      standalone: run.start === 0 && run.end === container.text.length,
    });

    return {
      height: dimensions.height,
      inlineReference: {
        end: run.end,
        height: dimensions.height,
        kind: "image",
        start: run.start,
        width: dimensions.width,
      },
    };
  }

  if (run.node.type === "mention") {
    context.font = resolveInlineTextStyle(typography, inlineMarks(run)).font;

    return {
      height: typography.lineHeight,
      inlineReference: {
        end: run.end,
        kind: "mention",
        start: run.start,
        width: measureInlineMentionWidth(context, run.node),
      },
    };
  }

  if (run.node.type !== "resource" || resources.resourceRegistry.protocols.size === 0) {
    return null;
  }

  const resource = resolveResource(run.node, resources.resourceRegistry);

  if (!resource) {
    return null;
  }

  context.font = resolveInlineTextStyle(typography, inlineMarks(run)).font;
  const iconSegmentWidth = measureInlineResourceIconSegmentWidth(context, resource.icon);

  return {
    height: typography.lineHeight,
    inlineReference: {
      end: run.end,
      iconSegmentWidth,
      kind: "resource",
      start: run.start,
      width: measureInlineResourceWidth(context, resource.label, iconSegmentWidth),
    },
  };
}

export function resolveInlineReferenceSignature(
  run: IndexedInline,
  resources: DocumentResources,
): InlineReferenceSignature | null {
  if (run.node.type === "image") {
    return {
      hasMutableResourceDependency: true,
      signature: resolveInlineImageSignature(run.node, resources),
    };
  }

  if (run.node.type === "mention") {
    return {
      hasMutableResourceDependency: false,
      signature: `mention:${run.node.userId}:${run.node.name}`,
    };
  }

  if (run.node.type !== "resource" || resources.resourceRegistry.protocols.size === 0) {
    return null;
  }

  const resource = resolveResource(run.node, resources.resourceRegistry);

  if (!resource) {
    return null;
  }

  return {
    hasMutableResourceDependency: true,
    signature: `resource:${resource.url}:${resource.label}:${createResourceIconSignature(resource.icon)}`,
  };
}

function measureInlineMentionWidth(context: MeasureContext, mention: Mention) {
  return Math.max(
    mentionMinimumWidth,
    context.measureText(`@${mention.name}`).width + mentionHorizontalPadding * 2,
  );
}

function measureInlineResourceWidth(
  context: MeasureContext,
  label: string,
  iconSegmentWidth: number,
) {
  return Math.max(
    resourceMinimumWidth,
    context.measureText(label).width + iconSegmentWidth + resourceHorizontalPadding * 2,
  );
}

function measureInlineResourceIconSegmentWidth(
  context: MeasureContext,
  icon: DocumentResourceIcon | null,
) {
  if (!icon) {
    return 0;
  }

  const iconWidth =
    typeof icon === "string" ? context.measureText(icon).width : resourceVectorIconSize;

  return Math.max(
    resourceMinimumIconSegmentWidth,
    iconWidth + resourceIconSegmentHorizontalPadding * 2,
  );
}

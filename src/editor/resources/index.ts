import type { Resource } from "@/document";
import { resolveResourceProtocol } from "@/document";

// Loaded images and host resource protocols. The component host loads them,
// layout measures with them, and paint draws them.
export type DocumentResources = {
  images: Map<string, DocumentImageResource>;
  resourceRegistry: DocumentResourceRegistry;
};

export type DocumentImageResource = {
  intrinsicHeight: number;
  intrinsicWidth: number;
  source: ImageBitmap | null;
  status: "error" | "loaded" | "loading";
};

export type DocumentResourceProtocol = {
  icon?: DocumentResourceIcon;
  label: string;
};

export type DocumentResourceIcon = string | DocumentResourceVectorIcon;

export type DocumentResourceVectorIcon = {
  node: DocumentResourceIconNode;
  type: "svg";
};

export type DocumentResourceIconNode = readonly DocumentResourceIconNodeElement[];

export type DocumentResourceIconNodeElement = readonly [
  elementName: string,
  attrs: Readonly<Record<string, string>>,
];

export type DocumentResourceReference = {
  protocol: string;
  url: string;
};

export type DocumentResourceRegistry = {
  active: ReadonlySet<string>;
  protocols: ReadonlyMap<string, DocumentResourceProtocol>;
};

type ResolvedResource = {
  icon: DocumentResourceIcon | null;
  isActive: boolean;
  label: string;
  url: string;
};

export const emptyDocumentResources: DocumentResources = {
  images: new Map(),
  resourceRegistry: { active: new Set(), protocols: new Map() },
};

export function createResourceIconSignature(icon: DocumentResourceIcon | null | undefined): string {
  if (!icon) {
    return "";
  }

  if (typeof icon === "string") {
    return `text:${icon}`;
  }

  return `svg:${icon.node
    .map(([elementName, attrs]) => {
      const attrSignature = Object.entries(attrs)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => `${key}=${value}`)
        .join(",");
      return `${elementName}(${attrSignature})`;
    })
    .join(";")}`;
}

export function createResourceReference(
  url: string,
  registry: DocumentResourceRegistry,
): DocumentResourceReference | null {
  const protocol = resolveResourceProtocol(url);

  return protocol && registry.protocols.has(protocol) ? { protocol, url } : null;
}

export function resolveResource(
  resource: Resource,
  registry: DocumentResourceRegistry,
): ResolvedResource | null {
  const protocolSpec = registry.protocols.get(resource.protocol);

  if (!protocolSpec) {
    return null;
  }

  const label = resource.label || protocolSpec.label;
  const icon = protocolSpec.icon ?? null;

  return {
    icon,
    isActive: registry.active.has(resource.url),
    label,
    url: resource.url,
  };
}

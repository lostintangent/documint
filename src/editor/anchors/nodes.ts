import {
  createDocumentNodeAnchor,
  documentNodeAnchorKey,
  resolveDocumentNodeAnchors,
} from "@/document";
import { resolveBlockTextPathBoundary } from "../state/index/query";
import type { DocumentIndex } from "../state/index/types";

// `path` is the matched document node path. `editorPath` is the editor text
// path a selection or effect should target, which differs for container blocks.
export type EditorNodeAnchor =
  | {
      editorPath: string | null;
      path: string;
      status: "matched";
    }
  | {
      status: "absent" | "ambiguous";
    };

export function resolveNodeAnchorForPath(
  previousIndex: DocumentIndex,
  previousPath: string,
  nextIndex: DocumentIndex,
): EditorNodeAnchor {
  const anchor = createDocumentNodeAnchor(previousIndex.document, previousPath);
  const match = anchor
    ? resolveDocumentNodeAnchors(nextIndex.document, [anchor]).get(documentNodeAnchorKey(anchor))
    : undefined;

  if (match?.status !== "matched") {
    return match ?? { status: "absent" };
  }

  return {
    editorPath:
      match.anchor.kind === "block"
        ? resolveBlockTextPathBoundary(nextIndex, match.path, "start")
        : match.path,
    path: match.path,
    status: "matched",
  };
}

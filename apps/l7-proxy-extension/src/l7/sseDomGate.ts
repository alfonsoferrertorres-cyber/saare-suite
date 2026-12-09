import {
  BLOCKED_IMAGE_PLACEHOLDER,
  BLOCKED_LINK_PLACEHOLDER,
} from "../../../packages/saare-l7-engine/src";

export interface SafeDomSinkOptions {
  onSecurityBlock?: (placeholder: string) => void;
}

export function appendSanitizedTextToDom(
  container: HTMLElement,
  safeChunk: string,
  options: SafeDomSinkOptions = {}
): void {
  const chunk = String(safeChunk ?? "");
  if (!chunk || !container) return;

  if (
    chunk.includes(BLOCKED_IMAGE_PLACEHOLDER) ||
    chunk.includes(BLOCKED_LINK_PLACEHOLDER)
  ) {
    options.onSecurityBlock?.(chunk);
  }

  const doc = container.ownerDocument || document;
  const textNode = doc.createTextNode(chunk);
  container.appendChild(textNode);
}
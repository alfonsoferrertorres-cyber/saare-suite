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
  if (!safeChunk) return;

  if (
    safeChunk.includes(BLOCKED_IMAGE_PLACEHOLDER) ||
    safeChunk.includes(BLOCKED_LINK_PLACEHOLDER)
  ) {
    options.onSecurityBlock?.(safeChunk);
  }

  // Inserción segura como nodo de texto: evita carga de <img> externos o inyección HTML
  const textNode = container.ownerDocument.createTextNode(safeChunk);
  container.appendChild(textNode);
}
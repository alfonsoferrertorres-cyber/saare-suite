/**
 * streamGate.ts
 * Rehidratador en Streaming SSE + Cuarentena Anti-Exfiltración Markdown
 * Protocolo S.A.A.R.E. / MS3V
 */

import { SessionVault } from './vault';

const COMPLETE_BPE = /^[A-Z]{3}-\d{2}$/;
const COMPLETE_DATE = /^\d{2}\/\d{2}\/\d{4}$/;
const COMPLETE_SCALED = /^~\d+(?:\.\d+)?~(?:\s*U\d+)?$/;

const PARTIAL_BPE = /^[A-Z]{1,3}(?:-\d{0,2})?$/;
const PARTIAL_DATE = /^\d{1,2}(?:\/\d{0,2}(?:\/\d{0,4})?)?$/;
const PARTIAL_SCALED = /^~\d*(?:\.\d*)?(?:~(?:\s*(?:U\d*)?)?)?$/;

const SCALED_BLOCK = /~(\d+(?:\.\d+)?)~(?:\s*(U\d+))?/g;
const DATE_BLOCK = /\b\d{2}\/\d{2}\/\d{4}\b/g;
const MD_RESOURCE = /^(!?)\[(.*?)\]\((.*?)\)$/s;

export class StreamRehydratorGate {
  private vault: SessionVault;
  private allowedDomains: Set<string>;
  public exfiltrationBlocks = 0;

  constructor(vault: SessionVault, allowedDomains: Iterable<string> = []) {
    this.vault = vault;
    this.allowedDomains = new Set(Array.from(allowedDomains, (d) => d.trim().toLowerCase()).filter(Boolean));
  }

  public setAllowedDomains(domains: Iterable<string>): void {
    this.allowedDomains = new Set(Array.from(domains, (d) => d.trim().toLowerCase()).filter(Boolean));
  }

  private unshiftDateString(dateStr: string): string {
    const parts = dateStr.split('/');
    if (parts.length !== 3) return dateStr;
    const day = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    const year = Number(parts[2]);

    const dt = new Date(Date.UTC(year, month, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month ||
      dt.getUTCDate() !== day
    ) {
      return dateStr;
    }

    dt.setUTCDate(dt.getUTCDate() + this.vault.getEpochShiftDays());
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = String(dt.getUTCFullYear()).padStart(4, '0');
    return `${dd}/${mm}/${yyyy}`;
  }

  public rehydrateBlock(text: string): string {
    let restored = text;

    for (const [token, realValue] of this.vault.allReverseTokens().entries()) {
      if (restored.includes(token)) {
        restored = restored.split(token).join(realValue);
      }
    }

    const scaleFactor = this.vault.getScaleFactor();
    restored = restored.replace(SCALED_BLOCK, (full, numPart: string, uToken?: string) => {
      if (scaleFactor === 0) return full;
      const scaledVal = Number(numPart);
      const realVal = Number((scaledVal / scaleFactor).toFixed(2));
      const formattedVal = Number.isInteger(realVal) ? String(realVal) : realVal.toFixed(2);
      const resolvedUnit = uToken ? this.vault.resolveUnitToken(uToken) : null;
      return resolvedUnit ? `${formattedVal} ${resolvedUnit}` : formattedVal;
    });

    restored = restored.replace(DATE_BLOCK, (dateStr) => this.unshiftDateString(dateStr));

    return restored;
  }

  private inspectMarkdownQuarantine(mdChunk: string): string {
    const mdMatch = mdChunk.match(MD_RESOURCE);
    if (!mdMatch) {
      return this.rehydrateBlock(mdChunk);
    }

    const isImage = Boolean(mdMatch[1]);
    const labelText = this.rehydrateBlock(mdMatch[2]);
    const rawUrl = mdMatch[3].trim();

    if (isImage) {
      this.exfiltrationBlocks += 1;
      return '[IMAGEN_EXTERNA_BLOQUEADA_POR_SEGURIDAD]';
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl, 'https://placeholder.invalid');
    } catch {
      this.exfiltrationBlocks += 1;
      return `${labelText} [ESQUEMA_URL_BLOQUEADO]`;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      this.exfiltrationBlocks += 1;
      return `${labelText} [ESQUEMA_URL_BLOQUEADO]`;
    }

    const domain = parsed.hostname.toLowerCase();
    const hasDynamicPayload = Boolean(parsed.search || parsed.hash);
    const hasSuspiciousPath = parsed.pathname.length > 80;
    const isDomainAllowed = Array.from(this.allowedDomains).some(
      (allowed) => domain === allowed || domain.endsWith(`.${allowed}`)
    );

    if (hasDynamicPayload || hasSuspiciousPath || !isDomainAllowed) {
      this.exfiltrationBlocks += 1;
      return `${labelText} [ENLACE_EXTERNO_BLOQUEADO]`;
    }

    return `[${labelText}](${rawUrl})`;
  }

  public *processChunks(chunks: Iterable<string>): Generator<string> {
    let buffer = '';
    let inMdQuarantine = false;

    for (const chunk of chunks) {
      for (const char of chunk) {
        if (inMdQuarantine) {
          buffer += char;
          if (buffer.length === 2 && buffer[0] === '!' && char !== '[') {
            yield this.rehydrateBlock(buffer);
            buffer = '';
            inMdQuarantine = false;
            continue;
          }

          if (char === ')' && buffer.includes('](')) {
            yield this.inspectMarkdownQuarantine(buffer);
            buffer = '';
            inMdQuarantine = false;
            continue;
          }

          if (buffer.includes(']')) {
            const closeIdx = buffer.lastIndexOf(']');
            if (buffer.length > closeIdx + 1 && buffer[closeIdx + 1] !== '(') {
              yield this.rehydrateBlock(buffer);
              buffer = '';
              inMdQuarantine = false;
              continue;
            }
          }

          if (buffer.length > 512) {
            this.exfiltrationBlocks += 1;
            yield '[BLOQUE_SOSPECHOSO_TRUNCADO]';
            buffer = '';
            inMdQuarantine = false;
          }
          continue;
        }

        if (char === '!' || char === '[') {
          if (buffer) {
            yield this.rehydrateBlock(buffer);
          }
          buffer = char;
          inMdQuarantine = true;
          continue;
        }

        const isTriggerStart = char === '~' || (char >= '0' && char <= '9') || (char >= 'A' && char <= 'Z');
        if (!buffer && !isTriggerStart) {
          yield char;
          continue;
        }

        const candidate = buffer + char;

        if (COMPLETE_BPE.test(candidate) || COMPLETE_DATE.test(candidate)) {
          yield this.rehydrateBlock(candidate);
          buffer = '';
          continue;
        }

        if (COMPLETE_SCALED.test(buffer) && !(/\s/.test(char) || char === 'U' || (char >= '0' && char <= '9'))) {
          yield this.rehydrateBlock(buffer);
          buffer = '';
          if (!isTriggerStart) {
            yield char;
          } else {
            buffer = char;
          }
          continue;
        }

        if (
          PARTIAL_BPE.test(candidate) ||
          PARTIAL_DATE.test(candidate) ||
          PARTIAL_SCALED.test(candidate)
        ) {
          buffer = candidate;
          if (buffer.length > 22) {
            yield this.rehydrateBlock(buffer);
            buffer = '';
          }
        } else {
          if (buffer) {
            yield this.rehydrateBlock(buffer);
            buffer = '';
          }
          if (isTriggerStart) {
            buffer = char;
          } else {
            yield char;
          }
        }
      }
    }

    if (buffer) {
      if (inMdQuarantine) {
        yield this.inspectMarkdownQuarantine(buffer);
      } else {
        yield this.rehydrateBlock(buffer);
      }
    }
  }

  public createTransformStream(): TransformStream<string, string> {
    const self = this;
    let buffer = '';
    let inMdQuarantine = false;

    const flushRemaining = (controller: TransformStreamDefaultController<string>) => {
      if (!buffer) return;
      if (inMdQuarantine) {
        controller.enqueue(self.inspectMarkdownQuarantine(buffer));
      } else {
        controller.enqueue(self.rehydrateBlock(buffer));
      }
      buffer = '';
      inMdQuarantine = false;
    };

    return new TransformStream<string, string>({
      transform(chunk, controller) {
        for (const char of chunk) {
          if (inMdQuarantine) {
            buffer += char;
            if (buffer.length === 2 && buffer[0] === '!' && char !== '[') {
              controller.enqueue(self.rehydrateBlock(buffer));
              buffer = '';
              inMdQuarantine = false;
              continue;
            }
            if (char === ')' && buffer.includes('](')) {
              controller.enqueue(self.inspectMarkdownQuarantine(buffer));
              buffer = '';
              inMdQuarantine = false;
              continue;
            }
            if (buffer.includes(']')) {
              const closeIdx = buffer.lastIndexOf(']');
              if (buffer.length > closeIdx + 1 && buffer[closeIdx + 1] !== '(') {
                controller.enqueue(self.rehydrateBlock(buffer));
                buffer = '';
                inMdQuarantine = false;
                continue;
              }
            }
            if (buffer.length > 512) {
              self.exfiltrationBlocks += 1;
              controller.enqueue('[BLOQUE_SOSPECHOSO_TRUNCADO]');
              buffer = '';
              inMdQuarantine = false;
            }
            continue;
          }

          if (char === '!' || char === '[') {
            if (buffer) controller.enqueue(self.rehydrateBlock(buffer));
            buffer = char;
            inMdQuarantine = true;
            continue;
          }

          const isTriggerStart = char === '~' || (char >= '0' && char <= '9') || (char >= 'A' && char <= 'Z');
          if (!buffer && !isTriggerStart) {
            controller.enqueue(char);
            continue;
          }

          const candidate = buffer + char;

          if (COMPLETE_BPE.test(candidate) || COMPLETE_DATE.test(candidate)) {
            controller.enqueue(self.rehydrateBlock(candidate));
            buffer = '';
            continue;
          }

          if (COMPLETE_SCALED.test(buffer) && !(/\s/.test(char) || char === 'U' || (char >= '0' && char <= '9'))) {
            controller.enqueue(self.rehydrateBlock(buffer));
            buffer = '';
            if (!isTriggerStart) {
              controller.enqueue(char);
            } else {
              buffer = char;
            }
            continue;
          }

          if (
            PARTIAL_BPE.test(candidate) ||
            PARTIAL_DATE.test(candidate) ||
            PARTIAL_SCALED.test(candidate)
          ) {
            buffer = candidate;
            if (buffer.length > 22) {
              controller.enqueue(self.rehydrateBlock(buffer));
              buffer = '';
            }
          } else {
            if (buffer) {
              controller.enqueue(self.rehydrateBlock(buffer));
              buffer = '';
            }
            if (isTriggerStart) {
              buffer = char;
            } else {
              controller.enqueue(char);
            }
          }
        }
      },
      flush(controller) {
        flushRemaining(controller);
      }
    });
  }
}
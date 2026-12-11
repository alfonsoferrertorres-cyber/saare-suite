// saare-console/src/services/pdfGeneratorService.js â€” Servicio de GeneraciÃ³n de Informes PDF S.A.A.R.E.
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import { sanitizeTenantCode, isValidTenantCode } from './api/apiService';

export const generatePdfFromElement = async (elementId, options = {}) => {
  if (typeof document === 'undefined' || !elementId) {
    console.error('[PDF_GENERATOR] Entorno DOM no disponible o elementId invÃ¡lido.');
    return false;
  }

  const opts = typeof options === 'string' ? { filename: options } : (options || {});
  const cleanTenant = isValidTenantCode(opts.tenantId) ? sanitizeTenantCode(opts.tenantId) : '';
  const baseFilename = String(opts.filename || 'INFORME_OFICIAL_SAARE')
    .trim()
    .replace(/\.pdf$/i, '');
  const withTenant =
    cleanTenant && !baseFilename.toUpperCase().includes(cleanTenant)
      ? `${baseFilename}_${cleanTenant.toLowerCase()}`
      : baseFilename;
  const cleanFilename = `${withTenant}.pdf`;
  const element = document.getElementById(elementId);

  if (!element) {
    console.error(`[PDF_GENERATOR] Elemento #${elementId} no encontrado en el DOM.`);
    return false;
  }

  try {
    const targetScale = Math.min(Number(opts.scale) || 2, 2.5);
    const imageFormat = String(opts.imageFormat || 'PNG').toUpperCase();
    const mimeType = imageFormat === 'JPEG' ? 'image/jpeg' : 'image/png';
    const jpegQuality = typeof opts.quality === 'number' ? opts.quality : 0.95;

    const canvas = await html2canvas(element, {
      scale: targetScale,
      useCORS: true,
      logging: false,
      backgroundColor: opts.backgroundColor || '#ffffff',
      onclone: (clonedDoc) => {
        const clonedElement = clonedDoc.getElementById(elementId);
        if (clonedElement) {
          clonedElement.style.position = 'relative';
          clonedElement.style.left = '0';
          clonedElement.style.top = '0';
          clonedElement.style.right = 'auto';
          clonedElement.style.bottom = 'auto';
          clonedElement.style.maxHeight = 'none';
          clonedElement.style.overflow = 'visible';
          clonedElement.style.visibility = 'visible';
          clonedElement.style.display = 'block';
          clonedElement.style.transform = 'none';
        }
      }
    });

    if (!canvas.width || !canvas.height) {
      throw new Error('Dimensiones de canvas vacÃ­as al capturar el elemento.');
    }

    const imgData =
      mimeType === 'image/jpeg'
        ? canvas.toDataURL(mimeType, jpegQuality)
        : canvas.toDataURL(mimeType);

    const pdf = new jsPDF(opts.orientation || 'p', 'mm', opts.format || 'a4');
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfPageHeight = pdf.internal.pageSize.getHeight();
    const imgHeight = (canvas.height * pdfWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, imageFormat, 0, position, pdfWidth, imgHeight);
    heightLeft -= pdfPageHeight;

    while (heightLeft > 2) {
      position -= pdfPageHeight;
      pdf.addPage();
      pdf.addImage(imgData, imageFormat, 0, position, pdfWidth, imgHeight);
      heightLeft -= pdfPageHeight;
    }

    pdf.save(cleanFilename);
    return true;
  } catch (err) {
    console.error('[PDF_GENERATOR] Error al generar el PDF mediante canvas:', err);
    try {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
        return true;
      }
      return false;
    } catch (e) {
      console.error('[PDF_GENERATOR] Fallback de impresiÃ³n no disponible:', e);
      return false;
    }
  }
};

export const pdfGeneratorService = {
  generateFromElement: async (elementId, options = {}) => {
    return await generatePdfFromElement(elementId, options);
  }
};

export default pdfGeneratorService;
import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { NotebookPaperStyle, PaperOrientation } from '../types';

interface ExportA4PdfOptions {
  element: HTMLElement;
  filename: string;
  orientation: PaperOrientation;
  paperStyle: NotebookPaperStyle;
  sheetRatio: number;
  splitFlipped: boolean;
}

interface BoxRange {
  top: number;
  bottom: number;
  height: number;
}

function collectSafeLineBoxes(notesPane: HTMLElement, sheetTop: number): BoxRange[] {
  const boxes: BoxRange[] = [];
  const doc = notesPane.ownerDocument;
  const walker = doc.createTreeWalker(notesPane, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent && node.textContent.trim().length > 0) {
      const parentEl = node.parentElement;
      if (parentEl && !parentEl.closest('.print\\:hidden')) {
        try {
          const range = doc.createRange();
          range.selectNodeContents(node);
          const rects = range.getClientRects();
          for (let i = 0; i < rects.length; i++) {
            const r = rects[i];
            if (r.height > 2 && r.width > 1) {
              boxes.push({
                top: r.top - sheetTop,
                bottom: r.bottom - sheetTop,
                height: r.height,
              });
            }
          }
        } catch {
          // ignore unmeasurable text nodes
        }
      }
    }
    node = walker.nextNode();
  }
  return boxes;
}

function computeSmartPageCuts(element: HTMLElement, pageCssHeight: number): number[] {
  const sheetRect = element.getBoundingClientRect();
  const totalHeight = Math.max(element.scrollHeight, Math.ceil(sheetRect.height));

  if (totalHeight <= pageCssHeight + 4) {
    return [0, totalHeight];
  }

  const atomicEls = Array.from(
    element.querySelectorAll('.a4-avoid-break, table, tr, blockquote, .a4-doc-header')
  ) as HTMLElement[];

  const atomicBoxes: BoxRange[] = [];
  for (const el of atomicEls) {
    if (el.closest('.print\\:hidden')) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 4) continue;
    const top = r.top - sheetRect.top;
    const bottom = r.bottom - sheetRect.top;
    if (bottom > 0 && top < totalHeight) {
      atomicBoxes.push({ top, bottom, height: r.height });
    }
  }

  const headingEls = Array.from(element.querySelectorAll('.a4-heading-keep')) as HTMLElement[];
  const headingBoxes: BoxRange[] = [];
  for (const el of headingEls) {
    if (el.closest('.print\\:hidden')) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 4) continue;
    headingBoxes.push({
      top: r.top - sheetRect.top,
      bottom: r.bottom - sheetRect.top,
      height: r.height,
    });
  }

  const notesPane = (element.querySelector('.a4-pane-notes') as HTMLElement) || element;
  const lineBoxes = collectSafeLineBoxes(notesPane, sheetRect.top);

  const cuts: number[] = [0];
  let cursorY = 0;

  while (cursorY + pageCssHeight < totalHeight - 4) {
    const idealCut = cursorY + pageCssHeight;
    let cutY = idealCut;

    // 1. Pull cut before any atomic container/table/row/sticky note that straddles cutY
    let changed = true;
    let passes = 0;
    while (changed && passes < 6) {
      changed = false;
      passes += 1;
      for (const box of atomicBoxes) {
        if (box.height > pageCssHeight * 0.92) continue;
        if (box.top < cutY && box.bottom > cutY && box.top > cursorY + 24) {
          cutY = Math.floor(box.top) - 4;
          changed = true;
        }
      }
      // 2. Keep headings glued to the following content
      for (const h of headingBoxes) {
        if (h.top >= cutY - 68 && h.top < cutY && h.top > cursorY + 24) {
          cutY = Math.floor(h.top) - 4;
          changed = true;
        }
      }
      // 3. Never slice horizontally across a line of text
      for (const line of lineBoxes) {
        if (line.top < cutY && line.bottom > cutY && line.top > cursorY + 20) {
          cutY = Math.floor(line.top) - 2;
          changed = true;
        }
      }
    }

    if (cutY <= cursorY + 48) {
      cutY = Math.round(idealCut);
    }

    cuts.push(cutY);
    cursorY = cutY;
  }

  cuts.push(totalHeight);
  return cuts;
}

function paintMarginRemainder(
  ctx: CanvasRenderingContext2D,
  pageW: number,
  fromY: number,
  pageH: number,
  scaleX: number,
  paperStyle: NotebookPaperStyle,
  sheetRatio: number,
  splitFlipped: boolean
) {
  if (sheetRatio <= 0 || fromY >= pageH) return;

  const sheetFrac = sheetRatio / 100;
  const sheetW = pageW * sheetFrac;
  const x0 = splitFlipped ? 0 : pageW - sheetW;
  const dividerX = splitFlipped ? sheetW : x0;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x0, fromY, sheetW, pageH - fromY);

  // Double-line vertical divider matching screen divider
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = Math.max(1, 1 * scaleX);
  ctx.beginPath();
  ctx.moveTo(dividerX, fromY);
  ctx.lineTo(dividerX, pageH);
  const innerOffset = splitFlipped ? -3 * scaleX : 3 * scaleX;
  ctx.moveTo(dividerX + innerOffset, fromY);
  ctx.lineTo(dividerX + innerOffset, pageH);
  ctx.stroke();

  if (paperStyle === 'lined') {
    const step = 28 * scaleX;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.lineWidth = Math.max(1, 1 * scaleX);
    const startLine = Math.ceil(fromY / step) * step;
    for (let y = startLine; y < pageH; y += step) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + sheetW, y);
      ctx.stroke();
    }
  } else if (paperStyle === 'graph') {
    const step = 24 * scaleX;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = Math.max(0.8, 0.8 * scaleX);
    for (let x = x0; x <= x0 + sheetW; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, fromY);
      ctx.lineTo(x, pageH);
      ctx.stroke();
    }
    const startY = Math.ceil(fromY / step) * step;
    for (let y = startY; y < pageH; y += step) {
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x0 + sheetW, y);
      ctx.stroke();
    }
  } else if (paperStyle === 'dotted') {
    const step = 20 * scaleX;
    const radius = Math.max(1, 1.25 * scaleX);
    ctx.fillStyle = 'rgba(100, 116, 139, 0.52)';
    const startY = Math.ceil(fromY / step) * step;
    for (let y = startY; y < pageH; y += step) {
      for (let x = x0 + step / 2; x < x0 + sheetW; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

export async function downloadA4ElementAsPdf(opts: ExportA4PdfOptions): Promise<void> {
  const { element, filename, orientation, paperStyle, sheetRatio, splitFlipped } = opts;

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  element.setAttribute('data-pdf-export', 'true');

  try {
    // Allow layout pass with data-pdf-export active (min-height collapsed, chrome hidden)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const pageWmm = orientation === 'landscape' ? 297 : 210;
    const pageHmm = orientation === 'landscape' ? 210 : 297;
    const marginMm = 8;
    const usableWmm = pageWmm - marginMm * 2;
    const usableHmm = pageHmm - marginMm * 2;

    const cssWidth = element.offsetWidth || (orientation === 'landscape' ? 1122 : 820);
    const totalCssH = Math.max(element.scrollHeight, Math.ceil(element.getBoundingClientRect().height));
    const pageCssHeight = cssWidth * (usableHmm / usableWmm);

    const cuts = computeSmartPageCuts(element, pageCssHeight);

    // Keep total canvas under safe browser canvas limits (~14,000px) while maintaining 2x sharpness on normal lengths
    const pixelRatio = totalCssH * 2 > 14000 ? Math.max(1.2, Math.min(2, 14000 / totalCssH)) : 2;

    const filterNode = (node: HTMLElement) => {
      if (!(node instanceof Element)) return true;
      if (node.classList?.contains('print:hidden')) return false;
      if (node.classList?.contains('pdf-export-hide')) return false;
      return true;
    };

    let fullCanvas: HTMLCanvasElement;
    try {
      fullCanvas = await toCanvas(element, {
        pixelRatio,
        backgroundColor: '#ffffff',
        cacheBust: true,
        filter: filterNode,
      });
    } catch {
      fullCanvas = await toCanvas(element, {
        pixelRatio,
        backgroundColor: '#ffffff',
        skipFonts: true,
        filter: filterNode,
      });
    }

    const scaleX = fullCanvas.width / cssWidth;
    const scaleY = fullCanvas.height / totalCssH;
    const targetPageCanvasH = Math.round(pageCssHeight * scaleY);

    const pdf = new jsPDF({
      orientation: orientation === 'landscape' ? 'l' : 'p',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let i = 0; i < cuts.length - 1; i++) {
      if (i > 0) pdf.addPage('a4', orientation === 'landscape' ? 'l' : 'p');

      const yStartCss = cuts[i];
      const yEndCss = cuts[i + 1];
      const srcY = Math.max(0, Math.round(yStartCss * scaleY));
      const srcH = Math.min(fullCanvas.height - srcY, Math.max(1, Math.round((yEndCss - yStartCss) * scaleY)));

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = fullCanvas.width;
      pageCanvas.height = targetPageCanvasH;
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(
          fullCanvas,
          0,
          srcY,
          fullCanvas.width,
          srcH,
          0,
          0,
          fullCanvas.width,
          Math.min(srcH, pageCanvas.height)
        );
        if (srcH < pageCanvas.height) {
          paintMarginRemainder(
            ctx,
            pageCanvas.width,
            srcH,
            pageCanvas.height,
            scaleX,
            paperStyle,
            sheetRatio,
            splitFlipped
          );
        }
      }

      const imgData = pageCanvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', marginMm, marginMm, usableWmm, usableHmm, undefined, 'FAST');
    }

    const safeName =
      filename
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-|-$/g, '') || 'cambridge-a4-notes';
    const finalName = safeName.endsWith('.pdf') ? safeName : `${safeName}.pdf`;

    const blob = pdf.output('blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  } finally {
    element.removeAttribute('data-pdf-export');
  }
}

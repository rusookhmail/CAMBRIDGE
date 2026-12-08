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

interface PdfLayoutMetrics {
  hasSheet: boolean;
  sheetLeftCss: number;
  sheetTopCss: number;
  sheetWidthCss: number;
  dividerLeftCss: number;
  dividerWidthCss: number;
}

function isHiddenNode(el: Element | null): boolean {
  if (!el) return true;
  if (el.closest('.print\\:hidden, .pdf-export-hide')) return true;
  const style = window.getComputedStyle(el);
  return style.display === 'none' || style.visibility === 'hidden';
}

function firstVisibleChild(parent: Element): HTMLElement | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i] as HTMLElement;
    if (!isHiddenNode(child) && child.getBoundingClientRect().height >= 2) {
      return child;
    }
  }
  return null;
}

function collectSafeLineBoxes(notesPane: HTMLElement, sheetTop: number): BoxRange[] {
  const boxes: BoxRange[] = [];
  const doc = notesPane.ownerDocument;
  const walker = doc.createTreeWalker(notesPane, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent && node.textContent.trim().length > 0) {
      const parentEl = node.parentElement;
      if (parentEl && !isHiddenNode(parentEl)) {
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

function computeHeadingLeadBottom(
  headingEl: HTMLElement,
  sheetTop: number,
  hBottom: number,
  pageCssHeight: number
): number {
  let sib = headingEl.nextElementSibling as HTMLElement | null;
  while (sib && (isHiddenNode(sib) || sib.getBoundingClientRect().height < 2)) {
    sib = sib.nextElementSibling as HTMLElement | null;
  }

  // Fallback if heading sits inside a wrapper whose sibling holds the body
  if (!sib && headingEl.parentElement && !headingEl.parentElement.classList.contains('a4-pane-notes')) {
    const parent = headingEl.parentElement;
    if (parent.lastElementChild === headingEl) {
      let parentSib = parent.nextElementSibling as HTMLElement | null;
      while (parentSib && (isHiddenNode(parentSib) || parentSib.getBoundingClientRect().height < 2)) {
        parentSib = parentSib.nextElementSibling as HTMLElement | null;
      }
      sib = parentSib;
    }
  }

  if (!sib) {
    return hBottom + 56;
  }

  const sibRect = sib.getBoundingClientRect();
  const sibBottom = sibRect.bottom - sheetTop;

  // Keep heading + table header + Row 1 together so table never strands a heading or creates blank pages
  if (sib.tagName === 'TABLE') {
    const firstBodyRow =
      (sib.querySelector('tbody tr') as HTMLElement | null) ||
      (sib.querySelector('tr') as HTMLElement | null);
    if (firstBodyRow && !isHiddenNode(firstBodyRow)) {
      const trRect = firstBodyRow.getBoundingClientRect();
      if (trRect.height <= pageCssHeight * 0.55) {
        return trRect.bottom - sheetTop;
      }
    }
    return Math.min(sibBottom, hBottom + 140);
  }

  // If the sibling is a wrapper list/stack/container (e.g., determinants list, walkthrough stack, year questions)
  if (
    sib.tagName === 'UL' ||
    sib.tagName === 'OL' ||
    (sib.tagName === 'DIV' && !sib.classList.contains('a4-avoid-break'))
  ) {
    const child = firstVisibleChild(sib);
    if (child) {
      const childRect = child.getBoundingClientRect();
      const childBottom = childRect.bottom - sheetTop;
      if (child.classList.contains('a4-avoid-break') && childRect.height <= pageCssHeight * 0.6) {
        return childBottom;
      }
      if (childRect.height <= 220) {
        return childBottom;
      }
      return Math.min(childBottom, hBottom + 96);
    }
  }

  // Single atomic block right after the heading
  if (sib.classList.contains('a4-avoid-break') && sibRect.height <= pageCssHeight * 0.6) {
    return sibBottom;
  }

  // Short opening paragraph stays intact with heading; long paragraph keeps at least ~4 lines with heading
  if (sibRect.height <= 220) {
    return sibBottom;
  }
  return Math.min(sibBottom, hBottom + 96);
}

function computeSmartPageCuts(element: HTMLElement, pageCssHeight: number): number[] {
  const sheetRect = element.getBoundingClientRect();
  const totalHeight = Math.max(element.scrollHeight, Math.ceil(sheetRect.height));

  if (totalHeight <= pageCssHeight + 4) {
    return [0, totalHeight];
  }

  // NOTE: Intentionally omit `table` here so multi-row tables break cleanly between <tr> rows
  const atomicEls = Array.from(
    element.querySelectorAll('.a4-avoid-break, tr, blockquote, .a4-doc-header')
  ) as HTMLElement[];

  const atomicBoxes: BoxRange[] = [];
  for (const el of atomicEls) {
    if (isHiddenNode(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 4) continue;
    const top = r.top - sheetRect.top;
    const bottom = r.bottom - sheetRect.top;
    if (bottom > 0 && top < totalHeight) {
      atomicBoxes.push({ top, bottom, height: r.height });
    }
  }

  // Compact tables (<= 240px tall) stay together on one page; larger tables split row-by-row
  const tables = Array.from(element.querySelectorAll('table')) as HTMLElement[];
  for (const tbl of tables) {
    if (isHiddenNode(tbl)) continue;
    const r = tbl.getBoundingClientRect();
    if (r.height >= 20 && r.height <= 240) {
      const top = r.top - sheetRect.top;
      const bottom = r.bottom - sheetRect.top;
      atomicBoxes.push({ top, bottom, height: r.height });
    }
  }

  // Guarantee EVERY section/topic heading stays glued to its opening content & top border
  const headingSet = new Set<HTMLElement>(
    Array.from(
      element.querySelectorAll('.a4-heading-keep, .a4-pane-notes h2, .a4-pane-notes h3, .a4-pane-notes h4')
    ) as HTMLElement[]
  );
  const headingBoxes: BoxRange[] = [];

  for (const el of headingSet) {
    if (isHiddenNode(el) || el.closest('.a4-doc-header')) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 4) continue;

    let groupTop = r.top - sheetRect.top;
    const hBottom = r.bottom - sheetRect.top;

    // Include section/article top border & padding if this heading opens the section
    const parent = el.parentElement;
    if (parent && (parent.tagName === 'SECTION' || parent.tagName === 'ARTICLE')) {
      if (firstVisibleChild(parent) === el) {
        const pRect = parent.getBoundingClientRect();
        const pTop = pRect.top - sheetRect.top;
        if (groupTop - pTop <= 28) {
          groupTop = pTop;
        }
      }
    }

    headingBoxes.push({
      top: groupTop,
      bottom: hBottom,
      height: hBottom - groupTop,
    });

    const leadBottom = Math.min(
      totalHeight,
      computeHeadingLeadBottom(el, sheetRect.top, hBottom, pageCssHeight)
    );
    const leadHeight = leadBottom - groupTop;
    if (leadHeight > 8 && leadHeight <= pageCssHeight * 0.85) {
      atomicBoxes.push({
        top: groupTop,
        bottom: leadBottom,
        height: leadHeight,
      });
    }
  }

  const notesPane = (element.querySelector('.a4-pane-notes') as HTMLElement) || element;
  const lineBoxes = collectSafeLineBoxes(notesPane, sheetRect.top);

  const cuts: number[] = [0];
  let cursorY = 0;

  while (cursorY + pageCssHeight < totalHeight - 4) {
    const idealCut = cursorY + pageCssHeight;
    let cutY = idealCut;

    let changed = true;
    let passes = 0;
    while (changed && passes < 16) {
      changed = false;
      passes += 1;

      // 1. Pull cut before any atomic container, table row, sticky note, or heading+lead group straddling cutY
      for (const box of atomicBoxes) {
        if (box.height > pageCssHeight * 0.88) continue;
        if (box.top < cutY && box.bottom > cutY && box.top > cursorY + 24) {
          cutY = Math.floor(box.top) - 4;
          changed = true;
        }
      }

      // 2. Belt-and-suspenders guard so no heading ever lands in the bottom ~88px of a page
      for (const h of headingBoxes) {
        if (h.top >= cutY - 88 && h.top < cutY && h.top > cursorY + 24) {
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
  fromY: number,
  pageH: number,
  srcY: number,
  scaleX: number,
  scaleY: number,
  paperStyle: NotebookPaperStyle,
  layout: PdfLayoutMetrics
) {
  if (!layout.hasSheet || fromY >= pageH) return;

  const x0 = layout.sheetLeftCss * scaleX;
  const sheetW = layout.sheetWidthCss * scaleX;
  const divX = layout.dividerLeftCss * scaleX;
  const divW = layout.dividerWidthCss * scaleX;

  const clearLeft = Math.min(x0, divX);
  const clearRight = Math.max(x0 + sheetW, divX + divW);

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(clearLeft, fromY, clearRight - clearLeft, pageH - fromY);

  // Double-line vertical divider aligned pixel-exact with DOM .a4-split-divider
  if (divW > 0.5) {
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1, 1 * scaleX);
    const leftLineX = divX + 0.5 * scaleX;
    const rightLineX = divX + divW - 0.5 * scaleX;
    ctx.beginPath();
    ctx.moveTo(leftLineX, fromY);
    ctx.lineTo(leftLineX, pageH);
    ctx.moveTo(rightLineX, fromY);
    ctx.lineTo(rightLineX, pageH);
    ctx.stroke();
  }

  // Phase-lock CSS pattern origin to .a4-pane-sheet top/left across every page
  const originY = layout.sheetTopCss * scaleY;
  const originX = x0;
  const minGlobalY = srcY + fromY;

  if (paperStyle === 'lined') {
    const stepY = 28 * scaleY;
    const lineOffsetInTile = 27.5 * scaleY;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.58)';
    ctx.lineWidth = Math.max(1, 1 * scaleY);
    let k = Math.max(0, Math.ceil((minGlobalY - originY - lineOffsetInTile - 0.5) / stepY));
    while (true) {
      const localY = originY + k * stepY + lineOffsetInTile - srcY;
      if (localY >= pageH) break;
      if (localY >= fromY) {
        ctx.beginPath();
        ctx.moveTo(x0, localY);
        ctx.lineTo(x0 + sheetW, localY);
        ctx.stroke();
      }
      k += 1;
    }
  } else if (paperStyle === 'graph') {
    const stepX = 24 * scaleX;
    const stepY = 24 * scaleY;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
    ctx.lineWidth = Math.max(0.8, 0.8 * scaleX);
    for (let x = originX + 0.5 * scaleX; x <= x0 + sheetW; x += stepX) {
      ctx.beginPath();
      ctx.moveTo(x, fromY);
      ctx.lineTo(x, pageH);
      ctx.stroke();
    }
    let k = Math.max(0, Math.ceil((minGlobalY - originY - 0.5 * scaleY - 0.5) / stepY));
    while (true) {
      const localY = originY + k * stepY + 0.5 * scaleY - srcY;
      if (localY >= pageH) break;
      if (localY >= fromY) {
        ctx.beginPath();
        ctx.moveTo(x0, localY);
        ctx.lineTo(x0 + sheetW, localY);
        ctx.stroke();
      }
      k += 1;
    }
  } else if (paperStyle === 'dotted') {
    const stepX = 20 * scaleX;
    const stepY = 20 * scaleY;
    const radius = Math.max(1, 1.25 * scaleX);
    ctx.fillStyle = 'rgba(100, 116, 139, 0.52)';
    let k = Math.max(0, Math.ceil((minGlobalY - originY - 0.5 * stepY - 0.5) / stepY));
    while (true) {
      const localY = originY + (k + 0.5) * stepY - srcY;
      if (localY >= pageH) break;
      if (localY >= fromY) {
        for (let x = originX + 0.5 * stepX; x < x0 + sheetW; x += stepX) {
          ctx.beginPath();
          ctx.arc(x, localY, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      k += 1;
    }
  }

  ctx.restore();
}

export async function downloadA4ElementAsPdf(opts: ExportA4PdfOptions): Promise<void> {
  const { element, filename, orientation, paperStyle, sheetRatio } = opts;

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  element.setAttribute('data-pdf-export', 'true');

  try {
    // Allow layout pass with fixed A4 width & data-pdf-export overrides active
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const pageWmm = orientation === 'landscape' ? 297 : 210;
    const pageHmm = orientation === 'landscape' ? 210 : 297;
    const marginMm = 8;
    const usableWmm = pageWmm - marginMm * 2;
    const usableHmm = pageHmm - marginMm * 2;

    const sheetRect = element.getBoundingClientRect();
    const cssWidth = sheetRect.width || element.offsetWidth || (orientation === 'landscape' ? 1122 : 820);
    const totalCssH = Math.max(element.scrollHeight, sheetRect.height);
    const pageCssHeight = cssWidth * (usableHmm / usableWmm);

    const paneSheetEl = element.querySelector('.a4-pane-sheet') as HTMLElement | null;
    const dividerEl = element.querySelector('.a4-split-divider') as HTMLElement | null;
    const paneSheetRect = paneSheetEl?.getBoundingClientRect();
    const dividerRect = dividerEl?.getBoundingClientRect();

    const layoutMetrics: PdfLayoutMetrics = {
      hasSheet: Boolean(paneSheetRect && sheetRatio > 0 && paneSheetRect.width > 1),
      sheetLeftCss: paneSheetRect ? paneSheetRect.left - sheetRect.left : 0,
      sheetTopCss: paneSheetRect ? paneSheetRect.top - sheetRect.top : 0,
      sheetWidthCss: paneSheetRect ? paneSheetRect.width : 0,
      dividerLeftCss: dividerRect ? dividerRect.left - sheetRect.left : 0,
      dividerWidthCss: dividerRect ? dividerRect.width : 0,
    };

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
            srcH,
            pageCanvas.height,
            srcY,
            scaleX,
            scaleY,
            paperStyle,
            layoutMetrics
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

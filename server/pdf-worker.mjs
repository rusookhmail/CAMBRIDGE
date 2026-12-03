import fs from 'node:fs/promises';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.min.mjs';

try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = import.meta.resolve(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
  );
} catch {
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
}

async function main() {
  const [, , filePath, startArg, endArg, outPath] = process.argv;
  if (!filePath || !outPath) {
    throw new Error('Missing worker arguments');
  }

  const startPage = Math.max(1, Number(startArg) || 1);
  const endLimit = Math.max(startPage, Number(endArg) || startPage);

  const buffer = await fs.readFile(filePath);
  const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  const loadingTask = pdfjsLib.getDocument({
    data,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages;
    const stopPage = Math.min(pageCount, endLimit);
    const pages = [];

    for (let i = startPage; i <= stopPage; i++) {
      const page = await pdfDoc.getPage(i);
      try {
        const content = await page.getTextContent();
        const strings = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .filter(Boolean);
        const text = strings.join(' ').replace(/\s+/g, ' ').trim();
        pages.push({ pageNumber: i, text });
      } finally {
        page.cleanup();
      }
    }

    await fs.writeFile(outPath, JSON.stringify({ pageCount, pages }));
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(err?.message || String(err));
  process.exit(1);
});

/**
 * The text lines of a PDF, read on the device (nothing is uploaded). Scanned
 * reports are pictures without text: they give no lines.
 *
 * The legacy build carries the polyfills older Android WebViews need, and the
 * worker is bundled by Vite as a plain .js worker: some servers send .mjs files
 * with a type browsers refuse to run as a module worker.
 */
export async function pdfLines(file: Blob): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { default: PdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs?worker');
  const worker = new PdfWorker();
  pdfjs.GlobalWorkerOptions.workerPort = worker;
  try {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const lines: string[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, 20); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      // Pieces on the same baseline make one line, left to right.
      const rows = new Map<number, { x: number; s: string }[]>();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] / 3);
        rows.set(y, [...(rows.get(y) ?? []), { x: item.transform[4], s: item.str }]);
      }
      for (const y of [...rows.keys()].sort((a, b) => b - a))
        lines.push(
          rows
            .get(y)!
            .sort((a, b) => a.x - b.x)
            .map((p) => p.s.trim())
            .join(' '),
        );
    }
    await doc.destroy();
    return lines;
  } finally {
    pdfjs.GlobalWorkerOptions.workerPort = null;
    worker.terminate();
  }
}

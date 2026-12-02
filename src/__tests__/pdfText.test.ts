import { expect, it } from 'vitest';
import { MAX_PDF_BYTES, pdfLines } from '../lib/pdfText';

it('refuses a file far larger than a lab report before reading it', async () => {
  const big = { size: MAX_PDF_BYTES + 1 } as Blob;
  await expect(pdfLines(big)).rejects.toThrow('20 MB');
});

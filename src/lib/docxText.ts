/**
 * The paragraphs of a Word .docx, read on the device (nothing is uploaded).
 *
 * A .docx is a zip with the text in word/document.xml. Only that entry is
 * unpacked, with the browser's own DecompressionStream, so no zip library is
 * needed. Old binary .doc files are not zips: they are refused, and the person
 * is asked to save them as .docx or PDF.
 */
export const MAX_DOCX_BYTES = 10 * 1024 * 1024;
/** A diet's text is a few KB; a much larger document.xml is not one (or a zip bomb). */
const MAX_XML_BYTES = 20 * 1024 * 1024;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  void writer.write(data).catch(() => undefined);
  void writer.close().catch(() => undefined);
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/** The bytes of one entry of a zip, or null when it has none by that name. */
export async function zipEntry(zip: Uint8Array, name: string): Promise<Uint8Array | null> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end-of-central-directory record is in the last 64 KB (its comment is at most that long).
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('no es un .docx');
  const entries = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < entries && at + 46 <= zip.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const entryName = decoder.decode(zip.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (entryName !== name) continue;
    if (size > MAX_XML_BYTES) throw new Error('el documento es demasiado grande');
    // The local header's offsets come from the file: keep every read inside
    // the buffer, or a truncated zip would throw a RangeError instead.
    if (local + 30 > zip.length || view.getUint32(local, true) !== 0x04034b50) throw new Error('el .docx está dañado');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + packed > zip.length) throw new Error('el .docx está dañado');
    const data = zip.subarray(start, start + packed);
    if (method === 0) return data;
    if (method === 8) return inflate(data);
    throw new Error('compresión no admitida');
  }
  return null;
}

/** The text of each paragraph, in order, tables included (one line per cell paragraph). */
export function docxParagraphs(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('el .docx está dañado');
  const lines: string[] = [];
  for (const p of Array.from(doc.getElementsByTagNameNS(W, 'p'))) {
    let text = '';
    const walk = (node: Element) => {
      for (const child of Array.from(node.children)) {
        if (child.namespaceURI !== W) continue;
        if (child.localName === 't') text += child.textContent ?? '';
        else if (child.localName === 'tab') text += ' ';
        else if (child.localName === 'br' || child.localName === 'cr') text += '\n';
        else if (child.localName !== 'p') walk(child);
      }
    };
    walk(p);
    for (const line of text.split('\n')) if (line.trim()) lines.push(line.trim());
  }
  return lines;
}

export async function docxLines(file: Blob): Promise<string[]> {
  if (file.size > MAX_DOCX_BYTES) throw new Error('el documento pasa de 10 MB');
  return docxBytesLines(new Uint8Array(await file.arrayBuffer()));
}

export async function docxBytesLines(bytes: Uint8Array): Promise<string[]> {
  // Old .doc files start with the OLE signature D0 CF 11 E0.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('es un .doc antiguo: guárdalo como .docx o PDF');
  const xml = await zipEntry(bytes, 'word/document.xml');
  if (!xml) throw new Error('no es un .docx');
  return docxParagraphs(new TextDecoder().decode(xml));
}

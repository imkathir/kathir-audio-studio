/**
 * Pulls plain reading text out of uploaded PDF, Word (.docx), Markdown and text files.
 * Runs entirely in the browser: no file leaves the device.
 */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
export const UPLOAD_ACCEPT = '.pdf,.docx,.txt,.md,.markdown';

/** PDF.js is loaded on first use so the main bundle stays small. */
async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).href;
  }
  return pdfjs;
}

/** Joins words split across line ends and removes lines that are only page numbers. */
export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*(page\s+)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?\s*$/i.test(line))
    .join('\n')
    .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const item of content.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (typeof item.str !== 'string') continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line);
        line = '';
      } else {
        line += ' ';
      }
    }
    if (line.trim()) lines.push(line);
    pages.push(lines.join('\n'));
  }
  return pages.join('\n\n');
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = (await import('mammoth')).default;
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value;
}

/** Returns cleaned reading text, or throws a user-facing error. */
export async function extractTextFromFile(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('That file is larger than 20 MB.');
  }
  const name = file.name.toLowerCase();
  let raw: string;
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    raw = await extractPdf(file);
  } else if (name.endsWith('.docx')) {
    raw = await extractDocx(file);
  } else if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.markdown') || file.type.startsWith('text/')) {
    raw = await file.text();
  } else {
    throw new Error('Unsupported file. Use PDF, Word (.docx), .txt or .md.');
  }
  const text = cleanExtractedText(raw);
  if (!text) {
    throw new Error('No readable text found. Scanned PDFs need OCR, which is not available yet.');
  }
  return text;
}

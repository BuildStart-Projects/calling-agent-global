// Gets a file ready for reading. Text is taken out here, for free. Photos and scanned pages become smaller pictures, which
// the server reads (supabase/functions/documents-ingest).

export type Prepared = {
  text?: string; pages?: number;
  /** Pages without text, as pictures. */
  images?: string[];
  /** A PDF whose letters turn out to make no sense (old fonts): its pages as pictures after all. */
  asImages?: () => Promise<string[]>;
};
export type ProgressFn = (label: string, pct?: number) => void;

const MAX_PDF_PAGES = 30, MAX_PICTURE_PAGES = 12;
/** Large enough for the small print of a menu; anything bigger only costs more. */
const MAX_SIDE = 1600, MAX_LENGTH = 1_500_000;

export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.txt,.csv,.md";
const PICTURE = /\.(jpe?g|png|webp|heic|heif)$/i;
export const isAcceptedDoc = (file: File) => file.type.startsWith("image/") || file.type === "text/plain" || /\.(pdf|jpe?g|png|webp|heic|heif|docx|txt|csv|md)$/i.test(file.name);

export async function prepareFile(file: File, onProgress: ProgressFn = () => {}): Promise<Prepared> {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return preparePdf(file, onProgress);
  if (file.type.startsWith("image/") || PICTURE.test(name)) return { images: [await photo(file)], pages: 1 };
  if (name.endsWith(".docx")) {
    const mammoth = await import("mammoth");
    // As HTML, so that a price stays in the same row as its item.
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
    return { text: htmlToText(value) };
  }
  return { text: await file.text() };
}

/** Word tables as lines: "Haircut | 45 min | 2,500". */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("tr").forEach((tr) => { tr.replaceWith(doc.createTextNode(`${[...tr.children].map((c) => c.textContent?.replace(/\s+/g, " ").trim()).join(" | ")}\n`)); });
  doc.querySelectorAll("p,li,h1,h2,h3,h4,h5,h6,br").forEach((e) => e.after(doc.createTextNode("\n")));
  return doc.body.textContent ?? "";
}

type Pdf = Awaited<ReturnType<typeof import("pdfjs-dist")["getDocument"]>["promise"]>;
async function preparePdf(file: File, onProgress: ProgressFn): Promise<Prepared> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  let doc: Pdf;
  try { doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; } catch (e) {
    throw new Error((e as Error).name === "PasswordException" ? "This PDF has a password. Save it without one and try again." : "This PDF can't be opened. Try a photo of it instead.");
  }
  const pages = Math.min(doc.numPages, MAX_PDF_PAGES), texts: string[] = [], empty: number[] = [];
  for (let i = 1; i <= pages; i++) {
    onProgress("Reading…", (i / pages) * 50);
    const content = await (await doc.getPage(i)).getTextContent();
    const text = linesOf(content.items as PdfText[]);
    texts.push(text);
    if (text.replace(/\s/g, "").length < 40) empty.push(i);
  }
  const all = Array.from({ length: pages }, (_, i) => i + 1), text = dropRepeatedLines(texts);
  const draw = (list: number[]) => pictures(doc, list.slice(0, MAX_PICTURE_PAGES), onProgress);
  // A scan has no text at all. With only some pages empty (a cover, a photo page), those are read as pictures too.
  if (empty.length === pages) return { images: await draw(all), pages };
  return { text, pages, ...(empty.length ? { images: await draw(empty) } : {}), asImages: () => draw(all) };
}

type PdfText = { str: string; transform: number[]; height?: number };
/** Words at about the same height are one line, from left to right, so prices stay with their items. */
export function linesOf(items: PdfText[]): string {
  const rows: Array<{ y: number; cells: Array<{ x: number; s: string }> }> = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const x = it.transform[4]!, y = it.transform[5]!, near = Math.max(2, (it.height ?? 8) * 0.4), row = rows.find((r) => Math.abs(r.y - y) <= near);
    if (row) row.cells.push({ x, s: it.str.trim() }); else rows.push({ y, cells: [{ x, s: it.str.trim() }] });
  }
  return rows.sort((a, b) => b.y - a.y).map((r) => r.cells.sort((a, b) => a.x - b.x).map((c) => c.s).join(" ")).join("\n");
}

async function pictures(doc: Pdf, list: number[], onProgress: ProgressFn): Promise<string[]> {
  const out: string[] = [];
  for (const [n, i] of list.entries()) {
    onProgress("Reading…", 50 + (n / list.length) * 20);
    const page = await doc.getPage(i), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
    out.push(jpeg(canvas));
  }
  return out;
}

async function photo(file: File): Promise<string> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch {
    throw new Error(/hei[cf]/i.test(file.type + file.name) ? "This browser can't open iPhone HEIC photos. Send a screenshot of it, or save it as JPG." : "This picture can't be opened. Try another one.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height)), canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); // see-through pictures would turn black
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return jpeg(canvas);
}
function jpeg(canvas: HTMLCanvasElement): string {
  for (const q of [0.85, 0.7, 0.5]) { const url = canvas.toDataURL("image/jpeg", q); if (url.length <= MAX_LENGTH) return url; }
  return canvas.toDataURL("image/jpeg", 0.3);
}

/** Drops headers/footers that repeat on at least half the pages. */
function dropRepeatedLines(pages: string[]): string {
  if (pages.length < 3) return pages.join("\n\n");
  const counts = new Map<string, number>();
  for (const p of pages) for (const l of new Set(p.split("\n"))) counts.set(l, (counts.get(l) ?? 0) + 1);
  return pages.map((p) => p.split("\n").filter((l) => (counts.get(l) ?? 0) < pages.length / 2 || l.length > 80).join("\n")).join("\n\n");
}

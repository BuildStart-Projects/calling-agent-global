// Text from a picture inside the browser: free, and nothing is uploaded. Only for finding phone numbers (campaign imports);
// price lists and menus are read by the server, which understands their layout.
import { prepareFile, type ProgressFn } from "./extract";

type Worker = { recognize: (img: string) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };
type Tesseract = { createWorker: (langs: string, oem: number, o: { logger: (m: { status: string; progress: number }) => void }) => Promise<Worker> };

export async function extractText(file: File, onProgress: ProgressFn = () => {}): Promise<{ text: string }> {
  const f = await prepareFile(file, onProgress);
  if (!f.images?.length) return { text: f.text ?? "" };
  // The library and its language data come from the CDN on first use. Its module only has a default export.
  const url = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js", { default: tesseract } = (await import(/* @vite-ignore */ url)) as { default: Tesseract };
  let page = 0;
  const worker = await tesseract.createWorker("eng", 1, { logger: (m) => { if (m.status === "recognizing text") onProgress("Recognising text…", ((page + m.progress) / f.images!.length) * 100); } });
  try {
    const texts = [f.text ?? ""];
    for (; page < f.images.length; page++) texts.push((await worker.recognize(f.images[page]!)).data.text);
    return { text: texts.join("\n") };
  } finally { await worker.terminate(); }
}

// Blog helpers: image size sniffing and safe Markdown rendering (used by blog-api).
import { Marked, type Tokens } from "npm:marked@15.0.12";
import { HttpError } from "./http.ts";

/** Reads width/height from PNG, JPEG or WebP bytes; throws if the bytes don't match the declared type. */
export function imageSize(bytes: Uint8Array, type: string): { width: number; height: number } {
  const u16be = (o: number) => (bytes[o] << 8) | bytes[o + 1];
  const u32be = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const ascii = (o: number, n: number) => String.fromCharCode(...bytes.subarray(o, o + n));
  if (type === "image/png") {
    if (bytes[0] !== 0x89 || ascii(1, 3) !== "PNG") throw new HttpError(400, "bad_image", "cover is not a valid PNG.");
    return { width: u32be(16), height: u32be(20) };
  }
  if (type === "image/jpeg") {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new HttpError(400, "bad_image", "cover is not a valid JPEG.");
    let o = 2;
    while (o + 9 < bytes.length) {
      if (bytes[o] !== 0xff) { o++; continue; }
      const marker = bytes[o + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: u16be(o + 5), width: u16be(o + 7) };
      o += 2 + u16be(o + 2);
    }
    throw new HttpError(400, "bad_image", "Couldn't read the JPEG size.");
  }
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WEBP") throw new HttpError(400, "bad_image", "cover is not a valid WebP.");
  const chunk = ascii(12, 4);
  if (chunk === "VP8 ") return { width: ((bytes[27] << 8) | bytes[26]) & 0x3fff, height: ((bytes[29] << 8) | bytes[28]) & 0x3fff };
  if (chunk === "VP8L") {
    const b = bytes.subarray(21, 25);
    return { width: 1 + (((b[1] & 0x3f) << 8) | b[0]), height: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)) };
  }
  if (chunk === "VP8X") return { width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
  throw new HttpError(400, "bad_image", "Unsupported WebP variant.");
}

type Toc = { id: string; text: string; depth: 2 | 3 };
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeHref = (href: string) => /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href.trim()) ? href.trim() : null;

/** Markdown → HTML with raw HTML escaped, safe link/image URLs, heading ids and a table of contents. */
export function renderMarkdown(md: string): { html: string; toc: Toc[]; readingMinutes: number } {
  const toc: Toc[] = [];
  const used = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag) { return escapeHtml(text); },
      heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, { tokens, depth }: Tokens.Heading) {
        const level = Math.min(4, Math.max(2, depth)); // the post title is the page's only h1
        const inner = this.parser.parseInline(tokens);
        const plain = inner.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
        let id = plain.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-") || "section";
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        if (level === 2 || level === 3) toc.push({ id, text: plain, depth: level as 2 | 3 });
        return `<h${level} id="${id}">${inner}</h${level}>\n`;
      },
      link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, { href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const safe = safeHref(href);
        if (!safe) return inner;
        const external = /^https?:\/\//i.test(safe) && !/^https?:\/\/(www\.)?buildstart\.io/i.test(safe);
        return `<a href="${escapeHtml(safe)}"${title ? ` title="${escapeHtml(title)}"` : ""}${external ? ' target="_blank" rel="noopener noreferrer nofollow"' : ""}>${inner}</a>`;
      },
      image({ href, title, text }: Tokens.Image) {
        const safe = /^https:\/\//i.test(href) ? href : null;
        if (!safe) return escapeHtml(text);
        return `<img src="${escapeHtml(safe)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ""} loading="lazy" decoding="async" />`;
      },
    },
  });
  const html = marked.parse(md, { async: false }) as string;
  const words = md.replace(/```[\s\S]*?```/g, " ").replace(/[#>*_`[\]()-]/g, " ").split(/\s+/).filter(Boolean).length;
  return { html, toc, readingMinutes: Math.max(1, Math.round(words / 220)) };
}


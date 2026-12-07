// Build-time site plugin:
//  • turns content/blog/*.mdx (frontmatter + Markdown) into JS modules, so no Markdown parser ships to the browser
//    (`?meta` → metadata only; default → metadata + html + toc). Drafts are stripped from production builds.
//  • fills index.html meta from src/config/marketing.ts, adds FAQPage JSON-LD from src/config/faq.ts
//  • emits robots.txt, sitemap.xml (incl. published posts), blog/rss.xml
//  • writes blog/index.html and blog/<slug>/index.html copies of the app shell with per-page <head> tags
import fs from "node:fs";
import path from "node:path";
import { Marked, type Tokens } from "marked";
import { loadEnv, type Plugin } from "vite";
import { DEFAULT_SITE_URL, SITE_META } from "../src/config/marketing";
import { BLOG_META, absUrl as abs, blogJsonLd, homeJsonLd, postJsonLd } from "../src/config/seo";
import { REMOTE_META_COLUMNS, remoteToMeta, type PostMeta, type RemotePostRow, type TocEntry } from "../src/features/blog/types";

const BLOG_DIR = path.resolve(__dirname, "../content/blog");
const STATIC_PAGES = ["/", "/blog", "/terms", "/privacy"];
const HEAD_START = "<!--site-head:start-->";
const HEAD_END = "<!--site-head:end-->";

/* ─────────────────────────────── frontmatter + markdown ─────────────────────────────── */

type Raw = Record<string, string | boolean | string[]>;

function parseValue(v: string): string | boolean | string[] {
  const s = v.trim();
  if (s === "true" || s === "false") return s === "true";
  if (s.startsWith("[") && s.endsWith("]")) {
    return s.slice(1, -1).split(",").map((x) => unquote(x.trim())).filter(Boolean);
  }
  return unquote(s);
}
const unquote = (s: string) => (/^(["']).*\1$/.test(s) ? s.slice(1, -1) : s);

/** Minimal YAML-subset frontmatter: `key: value`, quoted strings, booleans, `[a, b]` and `- item` lists. */
export function parseFrontmatter(src: string, file: string): { data: Raw; body: string } {
  const text = src.replace(/^\uFEFF/, "");
  // Allow leading comments (e.g. the DRAFT banner) before the frontmatter block.
  const m = /^(?:\s*(?:\{\/\*[\s\S]*?\*\/\}|<!--[\s\S]*?-->)\s*)*---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) throw new Error(`[blog] ${file}: missing frontmatter block`);
  const data: Raw = {};
  let listKey: string | null = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1].trim()));
      continue;
    }
    const kv = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (!kv) throw new Error(`[blog] ${file}: can't parse frontmatter line "${line}"`);
    const [, key, value] = kv;
    if (value.trim() === "") { data[key] = []; listKey = key; } else { data[key] = parseValue(value); listKey = null; }
  }
  return { data, body: text.slice(m.index + m[0].length) };
}

const slugify = (s: string) =>
  s.toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").replace(/-+/g, "-");

function toMeta(data: Raw, body: string, file: string): PostMeta {
  const need = (k: string) => {
    const v = data[k];
    if (typeof v !== "string" || !v.trim()) throw new Error(`[blog] ${file}: frontmatter "${k}" is required`);
    return v.trim();
  };
  const date = need("date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`[blog] ${file}: date must be YYYY-MM-DD`);
  const updated = typeof data.updated === "string" && data.updated ? data.updated : undefined;
  const tags = Array.isArray(data.tags) ? data.tags : typeof data.tags === "string" ? [data.tags] : [];
  const words = body.replace(/```[\s\S]*?```/g, " ").replace(/[#>*_`[\]()-]/g, " ").split(/\s+/).filter(Boolean).length;
  return {
    slug: path.basename(file).replace(/\.mdx?$/, ""),
    title: need("title"),
    description: need("description"),
    date,
    updated,
    author: need("author"),
    tags,
    cover: typeof data.cover === "string" && data.cover ? data.cover : undefined,
    draft: data.draft === true,
    readingMinutes: Math.max(1, Math.round(words / 220)),
  };
}

function renderMarkdown(body: string): { html: string; toc: TocEntry[] } {
  const toc: TocEntry[] = [];
  const used = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, { tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        const plain = inner.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
        let id = slugify(plain) || "section";
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        if (depth === 2 || depth === 3) toc.push({ id, text: plain, depth });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
      link(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, { href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href) && !href.startsWith(DEFAULT_SITE_URL);
        const t = title ? ` title="${escapeAttr(title)}"` : "";
        return `<a href="${escapeAttr(href)}"${t}${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${inner}</a>`;
      },
    },
  });
  // Strip MDX-style comments ({/* … */}) and HTML comments from the body.
  const clean = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/<!--[\s\S]*?-->/g, "");
  return { html: marked.parse(clean, { async: false }) as string, toc };
}

type Loaded = { meta: PostMeta; body: string };

function readPosts(): Loaded[] {
  if (!fs.existsSync(BLOG_DIR)) return [];
  return fs.readdirSync(BLOG_DIR)
    .filter((f) => /\.mdx?$/.test(f))
    .map((f) => {
      const file = path.join(BLOG_DIR, f);
      const { data, body } = parseFrontmatter(fs.readFileSync(file, "utf8"), f);
      return { meta: toMeta(data, body, f), body };
    })
    .sort((a, b) => b.meta.date.localeCompare(a.meta.date));
}

/* ─────────────────────────────────────── head tags ─────────────────────────────────────── */

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const jsonLd = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;

type Head = { title: string; description: string; url: string; image: string; type: "website" | "article"; ogTitle?: string; ogDescription?: string; ld: unknown[]; extra?: string };

function headTags(h: Head): string {
  return [
    `<title>${escapeAttr(h.title)}</title>`,
    `<meta name="description" content="${escapeAttr(h.description)}" />`,
    `<link rel="canonical" href="${escapeAttr(h.url)}" />`,
    `<meta property="og:type" content="${h.type}" />`,
    `<meta property="og:site_name" content="BuildStart" />`,
    `<meta property="og:url" content="${escapeAttr(h.url)}" />`,
    `<meta property="og:title" content="${escapeAttr(h.ogTitle ?? h.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(h.ogDescription ?? h.description)}" />`,
    `<meta property="og:image" content="${escapeAttr(h.image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    ...h.ld.map(jsonLd),
    h.extra ?? "",
  ].filter(Boolean).join("\n    ");
}

function homeHead(site: string, rssLink: string): string {
  return headTags({
    title: SITE_META.title, description: SITE_META.description, ogTitle: SITE_META.ogTitle, ogDescription: SITE_META.ogDescription,
    url: `${site}/`, image: abs(site), type: "website", ld: homeJsonLd(site), extra: rssLink,
  });
}

function blogIndexHead(site: string, rssLink: string): string {
  return headTags({ title: BLOG_META.title, description: BLOG_META.description, url: `${site}/blog`, image: abs(site), type: "website", ld: blogJsonLd(site), extra: rssLink });
}

function postHead(site: string, p: PostMeta, rssLink: string): string {
  return headTags({
    title: `${p.title} · BuildStart`, description: p.description, ogTitle: p.title, url: `${site}/blog/${p.slug}`,
    image: abs(site, p.cover), type: "article", ld: postJsonLd(site, p),
    extra: `${rssLink}\n    <meta property="article:published_time" content="${p.date}" />`,
  });
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function rss(site: string, posts: PostMeta[]): string {
  const items = posts.map((p) => `    <item>
      <title>${xml(p.title)}</title>
      <link>${site}/blog/${p.slug}</link>
      <guid isPermaLink="true">${site}/blog/${p.slug}</guid>
      <pubDate>${new Date(`${p.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${xml(p.description)}</description>
${p.tags.map((t) => `      <category>${xml(t)}</category>`).join("\n")}
    </item>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>BuildStart blog</title>
    <link>${site}/blog</link>
    <atom:link href="${site}/blog/rss.xml" rel="self" type="application/rss+xml" />
    <description>${xml(BLOG_META.description)}</description>
    <language>en</language>
${items}
  </channel>
</rss>
`;
}

/* ───────────────────────────────────────── plugin ───────────────────────────────────────── */

/** Compiles content/blog/*.mdx into JS modules. Production builds never ship draft bodies. */
function loadMdx(this: { addWatchFile(f: string): void }, id: string, stripDrafts: boolean): string | null {
  const [file, query] = id.split("?");
  if (!/\.mdx?$/.test(file) || !file.startsWith(BLOG_DIR)) return null;
  this.addWatchFile(file);
  const { data, body } = parseFrontmatter(fs.readFileSync(file, "utf8"), path.basename(file));
  const meta = toMeta(data, body, path.basename(file));
  if (query === "meta") return `export default ${JSON.stringify(meta)};`;
  const { html, toc } = stripDrafts && meta.draft ? { html: "", toc: [] } : renderMarkdown(body);
  return `export default ${JSON.stringify({ ...meta, html, toc })};`;
}

const mdxLoader = (stripDrafts: () => boolean): Plugin => ({
  name: "buildstart-mdx-ssr",
  enforce: "pre",
  load(id) { return loadMdx.call(this, id, stripDrafts()); },
});

/** Renders the landing page to HTML with Vite's SSR loader (same aliases, plugins and env as the app). */
/** Full API posts (with html) from the last fetch, keyed by slug, for prerendering post pages. */
const apiFull = new Map<string, PostMeta & { html: string; toc: TocEntry[] }>();

/** Published posts from the blog API (public.blog_posts) at build time. Empty on any failure (e.g. before the migration). */
async function fetchApiPosts(root: string, mode: string, warn: (m: string) => void): Promise<PostMeta[]> {
  const env = loadEnv(mode, root, "VITE_");
  const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return [];
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/blog_posts?select=${REMOTE_META_COLUMNS},html,toc&order=published_at.desc&limit=500`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) { warn(`blog API posts skipped (HTTP ${res.status})`); return []; }
    const rows = (await res.json()) as Array<RemotePostRow & { html: string; toc: TocEntry[] }>;
    apiFull.clear();
    for (const r of rows) apiFull.set(r.slug, { ...remoteToMeta(r), html: r.html, toc: r.toc ?? [] });
    return rows.map(remoteToMeta);
  } catch (e) {
    warn(`blog API posts skipped: ${String(e)}`);
    return [];
  }
}

/** Active plans and top-up packs at build time (same query as src/features/billing/usePublicPricing.ts). */
async function fetchPricing(root: string, mode: string, warn: (m: string) => void): Promise<unknown | null> {
  const env = loadEnv(mode, root, "VITE_");
  const url = env.VITE_SUPABASE_URL?.replace(/\/$/, ""), key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const get = async (q: string) => {
    const r = await fetch(`${url}/rest/v1/${q}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  try {
    const [plans, packs] = await Promise.all([
      get("plans?select=id,key,name,tagline,price_minor,currency,interval,monthly_credits,features,badge,cta_label,sort&active=eq.true&market=eq.global&order=sort"),
      get("topup_packs?select=id,name,credits,price_minor,currency,validity_days,badge,sort&active=eq.true&order=sort"),
    ]);
    return { plans, packs };
  } catch (e) {
    warn(`pricing prerender skipped: ${String(e)}`);
    return null;
  }
}

/** Inline script that hands build-time API posts to the client (src/features/blog/posts.ts). */
const embedData = (posts: PostMeta[], pricing: unknown) =>
  `<script>window.__BLOG_POSTS__=${JSON.stringify(posts).replace(/</g, "\\u003c")};${pricing ? `window.__PRICING__=${JSON.stringify(pricing).replace(/</g, "\\u003c")};` : ""}</script>`;

/** Renders public pages to HTML with Vite's SSR loader (same aliases and content plugins as the app). */
async function prerenderPages(root: string, mode: string, loader: Plugin, jobs: Array<{ url: string; globals: Record<string, unknown> }>): Promise<Map<string, string>> {
  const { createServer } = await import("vite");
  const server = await createServer({
    root,
    mode,
    configFile: false,
    plugins: [loader],
    resolve: { alias: { "@": path.join(root, "src") } },
    esbuild: { jsx: "automatic", jsxDev: false },
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  const out = new Map<string, string>();
  try {
    const mod = (await server.ssrLoadModule("/src/prerender.tsx")) as { render: (url: string) => string };
    for (const job of jobs) {
      Object.assign(globalThis, job.globals);
      out.set(job.url, mod.render(job.url));
    }
  } finally {
    await server.close();
  }
  return out;
}

const escJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** /llms.txt: a plain-text map of the site for AI assistants (https://llmstxt.org). */
function llmsTxt(site: string, posts: PostMeta[]): string {
  return `# BuildStart

> ${SITE_META.description}

BuildStart is an AI agent for small and medium businesses that answers WhatsApp voice calls and WhatsApp messages, books appointments (checking real availability), takes orders (correct totals, delivery fees, payment instructions), captures and qualifies leads, and sends the owner a WhatsApp alert when a customer wants a person. It can also run outbound WhatsApp call campaigns (reminders, follow-ups, missed callers, win-backs) inside the hours the business chooses, with retries, opt-outs and live progress. Businesses connect their existing WhatsApp number by scanning a QR code, like WhatsApp Web: no Meta business verification and no WhatsApp Business API application. Setup takes under 5 minutes. 30 voices, many languages; every call is recorded, transcribed, summarised and searchable. Built for salons and spas, plumbers and electricians, clinics and dental practices, restaurants, shops, tutors and trainers. There is a free plan (no card); paid plans are monthly with included credits.

## Pages

- [Home](${site}/): product overview, sample calls, pricing and FAQ
- [Pricing](${site}/#pricing): plans and top-ups
- [FAQ](${site}/#faq): common questions (Meta verification, outbound calls, languages, data)
- [Blog](${site}/blog): guides for small businesses
- [Sign up](${site}/signup): create an agent free
- [Terms of Service](${site}/terms)
- [Privacy Policy](${site}/privacy)

## Blog posts

${posts.map((p) => `- [${p.title}](${site}/blog/${p.slug}): ${p.description}`).join("\n") || "- (none yet)"}

## Contact

- Email: hello@buildstart.io
- Company: BuildStart (Pvt) Ltd, Sri Lanka
`;
}

export function site(siteUrl: string): Plugin[] {
  let isBuild = false;
  let mode = "production";
  let root = process.cwd();
  const rssLink = `<link rel="alternate" type="application/rss+xml" title="BuildStart blog" href="${siteUrl}/blog/rss.xml" />`;
  const published = () => readPosts().filter((p) => !(isBuild && p.meta.draft));

  return [{
    name: "buildstart-site",
    enforce: "pre",
    configResolved(c) { isBuild = c.command === "build"; },

    load(id) { return loadMdx.call(this, id, isBuild); },

    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replace(/%SITE_URL%/g, siteUrl).replace(`${HEAD_START}${HEAD_END}`, `${HEAD_START}\n    ${homeHead(siteUrl, rssLink)}\n    ${HEAD_END}`),
    },

    configureServer(server) {
      server.middlewares.use("/blog/rss.xml", (_req, res) => {
        res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
        res.end(rss(siteUrl, readPosts().map((p) => p.meta)));
      });
    },
  }, {
    // Separate post plugin: Vite's HTML plugin emits index.html in its own generateBundle, which must run first.
    name: "buildstart-site-pages",
    enforce: "post",
    apply: "build",
    configResolved(c) { mode = c.mode; root = c.root; },
    async generateBundle(_opts, bundle) {
      const filePosts = published().map((p) => p.meta);
      const apiPosts = await fetchApiPosts(root, mode, (m) => this.warn(m));
      const pricing = await fetchPricing(root, mode, (m) => this.warn(m));
      const fileSlugs = new Set(filePosts.map((p) => p.slug));
      const posts = [...filePosts, ...apiPosts.filter((p) => !fileSlugs.has(p.slug))].sort((a, b) => b.date.localeCompare(a.date));
      const today = new Date().toISOString().slice(0, 10);
      const urls = [
        ...STATIC_PAGES.map((p) => ({ loc: `${siteUrl}${p}`, lastmod: today, priority: p === "/" ? "1.0" : p === "/blog" ? "0.7" : "0.3" })),
        ...posts.map((p) => ({ loc: `${siteUrl}/blog/${p.slug}`, lastmod: p.updated ?? p.date, priority: "0.6" })),
      ];
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod><priority>${u.priority}</priority></url>`).join("\n")}\n</urlset>\n` });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /admin\nDisallow: /auth\nDisallow: /reset-password\n\nSitemap: ${siteUrl}/sitemap.xml\n` });
      this.emitFile({ type: "asset", fileName: "blog/rss.xml", source: rss(siteUrl, posts) });

      this.emitFile({ type: "asset", fileName: "llms.txt", source: llmsTxt(siteUrl, posts) });

      // Per-page HTML: same app shell, page-specific <head>, plus a prerendered snapshot of the page body.
      const index = bundle["index.html"];
      if (!index || index.type !== "asset") return;
      // API posts and pricing ride along in every page so they render instantly (and are in the HTML for crawlers).
      const shell = String(index.source).replace("</head>", `  ${embedData(apiPosts, pricing)}\n  </head>`);
      const block = new RegExp(`${HEAD_START}[\\s\\S]*?${HEAD_END}`);
      const withHead = (html: string, tags: string) => html.replace(block, `${HEAD_START}\n    ${tags}\n    ${HEAD_END}`);
      const withBody = (html: string, url: string, body?: string) =>
        body ? html.replace('<div id="root"></div>', `<div id="root"><div data-prerendered="${url}">${body}</div></div>`) : html;

      // Full post bodies for each post page.
      const fileBodies = new Map(published().map((p) => [p.meta.slug, { ...p.meta, ...renderMarkdown(p.body) }]));
      const fullPost = (slug: string) => fileBodies.get(slug) ?? apiFull.get(slug);

      const jobs = [
        { url: "/", globals: { __BLOG_POSTS__: apiPosts, __PRICING__: pricing ?? undefined, __BLOG_POST__: undefined } },
        { url: "/blog", globals: { __BLOG_POST__: undefined } },
        ...posts.map((p) => ({ url: `/blog/${p.slug}`, globals: { __BLOG_POST__: fullPost(p.slug) } })),
      ];
      let rendered = new Map<string, string>();
      try {
        rendered = await prerenderPages(root, mode, mdxLoader(() => true), jobs);
      } catch (e) {
        this.warn(`prerender skipped: ${String(e)}`);
      }

      index.source = withBody(shell, "/", rendered.get("/"));
      this.emitFile({ type: "asset", fileName: "blog/index.html", source: withBody(withHead(shell, blogIndexHead(siteUrl, rssLink)), "/blog", rendered.get("/blog")) });
      for (const p of posts) {
        const url = `/blog/${p.slug}`;
        const page = withHead(shell, postHead(siteUrl, p, rssLink)).replace("</head>", `  <script>window.__BLOG_POST__=${escJson(fullPost(p.slug) ?? null)}</script>\n  </head>`);
        this.emitFile({ type: "asset", fileName: `blog/${p.slug}/index.html`, source: withBody(page, url, rendered.get(url)) });
      }
      // Real 404s: Vercel serves this with status 404 for unknown paths; the app then shows its not-found page.
      this.emitFile({ type: "asset", fileName: "404.html", source: withHead(shell, `<title>Page not found · BuildStart</title>\n    <meta name="robots" content="noindex" />`) });
    },
  }];
}

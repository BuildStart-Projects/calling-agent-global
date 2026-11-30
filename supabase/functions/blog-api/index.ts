// Blog publishing API for the marketing agent. Auth: `x-blog-api-key: <BLOG_API_KEY>` (server-to-server only).
//
//   GET    /functions/v1/blog-api/spec          → format rules (this file's limits, machine-readable)
//   GET    /functions/v1/blog-api/posts         → list all posts (drafts included)
//   GET    /functions/v1/blog-api/posts/:slug   → one post
//   POST   /functions/v1/blog-api/posts         → create (409 if the slug exists)
//   PUT    /functions/v1/blog-api/posts/:slug   → update (send only the fields to change; cover optional)
//   DELETE /functions/v1/blog-api/posts/:slug   → delete post + cover image
//
// Markdown is rendered to HTML here with raw HTML disabled, so the site can display it safely.
// After every write the Vercel deploy hook (VERCEL_DEPLOY_HOOK_URL, optional) is called so sitemap/RSS/link previews refresh.
import { z } from "npm:zod@3.25.76";
import { serveHandler, HttpError, json, log, readJson } from "../_shared/http.ts";
import { serviceClient, publicUrl } from "../_shared/supabase.ts";
import { imageSize, renderMarkdown } from "../_shared/blog.ts";

const BUCKET = "blog-covers";

export const COVER = {
  formats: ["image/webp", "image/jpeg", "image/png"],
  recommended: { width: 1200, height: 630 },
  minWidth: 1200,
  maxWidth: 2400,
  ratio: 1200 / 630, // 1.905:1, the Open Graph / link-preview shape
  ratioTolerance: 0.03,
  maxBytes: 2 * 1024 * 1024,
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const Cover = z.object({
  data_base64: z.string().min(100, "cover.data_base64 is empty"),
  content_type: z.enum(["image/webp", "image/jpeg", "image/png"]),
  alt: z.string().trim().min(5).max(200),
});

const Base = z.object({
  title: z.string().trim().min(10).max(120),
  slug: z.string().trim().min(3).max(80).regex(SLUG, "slug must be lowercase words separated by single hyphens").optional(),
  description: z.string().trim().min(50).max(300),
  author: z.string().trim().min(2).max(80).default("BuildStart team"),
  tags: z.array(z.string().trim().min(2).max(30)).min(1).max(5),
  status: z.enum(["published", "draft"]).default("published"),
  published_at: z.string().datetime({ offset: true }).optional(),
  body_markdown: z.string().min(300).max(60000),
  cover: Cover,
});
const Create = Base;
const Update = Base.partial().extend({ cover: Cover.optional() });

/* ───────────────────────────── helpers ───────────────────────────── */

function requireKey(req: Request) {
  const expected = Deno.env.get("BLOG_API_KEY") ?? "";
  const got = req.headers.get("x-blog-api-key") ?? "";
  if (!expected || expected.length < 24) throw new HttpError(503, "not_configured", "The blog API is not configured.");
  // Constant-time comparison.
  const a = new TextEncoder().encode(got), b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  if (diff !== 0) throw new HttpError(401, "unauthorized", "Missing or invalid x-blog-api-key.");
}

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 80).replace(/-+$/, "");

function decodeCover(c: z.infer<typeof Cover>) {
  const b64 = c.data_base64.replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)); } catch { throw new HttpError(400, "bad_image", "cover.data_base64 is not valid base64."); }
  if (bytes.length > COVER.maxBytes) throw new HttpError(413, "image_too_large", `cover is ${(bytes.length / 1048576).toFixed(2)} MB; the limit is 2 MB (aim for under 300 KB).`);
  const { width, height } = imageSize(bytes, c.content_type);
  if (width < COVER.minWidth || width > COVER.maxWidth) throw new HttpError(422, "bad_image_size", `cover is ${width}×${height}px. Width must be ${COVER.minWidth}–${COVER.maxWidth}px; use 1200×630.`);
  if (Math.abs(width / height - COVER.ratio) > COVER.ratioTolerance) throw new HttpError(422, "bad_image_ratio", `cover is ${width}×${height}px. It must be 1.91:1 (e.g. 1200×630 or 2400×1260).`);
  return { bytes, width, height, ext: c.content_type.split("/")[1].replace("jpeg", "jpg") };
}

async function triggerRebuild(requestId: string) {
  const hook = Deno.env.get("VERCEL_DEPLOY_HOOK_URL");
  if (!hook) return false;
  try {
    const r = await fetch(hook, { method: "POST", signal: AbortSignal.timeout(5000) });
    log("blog-api", requestId, { rebuild: r.status });
    return r.ok;
  } catch (e) {
    log("blog-api", requestId, { rebuild_error: String(e).slice(0, 200) });
    return false;
  }
}

const COLUMNS = "id,slug,title,description,author,tags,status,published_at,updated_at,created_at,reading_minutes,cover_url,cover_alt,cover_width,cover_height";
const postUrl = (slug: string) => `${(Deno.env.get("APP_URL") ?? "https://buildstart.io").replace(/\/$/, "")}/blog/${slug}`;

/* ───────────────────────────── handler ───────────────────────────── */

serveHandler("blog-api", async (req, { requestId }) => {
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const at = parts.indexOf("blog-api");
  const [resource, slugParam] = parts.slice(at + 1);

  if (req.method === "GET" && resource === "spec") {
    requireKey(req);
    return json(req, {
      cover: { ...COVER, ratio: "1.91:1", recommended: "1200x630", formats: COVER.formats, maxBytes: COVER.maxBytes },
      fields: {
        title: "10–120 chars", slug: "optional, 3–80 chars, lowercase-hyphenated; generated from title if omitted",
        description: "50–300 chars (used as meta description and card excerpt)", author: "optional, 2–80 chars",
        tags: "1–5 tags, 2–30 chars each", status: "published | draft", published_at: "optional ISO 8601 datetime",
        body_markdown: "300–60000 chars of GitHub-flavoured Markdown; no H1; raw HTML is shown as text",
        cover: "{ data_base64, content_type: image/webp|image/jpeg|image/png, alt: 5–200 chars }",
      },
    });
  }

  if (resource !== "posts") throw new HttpError(404, "not_found", "Use /blog-api/posts or /blog-api/spec.");
  requireKey(req);
  const db = serviceClient();

  if (req.method === "GET" && !slugParam) {
    const { data, error } = await db.from("blog_posts").select(COLUMNS).order("published_at", { ascending: false }).limit(500);
    if (error) throw error;
    return json(req, { posts: data });
  }
  if (req.method === "GET") {
    const { data } = await db.from("blog_posts").select(`${COLUMNS},body_md`).eq("slug", slugParam).maybeSingle();
    if (!data) throw new HttpError(404, "not_found", "No post with that slug.");
    return json(req, { post: data });
  }

  if (req.method === "POST" && !slugParam) {
    const body = Create.parse(await readJson(req));
    const slug = body.slug ?? slugify(body.title);
    if (!SLUG.test(slug) || slug.length < 3) throw new HttpError(400, "invalid_slug", "Couldn't make a valid slug from the title; send one explicitly.");
    const { data: exists } = await db.from("blog_posts").select("id").eq("slug", slug).maybeSingle();
    if (exists) throw new HttpError(409, "slug_taken", `A post with slug "${slug}" already exists. Use PUT /blog-api/posts/${slug} to update it.`);

    const cover = decodeCover(body.cover);
    const rendered = renderMarkdown(body.body_markdown);
    const path = `${slug}-${Date.now()}.${cover.ext}`;
    const up = await db.storage.from(BUCKET).upload(path, cover.bytes, { contentType: body.cover.content_type, cacheControl: "31536000", upsert: false });
    if (up.error) throw new HttpError(500, "storage", `Couldn't store the cover: ${up.error.message}`);
    const coverUrl = publicUrl(db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl)!;

    const { data, error } = await db.from("blog_posts").insert({
      slug, title: body.title, description: body.description, author: body.author, tags: body.tags, status: body.status,
      published_at: body.published_at ?? new Date().toISOString(), body_md: body.body_markdown, html: rendered.html, toc: rendered.toc,
      reading_minutes: rendered.readingMinutes, cover_path: path, cover_url: coverUrl, cover_alt: body.cover.alt,
      cover_width: cover.width, cover_height: cover.height,
    }).select(COLUMNS).single();
    if (error) { await db.storage.from(BUCKET).remove([path]); throw error; }
    const rebuild = await triggerRebuild(requestId);
    return json(req, { post: data, url: postUrl(slug), site_rebuild_triggered: rebuild }, 201);
  }

  if (req.method === "PUT" && slugParam) {
    const body = Update.parse(await readJson(req));
    const { data: current } = await db.from("blog_posts").select("id,cover_path").eq("slug", slugParam).maybeSingle();
    if (!current) throw new HttpError(404, "not_found", "No post with that slug.");
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const k of ["title", "description", "author", "tags", "status", "published_at"] as const) if (body[k] !== undefined) patch[k] = body[k];
    if (body.slug && body.slug !== slugParam) {
      const { data: clash } = await db.from("blog_posts").select("id").eq("slug", body.slug).maybeSingle();
      if (clash) throw new HttpError(409, "slug_taken", `Slug "${body.slug}" is already used.`);
      patch.slug = body.slug;
    }
    if (body.body_markdown) {
      const r = renderMarkdown(body.body_markdown);
      Object.assign(patch, { body_md: body.body_markdown, html: r.html, toc: r.toc, reading_minutes: r.readingMinutes });
    }
    let oldCover: string | null = null;
    if (body.cover) {
      const cover = decodeCover(body.cover);
      const path = `${(patch.slug as string) ?? slugParam}-${Date.now()}.${cover.ext}`;
      const up = await db.storage.from(BUCKET).upload(path, cover.bytes, { contentType: body.cover.content_type, cacheControl: "31536000" });
      if (up.error) throw new HttpError(500, "storage", `Couldn't store the cover: ${up.error.message}`);
      Object.assign(patch, { cover_path: path, cover_url: publicUrl(db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl), cover_alt: body.cover.alt, cover_width: cover.width, cover_height: cover.height });
      oldCover = current.cover_path;
    }
    const { data, error } = await db.from("blog_posts").update(patch).eq("id", current.id).select(COLUMNS).single();
    if (error) throw error;
    if (oldCover) await db.storage.from(BUCKET).remove([oldCover]);
    const rebuild = await triggerRebuild(requestId);
    return json(req, { post: data, url: postUrl(data.slug), site_rebuild_triggered: rebuild });
  }

  if (req.method === "DELETE" && slugParam) {
    const { data: current } = await db.from("blog_posts").select("id,cover_path").eq("slug", slugParam).maybeSingle();
    if (!current) throw new HttpError(404, "not_found", "No post with that slug.");
    const { error } = await db.from("blog_posts").delete().eq("id", current.id);
    if (error) throw error;
    await db.storage.from(BUCKET).remove([current.cover_path]);
    const rebuild = await triggerRebuild(requestId);
    return json(req, { deleted: slugParam, site_rebuild_triggered: rebuild });
  }

  throw new HttpError(405, "method_not_allowed", "Unsupported method for this path.");
});

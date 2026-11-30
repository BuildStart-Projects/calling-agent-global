// Blog content is compiled at build time by plugins/site.ts. Metadata is bundled eagerly (small); bodies load per post.
import type { Post, PostMeta } from "./types";

const metaModules = import.meta.glob<PostMeta>("/content/blog/*.mdx", { eager: true, query: "?meta", import: "default" });
const bodyModules = import.meta.glob<Post>("/content/blog/*.mdx", { import: "default" });

/** Drafts are visible in `vite dev` only. */
const visible = (p: PostMeta) => !(import.meta.env.PROD && p.draft);

export const POSTS: PostMeta[] = Object.values(metaModules)
  .filter(visible)
  .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));

export const ALL_TAGS: string[] = [...new Set(POSTS.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b));

export const findPost = (slug: string) => POSTS.find((p) => p.slug === slug);

export async function loadPost(slug: string): Promise<Post | null> {
  if (!findPost(slug)) return null;
  const load = bodyModules[`/content/blog/${slug}.mdx`];
  return load ? load() : null;
}

/** Posts sharing the most tags with `post`, newest first. */
export function relatedPosts(post: PostMeta, limit = 3): PostMeta[] {
  return POSTS.filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, score: p.tags.filter((t) => post.tags.includes(t)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.date.localeCompare(a.p.date))
    .slice(0, limit)
    .map((x) => x.p);
}

export const formatPostDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

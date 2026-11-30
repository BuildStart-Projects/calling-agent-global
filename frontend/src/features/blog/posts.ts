// Blog posts come from two places:
//  • files in content/blog/*.mdx, compiled at build time by plugins/site.ts (metadata eager, bodies lazy)
//  • the blog_posts table, written by the marketing agent through the blog-api Edge Function
// API posts are embedded into each built HTML page as window.__BLOG_POSTS__ (fresh at build time, no layout shift)
// and refreshed at runtime, so a newly published post shows up even before the next site rebuild.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { REMOTE_META_COLUMNS, remoteToMeta, type Post, type PostMeta, type RemotePostRow } from "./types";

const metaModules = import.meta.glob<PostMeta>("/content/blog/*.mdx", { eager: true, query: "?meta", import: "default" });
const bodyModules = import.meta.glob<Post>("/content/blog/*.mdx", { import: "default" });

/** Drafts are visible in `vite dev` only. */
const visible = (p: PostMeta) => !(import.meta.env.PROD && p.draft);

const byNewest = (a: PostMeta, b: PostMeta) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title);

export const FILE_POSTS: PostMeta[] = Object.values(metaModules).filter(visible).map((p) => ({ ...p, source: "file" as const })).sort(byNewest);

/** API posts embedded at build time (see plugins/site.ts). Works in the browser and in the build-time prerender. */
function embeddedRemote(): PostMeta[] {
  const g = globalThis as { __BLOG_POSTS__?: PostMeta[] };
  return Array.isArray(g.__BLOG_POSTS__) ? g.__BLOG_POSTS__ : [];
}

async function fetchRemote(): Promise<PostMeta[]> {
  const { data, error } = await supabase.from("blog_posts").select(REMOTE_META_COLUMNS).order("published_at", { ascending: false }).limit(500);
  if (error) throw error;
  return ((data ?? []) as RemotePostRow[]).map(remoteToMeta);
}

/** File posts win when a slug exists in both places. */
function merge(remote: PostMeta[]): PostMeta[] {
  const files = new Set(FILE_POSTS.map((p) => p.slug));
  return [...FILE_POSTS, ...remote.filter((p) => !files.has(p.slug))].sort(byNewest);
}

/** All published posts, newest first. Never throws: if the API is unreachable, file + embedded posts still show. */
export function useBlogPosts(): PostMeta[] {
  const { data } = useQuery({
    queryKey: ["blog-posts"],
    queryFn: fetchRemote,
    initialData: embeddedRemote,
    initialDataUpdatedAt: 0, // treat embedded data as stale so it refreshes in the background
    staleTime: 60_000,
    retry: 1,
  });
  return merge(data ?? []);
}

export const tagsOf = (posts: PostMeta[]) => [...new Set(posts.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b));

/** Loads one post body: compiled file or API row. Resolves to null when it doesn't exist. */
export async function loadPost(slug: string): Promise<Post | null> {
  const file = FILE_POSTS.find((p) => p.slug === slug);
  if (file) {
    const load = bodyModules[`/content/blog/${slug}.mdx`];
    return load ? { ...(await load()), source: "file" } : null;
  }
  const { data, error } = await supabase.from("blog_posts").select(`${REMOTE_META_COLUMNS},html,toc`).eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as RemotePostRow & { html: string; toc: Post["toc"] };
  return { ...remoteToMeta(row), html: row.html, toc: row.toc ?? [] };
}

/** Posts sharing the most tags with `post`, newest first. */
export function relatedPosts(all: PostMeta[], post: PostMeta, limit = 3): PostMeta[] {
  return all.filter((p) => p.slug !== post.slug)
    .map((p) => ({ p, score: p.tags.filter((t) => post.tags.includes(t)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.p.date.localeCompare(a.p.date))
    .slice(0, limit)
    .map((x) => x.p);
}

export const formatPostDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

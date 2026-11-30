// Shared by the build plugin (plugins/site.ts) and the client. Keep it type-only.

export type PostMeta = {
  slug: string;
  title: string;
  description: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
  updated?: string;
  author: string;
  tags: string[];
  /** Image path under /public (e.g. /blog/covers/x.jpg) or absolute URL. */
  cover?: string;
  draft: boolean;
  readingMinutes: number;
  /** Cover details for posts published through the blog API. */
  coverAlt?: string;
  coverWidth?: number;
  coverHeight?: number;
  source?: "file" | "api";
};

/** Row shape of public.blog_posts as read with the anon key. */
export type RemotePostRow = {
  slug: string; title: string; description: string; author: string; tags: string[];
  reading_minutes: number; cover_url: string; cover_alt: string; cover_width: number; cover_height: number;
  published_at: string; updated_at: string;
};

export const REMOTE_META_COLUMNS = "slug,title,description,author,tags,reading_minutes,cover_url,cover_alt,cover_width,cover_height,published_at,updated_at";

export function remoteToMeta(r: RemotePostRow): PostMeta {
  const date = r.published_at.slice(0, 10);
  const updated = r.updated_at?.slice(0, 10);
  return {
    slug: r.slug, title: r.title, description: r.description, date, updated: updated && updated > date ? updated : undefined,
    author: r.author, tags: r.tags ?? [], cover: r.cover_url, coverAlt: r.cover_alt, coverWidth: r.cover_width, coverHeight: r.cover_height,
    draft: false, readingMinutes: r.reading_minutes, source: "api",
  };
}

export type TocEntry = { id: string; text: string; depth: 2 | 3 };

export type Post = PostMeta & { html: string; toc: TocEntry[] };

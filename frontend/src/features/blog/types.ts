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
};

export type TocEntry = { id: string; text: string; depth: 2 | 3 };

export type Post = PostMeta & { html: string; toc: TocEntry[] };

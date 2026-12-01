import { Link, useSearchParams } from "react-router-dom";
import { Rss } from "lucide-react";
import { BLOG_META, blogJsonLd } from "@/config/seo";
import { PostCard } from "@/features/blog/PostCard";
import { tagsOf, useBlogPosts } from "@/features/blog/posts";
import { MarketingShell } from "@/features/marketing/Shell";
import { siteOrigin, usePageMeta } from "@/features/marketing/usePageMeta";
import { usePageReady } from "@/features/marketing/pageReady";
import { cn } from "@/lib/utils";

const PER_PAGE = 12;

export default function BlogIndexPage() {
  const [params] = useSearchParams();
  const tag = params.get("tag");
  const POSTS = useBlogPosts();
  const ALL_TAGS = tagsOf(POSTS);
  const filtered = tag ? POSTS.filter((p) => p.tags.includes(tag)) : POSTS;
  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.get("page")) || 1));
  const shown = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  usePageReady();
  usePageMeta({ title: BLOG_META.title, description: BLOG_META.description, path: "/blog", jsonLd: blogJsonLd(siteOrigin()) });

  const href = (t: string | null, p = 1) => {
    const q = new URLSearchParams();
    if (t) q.set("tag", t);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `/blog?${s}` : "/blog";
  };
  const chip = (active: boolean) =>
    cn("inline-flex h-8 items-center rounded-full border px-3.5 text-[13px] transition-colors", active ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-200 text-neutral-700 hover:border-neutral-300");

  return (
    <MarketingShell>
      <div className="mx-auto max-w-[1200px] px-5 pb-24 pt-14 sm:px-8 lg:pt-20">
        <header className="flex flex-col gap-4 border-b border-neutral-200 pb-10 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[40px] font-semibold leading-tight sm:text-[48px]">Blog</h1>
            <p className="mt-3 max-w-[56ch] text-[17px] leading-7 text-neutral-600">{BLOG_META.description}</p>
          </div>
          <a href="/blog/rss.xml" className="inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-950"><Rss className="h-4 w-4" aria-hidden />RSS feed</a>
        </header>

        {ALL_TAGS.length > 0 && (
          <nav aria-label="Filter posts by tag" className="mt-8 flex flex-wrap gap-2">
            <Link to={href(null)} className={chip(!tag)} aria-current={!tag ? "page" : undefined}>All</Link>
            {ALL_TAGS.map((t) => (
              <Link key={t} to={href(t)} className={chip(tag === t)} aria-current={tag === t ? "page" : undefined}>{t}</Link>
            ))}
          </nav>
        )}

        {shown.length ? (
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {shown.map((p) => <li key={p.slug}><PostCard post={p} headingLevel="h2" /></li>)}
          </ul>
        ) : (
          <div className="mt-12 rounded-m-lg border border-dashed border-neutral-300 px-6 py-16 text-center">
            <h2 className="text-lg font-medium text-neutral-950">{tag ? `No posts tagged “${tag}” yet` : "No posts yet"}</h2>
            <p className="mt-2 text-[15px] text-neutral-600">{tag ? <Link to="/blog" className="underline underline-offset-4">See all posts</Link> : "The first guides are on their way."}</p>
          </div>
        )}

        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-12 flex items-center justify-between text-sm">
            {page > 1 ? <Link to={href(tag, page - 1)} className="font-medium text-neutral-700 hover:text-neutral-950" rel="prev">← Newer posts</Link> : <span />}
            <span className="text-neutral-500">Page {page} of {pages}</span>
            {page < pages ? <Link to={href(tag, page + 1)} className="font-medium text-neutral-700 hover:text-neutral-950" rel="next">Older posts →</Link> : <span />}
          </nav>
        )}
      </div>
    </MarketingShell>
  );
}

import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { SETUP_TIME } from "@/config/marketing";
import { postJsonLd } from "@/config/seo";
import { PostCard } from "@/features/blog/PostCard";
import { formatPostDate, loadPost, relatedPosts, useBlogPosts } from "@/features/blog/posts";
import type { Post, PostMeta } from "@/features/blog/types";
import { MarketingShell } from "@/features/marketing/Shell";
import { btn } from "@/features/marketing/styles";
import { siteOrigin, usePageMeta } from "@/features/marketing/usePageMeta";
import { usePageReady } from "@/features/marketing/pageReady";
import { cn } from "@/lib/utils";

export default function BlogPostPage() {
  const { slug = "" } = useParams();
  const posts = useBlogPosts();
  // The build embeds the full post in its own page (plugins/site.ts), so it renders without a fetch.
  const [post, setPost] = useState<Post | null>(() => {
    const e = (globalThis as { __BLOG_POST__?: Post }).__BLOG_POST__;
    return e && e.slug === slug ? e : null;
  });
  const [failed, setFailed] = useState(false);
  usePageReady(Boolean(post) || failed);

  useEffect(() => {
    if (post?.slug === slug) return;
    let alive = true;
    setPost(null);
    setFailed(false);
    loadPost(slug).then((p) => alive && (p ? setPost(p) : setFailed(true))).catch(() => alive && setFailed(true));
    return () => { alive = false; };
    // Only the slug should trigger a load; `post` is checked to skip fetching an embedded post.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // The list gives instant metadata; the loaded post is the source of truth (covers posts newer than the list).
  const meta: PostMeta | undefined = post ?? posts.find((p) => p.slug === slug);

  usePageMeta(
    meta
      ? { title: `${meta.title} · BuildStart`, description: meta.description, ogTitle: meta.title, path: `/blog/${meta.slug}`, image: meta.cover, type: "article", jsonLd: postJsonLd(siteOrigin(), meta) }
      : { title: failed ? "Post not found · BuildStart" : "Blog · BuildStart", description: "Practical guides on WhatsApp calls, messages and call campaigns for small businesses.", path: `/blog/${slug}` },
  );

  if (failed) {
    return (
      <MarketingShell>
        <div className="mx-auto max-w-[720px] px-5 py-28 text-center sm:px-8">
          <h1 className="text-[32px] font-semibold">This post doesn't exist</h1>
          <p className="mt-3 text-neutral-600">It may have moved, or the link may be wrong.</p>
          <Link to="/blog" className={cn(btn.secondary, btn.md, "mt-8")}>Back to the blog</Link>
        </div>
      </MarketingShell>
    );
  }

  if (!meta) {
    return (
      <MarketingShell>
        <div className="mx-auto max-w-[760px] space-y-4 px-5 py-24 sm:px-8" aria-busy="true" aria-label="Loading post">
          <div className="h-10 w-3/4 animate-pulse rounded bg-neutral-100" />
          <div className="h-5 w-full animate-pulse rounded bg-neutral-100" />
          <div className="h-5 w-2/3 animate-pulse rounded bg-neutral-100" />
        </div>
      </MarketingShell>
    );
  }

  const related = relatedPosts(posts, meta);
  const showToc = (post?.toc.filter((t) => t.depth === 2).length ?? 0) >= 4;

  return (
    <MarketingShell>
      <article className="mx-auto max-w-[1200px] px-5 pb-20 pt-10 sm:px-8 lg:pt-16">
        <Link to="/blog" className="inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-neutral-950"><ArrowLeft className="h-4 w-4" aria-hidden />Blog</Link>

        <header className="mt-8 max-w-[760px]">
          <div className="flex flex-wrap gap-2 text-[12.5px]">
            {meta.tags.map((t) => <Link key={t} to={`/blog?tag=${encodeURIComponent(t)}`} className="rounded-full border border-neutral-200 px-2.5 py-0.5 text-neutral-700 hover:border-neutral-300">{t}</Link>)}
            {meta.draft && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800">Draft (only visible in development)</span>}
          </div>
          <h1 className="mt-5 text-[34px] font-semibold leading-[1.12] sm:text-[44px]">{meta.title}</h1>
          <p className="mt-5 text-[18px] leading-8 text-neutral-600">{meta.description}</p>
          <p className="mt-6 text-sm text-neutral-500">
            {meta.author} · <time dateTime={meta.date}>{formatPostDate(meta.date)}</time> · {meta.readingMinutes} min read
            {meta.updated && <> · Updated <time dateTime={meta.updated}>{formatPostDate(meta.updated)}</time></>}
          </p>
        </header>

        {meta.cover && <img src={meta.cover} alt={meta.coverAlt ?? ""} width={meta.coverWidth ?? 1200} height={meta.coverHeight ?? 630} className="mt-10 aspect-[40/21] w-full max-w-[960px] rounded-m-lg border border-neutral-200 object-cover" />}

        <div className={cn("mt-12 grid gap-12", showToc && "lg:grid-cols-[minmax(0,1fr)_220px]")}>
          <div className="min-w-0">
            {post ? (
              <div
                className="prose prose-neutral max-w-[68ch] prose-headings:font-semibold prose-headings:tracking-tight prose-h2:mt-12 prose-h2:text-[26px] prose-h3:text-[20px] prose-p:text-[17px] prose-p:leading-8 prose-a:text-brand-700 prose-a:underline-offset-4 prose-li:text-[17px] prose-li:leading-8 prose-strong:text-neutral-950"
                dangerouslySetInnerHTML={{ __html: post.html }}
              />
            ) : (
              <div className="max-w-[68ch] space-y-4" aria-busy="true" aria-label="Loading post">
                {[100, 92, 96, 80, 94, 70].map((w, i) => <div key={i} className="h-4 animate-pulse rounded bg-neutral-100" style={{ width: `${w}%` }} />)}
              </div>
            )}

            <aside className="mt-16 max-w-[68ch] rounded-m-lg border border-neutral-200 bg-neutral-50 p-6 sm:p-8" aria-label="Try BuildStart">
              <p className="text-[19px] font-medium text-neutral-950">Try BuildStart free, live in {SETUP_TIME}</p>
              <p className="mt-2 text-[15px] leading-6 text-neutral-600">An AI agent that answers your WhatsApp calls and messages. Scan a QR code to connect, no Meta verification.</p>
              <Link to="/signup" className={cn(btn.primary, btn.md, "mt-5")} data-cta="blog-post-cta">Create your agent free</Link>
            </aside>
          </div>

          {showToc && post && (
            <nav aria-label="On this page" className="hidden lg:block">
              <div className="sticky top-24">
                <p className="text-[13px] font-medium text-neutral-950">On this page</p>
                <ul className="mt-3 space-y-2 border-l border-neutral-200 text-[13.5px]">
                  {post.toc.map((t) => (
                    <li key={t.id}>
                      <a href={`#${t.id}`} className={cn("-ml-px block border-l border-transparent text-neutral-600 hover:border-neutral-900 hover:text-neutral-950", t.depth === 3 ? "pl-7" : "pl-4")}>{t.text}</a>
                    </li>
                  ))}
                </ul>
              </div>
            </nav>
          )}
        </div>
      </article>

      {related.length > 0 && (
        <section aria-labelledby="related-title" className="border-t border-neutral-200">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8">
            <h2 id="related-title" className="text-[24px] font-semibold">Related posts</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">{related.map((p) => <PostCard key={p.slug} post={p} />)}</div>
          </div>
        </section>
      )}
    </MarketingShell>
  );
}

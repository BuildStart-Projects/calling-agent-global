import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { formatPostDate } from "./posts";
import type { PostMeta } from "./types";

/** Whole card is one link. Used on the homepage, /blog and related posts. */
export function PostCard({ post, headingLevel = "h3", className }: { post: PostMeta; headingLevel?: "h2" | "h3"; className?: string }) {
  const H = headingLevel;
  return (
    <Link
      to={`/blog/${post.slug}`}
      className={cn("group flex h-full flex-col overflow-hidden rounded-m-lg border border-neutral-200 bg-white transition-colors hover:border-neutral-300", className)}
      data-cta="blog-card"
    >
      {post.cover && (
        <img src={post.cover} alt="" loading="lazy" decoding="async" width={post.coverWidth ?? 1200} height={post.coverHeight ?? 630} className="aspect-[40/21] w-full border-b border-neutral-200 object-cover" />
      )}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-2 text-[12.5px] text-neutral-500">
          {post.tags[0] && <span className="rounded-full border border-neutral-200 px-2 py-0.5 text-neutral-700">{post.tags[0]}</span>}
          {post.draft && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">Draft</span>}
        </div>
        <H className="mt-3 text-[17px] font-medium leading-snug text-neutral-950 group-hover:underline group-hover:decoration-neutral-300 group-hover:underline-offset-4">{post.title}</H>
        <p className="mt-2 line-clamp-2 text-[14.5px] leading-6 text-neutral-600">{post.description}</p>
        <p className="mt-auto pt-5 text-[13px] text-neutral-500">
          <time dateTime={post.date}>{formatPostDate(post.date)}</time> · {post.readingMinutes} min read
        </p>
      </div>
    </Link>
  );
}

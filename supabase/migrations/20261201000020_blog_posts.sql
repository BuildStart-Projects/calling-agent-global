-- Blog posts written by the marketing agent through the `blog-api` Edge Function (service role only).
-- The website reads published posts with the anon key. File-based posts in frontend/content/blog still work too.
create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  title text not null check (length(title) between 10 and 120),
  description text not null check (length(description) between 50 and 300),
  author text not null default 'BuildStart team' check (length(author) between 2 and 80),
  tags text[] not null default '{}' check (cardinality(tags) <= 5),
  body_md text not null check (length(body_md) between 300 and 60000),
  html text not null,
  toc jsonb not null default '[]',
  reading_minutes int not null default 1,
  cover_path text not null,
  cover_url text not null,
  cover_alt text not null check (length(cover_alt) between 5 and 200),
  cover_width int not null,
  cover_height int not null,
  status text not null default 'published' check (status in ('draft', 'published')),
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists blog_posts_published_idx on public.blog_posts (published_at desc) where status = 'published';

alter table public.blog_posts enable row level security;

-- Anyone can read published posts. Writes only happen with the service role (blog-api), which bypasses RLS.
drop policy if exists "published posts are public" on public.blog_posts;
create policy "published posts are public" on public.blog_posts for select to anon, authenticated using (status = 'published');

revoke all on public.blog_posts from anon, authenticated;
grant select (id, slug, title, description, author, tags, html, toc, reading_minutes, cover_url, cover_alt, cover_width, cover_height, status, published_at, updated_at)
  on public.blog_posts to anon, authenticated;

-- Public cover images (2 MB max, web image formats only).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog-covers', 'blog-covers', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

# Landing page redesign + blog: plan

Scope: `frontend/` only (Vite + React 18 + Tailwind + react-router). No auth, signup URL, pricing number or plan
feature changes. Pricing keeps reading `plans` / `topup_packs` from Supabase exactly as today.

## Positioning (what the first screen must say, in order)
1. It answers WhatsApp **calls** (not only chats) and can **make** calls as a campaign.
2. No Meta verification: scan a QR code and you're connected.
3. Live in under 5 minutes (`SETUP_TIME` constant, `src/config/marketing.ts`).

## Design system (marketing pages only)
- One family: Inter for headings and body (`.marketing` scope overrides the app's Geist headings). Headline tracking −0.02em to −0.03em; sizes vary by importance (h1 56/40, section h2 40/30, sub h2 28/24, h3 18).
- Color: neutrals (`neutral-950 … neutral-50`), one accent = brand green (`primary`, #17822B, 4.9:1 on white) for primary buttons, key states and small highlights. No gradients, glows, blobs or sparkle icons.
- Depth: 1px `neutral-200` borders. Radius scale 8 / 12 / 16px (`rounded-m-sm|md|lg`). Shadow (`shadow-mock`) only on floating product mockups.
- Motion: CSS only (tailwindcss-animate), 150–300ms fade/slide, the hero loop. Global `prefers-reduced-motion` rule already neutralises animation; the hero loop and campaign ticker also stop and show their final state.
- Framer Motion is not used on marketing pages (smaller landing chunk).

## Sections (top → bottom) and layout
| # | Section | Layout | Product UI shown |
|---|---------|--------|------------------|
| 1 | Nav (sticky, white, border on scroll, slide-down mobile menu) | bar | — |
| 2 | Hero | split, left-aligned copy / phone right (stacks below on mobile) | HTML/CSS WhatsApp phone: call loop (incoming → answered → transcript → booking confirmed) + "Calls \| Messages" segmented toggle |
| 3 | Built for | plain inline text row with small icons | — |
| 4 | Hear it (`#demo`) | asymmetric 5/7 grid, copy left | 3 audio players with progress, synced expandable transcripts |
| 5 | Calls, both directions (`#features`, `#campaigns`) | two alternating split halves + small "most bots only do text" aside | Inbound call log (duration, Booked/Order/Lead/Handoff tags, summaries); campaign dashboard (progress 64/100, live per-contact statuses) with 4 clickable segment chips |
| 6 | No Meta verification | full-width two-column comparison on neutral band | the BuildStart column shows the QR step |
| 7 | Setup in under 5 minutes (`#how`) | left heading + horizontal timeline (vertical on mobile) | setup-AI chat, voice picker with play buttons, QR panel, "live" status |
| 8 | Everything else | bento grid (mixed 4/2 spans) | bookings week view, order summary; small tiles text-only |
| 9 | Social proof | renders only if `src/config/socialProof.ts` has data (empty now, TODO) | — |
| 10 | Pricing (`#pricing`) | centered heading (one of max two centered sections) | restyled cards, "What's a credit?" tooltip (TODO text), top-up note |
| 11 | From the blog | heading row with "Read all posts →"; 3 cards | hidden when there are no published posts |
| 12 | FAQ (`#faq`) | split: heading left, accordion right | accessible accordion (button + aria-expanded), FAQPage JSON-LD |
| 13 | Final CTA | calm dark band (the only dark section) | — |
| 14 | Footer | 4 columns + copyright | — |

## Components (as built; new unless noted)
- `src/config/marketing.ts`: `SETUP_TIME` (the one place "under 5 minutes" is written) + site meta, also read by the build for index.html.
- `src/config/faq.ts` (FAQ + FAQPage JSON-LD source), `src/config/seo.ts` (JSON-LD builders), `src/config/socialProof.ts` (empty, TODO), `src/config/demoCalls.ts` (audio demos, TODO).
- `src/features/marketing/`
  - `Shell.tsx`: sticky nav, slide-down mobile menu, footer, hash scrolling (`MarketingShell`)
  - `Hero.tsx` (+ `BuiltFor`), `HeroPhone.tsx` (call/chat loops, Calls | Messages tabs)
  - `CallDemos.tsx` (audio players with seekable waveform + synced transcript)
  - `CallsBothWays.tsx` (inbound call log with outcome filters; campaign dashboard with 4 segment chips)
  - `NoVerification.tsx`, `SetupTimeline.tsx`, `FeatureBento.tsx`, `FakeQr.tsx` (non-scannable QR illustration)
  - `MarketingPricing.tsx` (same data/CTAs as in-app `PricingCards`, which is untouched)
  - `LowerSections.tsx` (SocialProof, BlogTeaser, Faq, FinalCta)
  - `ui.tsx` (SectionLink, Reveal), `styles.ts` (buttons), `hooks.ts` (reduced motion, in-view), `usePageMeta.ts`
- `src/pages/public/LandingPage.tsx` (rewritten), `BlogIndexPage.tsx`, `BlogPostPage.tsx`; `src/features/blog/{types,posts}.ts`, `PostCard.tsx`
- `src/prerender.tsx` + `src/main.tsx`: build-time landing snapshot, swapped for the live app once it mounts (see below).
- `src/app/App.tsx`: `/blog`, `/blog/:slug` routes; `AppLayout` now lazy (keeps the app shell and framer-motion off the landing page).
- `vite.config.ts`: `plugins/site.ts`, function-form `manualChunks`. `index.html`: head filled at build, non-blocking fonts.
- `tailwind.config.ts`: radius scale + `shadow-mock`. `vercel.json`: blog rewrites, `audio/` and RSS excluded from the SPA rewrite.
- `src/pages/app/DashboardPage.tsx`: "Takes about 10 minutes" → `SETUP_TIME`.

## Performance: landing snapshot
The build renders `LandingPage` with Vite's SSR loader and writes it into `dist/index.html` inside `[data-prerendered]`.
On `/`, `main.tsx` renders the live app into a hidden container and swaps it in from `LandingPage`'s layout effect
(before paint, identical markup, so nothing visibly changes); every other route discards the snapshot immediately.

## Blog architecture
- Content: `frontend/content/blog/*.mdx`, frontmatter `title, description, date, updated?, author, tags, cover?, draft`.
  Bodies are Markdown (MDX files without JSX components; there's no MDX runtime to keep the bundle small).
- Build-time Vite plugin `frontend/plugins/site.ts` (uses `marked`, a dev dependency only):
  - transforms `*.mdx` into JS modules: `?meta` → frontmatter + reading time + slug; default → also `html` and `toc`. No Markdown parser ships to the browser.
  - drafts: shown in `vite dev`; in production builds their body is stripped and they're filtered out everywhere.
  - emits `blog/rss.xml`, adds `/blog` + published posts to `sitemap.xml`, and writes `blog/index.html` and `blog/<slug>/index.html` copies of the app shell with the right `<title>`, description, canonical, Open Graph and Article JSON-LD so link previews and crawlers see correct metadata without running JS.
- Client: `posts.ts` uses `import.meta.glob(..., { query: "?meta", eager: true })` for the list and a lazy glob for bodies.
- `/blog`: newest first, tag filter (`?tag=`), pagination after 12 (`?page=`), same card as the homepage section.
- `/blog/:slug`: prose ≤ 68ch, title/date/reading time/author, TOC when the post has ≥ 4 sections, related posts by tag, soft CTA box.
- OG images: Vite SPA has no runtime image generation, so posts use `cover` when set, else `/brand/og-image.png` (TODO noted).
- Seeds (all `draft: true`, "DRAFT – needs founder review before publishing"): QR connect without Meta verification; outbound call campaigns; Business API vs QR connect.

## Verification
`npm run typecheck`, `npm run lint`, `npm run build`; headless Chrome screenshots at 375/768/1024/1280/1440; link check of anchors, CTAs, blog links, footer; Lighthouse (mobile); grep for "10 minutes", lorem ipsum and leftover placeholders.

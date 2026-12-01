// Build-time render of public pages into static HTML (see plugins/site.ts and src/main.tsx).
// The static snapshot paints (and is crawlable) before any JavaScript runs; React then swaps in its own identical tree.
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import LandingPage from "@/pages/public/LandingPage";
import BlogIndexPage from "@/pages/public/BlogIndexPage";
import BlogPostPage from "@/pages/public/BlogPostPage";

export function render(url: string): string {
  const queryClient = new QueryClient();
  return renderToString(
    <QueryClientProvider client={queryClient}>
      <StaticRouter location={url}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/blog" element={<BlogIndexPage />} />
          <Route path="/blog/:slug" element={<BlogPostPage />} />
        </Routes>
      </StaticRouter>
    </QueryClientProvider>,
  );
}

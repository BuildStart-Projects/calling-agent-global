// Build-time render of the landing page into dist/index.html (see plugins/site.ts and src/main.tsx).
// The static snapshot paints before any JavaScript runs; React then swaps in its own identical tree.
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import LandingPage from "@/pages/public/LandingPage";

export function render(): string {
  const queryClient = new QueryClient();
  return renderToString(
    <QueryClientProvider client={queryClient}>
      <StaticRouter location="/">
        <LandingPage />
      </StaticRouter>
    </QueryClientProvider>,
  );
}

// JSON-LD builders shared by the build plugin (static <head> per page) and the client (usePageMeta on navigation).
// Keep free of browser APIs and `import.meta.env`.
import { FAQ } from "./faq";
import { SITE_META } from "./marketing";
import type { PostMeta } from "../features/blog/types";

export const BLOG_META = {
  title: "Blog · BuildStart",
  description: "Practical guides on WhatsApp calls, messages and call campaigns for small businesses.",
} as const;

export const absUrl = (site: string, p?: string) => (!p ? `${site}/brand/og-image.png` : /^https?:/.test(p) ? p : `${site}${p}`);

export function homeJsonLd(site: string): object[] {
  return [
    {
      "@context": "https://schema.org", "@type": "SoftwareApplication", name: "BuildStart", applicationCategory: "BusinessApplication",
      operatingSystem: "Web", url: `${site}/`, description: SITE_META.description,
      offers: { "@type": "AggregateOffer", priceCurrency: "USD", lowPrice: "0", highPrice: "49" },
      publisher: { "@type": "Organization", name: "BuildStart (Pvt) Ltd", email: "hello@buildstart.io" },
    },
    {
      "@context": "https://schema.org", "@type": "FAQPage",
      // Placeholder (TODO) answers stay out of structured data until they're written.
      mainEntity: FAQ.filter((f) => !f.todo).map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
  ];
}

export function blogJsonLd(site: string): object[] {
  return [{ "@context": "https://schema.org", "@type": "Blog", name: "BuildStart blog", url: `${site}/blog` }];
}

export function postJsonLd(site: string, p: PostMeta): object[] {
  const url = `${site}/blog/${p.slug}`;
  return [{
    "@context": "https://schema.org", "@type": "Article", headline: p.title, description: p.description,
    datePublished: p.date, dateModified: p.updated ?? p.date, author: { "@type": "Person", name: p.author },
    image: absUrl(site, p.cover), mainEntityOfPage: url,
    publisher: { "@type": "Organization", name: "BuildStart", logo: { "@type": "ImageObject", url: `${site}/brand/icon-512.png` } },
  }];
}

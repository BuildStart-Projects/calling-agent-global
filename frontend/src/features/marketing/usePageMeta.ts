import { useEffect } from "react";
import { COMPANY } from "@/config/company";
import { DEFAULT_SITE_URL } from "@/config/marketing";
import { absUrl } from "@/config/seo";

export const siteOrigin = () => COMPANY.siteUrl || DEFAULT_SITE_URL;

type Meta = {
  title: string;
  description: string;
  /** Path, e.g. "/blog/my-post". */
  path: string;
  ogTitle?: string;
  ogDescription?: string;
  image?: string;
  type?: "website" | "article";
  jsonLd?: object[];
};

function setMeta(attr: "name" | "property", key: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = value;
}

/**
 * Keeps <head> in sync on client-side navigation. The build writes the same tags into each page's static HTML
 * (plugins/site.ts), so crawlers and link previews get them without running JS.
 */
export function usePageMeta(m: Meta) {
  const ld = JSON.stringify(m.jsonLd ?? []);
  useEffect(() => {
    const site = siteOrigin();
    const url = `${site}${m.path === "/" ? "/" : m.path}`;
    document.title = m.title;
    setMeta("name", "description", m.description);
    setMeta("property", "og:type", m.type ?? "website");
    setMeta("property", "og:url", url);
    setMeta("property", "og:title", m.ogTitle ?? m.title);
    setMeta("property", "og:description", m.ogDescription ?? m.description);
    setMeta("property", "og:image", absUrl(site, m.image));
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = url;
    document.head.querySelectorAll('script[type="application/ld+json"]').forEach((s) => s.remove());
    for (const o of JSON.parse(ld) as object[]) {
      const s = document.createElement("script");
      s.type = "application/ld+json";
      s.textContent = JSON.stringify(o);
      document.head.appendChild(s);
    }
  }, [m.title, m.description, m.path, m.ogTitle, m.ogDescription, m.image, m.type, ld]);
}

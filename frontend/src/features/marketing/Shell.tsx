// Nav + footer shared by the landing page and the blog.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, X } from "lucide-react";
import { COMPANY } from "@/config/company";
import { cn } from "@/lib/utils";
import { SectionLink } from "./ui";
import { btn } from "./styles";
import { ChristmasBar } from "./Christmas";

type NavItem = { label: string; hash?: string; to?: string };
const NAV: NavItem[] = [
  { label: "Features", hash: "features" },
  { label: "How it works", hash: "how" },
  { label: "Pricing", hash: "pricing" },
  { label: "Blog", to: "/blog" },
  { label: "FAQ", hash: "faq" },
];

function NavLinkItem({ item, className, onClick }: { item: NavItem; className: string; onClick?: () => void }) {
  if (item.to) return <Link to={item.to} className={className} onClick={onClick}>{item.label}</Link>;
  return <SectionLink hash={item.hash!} className={className} onClick={onClick}>{item.label}</SectionLink>;
}

export function Wordmark({ className }: { className?: string }) {
  return <img src="/brand/wordmark-light-tight.png" alt="BuildStart" width={115} height={25} className={cn("h-[25px] w-auto", className)} draggable={false} />;
}

function SiteNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className={cn("sticky top-0 z-50 border-b bg-white transition-colors duration-200", scrolled || open ? "border-neutral-200" : "border-transparent")}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-6 px-5 sm:px-8 lg:gap-8">
        <Link to="/" aria-label="BuildStart home" className="shrink-0"><Wordmark /></Link>
        <nav aria-label="Main" className="hidden items-center gap-5 whitespace-nowrap text-sm text-neutral-600 md:flex lg:gap-7">
          {NAV.map((item) => <NavLinkItem key={item.label} item={item} className="transition-colors hover:text-neutral-950" />)}
        </nav>
        <div className="ml-auto hidden items-center gap-2 whitespace-nowrap md:flex">
          <Link to="/login" className={cn(btn.md, "inline-flex items-center rounded-m-sm text-sm font-medium text-neutral-700 hover:text-neutral-950")} data-cta="nav-login">Log in</Link>
          <Link to="/signup" className={cn(btn.primary, btn.md)} data-cta="nav-signup">Start free</Link>
        </div>
        <button
          type="button"
          className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-m-sm text-neutral-700 hover:bg-neutral-100 md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      <div id="mobile-menu" className={cn("grid transition-[grid-template-rows] duration-200 ease-out md:hidden", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} hidden={!open}>
        <div className="overflow-hidden">
          <nav aria-label="Mobile" className="flex flex-col px-5 pb-5 pt-1">
            {NAV.map((item) => (
              <NavLinkItem key={item.label} item={item} onClick={() => setOpen(false)} className="border-b border-neutral-100 py-3 text-[15px] text-neutral-800" />
            ))}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Link to="/login" className={cn(btn.secondary, btn.md)} data-cta="nav-login-mobile">Log in</Link>
              <Link to="/signup" className={cn(btn.primary, btn.md)} data-cta="nav-signup-mobile">Start free</Link>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}

function SiteFooter() {
  const wa = COMPANY.whatsappNumber.replace(/\D/g, "");
  const link = "text-neutral-600 transition-colors hover:text-neutral-950";
  return (
    <footer className="border-t border-neutral-200 bg-white">
      <div className="mx-auto grid max-w-[1200px] grid-cols-2 gap-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-1">
          <Wordmark />
          <p className="mt-4 max-w-[30ch] text-sm leading-6 text-neutral-500">An AI agent for your WhatsApp calls and messages.</p>
        </div>
        <FooterCol title="Product">
          <SectionLink hash="features" className={link}>Features</SectionLink>
          <SectionLink hash="pricing" className={link}>Pricing</SectionLink>
          <SectionLink hash="campaigns" className={link}>Campaigns</SectionLink>
        </FooterCol>
        <FooterCol title="Resources">
          <Link to="/blog" className={link}>Blog</Link>
          <SectionLink hash="faq" className={link}>FAQ</SectionLink>
        </FooterCol>
        <FooterCol title="Company">
          <a href={`mailto:${COMPANY.email}`} className={link}>Contact</a>
          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className={link} data-cta="footer-whatsapp">WhatsApp us</a>}
        </FooterCol>
        <FooterCol title="Legal">
          <Link to="/terms" className={link}>Terms</Link>
          <Link to="/privacy" className={link}>Privacy</Link>
        </FooterCol>
      </div>
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <p className="border-t border-neutral-100 py-6 text-[13px] text-neutral-500">© {new Date().getFullYear()} {COMPANY.legalName} · {COMPANY.country}</p>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-[13px] font-medium text-neutral-950">{title}</h2>
      <div className="mt-3 flex flex-col gap-2.5 text-sm">{children}</div>
    </div>
  );
}

/** Scrolls to `#hash` after navigation (e.g. /#pricing from the blog), retrying while lazy sections render. */
function useHashScroll() {
  const { pathname, hash } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    const initial = first.current;
    first.current = false;
    // On first load the browser already handled the position; only reset when navigating between pages.
    if (!hash) { if (!initial) window.scrollTo(0, 0); return; }
    let tries = 0;
    const id = decodeURIComponent(hash.slice(1));
    const t = window.setInterval(() => {
      const el = document.getElementById(id);
      if (el || ++tries > 20) {
        window.clearInterval(t);
        el?.scrollIntoView({ block: "start" });
        // Data-driven sections above (e.g. pricing) can still settle; correct once if the target moved.
        if (el) window.setTimeout(() => { if (Math.abs(el.getBoundingClientRect().top - 80) > 8) el.scrollIntoView({ block: "start" }); }, 700);
      }
    }, 50);
    return () => window.clearInterval(t);
  }, [pathname, hash]);
}

export function MarketingShell({ children }: { children: ReactNode }) {
  useHashScroll();
  return (
    <div className="marketing min-h-dvh bg-white text-neutral-950 antialiased">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-m-sm focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow-mock">
        Skip to content
      </a>
      <ChristmasBar />
      <SiteNav />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}

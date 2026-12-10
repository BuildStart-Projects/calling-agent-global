// Social proof, blog teaser, FAQ and the final call to action.
import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Plus } from "lucide-react";
import { COMPANY } from "@/config/company";
import { FAQ } from "@/config/faq";
import { SETUP_TIME } from "@/config/marketing";
import { CUSTOMER_LOGOS, TESTIMONIALS } from "@/config/socialProof";
import { PostCard } from "@/features/blog/PostCard";
import { useBlogPosts } from "@/features/blog/posts";
import { cn } from "@/lib/utils";
import { btn } from "./styles";
import { useChristmasOffers } from "./useChristmas";
import { OFFER_ENDS_LABEL, REGULAR_FROM_LABEL } from "@/config/christmas";
import { formatMoney } from "@/lib/format";
import { Reveal } from "./ui";

/** Renders nothing until real testimonials/logos are added to src/config/socialProof.ts. */
export function SocialProof() {
  if (!TESTIMONIALS.length && !CUSTOMER_LOGOS.length) return null;
  return (
    <section aria-labelledby="proof-title" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-24">
      <h2 id="proof-title" className="text-[28px] font-semibold leading-tight sm:text-[34px]">From businesses using it</h2>
      {CUSTOMER_LOGOS.length > 0 && (
        <ul className="mt-10 flex flex-wrap items-center gap-x-10 gap-y-6">
          {CUSTOMER_LOGOS.map((l) => <li key={l.name}><img src={l.src} alt={l.name} loading="lazy" className="h-7 w-auto opacity-70 grayscale" /></li>)}
        </ul>
      )}
      {TESTIMONIALS.length > 0 && (
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {TESTIMONIALS.map((t) => (
            <figure key={t.name} className="flex flex-col rounded-m-lg border border-neutral-200 p-6">
              <blockquote className="flex-1 text-[15px] leading-7 text-neutral-800">“{t.quote}”</blockquote>
              <figcaption className="mt-6 flex items-center gap-3 text-sm">
                {t.photo && <img src={t.photo} alt="" loading="lazy" width={36} height={36} className="h-9 w-9 rounded-full object-cover" />}
                <span><span className="block font-medium text-neutral-950">{t.name}</span><span className="text-neutral-500">{t.role}</span></span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}

/** Three latest published posts. Hidden when there are none. */
export function BlogTeaser() {
  const latest = useBlogPosts().slice(0, 3);
  if (!latest.length) return null;
  return (
    <section aria-labelledby="blog-title" className="border-t border-neutral-200">
      <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-24">
        <div className="flex items-end justify-between gap-6">
          <h2 id="blog-title" className="text-[28px] font-semibold leading-tight sm:text-[34px]">From the blog</h2>
          <Link to="/blog" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-neutral-700 hover:text-neutral-950" data-cta="blog-all">
            Read all posts <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {latest.map((p, i) => <Reveal key={p.slug} from="scale" delay={i * 120}><PostCard post={p} /></Reveal>)}
        </div>
      </div>
    </section>
  );
}

export function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  const base = useId();
  const xmas = useChristmasOffers();
  const offers = Object.values(xmas.byKey);
  // While the Christmas offer runs, its terms are the first question (not in the FAQPage JSON-LD).
  const items = offers.length ? [{
    q: "How does the Christmas offer work?",
    a: `Subscribe by ${OFFER_ENDS_LABEL} and you pay ${offers.map((o) => `${formatMoney(o.price, o.currency)} a month for ${o.name} (regular price ${formatMoney(o.regular, o.currency)} from ${REGULAR_FROM_LABEL}, ${o.percent}% less)`).join(" or ")}. ` +
      "You keep the Christmas price for as long as your subscription stays active. The Free plan is unchanged, and you can cancel anytime.",
  }, ...FAQ] : FAQ;
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t border-neutral-200 bg-neutral-50/60">
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16 lg:py-28">
        <Reveal from="left">
          <h2 id="faq-title" className="text-[28px] font-semibold leading-tight sm:text-[34px]">Questions</h2>
          <p className="mt-4 max-w-[36ch] text-[15px] leading-6 text-neutral-600">
            Something we didn't cover? Email{" "}
            <a href={`mailto:${COMPANY.email}`} className="font-medium text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900">{COMPANY.email}</a>{" "}
            and we'll get back to you.
          </p>
        </Reveal>
        <Reveal from="right" delay={100} className="divide-y divide-neutral-200 border-y border-neutral-200">
          {items.map((f, i) => {
            const isOpen = open === i;
            const btnId = `${base}-q${i}`;
            const panelId = `${base}-a${i}`;
            return (
              <div key={f.q}>
                <h3>
                  <button
                    id={btnId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="flex w-full items-center justify-between gap-6 py-5 text-left text-[16px] font-medium text-neutral-950 hover:text-neutral-700"
                  >
                    {f.q}
                    <Plus className={cn("h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-200", isOpen && "rotate-45")} aria-hidden />
                  </button>
                </h3>
                <div id={panelId} role="region" aria-labelledby={btnId} hidden={!isOpen} className="pb-6 pr-10 text-[15px] leading-7 text-neutral-600">
                  {f.a}
                  {f.link && (
                    <> <Link to={f.link.href} className="font-medium text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900">{f.link.label}</Link>.</>
                  )}
                </div>
              </div>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="bg-neutral-950 text-white">
      <Reveal from="scale" className="mx-auto flex max-w-[1200px] flex-col gap-8 px-5 py-16 sm:px-8 md:flex-row md:items-center md:justify-between lg:py-20">
        <div>
          <h2 id="cta-title" className="text-[30px] font-semibold leading-tight sm:text-[38px]">Never miss a WhatsApp call again</h2>
          <p className="mt-3 text-[15px] text-neutral-400">Live in {SETUP_TIME} · No Meta verification</p>
        </div>
        <Link to="/signup" className={cn(btn.onDark, btn.lg, "shrink-0")} data-cta="final-cta">Create your agent free</Link>
      </Reveal>
    </section>
  );
}

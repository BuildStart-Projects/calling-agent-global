// Landing-page pricing. Same data, plans, features and signup links as the in-app PricingCards
// (usePublicPricing → plans/topup_packs tables); only the styling differs.
import { Link } from "react-router-dom";
import { Check, HelpCircle, Minus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { usePublicPricing } from "@/features/billing/usePublicPricing";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { btn } from "./styles";
import { Reveal } from "./ui";

// TODO(founder): replace with the exact conversion (e.g. "1 credit ≈ X call minutes or Y message replies"). Don't guess.
const CREDIT_EXPLAINER = "Credits are how usage is counted. Calls, messages and other AI work use credits, and your Usage page shows how many each agent used.";

function CreditHelp() {
  return (
    <Popover>
      <PopoverTrigger className="inline-flex items-center gap-1 rounded-[4px] text-[13px] text-neutral-500 underline decoration-neutral-300 underline-offset-4 hover:text-neutral-800" data-cta="pricing-credit-help">
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />What's a credit?
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 rounded-m-md text-[13px] leading-5 text-neutral-700">{CREDIT_EXPLAINER}</PopoverContent>
    </Popover>
  );
}

export function MarketingPricing() {
  const { data, isLoading, isError } = usePublicPricing();

  return (
    <section id="pricing" aria-labelledby="pricing-title" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
      <Reveal className="mx-auto max-w-[720px] text-center">
        <h2 id="pricing-title" className="text-[30px] font-semibold leading-tight sm:text-[40px]">Start free. Upgrade when you're busy.</h2>
        <p className="mt-4 text-[17px] leading-7 text-neutral-600">Monthly plans with credits included. Cancel anytime.</p>
      </Reveal>

      {/* Reserve the loaded height per breakpoint so the page below doesn't shift when plans arrive. */}
      <div className="mt-14 min-h-[1720px] md:min-h-[770px] lg:min-h-[666px] xl:min-h-[620px]">
        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-3" aria-busy="true" aria-label="Loading plans">
            {[0, 1, 2].map((i) => <div key={i} className="h-[540px] animate-pulse rounded-m-lg border border-neutral-200 bg-neutral-50" />)}
          </div>
        ) : isError || !data ? (
          <p className="text-center text-sm text-neutral-500">Pricing is temporarily unavailable. Please refresh in a moment.</p>
        ) : (
          <TooltipProvider delayDuration={150}>
            <div className="grid gap-4 md:grid-cols-3">
              {data.plans.map((plan, i) => {
                const featured = Boolean(plan.badge);
                return (
                  <Reveal key={plan.id} from="scale" delay={i * 120} className={cn("relative flex flex-col rounded-m-lg border bg-white p-6 transition-shadow duration-300 hover:shadow-mock sm:p-7", featured ? "border-neutral-900" : "border-neutral-200")}>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-[17px] font-medium text-neutral-950">{plan.name}</h3>
                      {plan.badge && <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[12px] font-medium text-neutral-700">{plan.badge}</span>}
                    </div>
                    {plan.tagline && <p className="mt-1.5 text-sm leading-6 text-neutral-500">{plan.tagline}</p>}
                    <p className="mt-6 flex items-baseline gap-1.5">
                      <span className="text-[40px] font-semibold leading-none tracking-tight tabular text-neutral-950">
                        {plan.price_minor === 0 ? "Free" : formatMoney(plan.price_minor, plan.currency)}
                      </span>
                      {plan.price_minor > 0 && <span className="text-sm text-neutral-500">/ month</span>}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-[14px] font-medium text-neutral-900">{plan.monthly_credits.toLocaleString()} credits / month</span>
                      <CreditHelp />
                    </div>
                    <ul className="mt-6 flex-1 space-y-2.5 border-t border-neutral-100 pt-6 text-[14px]">
                      {(plan.features ?? []).map((f) => {
                        const row = (
                          <li key={f.label} className={cn("flex items-start gap-2.5", f.included ? "text-neutral-700" : "text-neutral-500")}>
                            {f.included ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /> : <Minus className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
                            <span className={cn(f.highlight && "font-medium text-neutral-950")}>
                              {f.label}{!f.included && <span className="sr-only"> (not included)</span>}
                            </span>
                          </li>
                        );
                        return f.tooltip ? (
                          <Tooltip key={f.label}>
                            <TooltipTrigger asChild>{row}</TooltipTrigger>
                            <TooltipContent>{f.tooltip}</TooltipContent>
                          </Tooltip>
                        ) : row;
                      })}
                    </ul>
                    <Link
                      to={`/signup?plan=${plan.key}`}
                      className={cn(featured ? btn.primary : cn(btn.primary, "bg-neutral-900 hover:bg-neutral-800"), btn.md, "mt-8 w-full")}
                      data-cta={`pricing-${plan.key}`}
                    >
                      {plan.cta_label ?? (plan.price_minor === 0 ? "Start free" : `Get ${plan.name}`)}
                    </Link>
                  </Reveal>
                );
              })}
            </div>
            {data.packs.length > 0 && (
              <div className="mt-6 flex flex-col gap-1 rounded-m-lg border border-neutral-200 px-6 py-5 text-sm sm:flex-row sm:items-center sm:gap-4">
                <p className="font-medium text-neutral-950">On Pro or Enterprise, top up anytime.</p>
                <p className="text-neutral-600">
                  {data.packs.map((p) => `${p.credits} credits for ${formatMoney(p.price_minor, p.currency)}`).join(" · ")}
                  . Top-up credits stay valid for {Math.round((data.packs[0]?.validity_days ?? 365) / 30)} months.
                </p>
              </div>
            )}
          </TooltipProvider>
        )}
      </div>
    </section>
  );
}

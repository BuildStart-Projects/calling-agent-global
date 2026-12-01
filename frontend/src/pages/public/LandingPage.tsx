import { SITE_META } from "@/config/marketing";
import { homeJsonLd } from "@/config/seo";
import { MarketingShell } from "@/features/marketing/Shell";
import { BuiltFor, Hero } from "@/features/marketing/Hero";
import { CallDemos } from "@/features/marketing/CallDemos";
import { CallsBothWays } from "@/features/marketing/CallsBothWays";
import { NoVerification } from "@/features/marketing/NoVerification";
import { SetupTimeline } from "@/features/marketing/SetupTimeline";
import { FeatureBento } from "@/features/marketing/FeatureBento";
import { MarketingPricing } from "@/features/marketing/MarketingPricing";
import { BlogTeaser, Faq, FinalCta, SocialProof } from "@/features/marketing/LowerSections";
import { siteOrigin, usePageMeta } from "@/features/marketing/usePageMeta";
import { usePageReady } from "@/features/marketing/pageReady";

export default function LandingPage() {
  usePageMeta({
    title: SITE_META.title,
    description: SITE_META.description,
    ogTitle: SITE_META.ogTitle,
    ogDescription: SITE_META.ogDescription,
    path: "/",
    jsonLd: homeJsonLd(siteOrigin()),
  });

  usePageReady();

  return (
    <MarketingShell>
      <Hero />
      <BuiltFor />
      <CallDemos />
      <CallsBothWays />
      <NoVerification />
      <SetupTimeline />
      <FeatureBento />
      <SocialProof />
      <MarketingPricing />
      <BlogTeaser />
      <Faq />
      <FinalCta />
    </MarketingShell>
  );
}

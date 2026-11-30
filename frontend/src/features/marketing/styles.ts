// Button styles for marketing pages (one accent: the brand green; neutrals for everything else).
import { cn } from "@/lib/utils";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-m-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2";

export const btn = {
  primary: cn(base, "bg-primary text-white hover:bg-[#136d24]"),
  secondary: cn(base, "border border-neutral-300 bg-white text-neutral-900 hover:border-neutral-400 hover:bg-neutral-50"),
  onDark: cn(base, "bg-white text-neutral-950 hover:bg-neutral-200 focus-visible:ring-offset-neutral-950"),
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-5 text-[15px]",
};

// Small building blocks for marketing pages: section anchors and fade-in on scroll.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";



/** Link to a landing-page section that works from any page (plain hash on "/", router link elsewhere). */
export function SectionLink({ hash, className, style, children, onClick, ...rest }: { hash: string; className?: string; style?: CSSProperties; children: ReactNode; onClick?: () => void } & Record<`data-${string}`, string>) {
  const { pathname } = useLocation();
  if (pathname === "/") return <a href={`#${hash}`} className={className} style={style} onClick={onClick} {...rest}>{children}</a>;
  return <Link to={`/#${hash}`} className={className} style={style} onClick={onClick} {...rest}>{children}</Link>;
}

/** Fades content in once when it scrolls into view (CSS transition; reduced motion makes it instant). */
const HIDDEN = {
  up: "translate-y-10 opacity-0",
  left: "-translate-x-10 opacity-0",
  right: "translate-x-10 opacity-0",
  scale: "translate-y-6 scale-[0.96] opacity-0",
} as const;

export function Reveal({ children, className, delay = 0, as: Tag = "div", from = "up" }: { children: ReactNode; className?: string; delay?: number; as?: "div" | "li"; from?: keyof typeof HIDDEN }) {
  const ref = useRef<HTMLDivElement & HTMLLIElement>(null);
  // Visible in the build-time snapshot (no JS there); hidden until in view once the live app renders.
  const [shown, setShown] = useState(typeof window === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShown(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { rootMargin: "0px 0px -80px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag
      ref={ref}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={cn("transition-[opacity,transform] duration-700 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] will-change-transform", shown ? "translate-x-0 translate-y-0 scale-100 opacity-100" : HIDDEN[from], className)}
    >
      {children}
    </Tag>
  );
}

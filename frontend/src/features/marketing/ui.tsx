// Small building blocks for marketing pages: section anchors and fade-in on scroll.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";



/** Link to a landing-page section that works from any page (plain hash on "/", router link elsewhere). */
export function SectionLink({ hash, className, children, onClick, ...rest }: { hash: string; className?: string; children: ReactNode; onClick?: () => void } & Record<`data-${string}`, string>) {
  const { pathname } = useLocation();
  if (pathname === "/") return <a href={`#${hash}`} className={className} onClick={onClick} {...rest}>{children}</a>;
  return <Link to={`/#${hash}`} className={className} onClick={onClick} {...rest}>{children}</Link>;
}

/** Fades content in once when it scrolls into view (CSS transition; reduced motion makes it instant). */
export function Reveal({ children, className, delay = 0, as: Tag = "div" }: { children: ReactNode; className?: string; delay?: number; as?: "div" | "li" }) {
  const ref = useRef<HTMLDivElement & HTMLLIElement>(null);
  // Visible in the build-time snapshot (no JS there); hidden until in view once the live app renders.
  const [shown, setShown] = useState(typeof window === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShown(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { rootMargin: "0px 0px -60px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag
      ref={ref}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={cn("transition-[opacity,transform] duration-300 ease-out", shown ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0", className)}
    >
      {children}
    </Tag>
  );
}

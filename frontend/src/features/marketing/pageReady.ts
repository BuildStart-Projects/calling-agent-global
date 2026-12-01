import { useLayoutEffect } from "react";

/** Tells main.tsx the live page has rendered, so it can replace the build-time snapshot before the browser paints. */
export function usePageReady(ready = true) {
  // useLayoutEffect is a no-op (with a warning) on the server; the snapshot render never needs it.
  const useIso = typeof window === "undefined" ? () => undefined : useLayoutEffect;
  useIso(() => { if (ready) window.dispatchEvent(new Event("bs:page-ready")); }, [ready]);
}

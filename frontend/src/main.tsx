import { createRoot } from "react-dom/client";
import App from "@/app/App";
import "@/styles/index.css";
import { reloadForNewBuild } from "@/lib/staleBuild";

// Vite fires this when a lazily loaded chunk (or its CSS) can't be fetched, e.g. after a new deploy.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

const root = document.getElementById("root")!;
const snapshot = root.querySelector<HTMLElement>("[data-prerendered]");

const normalise = (p: string) => p.replace(/\/+$/, "") || "/";

if (snapshot && normalise(snapshot.dataset.prerendered || "/") === normalise(window.location.pathname)) {
  // Public pages ship a build-time snapshot so they paint (and are crawlable) before JS runs. Render the live
  // app in a hidden container and swap it in once the page has mounted (or after a safety timeout).
  const live = document.createElement("div");
  live.hidden = true;
  root.appendChild(live);
  let swapped = false;
  const swap = () => {
    if (swapped) return;
    swapped = true;
    snapshot.remove();
    live.dataset.swapped = ""; // the snapshot already played the hero intro; don't replay it
    live.hidden = false;
  };
  window.addEventListener("bs:page-ready", swap, { once: true });
  window.setTimeout(swap, 10_000);
  createRoot(live).render(<App />);
} else {
  snapshot?.remove();
  createRoot(root).render(<App />);
}

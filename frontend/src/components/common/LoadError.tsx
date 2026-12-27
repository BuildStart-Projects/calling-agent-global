import { CloudOff, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shown instead of a page or a part of it that couldn't be loaded, so nobody waits for something that won't come. */
export function LoadError({ what = "this", onRetry, className }: { what?: string; onRetry: () => void; className?: string }) {
  return (
    <div role="alert" className={cn("flex flex-col items-center rounded-2xl border border-dashed px-6 py-12 text-center", className)}>
      <CloudOff className="h-6 w-6 text-muted-foreground" />
      <p className="mt-3 font-medium">Couldn't load {what}</p>
      <p className="mt-1 text-sm text-muted-foreground">{navigator.onLine ? "Something went wrong on our side. Try again in a moment. Nothing you saved is lost." : "You seem to be offline. Check your connection and try again. Nothing you saved is lost."}</p>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Try again</Button>
    </div>
  );
}

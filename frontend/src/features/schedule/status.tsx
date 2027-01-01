import { cn } from "@/lib/utils";
import type { NumberStatus } from "./api";

const STATUS: Record<NumberStatus, [string, string]> = {
  waiting: ["Waiting", "bg-info/10 text-info"],
  calling: ["Calling now", "bg-success/10 text-success"],
  answered: ["Answered", "bg-success/10 text-success"],
  no_answer: ["No answer", "bg-warning/15 text-warning"],
  failed: ["Not called", "bg-destructive/10 text-destructive"],
  cancelled: ["Cancelled", "bg-muted text-muted-foreground"],
};

export function StatusChip({ status }: { status: NumberStatus }) {
  const [label, cls] = STATUS[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", cls)}>
      {status === "calling" && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}{label}
    </span>
  );
}

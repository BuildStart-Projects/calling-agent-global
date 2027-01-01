import { cn } from "@/lib/utils";
import { waLoggedOut, type AgentSummary } from "./useAgents";

const TEXT: Record<AgentSummary["status"], string> = { draft: "Setting up", ready: "Ready to go live", live: "● Live", paused: "Paused" };
const STYLE: Record<AgentSummary["status"], string> = { draft: "bg-muted text-muted-foreground", ready: "bg-info/10 text-info", live: "bg-success/10 text-success", paused: "bg-warning/10 text-warning" };
const WHY: Record<string, string> = { no_credits: "Paused · out of credits", admin: "Paused by BuildStart", cycle_ended: "Paused · package ended" };

/** An agent without its WhatsApp number doesn't answer WhatsApp calls or messages: never shown as plainly live. */
export function AgentStatus({ agent: a, className }: { agent: AgentSummary; className?: string }) {
  const out = (a.status === "live" && waLoggedOut(a)) || (a.status === "paused" && a.pause_reason === "disconnected");
  return <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", out ? "bg-destructive/10 text-destructive" : STYLE[a.status], className)}>{out ? "WhatsApp disconnected" : (a.status === "paused" && WHY[a.pause_reason ?? ""]) || TEXT[a.status]}</span>;
}

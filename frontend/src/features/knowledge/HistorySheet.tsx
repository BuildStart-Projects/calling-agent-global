// Every change to what she knows and can do, newest first. One change can be undone, or everything since then.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, MoreHorizontal, Undo2 } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/common/EmptyState";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/lib/supabase";
import { putBack } from "./useChanges";

type Row = { id: string; version: number; change_summary: string | null; changed_by: string; created_at: string; changes: Array<{ text: string }> };
const BY: Record<string, string> = { user: "By hand", orchestrator: "In the chat", system: "By the system" };
const day = (d: Date) => { const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000); return days === 0 ? "Today" : days === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }); };

export function HistorySheet({ agentId, open, onClose }: { agentId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null), [restore, setRestore] = useState<Row | null>(null), [shown, setShown] = useState<string | null>(null);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["history", agentId], enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.from("agent_blueprint_versions").select("id,version,change_summary,changed_by,created_at,changes").eq("agent_id", agentId).not("changes", "is", null).order("version", { ascending: false }).limit(100);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const later = data?.findIndex((r) => r.id === restore?.id) ?? 0;
  const run = async (r: Row, action: "undo" | "restore") => { setBusy(r.id); await putBack(qc, agentId, r.id, action); setBusy(null); };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b px-5 py-4 text-left"><SheetTitle>History</SheetTitle><SheetDescription className="text-xs">What was changed, and when. Anything here can be put back.</SheetDescription></SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? <Skeleton className="h-64 rounded-xl" /> : isError ? <p className="text-sm text-muted-foreground">Couldn't load the history. Close this and try again.</p> : !data?.length ? <EmptyState icon={History} title="No changes yet" description="Changes you make by hand or in the chat appear here." /> : (
            <ol className="space-y-1">
              {data.map((r, i) => {
                const at = new Date(r.created_at), title = day(at), first = i === 0 || day(new Date(data[i - 1]!.created_at)) !== title;
                return (
                  <li key={r.id}>
                    {first && <p className="pb-1 pt-4 text-xs font-medium text-muted-foreground">{title}</p>}
                    <div className="flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
                      <span className="w-11 shrink-0 pt-0.5 text-xs tabular text-muted-foreground">{at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm">{r.change_summary ?? r.changes[0]?.text}</p>
                        <p className="text-xs text-muted-foreground">{BY[r.changed_by] ?? "Changed"}{r.changes.length > 1 && <> · <button className="hover:underline" onClick={() => setShown(shown === r.id ? null : r.id)}>{shown === r.id ? "Hide" : "Show"} all {r.changes.length}</button></>}</p>
                        {shown === r.id && <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{r.changes.map((c, j) => <li key={j}>{c.text}</li>)}</ul>}
                      </div>
                      {r.changes.length > 0 && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy !== null} onClick={() => void run(r, "undo")}><Undo2 className="mr-1 h-3.5 w-3.5" />{busy === r.id ? "…" : "Undo"}</Button>}
                      {i > 0 && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" className="h-7 w-7" aria-label="More"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end"><DropdownMenuItem onClick={() => setRestore(r)}>Go back to before this</DropdownMenuItem></DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <AlertDialog open={Boolean(restore)} onOpenChange={(o) => !o && setRestore(null)}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Go back to before this?</AlertDialogTitle><AlertDialogDescription>This undoes “{restore?.change_summary}”{later === 1 ? " and the change made after it" : later > 1 ? ` and the ${later} changes made after it` : ""}. Bookings, orders and leads stay. You can undo this too.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => restore && void run(restore, "restore")}>Go back</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

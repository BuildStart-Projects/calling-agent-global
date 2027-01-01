import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/AuthProvider";
import { supabase } from "@/lib/supabase";
import type { Person } from "./api";

export function ContactsDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (p: Person[]) => void }) {
  const { workspace } = useAuth();
  const [q, setQ] = useState(""), [picked, setPicked] = useState<Set<string>>(new Set());
  const { data, isLoading, isError } = useQuery({
    queryKey: ["contacts-to-call", workspace?.id], enabled: Boolean(workspace?.id),
    queryFn: async () => {
      const { data, error } = await supabase.from("contacts").select("id,name,push_name,phone_e164").eq("workspace_id", workspace!.id).eq("do_not_contact", false).not("phone_e164", "is", null).order("last_seen_at", { ascending: false }).limit(1000);
      if (error) throw error;
      return data.map((c) => ({ id: c.id as string, phone: c.phone_e164 as string, name: (c.name ?? c.push_name ?? null) as string | null }));
    },
  });
  const all = data ?? [], rows = all.filter((c) => `${c.name ?? ""} ${c.phone}`.toLowerCase().includes(q.trim().toLowerCase()));
  const every = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const set = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) if (on) n.add(id); else n.delete(id); return n; });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85dvh] max-w-lg flex-col gap-0 p-0">
        <DialogHeader className="border-b p-5 pb-4 text-left">
          <DialogTitle>Choose contacts</DialogTitle><DialogDescription>People who have chatted or called before.</DialogDescription>
          <Input className="mt-2" placeholder="Search name or number" aria-label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} />
        </DialogHeader>
        {rows.length > 0 && <label className="flex cursor-pointer items-center gap-3 border-b bg-muted/40 px-5 py-2.5 text-sm font-medium"><Checkbox checked={every} onCheckedChange={(v) => set(rows.map((r) => r.id), Boolean(v))} />All {rows.length}</label>}
        <ul className="min-h-32 flex-1 overflow-y-auto">
          {rows.map((r) => <li key={r.id}><label className="flex cursor-pointer items-center gap-3 border-b px-5 py-2.5 text-sm hover:bg-muted/40"><Checkbox checked={picked.has(r.id)} onCheckedChange={(v) => set([r.id], Boolean(v))} /><span className="min-w-0 flex-1 truncate">{r.name ?? "No name"}</span><span className="tabular text-muted-foreground">{r.phone}</span></label></li>)}
          {!rows.length && <li className="p-8 text-center text-sm text-muted-foreground">{isLoading ? "Loading…" : isError ? "Couldn't load your contacts. Close this and try again." : q ? "Nobody found." : "No contacts yet."}</li>}
        </ul>
        <div className="flex justify-end gap-2 border-t p-4"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!picked.size} onClick={() => { onAdd(all.filter((r) => picked.has(r.id)).map(({ phone, name }) => ({ phone, name }))); onClose(); }}>Add {picked.size || ""}</Button></div>
      </DialogContent>
    </Dialog>
  );
}

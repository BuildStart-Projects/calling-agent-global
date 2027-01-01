// Step 1: who to call. A file, typed numbers or contacts; all end up in one list. Files are read in the browser.
import { useRef, useState } from "react";
import { FileUp, Loader2, MessageCircle, Phone, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/features/auth/AuthProvider";
import { extractNumbers, fromText, IMPORT_ACCEPT } from "@/features/campaigns/numbers";
import { cn } from "@/lib/utils";
import type { Channel, Person } from "./api";
import { ContactsDialog } from "./ContactsDialog";

type Props = { people: Person[]; onPeople: (p: Person[]) => void; channel: Channel; onChannel?: (c: Channel) => void; max: number };

export function PeopleCard({ people, onPeople, channel, onChannel, max }: Props) {
  const { workspace } = useAuth(), country = workspace?.country ?? null, landline = channel === "landline";
  const file = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(""), [reading, setReading] = useState<string | null>(null), [contacts, setContacts] = useState(false);
  const kind = landline ? "Sri Lankan numbers" : "mobile numbers";

  const add = (found: Person[], where: string) => {
    if (!found.length) { toast.error(`No ${kind} found ${where}.`); return false; }
    const have = new Set(people.map((p) => p.phone)), fresh = found.filter((p) => !have.has(p.phone) && have.add(p.phone));
    onPeople([...people, ...fresh.map(({ phone, name }) => ({ phone, name }))]);
    const twice = found.length - fresh.length;
    toast.success(`${fresh.length} added${twice ? `, ${twice} already on the list` : ""}`);
    return true;
  };
  const onFile = async (f: File) => {
    setReading("Reading the file…");
    try { add((await extractNumbers(f, country, setReading, landline)).rows, "in that file"); }
    catch { toast.error("Couldn't read that file. Try an Excel or CSV file."); }
    setReading(null);
  };
  const addTyped = () => { if (add(fromText(typed, country, landline).rows, "in what you typed")) setTyped(""); };

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-soft">
      <StepTitle n={1} title="Who should she call?" done={people.length > 0} />
      {onChannel && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Call from">
          {([["whatsapp", "From WhatsApp", "Mobile numbers", MessageCircle], ["landline", "From your landline", "Any Sri Lankan number", Phone]] as const).map(([v, t, hint, Icon]) => (
            <button key={v} role="radio" aria-checked={v === channel} onClick={() => onChannel(v)} className={cn("flex items-center gap-3 rounded-xl border p-3 text-left transition-colors", v === channel ? "border-brand-500 bg-accent/40" : "hover:border-brand-500/60")}>
              <Icon className="h-4 w-4 text-brand-600 dark:text-brand-300" /><span><span className="block text-sm font-medium">{t}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Way icon={FileUp} title="Upload a file" hint="Excel, CSV, PDF, Word or a photo of a list" onClick={() => file.current?.click()} />
        <Way icon={Users} title="From your contacts" hint="People who have chatted or called before" onClick={() => setContacts(true)} />
      </div>
      <input ref={file} type="file" accept={IMPORT_ACCEPT} hidden aria-label="File with numbers" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} />
      {reading && <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{reading}</p>}
      <div className="mt-4">
        <Label htmlFor="typed-numbers">Or type numbers, one per line</Label>
        <Textarea id="typed-numbers" rows={3} className="mt-1.5" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={"077 123 4567, Nimali\n071 765 4321"} />
        <Button size="sm" variant="secondary" className="mt-2" disabled={!typed.trim()} onClick={addTyped}>Add to the list</Button>
      </div>
      {people.length > 0 && (
        <div className="mt-5 overflow-hidden rounded-xl border">
          <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-2"><p className="text-sm font-medium">{people.length} {people.length === 1 ? "person" : "people"}</p><Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={() => onPeople([])}>Clear the list</Button></div>
          <ul className="max-h-64 overflow-y-auto" aria-label="People to call">
            {people.map((p) => (
              <li key={p.phone} className="flex items-center gap-3 border-b px-4 py-2 text-sm last:border-0">
                <span className="tabular w-32 shrink-0 sm:w-40">{p.phone}</span><span className={cn("min-w-0 flex-1 truncate", !p.name && "text-muted-foreground")}>{p.name ?? "No name"}</span>
                <button aria-label={`Remove ${p.name ?? p.phone}`} className="rounded p-1 text-muted-foreground hover:text-destructive" onClick={() => onPeople(people.filter((x) => x !== p))}><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {people.length > max && <p role="alert" className="mt-3 text-sm text-destructive">You can schedule up to {max} calls at a time. Remove {people.length - max} to continue.</p>}
      {contacts && <ContactsDialog onClose={() => setContacts(false)} onAdd={(p) => add(p, "")} />}
    </section>
  );
}

function Way({ icon: Icon, title, hint, onClick }: { icon: typeof Users; title: string; hint: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex items-start gap-3 rounded-xl border p-4 text-left transition-colors hover:border-brand-500/60 hover:bg-accent/30">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-300" /><span><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
    </button>
  );
}

export function StepTitle({ n, title, done }: { n: number; title: string; done: boolean }) {
  return <h2 className="flex items-center gap-3 font-semibold"><span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm", done ? "bg-brand-600 text-white" : "bg-muted text-muted-foreground")}>{n}</span>{title}</h2>;
}

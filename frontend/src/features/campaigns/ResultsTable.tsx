// Campaign results: one row per person, with the answers this campaign collects as columns.
import { useState } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { Phone } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { answerText, type CollectField } from "./collect";
import { CONVERTED, OUTCOME_LABEL, TARGET_LABEL, type Target } from "./api";

const head = "h-11 whitespace-nowrap text-xs font-semibold";
const pill = "inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs";

export function ResultsTable({ fields, rows }: { fields: CollectField[]; rows: Target[] }) {
  if (!rows.length) return <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">No one here.</div>;
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/50 hover:bg-muted/50">
            <TableHead className={cn(head, "pl-4")}>Contact</TableHead>
            <TableHead className={head}>Result</TableHead>
            {fields.map((f) => <TableHead key={f.key} className={cn(head, "max-w-48 truncate")} title={f.label}>{f.label}</TableHead>)}
            <TableHead className={head}>Notes</TableHead>
            <TableHead className={cn(head, "pr-4")}>Called</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>{rows.map((t) => <Row key={t.id} t={t} fields={fields} />)}</TableBody>
      </Table>
    </div>
  );
}

function Row({ t, fields }: { t: Target; fields: CollectField[] }) {
  const result = t.outcome && ["completed", "opted_out", "queued"].includes(t.status) ? OUTCOME_LABEL[t.outcome] ?? t.outcome : TARGET_LABEL[t.status] ?? t.status;
  return (
    <TableRow className="align-top">
      <TableCell className="whitespace-nowrap py-3 pl-4">
        {t.name && <p className="max-w-48 truncate font-medium">{t.name}</p>}
        <p className={cn("tabular", t.name ? "text-xs text-muted-foreground" : "font-medium")}>{t.phone_e164}</p>
      </TableCell>
      <TableCell className="whitespace-nowrap py-3">
        <span className={cn(pill, t.status === "calling" || CONVERTED.includes(t.outcome ?? "") ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>{t.status === "calling" && <Phone className="mr-1 inline h-3 w-3 animate-pulse" />}{result}</span>
        {t.callback_at && <p className="mt-1 text-xs text-brand-700 dark:text-brand-300">{format(new Date(t.callback_at), "EEE d MMM, h:mm a")}</p>}
      </TableCell>
      {fields.map((f) => <TableCell key={f.key} className="py-3"><Answer field={f} value={t.collected?.[f.key]} /></TableCell>)}
      <TableCell className="min-w-56 py-3">{t.outcome_summary && t.attempts > 0 ? <Note text={t.outcome_summary} /> : <None />}</TableCell>
      <TableCell className="whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground">{t.last_attempt_at ? <span title={format(new Date(t.last_attempt_at), "EEE d MMM yyyy, h:mm a")}>{formatDistanceToNow(new Date(t.last_attempt_at), { addSuffix: true })}</span> : <None />}</TableCell>
    </TableRow>
  );
}

const None = () => <span className="text-muted-foreground/60" aria-label="Nothing yet">—</span>;

export function Answer({ field, value }: { field: CollectField; value?: string }) {
  const text = answerText(field.type, value);
  if (!text) return <None />;
  if (field.type === "yes_no" && (value === "yes" || value === "no")) return <span className={cn(pill, "font-medium", value === "yes" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>{text}</span>;
  return <span className={cn("font-medium", /^\d{4}-/.test(value!) && text !== value ? "whitespace-nowrap" : "block min-w-28 max-w-56 break-words")}>{text}</span>;
}

function Note({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn("max-w-md text-left text-xs text-muted-foreground hover:text-foreground", !open && "line-clamp-2")}>{text}</button>;
}

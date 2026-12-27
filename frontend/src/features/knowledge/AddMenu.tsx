// "+ Add" on the agent page, also with Ctrl/⌘ K: one place to add anything.
import { useEffect, useState } from "react";
import { CalendarOff, Clock, FileUp, HelpCircle, Megaphone, Package, Plus, Puzzle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { SkillStatus } from "@/features/agents/useAgentSetup";
import type { OpenCard } from "./cards";

export function AddMenu({ agentId, skills, onCard, onSkill }: { agentId: string; skills: SkillStatus[]; onCard: (o: OpenCard) => void; onSkill?: () => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen((o) => !o); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const used = skills.filter((s) => s.state !== "off"), books = used.some((s) => s.key === "booking");
  const entries: Array<{ icon: typeof Plus; label: string; words?: string; run: () => void }> = [
    { icon: Package, label: "Service or product", words: "price item catalogue menu", run: () => onCard({ card: "items", skill: used.length === 1 ? used[0]!.key : null, add: true }) },
    { icon: HelpCircle, label: "Common question", words: "faq answer", run: () => onCard({ card: "faqs", add: true }) },
    books ? { icon: CalendarOff, label: "Holiday or special hours", words: "closed day off", run: () => onCard({ card: "days_off", skill: "booking", add: true }) } : { icon: Clock, label: "Opening hours", words: "holiday closed", run: () => onCard({ card: "hours" }) },
    { icon: FileUp, label: "File or price list", words: "upload pdf photo menu", run: () => navigate(`/app/agents/${agentId}/knowledge?upload=1`) },
    ...(onSkill ? [{ icon: Puzzle, label: "Skill", words: "bookings orders", run: onSkill }] : []),
    { icon: Megaphone, label: "Campaign", words: "call customers", run: () => navigate("/app/campaigns") },
  ];
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} title="Add (Ctrl K)"><Plus className="mr-1 h-4 w-4" />Add</Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="What do you want to add?" />
        <CommandList><CommandEmpty>Nothing found.</CommandEmpty>
          <CommandGroup>{entries.map((e) => <CommandItem key={e.label} value={`${e.label} ${e.words ?? ""}`} onSelect={() => { setOpen(false); e.run(); }} className="gap-3 py-3"><e.icon className="h-4 w-4 text-muted-foreground" />{e.label}</CommandItem>)}</CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

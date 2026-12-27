// The side sheet with a card's form. Full screen on a phone.
import type { ComponentType } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { skillMeta } from "@/features/skills/meta";
import type { SkillStatus } from "@/features/agents/useAgentSetup";
import { cardTitle, type CardId, type OpenCard } from "./cards";
import type { Knowledge } from "./useAgentKnowledge";
import type { FormProps } from "./forms/shared";
import { BusinessForm, FaqForm, HandoffForm, HoursForm, NotesForm, PaymentsForm, PoliciesForm, WhatsAppForm } from "./forms/core";
import { ItemsForm } from "./forms/items";
import { BookingHoursForm, BookingRulesForm, CollectForm, CustomersForm, DaysOffForm, DeliveryForm, DiscountForm, NextStepForm, PlaybookForm } from "./forms/skills";

const FORMS: Record<CardId, ComponentType<FormProps>> = {
  business: BusinessForm, hours: HoursForm, faqs: FaqForm, policies: PoliciesForm, payments: PaymentsForm, notes: NotesForm, handoff: HandoffForm, whatsapp: WhatsAppForm,
  items: ItemsForm, next_step: NextStepForm, customers: CustomersForm, playbook: PlaybookForm, discount: DiscountForm, collect: CollectForm,
  booking_hours: BookingHoursForm, days_off: DaysOffForm, booking_rules: BookingRulesForm, delivery: DeliveryForm,
};

export function CardSheet({ k, skills, open, onClose }: { k: Knowledge | undefined; skills: SkillStatus[]; open: OpenCard | null; onClose: () => void }) {
  const Form = open ? FORMS[open.card] : null;
  return (
    <Sheet open={Boolean(open && k)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        {open && k && Form && (
          <>
            <SheetHeader className="border-b px-5 py-4 text-left">
              <SheetTitle>{cardTitle(open)}</SheetTitle>
              <SheetDescription className="text-xs">{open.skill ? skillMeta(open.skill).name : "Used by everything she does"}</SheetDescription>
            </SheetHeader>
            <Form key={`${open.card}.${open.skill ?? ""}.${open.part ?? ""}.${open.add ?? ""}`} k={k} skills={skills} open={open} onClose={onClose} />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

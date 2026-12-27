// The open form is part of the address (?card=booking_hours&skill=booking), so a "Fix" button or a link can open it.
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { CardId, OpenCard } from "./cards";

export const cardQuery = (o: OpenCard) => new URLSearchParams({ card: o.card, ...(o.skill ? { skill: o.skill } : {}), ...(o.part ? { part: o.part } : {}), ...(o.add ? { add: "1" } : {}) }).toString();
const CARD = /^(business|hours|faqs|policies|payments|notes|handoff|whatsapp|items|next_step|customers|playbook|discount|collect|booking_hours|days_off|booking_rules|delivery)$/;

export function useOpenCard(): [OpenCard | null, (o: OpenCard | null) => void] {
  const [params, setParams] = useSearchParams();
  const card = params.get("card"), skill = params.get("skill"), part = params.get("part"), add = params.get("add");
  const open = useMemo<OpenCard | null>(() => (card && CARD.test(card) ? { card: card as CardId, skill, part: (part ?? undefined) as OpenCard["part"], add: add === "1" } : null), [card, skill, part, add]);
  const set = useCallback((o: OpenCard | null) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const k of ["card", "part", "add", ...(o ? ["skill"] : [])]) n.delete(k);
    if (!o) { if (p.get("card") && p.get("skill")) n.delete("skill"); } else new URLSearchParams(cardQuery(o)).forEach((v, k) => n.set(k, v));
    return n;
  }, { replace: true }), [setParams]);
  return [open, set];
}

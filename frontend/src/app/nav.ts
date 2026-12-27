import {
  LayoutDashboard, Inbox, Phone, Megaphone, BookOpen, Users, Bot, Gauge, CreditCard, Settings,
  CalendarDays, ShoppingBag, Target, type LucideIcon,
} from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Only shown when an agent has this skill, or had it before (then there can be old bookings or orders). */
  skill?: string;
  /** Show in the mobile bottom tab bar. */
  mobileTab?: boolean;
  group: "main" | "modules" | "account";
};

export const NAV: NavItem[] = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, group: "main", mobileTab: true },
  { to: "/app/inbox", label: "Inbox", icon: Inbox, group: "main", mobileTab: true },
  { to: "/app/calls", label: "Calls", icon: Phone, group: "main", mobileTab: true },
  { to: "/app/campaigns", label: "Campaigns", icon: Megaphone, group: "main", mobileTab: true },
  { to: "/app/knowledge", label: "Knowledge", icon: BookOpen, group: "main" },
  { to: "/app/bookings", label: "Bookings", icon: CalendarDays, group: "modules", skill: "booking" },
  { to: "/app/orders", label: "Orders", icon: ShoppingBag, group: "modules", skill: "order" },
  { to: "/app/leads", label: "Leads", icon: Target, group: "modules" },
  { to: "/app/contacts", label: "Contacts", icon: Users, group: "modules" },
  { to: "/app/agents", label: "Agents", icon: Bot, group: "modules" },
  { to: "/app/usage", label: "Usage", icon: Gauge, group: "account" },
  { to: "/app/billing", label: "Billing", icon: CreditCard, group: "account" },
  { to: "/app/settings", label: "Settings", icon: Settings, group: "account" },
];

export const visibleNav = (hasSkill: (key: string) => boolean): NavItem[] => NAV.filter((i) => !i.skill || hasSkill(i.skill));

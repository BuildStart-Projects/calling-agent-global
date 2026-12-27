import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { RedirectIfAuthed, RequireAdmin, RequireAuth } from "@/features/auth/guards";
import { FullPageSpinner } from "@/components/common/FullPageSpinner";
import { AppErrorBoundary } from "@/components/common/AppErrorBoundary";

const LandingPage = lazy(() => import("@/pages/public/LandingPage"));
// Lazy so the marketing pages don't download the app shell (and framer-motion) up front.
const AppLayout = lazy(() => import("@/app/layouts/AppLayout").then((m) => ({ default: m.AppLayout })));
const LegalPage = lazy(() => import("@/pages/public/LegalPage"));
const BlogIndexPage = lazy(() => import("@/pages/public/BlogIndexPage"));
const BlogPostPage = lazy(() => import("@/pages/public/BlogPostPage"));
const LoginPage = lazy(() => import("@/pages/auth/LoginPage"));
const SignupPage = lazy(() => import("@/pages/auth/SignupPage"));
const ForgotPasswordPage = lazy(() => import("@/pages/auth/ForgotPasswordPage"));
const ResetPasswordPage = lazy(() => import("@/pages/auth/ResetPasswordPage"));
const AuthCallbackPage = lazy(() => import("@/pages/auth/AuthCallbackPage"));
const DashboardPage = lazy(() => import("@/pages/app/DashboardPage"));
const NewAgentPage = lazy(() => import("@/pages/app/NewAgentPage"));
const ModulePage = lazy(() => import("@/pages/app/ModulePage"));
const KnowledgePage = lazy(() => import("@/pages/app/KnowledgePage"));
const AgentPage = lazy(() => import("@/pages/app/agent/AgentPage"));
const SkillsStep = lazy(() => import("@/pages/app/setup/SkillsStep"));
const TeachStep = lazy(() => import("@/pages/app/setup/TeachStep"));
const VoiceStep = lazy(() => import("@/pages/app/setup/VoiceStep"));
const TestPage = lazy(() => import("@/pages/app/setup/TestPage"));
const LiveStep = lazy(() => import("@/pages/app/setup/LiveStep"));
const SetupEntry = lazy(() => import("@/pages/app/setup/SetupEntry"));
const CallsPage = lazy(() => import("@/features/calls/CallsPage"));
const InboxPage = lazy(() => import("@/features/inbox/InboxPage"));
const ContactsPage = lazy(() => import("@/features/contacts/ContactsPage"));
const NotificationsPage = lazy(() => import("@/features/notifications/NotificationsPage"));
const AgentsPage = lazy(() => import("@/pages/app/AgentsPage"));
const BookingsPage = lazy(() => import("@/features/bookings/BookingsPage"));
const OrdersPage = lazy(() => import("@/features/orders/OrdersPage"));
const LeadsPage = lazy(() => import("@/features/leads/LeadsPage"));
const BillingPage = lazy(() => import("@/features/billing/BillingPage"));
const CampaignsPage = lazy(() => import("@/features/campaigns/CampaignsPage"));
const CampaignEditor = lazy(() => import("@/features/campaigns/CampaignEditor"));
const CampaignDetail = lazy(() => import("@/features/campaigns/CampaignDetail"));
const UsagePage = lazy(() => import("@/features/usage/UsagePage"));
const SettingsPage = lazy(() => import("@/features/settings/SettingsPage"));
const AdminHome = lazy(() => import("@/pages/admin/AdminHome"));
const NotFoundPage = lazy(() => import("@/pages/public/NotFoundPage"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

/**
 * Two layers so the app never goes blank:
 * - the inner boundary is re-created on every navigation (key), so one broken page doesn't block the rest of the app;
 * - the outer one stays mounted. Errors thrown while the previous page is being removed (its unmount effects) have no
 *   inner boundary left to catch them; without the outer one React would unmount the whole app (a blank page).
 *   It clears itself on the next navigation.
 */
function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    <AppErrorBoundary resetKey={pathname}>
      <AppErrorBoundary key={pathname}>{children}</AppErrorBoundary>
    </AppErrorBoundary>
  );
}

/** Public marketing/auth pages are light-only; the app follows the user's preference. */
function ThemedShell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const inApp = pathname.startsWith("/app") || pathname.startsWith("/admin");
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem forcedTheme={inApp ? undefined : "light"} storageKey="bs.theme">
      {children}
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ThemedShell>
          <AuthProvider>
            <RouteErrorBoundary>
            <Suspense fallback={<FullPageSpinner />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/terms" element={<LegalPage kind="terms" />} />
                <Route path="/privacy" element={<LegalPage kind="privacy" />} />
                <Route path="/blog" element={<BlogIndexPage />} />
                <Route path="/blog/:slug" element={<BlogPostPage />} />
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route element={<RedirectIfAuthed />}>
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/signup" element={<SignupPage />} />
                  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                </Route>

                <Route element={<RequireAuth />}>
                  <Route path="/app" element={<AppLayout />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="new" element={<NewAgentPage />} />
                    <Route path="agents/:id/setup" element={<SetupEntry />} />
                    <Route path="agents/:id/setup/skills" element={<SetupEntry instead="skills"><SkillsStep /></SetupEntry>} />
                    <Route path="agents/:id/setup/teach" element={<SetupEntry instead="knowledge"><TeachStep /></SetupEntry>} />
                    <Route path="agents/:id/setup/voice" element={<SetupEntry instead="voice"><VoiceStep /></SetupEntry>} />
                    <Route path="agents/:id/setup/test" element={<TestPage />} />
                    <Route path="agents/:id/setup/live" element={<SetupEntry instead="connect"><LiveStep /></SetupEntry>} />
                    {/* Addresses from before setup had 5 steps (old notifications and bookmarks). */}
                    <Route path="agents/:id/build" element={<Navigate to="../setup/teach" relative="path" replace />} />
                    <Route path="agents/:id/messaging" element={<Navigate to="../knowledge?card=whatsapp" relative="path" replace />} />
                    <Route path="agents/:id/handoff" element={<Navigate to="../knowledge?card=handoff" relative="path" replace />} />
                    <Route path="agents/:id/test" element={<Navigate to="../setup/test" relative="path" replace />} />
                    <Route path="agents/:id/:tab?" element={<AgentPage />} />
                    <Route path="agents" element={<AgentsPage />} />
                    <Route path="calls" element={<CallsPage />} />
                    <Route path="inbox" element={<InboxPage />} />
                    <Route path="contacts" element={<ContactsPage />} />
                    <Route path="notifications" element={<NotificationsPage />} />
                    <Route path="bookings" element={<BookingsPage />} />
                    <Route path="orders" element={<OrdersPage />} />
                    <Route path="leads" element={<LeadsPage />} />
                    <Route path="billing" element={<BillingPage />} />
                    <Route path="campaigns" element={<CampaignsPage />} />
                    <Route path="campaigns/:id" element={<CampaignDetail />} />
                    <Route path="campaigns/:id/edit" element={<CampaignEditor />} />
                    <Route path="knowledge" element={<KnowledgePage />} />
                    <Route path="usage" element={<UsagePage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path=":module/*" element={<ModulePage />} />
                  </Route>
                </Route>

                <Route element={<RequireAdmin />}>
                  <Route path="/admin/*" element={<AdminHome />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
            </RouteErrorBoundary>
            <Toaster position="top-center" richColors closeButton />
          </AuthProvider>
        </ThemedShell>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

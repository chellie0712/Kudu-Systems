import Link from "next/link";
import { AppShell, UserMenu } from "@/components/AppShell";
import { authDisabled, requireUser, signOut } from "@/auth";
import { CompanyLogo } from "@/components/CompanyLogo";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { currentBranchId, getBranches } from "@/lib/branch";
import { BranchSwitcher } from "@/components/BranchSwitcher";
import { SignOutButton } from "@/components/SignOutButton";
import { NativePush } from "@/components/NativeApp";
import { tenantDb } from "@/lib/db";
import { myTaskCounts } from "@/lib/tasks";
import { approvalCount, approvesAnything } from "@/lib/approvalInbox";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = await getSettings();
  const staff = can(user, "customers.view");
  const [branches, branchId] = staff ? await Promise.all([getBranches(), currentBranchId()]) : [[], null];
  // Menu badge: my open tasks, red when any are overdue or escalations are waiting on me.
  const tasks = can(user, "tasks.view") ? await myTaskCounts(await tenantDb(), user).catch(() => null) : null;
  const badges: Record<string, { count: number; alert?: boolean }> = tasks ? { "/tasks": { count: tasks.open, alert: tasks.overdue + tasks.escalated > 0 } } : {};
  // Menu badge: everything waiting for my approval.
  const waiting = approvesAnything(user) ? await approvalCount(await tenantDb(), user, settings).catch(() => 0) : 0;
  if (waiting) badges["/approvals"] = { count: waiting, alert: true };
  const newForms = can(user, "forms.view") ? await (await tenantDb()).formSubmission.count({ where: { reviewedAt: null } }).catch(() => 0) : 0;
  if (newForms) badges["/forms"] = { count: newForms, alert: true };
  const access = { role: user.role, permissions: user.permissions };
  return (
    <>
      <AppShell
        access={access}
        badges={badges}
        logo={
          <Link href="/" className="flex h-full items-center">
            <CompanyLogo logo={settings.logo} name={settings.companyName} className="max-h-full w-auto" />
          </Link>
        }
        topBar={
          <>
            {authDisabled && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">Local demo mode</span>}
            {branches.length > 0 && <BranchSwitcher branches={branches.map((b) => ({ id: b.id, name: b.name }))} current={branchId} />}
            <UserMenu name={user.name} detail={`${settings.companyName} · ${user.roleName}`}>
              <Link href="/account" role="menuitem" className="block rounded-lg px-3 py-2 text-sm text-charcoal-700 hover:bg-charcoal-50">
                My profile
              </Link>
              {can(user, "settings.manage") && (
                <Link href="/settings" role="menuitem" className="block rounded-lg px-3 py-2 text-sm text-charcoal-700 hover:bg-charcoal-50">
                  Settings
                </Link>
              )}
              {!authDisabled && (
                <form
                  action={async () => {
                    "use server";
                    await signOut({ redirectTo: "/login" });
                  }}
                >
                  <SignOutButton variant="menu" />
                </form>
              )}
            </UserMenu>
          </>
        }
      >
        {children}
      </AppShell>
      <NativePush />
    </>
  );
}

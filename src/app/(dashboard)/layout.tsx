import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { DeletionNotice } from "@/components/layout/DeletionNotice";
import { Sidebar } from "@/components/layout/Sidebar";
import { PushRefresh } from "@/components/notifications/PushRefresh";
import { SearchProvider } from "@/components/search/SearchProvider";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  return (
    <SearchProvider>
      <PushRefresh userId={session.user.id} />
      <div className="flex h-dvh flex-col overflow-hidden md:flex-row">
        <Sidebar />
        <main className="flex-1 overflow-y-auto bg-white dark:bg-neutral-950">
          <DeletionNotice />
          {children}
        </main>
      </div>
    </SearchProvider>
  );
}

import { ConnectionHeader } from "@/components/connection-header";
import { TemplateUpdateNotice } from "@/components/shopify/template-update-notice";

export const metadata = { title: "Productos · DropFlex" };

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="es" className="flex min-h-svh flex-col">
      <ConnectionHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 sm:px-8 sm:py-8">
        {children}
      </main>
      <TemplateUpdateNotice />
    </div>
  );
}

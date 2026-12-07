import { ConnectionHeader } from "@/components/connection-header";

export const metadata = { title: "Configuración · DropFlex" };

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="es" className="flex min-h-svh flex-col bg-muted/30">
      <ConnectionHeader />
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:px-6 sm:py-16">
        {children}
      </main>
    </div>
  );
}

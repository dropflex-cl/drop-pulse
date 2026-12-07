import { ConnectionHeader } from "@/components/connection-header";

export const metadata = { title: "Tus conexiones · DropFlex" };

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="es" className="min-h-svh">
      <ConnectionHeader />
      <main className="mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        {children}
      </main>
    </div>
  );
}

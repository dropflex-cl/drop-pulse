import { ConnectionHeader } from "@/components/connection-header";

export const metadata = { referrer: "same-origin" as const };

export default function OAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div lang="es" className="min-h-svh">
      <ConnectionHeader />
      <main className="mx-auto max-w-xl px-5 py-8 sm:px-8">
        {children}
      </main>
    </div>
  );
}

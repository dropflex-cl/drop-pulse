import { Suspense } from "react";
import { LoginForm } from "@/components/login-form";
import { mcpLoginReturn } from "@/lib/mcp/login-return";

type LoginParams = { next?: string | string[] };

async function Login({ searchParams }: { searchParams: Promise<LoginParams> }) {
  const next = mcpLoginReturn((await searchParams).next);
  return <LoginForm redirectTo={next} />;
}

export default function Page({ searchParams }: { searchParams: Promise<LoginParams> }) {
  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading…</p>}>
          <Login searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

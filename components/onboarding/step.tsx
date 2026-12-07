import { Check, Megaphone, Store } from "lucide-react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const steps = ["Shopify", "Meta Ads"] as const;

export function OnboardingStep({ step, title, description, children }: {
  step: 1 | 2;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const Icon = step === 1 ? Store : Megaphone;

  return (
    <div className="w-full max-w-md">
      <nav aria-label="Pasos de conexión" className="mb-6">
        <ol className="grid grid-cols-2 gap-3">
          {steps.map((label, index) => {
            const current = index + 1 === step;
            const done = index + 1 < step;
            const className = cn(
              "flex items-center gap-2 border-b pb-3 text-sm font-medium",
              current ? "border-foreground text-foreground" : "text-muted-foreground",
              done && "hover:text-foreground",
            );
            const content = (
              <>
                <span aria-hidden="true" className={cn(
                  "flex size-6 items-center justify-center rounded-full border text-xs tabular-nums",
                  current && "border-primary bg-primary text-primary-foreground",
                )}>
                  {done ? <Check className="size-3.5" /> : index + 1}
                </span>
                {label}
                {done && <span className="sr-only">, completado</span>}
              </>
            );
            return (
              <li key={label} aria-current={current ? "step" : undefined}>
                {done
                  ? <Link className={className} href="/onboarding/shopify">{content}</Link>
                  : <span className={className}>{content}</span>}
              </li>
            );
          })}
        </ol>
      </nav>

      <Card>
        <CardHeader className="space-y-3 p-6 sm:p-8">
          <div className="flex size-10 items-center justify-center rounded-lg border bg-muted/50">
            <Icon className="size-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 px-6 pb-6 sm:px-8 sm:pb-8">{children}</CardContent>
      </Card>
    </div>
  );
}

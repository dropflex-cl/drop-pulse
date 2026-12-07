import { CircleAlert } from "lucide-react";

export function FormAlert({ children }: { children: React.ReactNode }) {
  if (!children) return null;

  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border bg-muted/50 p-3 text-sm">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

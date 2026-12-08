import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isDropiProductUrl } from "@/lib/products/dropi";

export function DropiProductLink({ url, title }: { url: string | null; title: string }) {
  if (!isDropiProductUrl(url)) return null;

  return (
    <Button asChild variant="ghost" size="sm">
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${title} en Dropi (nueva pestaña)`}>
        Abrir en Dropi <ExternalLink aria-hidden="true" />
      </a>
    </Button>
  );
}

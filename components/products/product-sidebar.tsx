"use client";

import { ArrowLeft, Calculator, MessageSquare, Palette, Store } from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { DropiProductLink } from "@/components/products/dropi-product-link";
import { Button } from "@/components/ui/button";

const sections = [
  { segment: "pricing", label: "Precio y packs", icon: Calculator },
  { segment: "reviews", label: "Reseñas", icon: MessageSquare },
  { segment: "appearance", label: "Apariencia", icon: Palette },
  { segment: "publish", label: "Publicar en Shopify", icon: Store },
];

export function ProductSidebar({ id, title, dropiUrl }: { id: string; title: string; dropiUrl: string | null }) {
  const activeSegment = useSelectedLayoutSegment();

  return (
    <aside className="rounded-lg border bg-card text-card-foreground lg:sticky lg:top-6 lg:w-56 lg:shrink-0">
      <div className="border-b p-3 pt-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2 h-11 text-muted-foreground">
          <Link href="/protected"><ArrowLeft aria-hidden="true" /> Productos</Link>
        </Button>
        <p className="break-words text-sm font-semibold">{title}</p>
      </div>
      <nav aria-label="Secciones del producto" className="grid grid-cols-2 gap-1 p-2 lg:grid-cols-1">
        {sections.map(({ segment, label, icon: Icon }) => {
          const active = segment === activeSegment;
          return (
            <Button key={segment} asChild size="sm" variant={active ? "secondary" : "ghost"}
              className="h-auto min-h-11 justify-start whitespace-normal text-left text-sm shadow-none">
              <Link href={`/protected/products/${id}/${segment}`} aria-current={active ? "page" : undefined}>
                <Icon aria-hidden="true" /> {label}
              </Link>
            </Button>
          );
        })}
      </nav>
      <div className="px-2 pb-2 empty:hidden">
        <DropiProductLink url={dropiUrl} title={title} />
      </div>
    </aside>
  );
}

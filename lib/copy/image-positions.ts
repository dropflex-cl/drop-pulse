import type { ImagePick } from "@/lib/types";

export function usesImagePositions(component: string, slot: string): boolean {
  return (component === "mechanism" && slot === "steps")
    || (component === "faq-and-text" && slot === "questions")
    || (component === "comparison-table" && slot === "alternatives")
    || (component === "community-photos" && slot === "photos");
}

/** Guarda los huecos de las tarjetas: una foto en la posición 3 nunca ilustra la 2. */
export function placeComponentImage(
  images: Record<string, string[]>, component: string, pick: ImagePick, key: string,
): void {
  const files = images[pick.slot] ??= [];
  if (!usesImagePositions(component, pick.slot) || pick.position === undefined) {
    files.push(key);
    return;
  }
  while (files.length < pick.position) files.push("");
  files[pick.position - 1] = key;
}

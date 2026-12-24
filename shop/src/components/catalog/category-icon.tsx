import { BookOpen, CodeXml, Layers, LayoutGrid, PanelsTopLeft, Shapes, type LucideIcon } from "lucide-react";
import type { Category } from "@/data/products";

const icons: Record<Category, LucideIcon> = {
  Semua: LayoutGrid,
  Template: PanelsTopLeft,
  "UI Kit": Layers,
  "Aset Desain": Shapes,
  "Source Code": CodeXml,
  "E-book": BookOpen,
};

export function CategoryIcon({ category }: { category: Category }) {
  const Icon = icons[category];
  return <Icon className="size-[15px]" />;
}

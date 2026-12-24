import { BookOpen, Bot, Boxes, Brush, CodeXml, Gamepad2, GraduationCap, KeyRound, Layers, LayoutGrid, Music, PanelsTopLeft, ShieldCheck, Shapes, Video, type LucideIcon } from "lucide-react";

// Nama ikon disimpan pada kategori melalui admin. Nama yang tidak dikenal memakai ikon umum.
const icons: Record<string, LucideIcon> = {
  all: LayoutGrid, panels: PanelsTopLeft, layers: Layers, shapes: Shapes, code: CodeXml, book: BookOpen, key: KeyRound,
  ai: Bot, brush: Brush, game: Gamepad2, education: GraduationCap, music: Music, security: ShieldCheck, video: Video,
};
export function CategoryIcon({ name, className = "size-[15px]" }: { name: string | null; className?: string }) {
  const Icon = icons[name ?? ""] ?? Boxes;
  return <Icon className={className} />;
}

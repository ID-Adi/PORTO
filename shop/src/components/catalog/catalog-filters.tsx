import { useEffect, useRef } from "react";
import { ArrowUpDown, ChevronDown, PackageCheck } from "lucide-react";
import { sorts, type Category, type Filter, type Sort } from "@/lib/catalog";
import { CategoryIcon } from "./category-icon";

type FilterProps = { categories: Category[]; filter: Filter; onChange: (patch: Partial<Filter>) => void };
const control = "h-9 shrink-0 gap-[7px] border border-line px-2.5 whitespace-nowrap text-muted focus-visible:-outline-offset-2 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper aria-[pressed=false]:hover:bg-subtle aria-[pressed=false]:hover:text-ink";

export function CatalogFilters({ categories, filter, onChange }: FilterProps) {
  const activeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = activeButton.current, row = button?.parentElement;
    if (button && row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2 });
  }, [filter.category, categories]);
  return (
    <div className="screen-line flex items-center gap-2 px-gutter py-[13px] font-mono text-xs font-[450] md:py-[18px] md:text-[12.5px]">
      <div role="group" aria-label="Kategori produk"
        className="relative flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:thin] motion-safe:scroll-smooth">
        {[{ slug: "", name: "Semua", icon: "all" }, ...categories].map(c => (
          <button key={c.slug} ref={filter.category === c.slug ? activeButton : undefined} aria-pressed={filter.category === c.slug}
            onClick={() => onChange({ category: c.slug })} className={control + " max-sm:[&>svg]:hidden"}>
            <CategoryIcon name={c.icon} />{c.name}
          </button>
        ))}
      </div>
      <button aria-pressed={filter.stock} aria-label="Hanya yang tersedia" title="Hanya yang tersedia" onClick={() => onChange({ stock: !filter.stock })} className={control}>
        <PackageCheck className="size-[15px]" /><span className="hidden lg:inline">Tersedia</span>
      </button>
      <label className="relative inline-flex h-9 w-[38px] shrink-0 items-center justify-center gap-2 border border-stroke whitespace-nowrap transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-subtle motion-reduce:transition-none lg:w-auto lg:px-[11px]">
        <ArrowUpDown className="size-[15px]" />
        <span className="hidden lg:inline">{sorts[filter.sort]}</span>
        <ChevronDown className="ml-1 hidden size-[15px] lg:block" />
        <select className="absolute inset-0 w-full opacity-0" aria-label="Urutkan produk" value={filter.sort} onChange={e => onChange({ sort: e.target.value as Sort })}>
          {Object.entries(sorts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
  );
}

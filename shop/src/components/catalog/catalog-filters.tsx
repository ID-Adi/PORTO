import { useEffect, useRef } from "react";
import { ArrowUpDown, ChevronDown } from "lucide-react";
import { categories, sortOptions, type Category, type SortOrder } from "@/data/products";
import { CategoryIcon } from "./category-icon";

type FilterProps = {
  category: Category;
  onCategory: (category: Category) => void;
  sort: SortOrder;
  onSort: (sort: SortOrder) => void;
};

export function CatalogFilters({ category, onCategory, sort, onSort }: FilterProps) {
  const activeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const button = activeButton.current;
    const row = button?.parentElement;
    if (button && row && row.scrollWidth > row.clientWidth) {
      const left = button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2;
      row.scrollTo({ left });
    }
  }, [category]);

  return (
    <div className="screen-line flex items-center gap-2 px-gutter py-[13px] font-mono text-xs font-[450] md:py-[18px] md:text-[12.5px]">
      <div
        role="group" aria-label="Kategori produk"
        className="relative flex min-w-0 flex-1 flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth [scrollbar-width:thin] lg:gap-0.5 xl:gap-[7px]"
      >
        {categories.map(label => (
          <button
            ref={category === label ? activeButton : undefined}
            key={label} aria-pressed={category === label} onClick={() => onCategory(label)}
            className="h-9 shrink-0 gap-[7px] border border-line px-2.5 whitespace-nowrap text-muted focus-visible:-outline-offset-2 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper aria-[pressed=false]:hover:bg-subtle aria-[pressed=false]:hover:text-ink sm:px-2 md:px-[9px] lg:aria-[pressed=false]:border-transparent xl:px-[13px] max-sm:[&>svg]:hidden"
          >
            <CategoryIcon category={label} />{label}
          </button>
        ))}
      </div>
      <label className="relative inline-flex h-9 w-[38px] shrink-0 items-center justify-center gap-2 border border-stroke whitespace-nowrap transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent hover:bg-subtle motion-reduce:transition-none lg:w-auto lg:px-[11px]">
        <ArrowUpDown className="size-[15px]" />
        <span className="hidden lg:inline">{sort}</span>
        <ChevronDown className="ml-1 hidden size-[15px] lg:block" />
        <select
          className="absolute inset-0 w-full opacity-0" aria-label="Urutkan produk" value={sort}
          onChange={event => onSort(sortOptions[event.currentTarget.selectedIndex])}
        >
          {sortOptions.map(label => <option key={label}>{label}</option>)}
        </select>
      </label>
    </div>
  );
}

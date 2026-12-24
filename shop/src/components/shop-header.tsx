import { ArrowUpRight, Bookmark, LayoutGrid, Moon, ShoppingBag, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { AccountButton } from "./account/account-button";
import { Button } from "./ui/button";

type HeaderProps = {
  savedOnly: boolean;
  savedCount: number;
  cartCount: number;
  onNavigate: (saved: boolean) => void;
  onCart: () => void;
};

const navItem = "relative text-muted hover:text-ink aria-[current=page]:text-ink md:h-10 md:aria-[current=page]:after:absolute md:aria-[current=page]:after:inset-x-0 md:aria-[current=page]:after:-bottom-4 md:aria-[current=page]:after:h-0.5 md:aria-[current=page]:after:bg-ink";

export function ShopHeader({ savedOnly, savedCount, cartCount, onNavigate, onCart }: HeaderProps) {
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <header className="screen-line flex min-h-[62px] items-center gap-2 px-gutter md:min-h-[73px] md:gap-[26px] xl:gap-11">
      <button
        className="gap-1 text-sm font-semibold tracking-tight xs:gap-[7px] xs:text-base md:gap-[11px] md:text-[19px]"
        onClick={() => onNavigate(false)}
        aria-label="PAWA Shop"
      >
        <span aria-hidden className="block h-8 w-[65px] bg-[url('/pawa.svg')] bg-contain bg-center bg-no-repeat xs:w-[82px] md:w-24 dark:mix-blend-screen dark:invert" />
        <span className="hidden text-[22px] font-normal text-stroke xs:inline">/</span><span className="hidden xs:inline">Shop</span>
      </button>

      <nav className="ml-auto flex items-center gap-1.5 font-mono text-[13px] font-[450] md:ml-0 md:gap-[26px]" aria-label="Halaman toko">
        <button className={`${navItem} hidden md:inline-flex`} aria-current={!savedOnly ? "page" : undefined} onClick={() => onNavigate(false)}>
          <LayoutGrid /> Katalog
        </button>
        <button
          className={`${navItem} max-md:size-9 max-md:border max-md:border-stroke max-md:aria-[current=page]:border-ink max-md:aria-[current=page]:bg-subtle`}
          aria-current={savedOnly ? "page" : undefined}
          aria-label="Tersimpan"
          onClick={() => onNavigate(!savedOnly)}
        >
          <Bookmark /> <span className="hidden md:inline">Tersimpan</span>
          {savedCount > 0 && <small className="hidden text-ink md:inline">{savedCount}</small>}
        </button>
      </nav>

      <div className="flex items-center gap-1.5 font-mono text-[13px] font-[450] md:ml-auto md:gap-2.5">
        <a className="mr-3 hidden gap-1 text-muted hover:text-ink lg:inline-flex" href="https://pawa.my.id" target="_blank" rel="noreferrer">
          Portofolio <ArrowUpRight />
        </a>
        <Button variant="outline" size="icon" className="max-md:size-9" aria-label="Ganti tema"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          <Sun className="dark:hidden" /><Moon className="hidden dark:block" />
        </Button>
        <AccountButton />
        <Button size="basket" aria-label={`Keranjang, ${cartCount} produk`} onClick={onCart}>
          <ShoppingBag /> <span className="hidden md:inline">Keranjang</span>
          <small className="border-l border-[#8889] pl-[5px] text-xs xs:pl-2.5">{cartCount}</small>
        </Button>
      </div>
    </header>
  );
}

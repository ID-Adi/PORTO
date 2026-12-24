import { useEffect, useRef } from "react";
import { Search, X } from "lucide-react";

type SearchHeroProps = {
  savedOnly: boolean;
  query: string;
  onChange: (value: string) => void;
  dialogOpen: boolean;
  signedIn: boolean;
};

export function SearchHero({ savedOnly, query, onChange, dialogOpen, signedIn }: SearchHeroProps) {
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (dialogOpen) return;
    function shortcut(event: KeyboardEvent) {
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      if (event.key === "/" && document.activeElement !== search.current && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [dialogOpen]);

  return (
    <section className="screen-line dotted-paper isolate flex items-center px-gutter pt-6 pb-5 sm:py-[26px] md:min-h-[250px] md:px-[4%] md:py-[38px] xl:min-h-[278px]">
      <div className="w-full sm:w-[55%] md:w-[51%]">
        <h1 className="flex items-start gap-1.5 text-[clamp(26px,6.9vw,36px)] leading-[1.1] font-[660] tracking-[-.067em] sm:text-[36px] md:gap-3 md:text-[clamp(44px,5vw,64px)]">
          {savedOnly ? "Tersimpan" : "Produk Digital"}
          <svg aria-hidden className="mt-[.13em] w-[.41em] text-accent" viewBox="0 0 24 24" fill="currentColor">
            <path d="M10 0h4v5h2V3h3V1h3v4h-2v3h-3v2h7v4h-7v2h3v3h2v4h-3v-2h-3v-2h-2v5h-4v-5H8v2H5v2H2v-4h2v-3h3v-2H0v-4h7V8H4V5H2V1h3v2h3v2h2z"/>
          </svg>
        </h1>
        <p className="mt-[9px] mb-[22px] max-w-[60%] text-[13px] leading-[1.45] tracking-[-.015em] text-muted xs:max-w-[55%] sm:mt-2.5 sm:mb-[18px] sm:max-w-none sm:text-sm sm:leading-[1.55] md:text-[15px] lg:mt-3 lg:mb-[26px] xl:text-base">
          {savedOnly ? signedIn ? "Produk pilihanmu yang tersimpan di akun ini." : "Produk pilihanmu yang tersimpan di browser ini." : "Langganan AI, kredit API, aplikasi desain, VPN, dan streaming di PAWA."}
        </p>
        <div className="flex h-[42px] max-w-[438px] items-center gap-3 border border-stroke bg-paper px-3 text-muted focus-within:border-ink sm:h-[46px] sm:pr-[13px] sm:pl-4">
          <Search />
          <input
            className="h-full w-0 flex-1 text-base text-ink placeholder:text-muted focus-visible:outline-none sm:text-sm"
            ref={search} aria-label="Cari produk" maxLength={120} placeholder="Cari produk..." value={query}
            onChange={event => onChange(event.target.value)}
            onKeyDown={event => { if (event.key === "Escape") onChange(""); }}
          />
          {query ? (
            <button aria-label="Hapus pencarian" onClick={() => { onChange(""); search.current?.focus(); }}><X /></button>
          ) : (
            <kbd className="hidden border border-line bg-subtle px-[7px] py-0.5 font-mono text-xs sm:inline">/</kbd>
          )}
        </div>
      </div>
      <div aria-hidden className="absolute top-3.5 right-0 -z-1 h-[calc(100%-78px)] w-[40%] bg-[url('/store.svg')] bg-contain bg-center bg-no-repeat xs:top-2.5 xs:w-[45%] sm:top-auto sm:right-[2%] sm:h-[87%] lg:right-[4%] lg:w-[43%] dark:hue-rotate-180 dark:invert" />
    </section>
  );
}

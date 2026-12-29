"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";

/** Muncul setelah gulir satu layar, tepat di atas tombol chat. */
export function ScrollTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(window.scrollY > window.innerHeight);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);
  if (!shown) return null;
  return (
    <button type="button" aria-label="Kembali ke atas" title="Kembali ke atas"
      className="fixed right-4 bottom-[72px] z-3 grid size-12 place-items-center border border-stroke bg-paper hover:bg-subtle md:right-6 md:bottom-20"
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}>
      <ArrowUp className="size-5" />
    </button>
  );
}

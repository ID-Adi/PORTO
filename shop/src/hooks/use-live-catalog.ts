import { useEffect, useState } from "react";
import { base } from "@/lib/shop-auth";

/**
 * Angka yang bertambah setiap kali harga atau stok berubah di server. Komponen membaca ulang datanya sendiri.
 * Koneksi ditutup saat tab tidak terlihat, lalu data dibaca ulang saat pembeli kembali.
 */
export function useLiveCatalog() {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!base) return;
    let source: EventSource | undefined, retry: ReturnType<typeof setTimeout> | undefined, delay: ReturnType<typeof setTimeout> | undefined;
    let missed = false;
    // Jeda acak supaya semua pengunjung tidak meminta katalog pada detik yang sama.
    const bump = () => { clearTimeout(delay); delay = setTimeout(() => setRevision(n => n + 1), Math.random() * 1500); };
    const close = () => { clearTimeout(retry); source?.close(); source = undefined; };
    const connect = () => {
      if (source || document.hidden) return;
      const now = source = new EventSource(new URL("/api/shop/catalog/stream", base));
      now.addEventListener("ready", () => { if (missed) bump(); missed = false; });
      now.addEventListener("change", bump);
      now.onerror = () => {
        missed = true;
        // Browser menyambung ulang sendiri kecuali server menolak dengan status error.
        if (now.readyState === EventSource.CLOSED) { close(); retry = setTimeout(connect, 30_000); }
      };
    };
    const visibility = () => { if (document.hidden) { missed = true; close(); } else connect(); };
    connect();
    document.addEventListener("visibilitychange", visibility);
    return () => { clearTimeout(delay); close(); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  return revision;
}

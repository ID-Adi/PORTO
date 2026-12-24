import { useEffect, useState } from "react";
import { products } from "@/data/products";

export function useCollection(key: string) {
  const [ids, setIds] = useState<string[]>([]);

  useEffect(() => {
    function read() {
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        if (Array.isArray(saved)) {
          setIds(products.filter(p => saved.includes(p.id)).map(p => p.id));
        }
      } catch {
        // Private browsing can disable storage. Keep the in-memory session usable.
      }
    }
    read();
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) read();
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  function update(next: string[]) {
    setIds(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Storage may be full or blocked.
    }
  }

  function toggle(id: string) {
    update(ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);
  }

  return { ids, toggle, remove: (keys: string[]) => update(ids.filter(id => !keys.includes(id))), clear: () => update([]), items: products.filter(p => ids.includes(p.id)) };
}

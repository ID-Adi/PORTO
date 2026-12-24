import { useCallback, useEffect, useRef, useState } from "react";
import { client, type User } from "@/lib/shop-auth";

export function useShopSession() {
  const [user, setUser] = useState<User | null>();
  const generation = useRef(0);
  const update = useCallback((next: User | null) => {
    generation.current++;
    setUser(next);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function restore() {
      const id = ++generation.current;
      try {
        const result = await client.session();
        if (mounted && id === generation.current) setUser(result.user);
      } catch {
        // Keep the catalog usable during outages. Only a server reply can confirm a session.
        if (mounted && id === generation.current) setUser(null);
      }
    }
    void restore();
    window.addEventListener("focus", restore);
    window.addEventListener("pageshow", restore);
    return () => {
      mounted = false;
      window.removeEventListener("focus", restore);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return { user, update };
}

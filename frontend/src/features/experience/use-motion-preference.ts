"use client";

import { useSyncExternalStore } from "react";

function subscribe(callback: () => void) {
  const query = matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

// The server and hydration render are always still and readable.
export function useMotionPreference() {
  return useSyncExternalStore(
    subscribe,
    () => !matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

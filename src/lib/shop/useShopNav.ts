"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";

export function useShopNav() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => Object.fromEntries(
    [...params.entries()]
      .filter(([key]) => key.startsWith("f_"))
      .map(([key, value]) => [key.slice(2), value.split(",").filter(Boolean)]),
  ), [params]);

  function set(patch: Record<string, string | null>, mode: "push" | "replace" = "push") {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    router[mode](query ? `${path}?${query}` : path, { scroll: false });
  }

  return {
    group: params.get("g") ?? "all",
    department: params.get("d"),
    category: params.get("c"),
    type: params.get("t"),
    filters,
    set,
  };
}

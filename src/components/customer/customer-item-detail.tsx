"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { CustomerItemOptionsSheet } from "./customer-item-options-sheet";
import { useCart } from "./cart-store";

export function CustomerItemDetail({ productId, vendorSlug }: { productId: string; vendorSlug: string }) {
  const cart = useCart();
  const router = useRouter();

  const closePage = useCallback(() => {
    if (document.referrer && new URL(document.referrer).origin === window.location.origin) router.back();
    else router.replace(`/v/${vendorSlug}`);
  }, [router, vendorSlug]);

  return <CustomerItemOptionsSheet
    productId={productId}
    lines={cart.lines}
    add={cart.add}
    replace={cart.replace}
    onClose={closePage}
    fullPage
  />;
}

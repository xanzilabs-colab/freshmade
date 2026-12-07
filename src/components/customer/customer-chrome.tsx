"use client";

import { usePathname } from "next/navigation";
import { ActiveOrderBar } from "./active-order-bar";
import { CustomerBottomNav } from "./bottom-nav";
import { CustomerSession } from "./cart-store";
import { CustomerPermissionPrompt } from "./customer-permission-prompt";
import { CustomerAddressPicker } from "./customer-address-picker";
import { CustomerFooter } from "./customer-footer";

export function CustomerChrome() {
  const path = usePathname();
  if (path === "/" || path.startsWith("/vendor") || path.startsWith("/driver") || path.startsWith("/admin") || path.startsWith("/api/")) return null;
  return <>
    <CustomerSession />
    {path === "/order" && <CustomerPermissionPrompt />}
    <CustomerAddressPicker />
    <ActiveOrderBar />
    <CustomerBottomNav />
    <CustomerFooter />
  </>;
}

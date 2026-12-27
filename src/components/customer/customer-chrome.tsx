"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ActiveOrderBar } from "./active-order-bar";
import { CustomerBottomNav } from "./bottom-nav";
import { CustomerSession } from "./cart-store";
import { CustomerAddressPicker } from "./customer-address-picker";
import { CustomerFooter } from "./customer-footer";
import { shouldRenderCustomerChrome } from "@/lib/customer-chrome-routing";

export function CustomerChrome() {
  const path = usePathname();
  const [footerHost, setFooterHost] = useState<HTMLElement | null>(null);
  const hasOrdersDock = path === "/orders" || /^\/orders\/[^/]+$/.test(path);

  useEffect(() => {
    setFooterHost(document.querySelector<HTMLElement>(".customer-app"));
  }, [path]);

  if (!shouldRenderCustomerChrome(path)) return null;
  return <>
    {!path.startsWith("/orders") && <CustomerSession />}
    <CustomerAddressPicker />
    <ActiveOrderBar />
    <CustomerBottomNav />
    {hasOrdersDock || !footerHost ? <CustomerFooter /> : createPortal(<CustomerFooter />, footerHost)}
  </>;
}

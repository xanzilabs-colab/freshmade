import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("customer bottom navigation CSS", () => {
  it("keeps the customer bottom nav visible on desktop web widths", () => {
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");

    expect(css).not.toContain("@media(min-width:1024px){\n  .cm-tabbar{display:none}\n}");
    expect(css).toContain("@media(min-width:1024px){\n  .cm-tabbar{");
  });

  it("renders and mounts the customer bottom nav component", () => {
    const component = readFileSync(
      resolve(process.cwd(), "src/components/customer/bottom-nav.tsx"),
      "utf8",
    );
    const chrome = readFileSync(
      resolve(process.cwd(), "src/components/customer/customer-chrome.tsx"),
      "utf8",
    );

    expect(component).toContain("aria-label=\"Customer navigation\"");
    expect(component).toContain("href={item.href}");
    expect(chrome).toContain("<CustomerBottomNav />");
  });
});

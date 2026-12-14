import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewFeed } from "@/components/customer/review-feed";

describe("review feed", () => {
  it("shows reviewer names, selected feedback tags, and written comments", () => {
    const html = renderToStaticMarkup(createElement(ReviewFeed, {
      title: "Reviews for the shop",
      description: "Customer feedback",
      backHref: "/shop",
      backLabel: "Shop",
      averageRating: 4.5,
      reviewCount: 1,
      reviews: [{
        rating: 5,
        body: "Fresh food and friendly service.",
        tags: ["Fresh and hot", "Friendly service"],
        customerName: "Amina",
        createdAt: "2026-12-01T10:00:00.000Z",
      }],
    }));

    expect(html).toContain("Amina");
    expect(html).toContain("Fresh and hot");
    expect(html).toContain("Friendly service");
    expect(html).toContain("Fresh food and friendly service.");
  });

  it("makes a rating-only review explicit instead of leaving a stars-only card", () => {
    const html = renderToStaticMarkup(createElement(ReviewFeed, {
      title: "Reviews for the item",
      description: "Customer feedback",
      backHref: "/shop/item",
      backLabel: "Item",
      averageRating: 4,
      reviewCount: 1,
      reviews: [{
        rating: 4,
        body: "",
        createdAt: "2026-12-01T10:00:00.000Z",
      }],
    }));

    expect(html).toContain("Rating only · No written comment");
  });
});

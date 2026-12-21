import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { ORDER_REVIEW_MAX_TAGS, ORDER_REVIEW_TAGS } from "@/lib/order-review-tags";
import { supabaseAdmin } from "@/lib/supabase/admin";

const OrderId = z.string().uuid();
const ReviewInput = z.object({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().max(2000).default(""),
  tags: z.array(z.enum(ORDER_REVIEW_TAGS)).max(ORDER_REVIEW_MAX_TAGS).default([]),
  photoPaths: z.array(z.string().min(1).max(500)).max(3).default([]),
  productReviews: z.array(z.object({
    productId: z.string().uuid(),
    rating: z.number().int().min(1).max(5).nullable(),
    body: z.string().trim().max(2000).default(""),
  })).max(40).default([]),
}).strict().superRefine((value, context) => {
  if (new Set(value.photoPaths).size !== value.photoPaths.length) {
    context.addIssue({ code: "custom", path: ["photoPaths"], message: "Review photos must be unique." });
  }
  if (new Set(value.tags).size !== value.tags.length) {
    context.addIssue({ code: "custom", path: ["tags"], message: "Review tags must be unique." });
  }
  if (new Set(value.productReviews.map((review) => review.productId)).size !== value.productReviews.length) {
    context.addIssue({ code: "custom", path: ["productReviews"], message: "Each menu item can only be rated once per order." });
  }
});

async function loadReviewableOrder(orderId: string, customerId: string) {
  const admin = supabaseAdmin();
  const { data: order, error } = await admin.from("orders")
    .select("id,number,service_number,status,is_demo,vendor_id,vendors(business_name,slug,department),order_items(product_id,name_snapshot,quantity)")
    .eq("id", orderId).eq("customer_id", customerId).maybeSingle();
  if (error) throw error;
  if (!order) throw new HttpError(404, "This order is not linked to the account currently signed in.");
  if (!["delivered", "collected"].includes(order.status) || order.is_demo) {
    throw new HttpError(409, "You can review this order after it has been completed.");
  }
  return { admin, order };
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const id = OrderId.parse((await context.params).id);
    const { admin, order } = await loadReviewableOrder(id, user.id);
    const productIds = [...new Set(order.order_items.map((item) => item.product_id))];
    const [{ data: review, error: reviewError }, { data: productReviews, error: productError }, { data: products, error: productsError }] = await Promise.all([
      admin.from("shop_reviews").select("rating,body,tags,photo_paths,created_at").eq("order_id", id).maybeSingle(),
      admin.from("product_reviews").select("product_id,rating,body").eq("order_id", id).eq("customer_id", user.id),
      productIds.length
        ? admin.from("products").select("id,product_images(path,sort_order)").in("id", productIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (reviewError) throw reviewError;
    if (productError) throw productError;
    if (productsError) throw productsError;
    const itemImageUrls = new Map((products ?? []).map((product) => {
      const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
      return [product.id, catalogImageUrl(image?.path ?? null, (path) =>
        admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      )];
    }));
    return Response.json({
      order: {
        id: order.id,
        number: order.number,
        service_number: order.service_number,
        vendor: order.vendors,
        items: order.order_items.map((item) => ({
          ...item,
          image_url: itemImageUrls.get(item.product_id) ?? null,
        })),
      },
      review: review ? {
        rating: review.rating,
        body: review.body,
        tags: review.tags ?? [],
        photoPaths: review.photo_paths,
        photos: (review.photo_paths ?? []).map((path: string) => admin.storage.from("review-images").getPublicUrl(path).data.publicUrl),
        createdAt: review.created_at,
      } : null,
      productReviews: productReviews ?? [],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const id = OrderId.parse((await context.params).id);
    const input = ReviewInput.parse(await request.json());
    const { admin, order } = await loadReviewableOrder(id, user.id);
    const orderedProducts = new Set(order.order_items.map((item) => item.product_id));
    if (input.productReviews.some((review) => !orderedProducts.has(review.productId))) {
      throw new HttpError(400, "A menu item in this review does not belong to the order.");
    }

    const prefix = `${user.id}/${id}/`;
    if (input.photoPaths.some((path) => !path.startsWith(prefix) || path.includes(".."))) {
      throw new HttpError(400, "One or more review photos are invalid.");
    }
    if (input.photoPaths.length) {
      const { data: storedFiles, error: filesError } = await admin.storage.from("review-images").list(`${user.id}/${id}`, { limit: 100 });
      if (filesError) throw filesError;
      const availablePaths = new Set((storedFiles ?? []).map((file) => `${prefix}${file.name}`));
      if (input.photoPaths.some((path) => !availablePaths.has(path))) {
        throw new HttpError(400, "One or more review photos could not be verified. Please select them again.");
      }
    }

    const { error } = await admin.rpc("save_order_reviews_with_tags", {
      p_order_id: id,
      p_customer_id: user.id,
      p_shop_rating: input.rating,
      p_shop_body: input.body,
      p_shop_tags: input.tags,
      p_photo_paths: input.photoPaths,
      p_product_reviews: input.productReviews,
    });
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

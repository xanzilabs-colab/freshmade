# Fetcha

Fetcha is a Next.js marketplace for local vendors, customers, and delivery drivers. The customer storefront, vendor portal, driver portal, and admin portal live in one app under separate route groups.

## Apps and routes

- Public landing page: `/`
- Customer marketplace: `/order`, `/v/[slug]`, `/cart`, `/checkout`, `/orders`
- Vendor app: `/vendor/login`, `/vendor/google-signup`, `/vendor/claim`, `/vendor`
- Driver app: `/driver/login`, `/driver/apply`, `/driver`, `/driver/active`, `/driver/map`
- Admin app: `/admin/login`, `/admin`, `/admin/vendors`, `/admin/drivers`, `/admin/customers`, `/admin/orders`, `/admin/payouts`
- Zernio WhatsApp webhook: `/api/webhooks/whatsapp`

In production, point the optional `VENDOR_APP_HOST`, `DRIVER_APP_HOST`, `ADMIN_APP_HOST`, and `ORDER_APP_HOST` hostnames at the same Next.js deployment. Middleware rewrites each portal hostname to its matching route group and the ordering hostname root to `/order`. The canonical customer app URL is `/order`; a separate ordering subdomain is optional and requires DNS/Vercel domain configuration. Local development uses `http://localhost:3000`.

## Local setup

1. Use Node.js 20 or newer. Install packages with `npm ci`.
2. Copy `.env.example` to `.env.local` and fill in the required Supabase and app values.
3. Create a Supabase project. Apply the numbered SQL files in `supabase/migrations/` in order using the Supabase SQL editor. Enable the required database extensions as described in the migration comments. The cron job in `0007_cron.sql` is optional; add the named Vault secrets before applying it if scheduled cleanup is needed. Migrations `0015_customer_addresses.sql` and `0016_payment_failure.sql` are required for customer address management and mock payment failure handling. Apply later migrations through `0036_driver_orders_off_duty_visibility.sql` before testing Paystack sandbox orders.
4. In Supabase **Authentication → Sign In / Providers**, enable **Allow anonymous sign-ins** for customer browsing and cart sessions, and configure Google as described below. Customers must link Google or sign in with a verified WhatsApp account before placing an order.
5. Set the staff account variables in `.env.local`, then run `npm run seed:staff`. An admin account is optional when you only need to seed `DRIVER1` and/or `DRIVER2`.
6. Start the app using `npm run dev`, then open `http://localhost:3000`.

Vendor submissions are reviewed manually in `/admin/vendors`; submitting does not approve a shop automatically. Approvals require the vendor's ID document, front-facing selfie, and proof of account. Admins can suspend or revoke an account with a recorded reason, and reinstate it later. The admin overview and vendor/customer lists use completed orders (`delivered` or `collected`) for completion and sales metrics; demo/sample vendor history is excluded. Sales/spend are item totals after discounts and exclude delivery and service fees. Vendor fee plans and ledger fee entries are displayed as recorded; this app does not automatically charge vendor fees.

Setting `DRIVER1_EMAIL`/`DRIVER1_PASSWORD` and `DRIVER2_EMAIL`/`DRIVER2_PASSWORD` in Vercel does not create Supabase Auth accounts by itself. Run `npm run seed:staff` once in a trusted environment with the production Supabase URL, service-role key, and the driver variables available. The script creates or updates the Auth users and driver profiles, sets their role to `driver`, and marks them as real (non-demo) drivers; running it again updates their passwords. Do not add the seeder to the deployment build. In Vercel, add all of these as Environment Variables for Production; mark passwords and `SUPABASE_SERVICE_ROLE_KEY` as Sensitive. Email values can be ordinary variables (or marked Sensitive if preferred).

The app requires the Supabase URL, anon key, service-role key, `CRON_SECRET`, and `BANK_DETAILS_ENCRYPTION_KEY` for full operation. Never expose the service-role key or commit `.env.local`.

## Google sign-in

Google OAuth is handled by Supabase. In Google Cloud, add the Supabase callback URL as an **Authorized redirect URI**:

`https://ydlwbvxpxjpehxvlslqp.supabase.co/auth/v1/callback`

In Supabase **Authentication → Sign In / Providers → Google**, enable the provider and enter the Google OAuth client ID and client secret. In **Authentication → URL Configuration**, set the Site URL to the customer app origin and add these **Redirect URLs**:

- `http://localhost:3000/auth/callback`
- `https://itsfreshmade.vercel.app/auth/callback`
- `https://app.getfetcha.co.za/auth/callback`
- `https://vendor.getfetcha.co.za/auth/callback`
- `https://driver.getfetcha.co.za/auth/callback`

Production callbacks use the root `/auth/callback` path on each app's own hostname. Add any other preview app origins that users will visit. The Google callback above is for Google Cloud; the app callback paths are the separate Supabase redirect allowlist. Keep the client secret in Supabase, not in browser code or committed files. `.env.local` is ignored, and Google credential JSON files are ignored as well.

Customers can link Google to the guest session used for their cart and existing orders, verify a WhatsApp number onto the current customer account, or sign in with a previously verified WhatsApp account. Checkout blocks anonymous sessions so new orders stay attached to a recoverable account; the cart remains saved on the device while the customer links or signs in. Enable **Allow manual linking** in Supabase Auth settings for Google identity linking; this is a project setting, not a database migration. Existing drivers can sign in with their staff credentials, then open `/driver/account` and select **Connect with Google**; after linking, they can use **Continue with Google** on the driver login page. Supabase can also automatically link identities with the same email, but drivers should use the signed-in connection flow to confirm the intended account. New vendors must also verify a WhatsApp number and complete shop details before vendor access is created. Driver Google sign-ups submit a WhatsApp-verified application; an admin must approve it in `/admin/drivers` before driver access is provisioned. Apply `0030_google_auth.sql` before enabling driver applications.

Browser push uses `push_subscriptions` and `notification_outbox` from `0004_messaging.sql`, the access rules in `0005_rls.sql`, and the dedupe key from `0014_notification_dedupe.sql`. Generate one VAPID key pair with `npx web-push generate-vapid-keys`; set the matching `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in `.env.local` and the Vercel environments, then redeploy. Keep the private key out of source control.

For automatic delivery and retries, add `freshamade_app_url` and `freshamade_cron_secret` to Supabase Vault, then apply `0007_cron.sql` followed by `0035_schedule_notification_dispatch.sql`. Migration `0035` enables `pg_cron` and `pg_net` when available, verifies the Vault secrets, and replaces any prior sweep schedule. Set the same secret as `CRON_SECRET` in Vercel. Successful payment confirmation attempts the vendor's new-order WhatsApp immediately; the scheduled job dispatches pending WhatsApp and push notifications and retries failures through `/api/cron/sweep`.

Vendor earnings, payout requests, and recurring payout schedules are available from the vendor app's Earnings tab. Scheduling is enabled after a shop has been approved and operating for more than 30 days, and requires saved bank details. A weekly or monthly schedule creates a normal payout request for the available balance; admins still approve and transfer it manually. Scheduled requests run at 09:00 South African time, and monthly dates that do not exist in a shorter month use that month's last day. Apply `20261214201000_vendor_scheduled_payouts.sql` and keep the `0035` cron sweep configured for due schedules to be processed.

Customer Fetcha IDs and wallet IDs, deposits, wallet checkout, PIN-protected transfers, and wallet refunds are managed by `20261214232000_customer_wallets.sql`. Apply this migration before enabling the customer wallet UI. Local mock and Paystack test-mode deposits and spending are marked as demo; mock payments are disabled in production.

## WhatsApp

WhatsApp is integrated through Zernio; this app does not call Meta APIs directly. Customer login can use the existing one-time code sent by the customer to Fetcha; verified customer sign-in and other phone-verification flows can send a code through the approved `login_code` Authentication template. The signed Zernio webhook is hosted as a Supabase Edge Function and forwards unrelated WhatsApp messages to the Next.js webhook.

To deploy the customer WhatsApp login, link the Supabase CLI to the project, apply migrations with `supabase db push`, and deploy both functions with `supabase functions deploy create-whatsapp-login` and `supabase functions deploy zernio-whatsapp-webhook`. Set `WHATSAPP_LOGIN_CODE_SECRET` (at least 32 random characters), `WHATSAPP_BUSINESS_NUMBER` (international digits, e.g. `27821234567`), `ZERNIO_WEBHOOK_SECRET` (the same secret registered with Zernio), `ZERNIO_API_KEY`, and `NEXT_PUBLIC_APP_URL` (the deployed Next.js origin, used to forward existing bot traffic) as Supabase Edge Function secrets. Also set `WHATSAPP_BUSINESS_NUMBER` as a server-only Next.js environment variable so login pages can link directly to Fetcha; if omitted, the app uses the configured support WhatsApp number. Never expose these values as `NEXT_PUBLIC_*` secrets. Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` must also be set for the app. In a trusted local environment, set `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET`, `NEXT_PUBLIC_APP_URL`, and `NEXT_PUBLIC_SUPABASE_URL` in `.env.local`, connect exactly one healthy WhatsApp account in Zernio, then run `npm run wa:register`; it registers or updates the account-scoped `message.received` webhook to the Edge Function and sends a test event.

Sign-in and verification codes first use the approved `login_code` template (`{{1}}` is the six-digit code), which can start a conversation when the recipient has not messaged recently. If that template fails while the 24-hour conversation window is open, the app immediately retries the code as a normal WhatsApp message. If no window is available, existing fallbacks direct customers to WhatsApp login, existing vendors to message `LOGIN`, and new vendors to message `REGISTER`. These template starts are only made in response to a code request and count toward the WhatsApp account's unique-conversation allowance. The `vendor_new_order` template is still required for vendor order notifications. See [docs/zernio-gaps.md](./docs/zernio-gaps.md) for live-provider checks that still require credentials.

Parcel WhatsApp tracking requires the approved Utility template `customer_parcel_update` with five body variables in this order: contact name, parcel reference, status, status detail (including any PIN), and public tracking URL. Order arrival notifications use `customer_driver_outside` with two variables: customer name and order number. Enable WhatsApp updates when booking only after the sender confirms the recipient has agreed to receive them; existing WhatsApp opt-outs are always respected. If automatic recipient messages are not enabled, the sender can share the live tracking link and delivery PIN from the parcel tracking page.

## Maps

The driver map uses OpenStreetMap raster tiles and displays customer drop-off locations only for orders claimed by the signed-in driver. Review the tile provider's usage policy and attribution requirements before launch.

Delivery quotes use driving distances from the public OSRM demo service and the distance bands in migration `0017_lebowakgomo_delivery_bands.sql`. The demo service is free and requires no API key, but has no availability guarantee and may withdraw access. For production reliability, run a permitted OSRM instance or select a hosted routing provider; routing failures are surfaced and never silently replaced with straight-line estimates.

## Demo marketplace listings

Set `DEMO_VENDORS=true` to include the 10 seeded sample shops (two each for Hot Plates, Fresh Bakes, Kotas, Garden Fresh, and Drinks & Snacks) in marketplace discovery and storefronts. Set it to `false` to hide sample shops and their products; it defaults to `false` when unset. Apply `0018_demo_vendors.sql` after the earlier migrations and apply all later migrations in order, including `0032_demo_order_classification.sql`, which marks customer checkouts from demo vendors for the demo driver workspace. Demo logos and menu/cover artwork are local SVG assets under `public/demo/`, not external image links. All sample shop locations and phone values are fictional; confirm real vendor details and locations before launch.

For hosted sandbox checkout testing (including real vendors), configure `PAYMENT_PROVIDER=paystack`, `PAYSTACK_MODE=test`, and `PAYSTACK_RESTRICTED_KEY_TEST` from your Paystack test account. Test transactions update order status so you can exercise vendor fulfillment, but are recorded as `paystack_test` and do not create vendor-sale or driver-delivery payout earnings. Demo-shop orders always require test mode and are rejected if Paystack is live. Switch to `PAYSTACK_MODE=live` and configure the live restricted key only when you intend to collect real payments. Demo-driver drop-offs use fictional coordinates and contact details, not the customer's submitted address or phone.

### Vendor demo workspace

Apply `0019_vendor_demo_workspace.sql` after `0018_demo_vendors.sql`. It prepares Mma's Home Kitchen as the editable vendor-portal demo; its 28 fictional completed orders are seeded automatically when the shop is claimed. They use the `demo` payment provider and create no wallet ledger entries or withdrawable balance.

To claim it with a phone number you control, set `NEXT_PUBLIC_APP_URL` to the deployed app URL and `DEMO_VENDOR_PHONE` to your South African number in your private `.env.local`, with the production Supabase URL and service-role key configured. Run `npm run vendor:demo:claim-link`, then open the one-time link it prints within 24 hours. The claim signs you in on the same host where you opened that link. `/vendor/demo/18000000-0000-4000-8000-000000000001` is also available as a public, read-only preview; the owner sees the editable workspace when signed in. If the demo is already claimed, the script prints the preview URL instead of failing. Menu edits persist in Supabase.

### Authenticated demo driver

Apply `0020_demo_driver_workspace.sql` after `0019_vendor_demo_workspace.sql` and before deploying this code. Set `DEMO_DRIVER_EMAIL`, a private `DEMO_DRIVER_PASSWORD` of at least 12 characters, and optionally `DEMO_DRIVER_NAME` / `DEMO_DRIVER_VEHICLE` in `.env.local`. With the Supabase URL and service-role key configured, run `npm run seed:demo-driver`; sign in at `/driver/login` with those credentials. It seeds a current delivery, an inbound delivery to claim, 14 completed deliveries, and fictional pending/available earnings. Demo jobs are isolated from real driver offers, notifications, GPS collection, and withdrawable payouts.

### Menu item categories

Apply `0021_product_menu_categories.sql` after the demo workspace migrations. Vendors can choose a standard or custom category for each menu item; vendor menu management and customer storefronts group items under those category headings. `Chickens` is available as a menu category for livestock vendors and is assigned automatically during WhatsApp onboarding.

### Shop categories

Apply `0050_vendor_category_restructure.sql`, then `0051_livestock_safety_and_inventory.sql`, after the earlier category migrations. The final 11 main shop categories are Shisanyama & Braai (Braai Plates (Steak, Chicken, Wors); Slap Chips & Sides), Street Food & Kotas (Kotas; Bunny Chows; Slap Chips), Traditional Plates (Stews & Pap (Beef/Mutton)), Offal & Walkaways (Mogodu (Tripe); Walkaways (Chicken Feet/Heads); Skopo (Smiley)), Bakeries & Cafés (Muffins & Cupcakes; Whole Cakes & Slices), Desserts & Ice Cream (Frozen Treats (Ice cream, Sorbets, Slushies, Popsicles); Dessert Cups (Cake-in-a-cup, Malva pudding cups)), Groceries & Fresh Produce (Fresh Veg & Herbs), Home & Garden Nurseries (Plants & Garden Stuff), Liquor Stores (Beer & Ciders; Wine & Spirits), Restaurants & Fast Food (Burgers, Fast Food & Mains; Fries & Chips), and Live Stock (Live Chickens, Goats, and Sheep; Cow is disabled). Old categories are deactivated and existing shops are reassigned to the closest matching category. Shop categories are separate from menu-item categories.

Live Stock shops must save a stock count for every livestock listing each South African morning before opening; the marketplace and checkout treat the shop as closed until today's counts are saved. The stock tracker controls item availability and invalidates the daily update if a livestock listing, selling unit, colour, or stock setting changes. Vendors can optionally set a maximum live-bird quantity per order. Live Stock shops always support both collection and delivery. Delivery orders are marked as Live Stock orders, can only be claimed by an admin-designated driver assigned the platform logistics van, and the van cannot claim another job while a Live Stock delivery is active. The app supplies the direct supplier pickup and customer drop-off route; physical stops and handling cannot be verified by the app alone.

Apply `20270130000000_livestock_vendor_listings.sql` after the existing migrations and before deploying this change to activate the Live Chickens, Goats, and Sheep listing categories. Livestock vendors can create their own listings (not catalogue products), choose White or Brown for chickens, set a single, weight, or counted bundle unit and price, and maintain availability through the daily stock tracker. Browse shows in-stock listings in a dedicated Fresh Live Stock section with two cards visible side-by-side.

### Delly Eats menu

The `seed:delly-eats` script creates the `Delly Eats` vendor account and imports the local `delly_menu.json` source file into its menu, including the source sections (with `Streetwise` grouped as `Fried Chicken`), prices, descriptions, and HTTPS product-image links. Hidden products are skipped. Vendor classification is separate from product menu categories: Delly Eats is classified under `Restaurants & Fast Food` → `Burgers, Fast Food & Mains`, while menu sections such as Wings and Burgers remain on their individual products. The supplied JSON is a KFC South Africa menu export; confirm that you have permission to reuse its menu content and hosted images. The JSON is intentionally not checked into Git. Menu prices are imported from the JSON's `availability.price` values in cents. It also sets the address to `Cnr R518 & R579, Lebowakgomo-F, Lebowakgomo, 0737` and hours to 7:00–21:00 Sunday–Thursday and 7:00–22:00 Friday–Saturday. The shop is created as a draft so its owner can complete the approval checklist and submit for review. The address is saved as text; confirm the exact map pin in the vendor location settings, and complete required compliance documents before approval.

Before running the script, ensure the Supabase project has all app migrations applied through `0051_livestock_safety_and_inventory.sql`. Set `DELLY_EATS_EMAIL`, `DELLY_EATS_PASSWORD`, `DELLY_EATS_WHATSAPP`, `NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in a trusted environment. In Vercel, the email can be a regular Environment Variable; mark the password, WhatsApp number, and service-role key as Sensitive. The script confirms the email and resets its password on repeat runs; do not run it with an account you do not control.

Run locally with the variables available in `.env.local` (the script loads that file):

```bash
npm run seed:delly-eats
```

For Vercel Production variables, link the project and use the latest Vercel CLI if your installed CLI rejects the `--` command separator:

```bash
npx vercel@latest env run -e production -- npm run seed:delly-eats
```

This is an account/menu seeder, so no additional SQL migration is required. Do not run it during a deployment build.

### Vendor verification documents

Apply `0022_vendor_compliance_documents.sql` after `0021_product_menu_categories.sql`. WhatsApp onboarding accepts an ID document (PDF/image) and a front-facing selfie, with an option to upload later in the vendor app. Vendors also upload a proof-of-account letter or statement from bank settings. All three are required before a new vendor can be submitted for review or approved. Existing active vendors missing any of the files receive a 30-day deadline; after that, their store is hidden from discovery and new checkout/quote requests are blocked until they upload the missing files. Documents are stored in the private `vendor-private` bucket and signed access is restricted to the vendor and authorized admins.

Apply `0023_vendor_app_signup.sql` after `0022_vendor_compliance_documents.sql`, then apply `0024_livestock_category.sql` to add the Livestock vendor category. WhatsApp onboarding assigns Livestock menu items to the `Chickens` menu category; the same category is available in the vendor menu editor and customer storefront.

Apply `0025_vendor_operating_area.sql` after the earlier migrations to enable the vendor map picker’s private operating-area boundary. The location settings page supports street and satellite maps, pin selection, and drawing an operating-area box.

## Payments and production

`PAYMENT_PROVIDER=mock` is only a development path. No real payment gateway has been integrated because its API documentation and credentials have not been supplied. Production checkout deliberately refuses the mock flow. Add and test the selected provider before accepting live payments.

Before deploying, run:

```bash
npm run lint
npm test
npm run build
```

Also apply and verify the SQL migrations in a non-production Supabase project, configure production auth redirect URLs, and exercise the Zernio webhook and delivery flows with sandbox credentials.

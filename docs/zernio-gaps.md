# Zernio production checks

The adapter follows the current Zernio API documentation: Bearer API-key authentication, automatic discovery of one connected WhatsApp account, approved templates for conversation-opening messages, HMAC-SHA256 webhook verification, and Zernio-hosted authenticated media downloads. It does not call the Meta API directly.

Before production, configure `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET`, and the general `NEXT_PUBLIC_APP_URL`; connect exactly one healthy WhatsApp account in Zernio; and approve the templates below in language `en`. The template names and variable order are matched exactly:

- `login_code`: `{{1}}` is the six-digit code.
- `vendor_new_order`: `{{1}}` order number, `{{2}}` item count, `{{3}}` total in rand. Use the approved body `New Fetcha order #{{1}}. Items: {{2}}. Total: R{{3}}. Reply ORDERS to view and manage your orders in WhatsApp.` New-order alerts include interactive Accept/Decline buttons when the conversation window is open. If Zernio reports that the window has expired, the app falls back to this template, which allows the vendor to reply with `ACCEPT <number>` or `DECLINE <number>`.
- `vendor_driver_pickup`: `{{1}}` order number, `{{2}}` driver pickup code. Use the approved body `Order {{1}} is ready for driver pickup. Ask the driver to show their Fetcha app and match this pickup code before handing over the order: {{2}}.` The app sends this to the vendor as a normal WhatsApp message when possible and uses the approved template if the messaging window has expired.
- `customer_order_confirmed`, `customer_order_accepted`, `customer_order_picked_up`, `customer_on_the_way`: `{{1}}` customer name, `{{2}}` order number.
- `customer_order_ready`: `{{1}}` customer name, `{{2}}` order number, `{{3}}` collection/delivery PIN.
- `customer_order_completed`: `{{1}}` customer name, `{{2}}` order number, `{{3}}` final status.
- `customer_order_declined`, `customer_order_not_collected`: `{{1}}` customer name, `{{2}}` order number.

OTP delivery first sends the approved `login_code` template, including when the recipient has not messaged Fetcha or the 24-hour window has closed. If template delivery fails and the existing conversation window is open, the app immediately retries as a free-form code message. If no window is available, the existing route-specific WhatsApp fallback is returned instead. Template starts occur only in response to an OTP request and are subject to the account's unique-conversation allowance.

The app sends free-form order updates inside an open WhatsApp conversation and uses approved templates when that window is closed. Vendor `MENU` shows active orders, shop availability, and help; `ORDERS`/`WAITING` lists new, preparing, and ready orders. Selecting an order shows its item details and next step. Vendors can use `ACCEPT <number>`, `DECLINE <number>`, `READY <number>`, and `COLLECTED <number>` as text commands. `HELP` lists these commands. Then run `npm run wa:register`. The script scopes the webhook to that account, subscribes only to `message.received`, and sends a test event. Vendor sign-in sends the signup-purpose code and transitions an unrecognized number into onboarding.

A live Zernio account was not available for end-to-end verification in this workspace. Test an inbound text, button/list reply, location, image, and PDF through the connected number. WhatsApp messages without `sender.phoneNumber` (including business-scoped user IDs) are intentionally skipped: the app stores WhatsApp contacts by phone number and must not mistake a provider-scoped ID for one.

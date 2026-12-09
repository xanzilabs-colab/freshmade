# Zernio production checks

The adapter follows the current Zernio API documentation: Bearer API-key authentication, automatic discovery of one connected WhatsApp account, approved templates for conversation-opening messages, HMAC-SHA256 webhook verification, and Zernio-hosted authenticated media downloads. It does not call the Meta API directly.

Before production, configure `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET`, and the general `NEXT_PUBLIC_APP_URL`; connect exactly one healthy WhatsApp account in Zernio; and approve the templates below in language `en`. The template names and variable order are matched exactly:

- `login_code`: `{{1}}` is the six-digit code.
- `vendor_new_order`: `{{1}}` order number, `{{2}}` item count, `{{3}}` total in rand. Use the approved body `New FreshMade order #{{1}}. Items: {{2}}. Total: R{{3}}. Reply ORDERS to view and manage your orders in WhatsApp.` The app also sends interactive Accept/Decline buttons when the 24-hour conversation window is open; vendors can also reply `ACCEPT <order number>` or `DECLINE <order number>`.
- `customer_order_confirmed`, `customer_order_accepted`, `customer_order_picked_up`, `customer_on_the_way`: `{{1}}` customer name, `{{2}}` order number.
- `customer_order_ready`: `{{1}}` customer name, `{{2}}` order number, `{{3}}` collection/delivery PIN.
- `customer_order_completed`: `{{1}}` customer name, `{{2}}` order number, `{{3}}` final status.
- `customer_order_declined`, `customer_order_not_collected`: `{{1}}` customer name, `{{2}}` order number.

The app sends free-form updates inside an open WhatsApp conversation and uses these approved templates when that window is closed. Then run `npm run wa:register`. The script scopes the webhook to that account, subscribes only to `message.received`, and sends a test event. Vendor sign-in sends the signup-purpose code and transitions an unrecognized number into onboarding. If recent inbound activity has no locally stored Zernio conversation ID, the app uses the approved template endpoint, which opens or reuses the thread.

A live Zernio account was not available for end-to-end verification in this workspace. Test an inbound text, button/list reply, location, image, and PDF through the connected number. WhatsApp messages without `sender.phoneNumber` (including business-scoped user IDs) are intentionally skipped: the app stores WhatsApp contacts by phone number and must not mistake a provider-scoped ID for one.

# Zernio sandbox verification

The adapter follows the supplied Zernio API notes, but no Zernio credentials or sandbox webhook were available in this workspace. Before production, test with the shared sandbox and inspect actual signed payloads for:

- The exact sender phone field (the adapter currently accepts `phoneNumber`, `phone`, `platformId`, or `id`).
- The location message shape and its latitude/longitude property names.
- How template quick-reply payloads are passed when opening a conversation. The current adapter sends template parameters only.
- Confirm conversation ID response shape, inbound interactive metadata fields, and webhook signature header against one real event.

Run `npm run wa:register` only after setting the Zernio API key, account details, public app URL, and webhook secret. Keep the provider configured as Zernio; there is no Meta Cloud API fallback in this implementation.

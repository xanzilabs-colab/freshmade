# Fetcha domains and Android apps

The host, Android application IDs, and APK download paths are centralized in [`config/fetcha-apps.json`](../../config/fetcha-apps.json). Deploy this repository once; the middleware routes each hostname to the existing page tree. Browser auth cookies are host-only, so customer, vendor, and driver subdomains do not share signed-in accounts. Capacitor apps also have separate Android package IDs and app-local WebView storage.

## Vercel domains and DNS

Add all of these domains to the same Vercel project and assign them to the production deployment:

| Hostname | Purpose |
| --- | --- |
| `getfetcha.co.za` | Landing page and support |
| `www.getfetcha.co.za` | Permanent redirect to the apex host |
| `app.getfetcha.co.za` | Ordering, `/order`, `/account` |
| `vendor.getfetcha.co.za` | Vendor portal, `/vendor` |
| `driver.getfetcha.co.za` | Driver portal, `/driver` |
| `admin.getfetcha.co.za` | Admin site, `/admin` |

At the DNS provider, use the exact targets Vercel displays for the project. Typical records are an apex `A` record for `@` to `76.76.21.21` and `CNAME` records for `www`, `app`, `vendor`, `driver`, and `admin` to `cname.vercel-dns.com`. Remove conflicting records and enable HTTPS for every hostname. Do not create separate deployments for the app subdomains.

`https://getfetcha.co.za/support` redirects to the landing page's customer-support section. Static files, API routes, `/.well-known/`, local development, and Vercel preview hostnames remain outside the portal rewrites.

## Production environment variables

Update these in the Vercel **Production** environment:

| Variable | Value / action |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | `https://app.getfetcha.co.za` |
| `NEXT_PUBLIC_APP_NAME` | Keep `Fetcha` |
| `ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS` | Set the JSON map described below after signing certificates are finalized |
| `FCM_SERVICE_ACCOUNT_JSON` | Set the Firebase service-account JSON for the same Firebase project used by all three Android apps |
| `VAPID_SUBJECT` | `mailto:support@getfetcha.co.za` (the code default is also updated) |

Keep the existing Supabase, Zernio, payment, VAPID-key, and other application secrets unchanged unless their values themselves are rotating. Vendor and driver browser push uses the VAPID web-push keys; native Android push uses Firebase Admin. Do not put service-account JSON, signing keys, or private credentials in the repository.

Set the Vercel project's Node.js runtime to **22 or newer**; the patched Firebase Admin SDK used for native FCM requires Node 22.

### App Links signing fingerprints

Create/sign the release APKs with the final release key before collecting fingerprints. If distributing through Play, include the **Play App Signing** certificate fingerprint as well as any direct-distribution release certificate. For debug-only verification, include the debug certificate too.

Set `ANDROID_APP_LINKS_SHA256_CERT_FINGERPRINTS` to a JSON object keyed by each package ID. Each value is an array of colon-separated SHA-256 fingerprints (64 hex digits):

```json
{
  "co.za.freshamade.app": ["AA:BB:...:11"],
  "co.za.freshamade.app.driver": ["AA:BB:...:11"],
  "co.za.freshamade.app.vendor": ["AA:BB:...:11"]
}
```

Use the actual fingerprint(s), not the example. A shared signing key can use the same fingerprint for all three IDs. `/.well-known/assetlinks.json` is served from every configured hostname and includes all three package IDs. It returns HTTP 503 until valid fingerprints for all packages are configured, rather than serving unverifiable or fabricated data.

## Firebase and native push

Register three Android apps in one Firebase project with these exact package IDs:

* `co.za.freshamade.app`
* `co.za.freshamade.app.driver`
* `co.za.freshamade.app.vendor`

Download each `google-services.json` into its matching source directory:

* `android/app/src/customer/google-services.json`
* `android/app/src/driver/google-services.json`
* `android/app/src/vendor/google-services.json`

Do not commit these Firebase configuration files. Gradle only enables Google's services plugin when all three flavor files are present; otherwise APKs still build, but native FCM registration is not enabled. Configure `FCM_SERVICE_ACCOUNT_JSON` with the matching Firebase project's server credential and enable Firebase Cloud Messaging. Web Push continues to use the existing VAPID keys. Native push tokens are stored as `fcm` subscriptions and sent through Firebase Admin.

## Google sign-in and Supabase

Google sign-in uses the existing Supabase Google provider. Native apps open the OAuth URL in the system browser and return through verified App Links; browser web sign-in stays on the current hostname.

In Supabase **Authentication → URL Configuration**, set the production Site URL to `https://app.getfetcha.co.za` and add these exact redirect URLs:

* `https://app.getfetcha.co.za/auth/callback`
* `https://vendor.getfetcha.co.za/auth/callback`
* `https://driver.getfetcha.co.za/auth/callback`

Retain any local and preview redirect URLs needed for development. In Google Cloud, retain the OAuth web client's Supabase callback URI, `https://<supabase-project-ref>.supabase.co/auth/v1/callback`, as an authorized redirect URI. Add the production hostnames as authorized JavaScript origins if required by the OAuth client configuration. No separate Google Android client is used by the current browser-based Supabase flow.

## Webhooks and payment return URLs

Update provider dashboards to the production endpoints:

| Provider | Endpoint |
| --- | --- |
| Zernio WhatsApp inbound webhook | `https://app.getfetcha.co.za/api/webhooks/whatsapp` |
| Paystack webhook | `https://app.getfetcha.co.za/api/webhooks/payments` |

Keep the current `ZERNIO_WEBHOOK_SECRET` and `PAYMENT_WEBHOOK_SECRET` values synchronized with their respective providers. The app constructs Paystack transaction return URLs under `/api/payments/return` (and wallet returns under `/api/account/wallet/deposit/return`); vendor payment flows may return to the vendor hostname. Allow the relevant Fetcha production hosts in the payment provider's callback/return URL controls. The webhook endpoints must remain publicly reachable over HTTPS.

## Build commands

Run these from the repository's `android` directory in PowerShell:

```powershell
.\gradlew.bat :app:assembleCustomerRelease
.\gradlew.bat :app:assembleDriverRelease
.\gradlew.bat :app:assembleVendorRelease
```

To sign all three flavors with one release key, create `android/keystore.properties` locally (it is git-ignored) with:

```properties
storeFile=C:/Users/<your-user>/fetcha-release.jks
storePassword=<your-store-password>
keyAlias=fetcha
keyPassword=<your-key-password>
```

Do not commit or share this file. Gradle signs the release APKs when this file exists and validates that all four values are present. Without it, the same tasks still produce unsigned APKs. The generated APKs are under `android/app/build/outputs/apk/{customer,driver,vendor}/release/`. A single key means all three packages use the same SHA-256 fingerprint in the App Links configuration.

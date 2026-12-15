import { GoogleIdentitySettings } from "@/components/auth/google-identity-settings";
import { VendorWhatsAppSettings } from "@/components/auth/vendor-whatsapp-settings";

export default function VendorSecuritySettingsPage() {
  return <main className="vendor-page">
    <div className="mx-auto max-w-2xl">
      <p className="vendor-tag">SHOP SETTINGS</p>
      <h1 className="mt-2 text-3xl font-black">Sign-in methods</h1>
      <VendorWhatsAppSettings />
      <GoogleIdentitySettings app="vendor" />
    </div>
  </main>;
}

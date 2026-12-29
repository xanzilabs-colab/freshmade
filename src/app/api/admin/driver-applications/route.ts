import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { signedVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("driver_applications")
      .select("id,user_id,full_name,email,phone_e164,vehicle_type,is_livestock_courier,application_source,id_document_path,driver_license_path,status,admin_note,created_at,reviewed_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const applications = await Promise.all((data ?? []).map(async (application) => {
      const [idDocumentUrl, driverLicenseUrl] = await Promise.all([
        signedVendorPrivateDocument(application.id_document_path, 300),
        signedVendorPrivateDocument(application.driver_license_path, 300),
      ]);
      return {
        id: application.id,
        user_id: application.user_id,
        full_name: application.full_name,
        email: application.email,
        phone_e164: application.phone_e164,
        vehicle_type: application.vehicle_type,
        is_livestock_courier: application.is_livestock_courier,
        application_source: application.application_source,
        status: application.status,
        admin_note: application.admin_note,
        created_at: application.created_at,
        reviewed_at: application.reviewed_at,
        idDocumentUrl,
        driverLicenseUrl,
      };
    }));
    return Response.json({ applications }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

"use client";

import { useState } from "react";
import { DriverApplications } from "@/components/admin/driver-applications";
import { ManualDriverManagement } from "@/components/admin/manual-driver-management";

export function DriverManagement() {
  const [tab, setTab] = useState<"applications" | "manual">("applications");
  return <>
    <div className="admin-driver-tabs" role="tablist" aria-label="Driver management sections">
      <button type="button" role="tab" aria-selected={tab === "applications"} onClick={() => setTab("applications")}>Applications</button>
      <button type="button" role="tab" aria-selected={tab === "manual"} onClick={() => setTab("manual")}>Manually vetted</button>
    </div>
    {tab === "applications" ? <DriverApplications /> : <ManualDriverManagement />}
  </>;
}

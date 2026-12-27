import LandingPage from "@/components/landing-page";
import { orderAppEnabled } from "@/lib/env";

export default function Page() {
  return <LandingPage orderAppEnabled={orderAppEnabled()} />;
}

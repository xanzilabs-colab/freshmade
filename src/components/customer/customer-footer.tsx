import Link from "next/link";
import { publicAppUrl } from "@/lib/public-app-url";

export function CustomerFooter() {
  return <footer className="cm-footer"><span>Fetcha · Lebowakgomo</span><Link href={publicAppUrl("/#/privacy/customers")}>Privacy</Link></footer>;
}

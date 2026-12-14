import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminDashboard } from "@/features/admin/dashboard";
import { getAdminSession } from "@/shared/auth/access";

export default async function AdminPage() {
  const login = await getAdminSession(await headers());
  if (!login) notFound();

  // Bind confirmations to the page's original login using pointContext's non-credential.
  const scope = createHash("sha256").update("wallet:" + login.session.token).digest("base64url");
  return <AdminDashboard key={scope} scope={scope} />;
}

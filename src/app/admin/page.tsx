import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getAdminSession } from "@/shared/auth/access";

export default async function AdminPage() {
  if (!(await getAdminSession(await headers()))) notFound();

  return (
    <main className="mx-auto max-w-4xl px-6 py-20 sm:px-10">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">관리자</h1>
    </main>
  );
}

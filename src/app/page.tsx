import { cookies, headers } from "next/headers";
import { Suspense } from "react";
import { AccountButton } from "@/features/sign-in/account-menu";
import { AuthEntry } from "@/features/sign-in/auth-entry";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { Home } from "./home";

async function Account({ searchParams }: PageProps<"/">) {
  const [requestHeaders, query] = await Promise.all([headers(), searchParams]);
  const session = await getAuthenticatedSession(requestHeaders).catch(() => null);
  const profile = session ? { name: session.user.name, image: session.user.image } : null;
  return <AuthEntry key={session?.session.createdAt.getTime()} profile={profile} loginFailed={query.login === "failed"} />;
}

export default async function HomePage(props: PageProps<"/">) {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return (
    <Home initialReduced={reduced} account={
      <Suspense fallback={<AccountButton busy aria-label="계정 확인 중" />}>
        <Account {...props} />
      </Suspense>
    } />
  );
}

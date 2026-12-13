import { headers } from "next/headers";
import { Suspense } from "react";
import { AccountButton } from "@/features/sign-in/account-menu";
import { AuthEntry } from "@/features/sign-in/auth-entry";
import { getAuthenticatedSession } from "@/shared/auth/access";

type AccountProps = Pick<PageProps<"/">, "searchParams"> & { notifySession?: boolean };

async function Account({ searchParams, notifySession }: AccountProps) {
  const [requestHeaders, query] = await Promise.all([headers(), searchParams]);
  const session = await getAuthenticatedSession(requestHeaders).catch(() => null);
  const profile = session ? { name: session.user.name, image: session.user.image } : null;
  return <AuthEntry sessionVersion={session?.session.createdAt.getTime()} profile={profile} notifySession={notifySession}
    loginFailed={query.login === "failed"} />;
}

export function PublicAccount(props: AccountProps) {
  return (
    <Suspense fallback={<AccountButton busy aria-label="계정 확인 중" />}>
      <Account {...props} />
    </Suspense>
  );
}

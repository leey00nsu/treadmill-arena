import { headers } from "next/headers";
import { AuthEntry } from "@/features/sign-in/auth-entry";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { Badge } from "@/shared/ui/badge";

const environmentLabel = "개발 환경";

export default async function HomePage({
  searchParams,
}: PageProps<"/">) {
  const [requestHeaders, query] = await Promise.all([headers(), searchParams]);
  const session = await getAuthenticatedSession(requestHeaders).catch(() => null);

  return (
    <main className="mx-auto max-w-4xl px-6 py-20 sm:px-10">
      <h1 lang="en" className="text-4xl font-semibold tracking-tight sm:text-5xl">
        Treadmill Arena
      </h1>
      <Badge
        aria-label={environmentLabel}
        className="mt-4"
        role="status"
        variant="secondary"
      >
        {environmentLabel}
      </Badge>
      <AuthEntry signedIn={Boolean(session)} loginFailed={query.login === "failed"} />
    </main>
  );
}

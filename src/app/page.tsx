import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { audienceCatalog } from "@/entities/collection/catalog";
import { AudienceProvider } from "@/features/arena-playback/audience-layer";
import { cookies } from "next/headers";
import { Home } from "./home";
import { PublicAccount } from "./public-account";

export default async function HomePage(props: PageProps<"/">) {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return (
    <AudienceProvider catalog={audienceCatalog}>
      <Home version={runtimeWeb()?.self.version} initialReduced={reduced} account={<PublicAccount notifySession searchParams={props.searchParams} />} />
    </AudienceProvider>
  );
}

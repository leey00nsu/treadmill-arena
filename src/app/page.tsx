import { audienceCatalog } from "@/entities/collection/catalog";
import { AudienceProvider } from "@/features/arena-playback/audience-layer";
import { cookies } from "next/headers";
import { Home } from "./home";
import { PublicAccount } from "./public-account";

export default async function HomePage(props: PageProps<"/">) {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return (
    <AudienceProvider catalog={audienceCatalog}>
      <Home initialReduced={reduced} account={<PublicAccount notifySession searchParams={props.searchParams} />} />
    </AudienceProvider>
  );
}

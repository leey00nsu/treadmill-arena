import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { cookies } from "next/headers";
import { Home } from "./home";
import { PublicAccount } from "./public-account";

export default async function HomePage(props: PageProps<"/">) {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return <Home version={runtimeWeb()?.self.version} initialReduced={reduced}
    account={<PublicAccount notifySession searchParams={props.searchParams} />} />;
}

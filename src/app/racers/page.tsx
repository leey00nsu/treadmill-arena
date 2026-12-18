import { cookies } from "next/headers";
import { getRacerGallery } from "@/entities/racer/gallery.server";
import { createDatabaseConnection } from "@/shared/db/connection";
import { PublicAccount } from "../public-account";
import { Racers } from "./racers";
import { pageMetadata } from "../site-metadata";

export function generateMetadata() {
  return pageMetadata("/racers");
}

async function readCatalog() {
  const connection = createDatabaseConnection();
  try {
    return await getRacerGallery(connection.db);
  } finally {
    await connection.close();
  }
}

export default async function RacersPage({ searchParams }: PageProps<"/racers">) {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  const racers = await readCatalog().catch(() => null);
  return <Racers racers={racers} initialReduced={reduced} account={<PublicAccount searchParams={searchParams} />} />;
}

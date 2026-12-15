import { getBaseRacerSeedRows } from "@/entities/racer/base-racers";
import type { RaceEntrant, RaceInput, runRace } from "@/features/race-simulation/server";
import { trackNames, type PreviewOptions, type PreviewResponse } from "./contract";

function isPreviewOptions(value: unknown): value is PreviewOptions {
  return !!value && typeof value === "object"
    && "track" in value && typeof value.track === "string" && Object.hasOwn(trackNames, value.track)
    && "layout" in value && (value.layout === "default" || (value.layout === "overtime" && value.track === "STANDARD"))
    && Object.keys(value).length === 2;
}

function prepareRace({ track, layout }: PreviewOptions) {
  const rows = getBaseRacerSeedRows().slice(0, track === "BRAWL" ? 10 : 8);
  const entrants = rows.map(({ id, colliderData, mass, friction, restitution }): RaceEntrant =>
    ({ id, colliderData, mass, friction, restitution }));
  // 연장 예시도 일반 경주와 같은 출전 순서와 규칙으로 계산한다.
  const input: RaceInput = { track, entrants, seed: layout === "overtime" ? 13 : 42 };
  const models = rows.map(({ id, name, glbUrl, thumbnailUrl, colliderData }) =>
    ({ id, name, glbUrl, thumbnailUrl, colliderData }));
  return { input, models };
}

export async function simulatePreview(request: Request, development: boolean, execute: typeof runRace) {
  const headers = { "Cache-Control": "no-store" };
  const reject = (status: number) => new Response(null, { status, headers });
  if (!development) return reject(404);

  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (request.headers.get("origin") !== `${url.protocol}//${host}`) return reject(403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return reject(415);
  }
  const options: unknown = await request.json().catch(() => null);
  if (url.search || !isPreviewOptions(options)) return reject(400);

  try {
    const { input, models } = prepareRace(options);
    const { result, replayGzip } = await execute(input);
    return Response.json({
      result,
      models,
      replayGzipBase64: Buffer.from(replayGzip).toString("base64"),
    } satisfies PreviewResponse, { headers });
  } catch (error) {
    console.error("개발용 경주 계산 실패", error);
    return reject(500);
  }
}

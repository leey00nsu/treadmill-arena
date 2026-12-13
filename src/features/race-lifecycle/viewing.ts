import type { ViewReport } from "../../shared/cheers";

export function parseReport(value: unknown): ViewReport | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2) return;
  const { raceId, proof } = value as ViewReport;
  if (typeof raceId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(raceId) ||
      typeof proof !== "string" || !proof || proof.length > 128) return;
  return { raceId: raceId.toLowerCase(), proof };
}

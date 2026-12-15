export const runtimeId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);

// 감독자는 루프백 준비 응답만 신뢰한다. 활성 준비와 공개 요청 허용 여부를 별도로 전달한다.
export type RuntimeReadiness = {
  status: string;
  version: string | null;
  generation: number | null;
  active: boolean;
  handoff?: boolean;
  publicPending?: boolean;
};

// Local scheduling is a process option, never a transition of the installation pointer.
export function localRunner(env: Record<string, string | undefined>) {
  if (env.RUNTIME_VERSION !== undefined || env.RUNTIME_SESSION !== undefined || env.COOLIFY_RESOURCE_UUID) return false;
  // The publisher checks for the full S3 config before this path is reached.
  // As with local volume mode, the store refuses any DB with a managed deployment.
  if ((!env.RACE_STORAGE_MODE || env.RACE_STORAGE_MODE === "s3") && env.RACE_S3_BUCKET?.trim()) return true;
  const db = URL.parse(env.DATABASE_URL ?? "");
  return env.NODE_ENV !== "production" &&
    !!db && ["postgres:", "postgresql:"].includes(db.protocol) &&
    ["127.0.0.1", "localhost", "[::1]"].includes(db.hostname) && !db.search && !db.hash;
}

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  const { openOperationLog } = await import("./shared/operation-events");
  const log = openOperationLog(process.env.DATABASE_URL, "WEB");
  // Web startup must not wait for PostgreSQL. Release the pool after the startup event.
  async function writeStartup() {
    await log.recorder.flush();
    if (log.recorder.buffered) setTimeout(writeStartup, 5000).unref();
    else await log.close();
  }
  void writeStartup();
}

import "server-only";

// Bound the actual stream, even for chunked bodies and compressed responses.
export async function boundedJson(source: Request | Response, limit: number): Promise<unknown> {
  const reader = source.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      limit -= value.byteLength;
      if (limit < 0) {
        void reader.cancel().catch(() => {});
        return;
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return;
  } finally {
    reader.releaseLock();
  }
}

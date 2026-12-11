import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/shared/auth/server";

export const { GET, POST } = toNextJsHandler(async (request) => {
  try {
    const auth = getAuth();
    if (auth) return await auth.handler(request);
  } catch {
    console.error("Authentication could not handle the request.");
  }

  return Response.json(
    { code: "AUTH_UNAVAILABLE", message: "Authentication is unavailable." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
});

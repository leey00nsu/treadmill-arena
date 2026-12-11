export function GET(request: Request) {
  const failed = new URL(request.url).searchParams.has("error");

  return new Response(null, {
    status: 303,
    headers: {
      Location: failed ? "/?login=failed" : "/",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

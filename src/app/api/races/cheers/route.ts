import { cheersRequest } from "./handler";

export const runtime = "nodejs";

export function POST(request: Request) {
  return cheersRequest(request);
}

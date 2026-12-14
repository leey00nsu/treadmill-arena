import { cheerStatusRequest } from "../handler";

export const runtime = "nodejs";

export function POST(request: Request) {
  return cheerStatusRequest(request);
}

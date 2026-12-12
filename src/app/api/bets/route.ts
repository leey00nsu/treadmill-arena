import { betsRequest } from "./handler";

export function GET(request: Request) {
  return betsRequest(request);
}

export function POST(request: Request) {
  return betsRequest(request);
}

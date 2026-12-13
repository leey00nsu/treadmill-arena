import { achievementsRequest } from "./handler";

export function GET(request: Request) {
  return achievementsRequest(request);
}

export function POST(request: Request) {
  return achievementsRequest(request);
}

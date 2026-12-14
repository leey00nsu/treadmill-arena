import { rankingsRequest } from "./handler";

export function GET(request: Request) {
  return rankingsRequest(request);
}

import { profileRequest } from "./handler";

export function GET(request: Request) {
  return profileRequest(request);
}

export function POST(request: Request) {
  return profileRequest(request);
}

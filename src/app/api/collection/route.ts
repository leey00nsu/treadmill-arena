import { collectionRequest } from "./handler";

export function GET(request: Request) {
  return collectionRequest(request);
}

export function POST(request: Request) {
  return collectionRequest(request);
}

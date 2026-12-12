import { walletRequest } from "../handler";

export function POST(request: Request) {
  return walletRequest(request);
}

import { walletRequest } from "./handler";

export function GET(request: Request) {
  return walletRequest(request);
}

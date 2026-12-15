import { receiptRequest } from "../handler";

export function GET(request: Request) {
  return receiptRequest(request);
}

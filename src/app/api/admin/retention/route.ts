import { adminRead } from "../handler";

export function GET(request: Request) {
  return adminRead(request, "retention");
}

import { publicMarquee } from "./handler";

export function GET(request: Request) {
  return publicMarquee(request);
}

import { personalMarquee } from "../handler";

export function POST(request: Request) {
  return personalMarquee(request, "status");
}

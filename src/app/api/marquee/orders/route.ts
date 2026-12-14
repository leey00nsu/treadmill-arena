import { personalMarquee } from "../handler";

export function GET(request: Request) {
  return personalMarquee(request, "list");
}

export function POST(request: Request) {
  return personalMarquee(request, "purchase");
}

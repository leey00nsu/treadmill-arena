import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { control } from "../handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return control(request, runtimeWeb(), process.env.RUNTIME_DEPLOY_TOKEN);
}

export const POST = GET;

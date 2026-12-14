import type { AdminPointRequest, AdminRequest } from "@/entities/admin/types";
import { adjustAdminPoints } from "@/entities/wallet/admin.server";
import { MAX_POINTS } from "@/entities/wallet/limits";
import { adminRead } from "../handler";
import { adminWrite } from "../write";

export function GET(request: Request) {
  return adminRead(request, "points");
}

function parseChange(fields: Record<string, unknown>): Omit<AdminPointRequest, keyof AdminRequest> | undefined {
  const { direction, amount, expectedPoints } = fields;
  if (Object.keys(fields).length !== 3 || (direction !== "credit" && direction !== "debit") ||
      typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > MAX_POINTS ||
      typeof expectedPoints !== "number" || !Number.isInteger(expectedPoints) ||
      expectedPoints < 0 || expectedPoints > MAX_POINTS) return;
  return { direction, amount, expectedPoints };
}

export function POST(request: Request) {
  return adminWrite(request, parseChange, adjustAdminPoints);
}

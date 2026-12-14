import { changeAdminAchievement } from "@/entities/achievements/admin.server";
import { achievementById } from "@/entities/achievements/catalog.server";
import type { AdminAchievementRequest, AdminRequest } from "@/entities/admin/types";
import { adminRead } from "../handler";
import { adminWrite } from "../write";

export function GET(request: Request) {
  return adminRead(request, "achievements");
}

function parseChange(fields: Record<string, unknown>): Omit<AdminAchievementRequest, keyof AdminRequest> | undefined {
  const { achievementId, expectedEnabled, enabled } = fields;
  if (Object.keys(fields).length !== 3 || typeof achievementId !== "string" || !achievementById.has(achievementId) ||
      typeof expectedEnabled !== "boolean" || typeof enabled !== "boolean" || enabled === expectedEnabled) return;
  return { achievementId, expectedEnabled, enabled };
}

export function POST(request: Request) {
  return adminWrite(request, parseChange, changeAdminAchievement);
}

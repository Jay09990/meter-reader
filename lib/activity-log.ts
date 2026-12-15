// Records sign-ins and user actions in the ActivityLog audit table for administrators.
import "server-only";
import { Prisma, UserRole } from "@prisma/client";
import { db } from "@/lib/db";

export const ACTIVITY_ACTIONS = {
  LOGIN: "Signed in",
  LOGIN_FAILED: "Failed sign-in",
  LOGOUT: "Signed out",
  REGISTER: "Registered account",
  REPORT_GENERATED: "Generated report",
  ALARMS_EXPORTED: "Exported alarms",
  ALARM_ACKNOWLEDGED: "Acknowledged alarm",
  CUSTOMER_CREATED: "Created customer",
  CUSTOMER_UPDATED: "Edited customer",
  METER_ADDED: "Added meter",
  METER_DETACHED: "Detached meter",
  METER_UPDATED: "Edited meter",
  GA_CREATED: "Created geographical area",
  GA_UPDATED: "Edited geographical area",
  SETTINGS_UPDATED: "Changed system settings",
  REJECTIONS_ACKNOWLEDGED: "Acknowledged rejected connections",
} as const;

export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

export interface ActivityActor {
  id: string;
  username: string;
  role: UserRole | "USER" | "ADMIN";
  gaId: string;
}

export interface ActivityEntry {
  action: ActivityAction;
  description: string;
  success?: boolean;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  /** Used when no actor is known, e.g. a failed sign-in for an unknown account. */
  attemptedIdentity?: string;
}

function getClientAddress(request: Request | null): string | null {
  if (!request) return null;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || request.headers.get("x-real-ip") || "").slice(0, 64) || null;
}

/**
 * Writes one audit entry. Never throws: a logging failure must not break the
 * action the user performed.
 */
export async function logActivity(
  request: Request | null,
  actor: ActivityActor | null,
  entry: ActivityEntry,
): Promise<void> {
  try {
    await db.activityLog.create({
      data: {
        userId: actor?.id ?? null,
        username: actor?.username ?? entry.attemptedIdentity?.slice(0, 254) ?? null,
        userRole: actor ? (actor.role as UserRole) : null,
        gaId: actor?.gaId ?? null,
        action: entry.action,
        success: entry.success ?? true,
        description: entry.description.slice(0, 1000),
        entityType: entry.entityType ?? null,
        entityId: entry.entityId ?? null,
        metadata: entry.metadata
          ? (JSON.parse(JSON.stringify(entry.metadata)) as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        ipAddress: getClientAddress(request),
        userAgent: request?.headers.get("user-agent")?.slice(0, 512) ?? null,
      },
    });
  } catch (error) {
    console.error("[ACTIVITY LOG] Failed to record activity:", error);
  }
}

/** Returns only the fields whose values changed, as { field: { from, to } }. */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const from = before[field] ?? null;
    const to = after[field] ?? null;
    if (from !== to) changes[field] = { from, to };
  }
  return changes;
}

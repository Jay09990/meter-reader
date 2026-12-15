import { NextRequest, NextResponse } from "next/server";
import {
  getSystemSettings,
  isValidEmail,
  isValidTime,
  updateSystemSettings,
} from "@/features/system-capacity/service";
import { logApi } from "@/lib/api-log";
import { diffFields, logActivity } from "@/lib/activity-log";
import { requireAdminUser, requireApiUser, unauthorizedResponse, isSameOriginRequest } from "@/lib/auth-api";

// Reads and updates system-wide settings (capacity, alarm email, report schedule time).
export async function GET() {
  try {
    const user = await requireApiUser();
    if (!user) return unauthorizedResponse();
    const settings = await getSystemSettings();
    logApi("GET /api/system/settings → 200", { settings });
    return NextResponse.json(settings);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to load system settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireAdminUser();
    if (!user) return unauthorizedResponse();
    if (!isSameOriginRequest(req)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
    const body: unknown = await req.json();
    if (typeof body !== "object" || body === null) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    const payload = body as {
      maxMeterCapacity?: unknown;
      alarmNotificationEmail?: unknown;
      reportScheduleTime?: unknown;
    };
    logApi("PATCH /api/system/settings", { body: payload });

    const hasCapacity = "maxMeterCapacity" in payload;
    const hasEmail = "alarmNotificationEmail" in payload;
    const hasReportTime = "reportScheduleTime" in payload;
    if (!hasCapacity && !hasEmail && !hasReportTime) {
      return NextResponse.json(
        { error: "Provide maxMeterCapacity, alarmNotificationEmail and/or reportScheduleTime" },
        { status: 400 },
      );
    }

    const update: {
      maxMeterCapacity?: number | null;
      alarmNotificationEmail?: string | null;
      reportScheduleTime?: string | null;
    } = {};

    if (hasCapacity) {
      const maxMeterCapacity = payload.maxMeterCapacity;
      if (
        maxMeterCapacity !== null &&
        (!Number.isInteger(maxMeterCapacity) || (maxMeterCapacity as number) < 0)
      ) {
        return NextResponse.json(
          { error: "maxMeterCapacity must be a non-negative whole number or null" },
          { status: 400 },
        );
      }
      update.maxMeterCapacity = maxMeterCapacity as number | null;
    }

    if (hasEmail) {
      const raw = payload.alarmNotificationEmail;
      if (raw !== null && typeof raw !== "string") {
        return NextResponse.json(
          { error: "alarmNotificationEmail must be a string or null" },
          { status: 400 },
        );
      }
      const email = typeof raw === "string" ? raw.trim() : null;
      if (email && !isValidEmail(email)) {
        return NextResponse.json(
          { error: "alarmNotificationEmail must be a valid email address" },
          { status: 400 },
        );
      }
      update.alarmNotificationEmail = email;
    }

    if (hasReportTime) {
      const raw = payload.reportScheduleTime;
      if (raw !== null && typeof raw !== "string") {
        return NextResponse.json(
          { error: "reportScheduleTime must be a HH:MM string or null" },
          { status: 400 },
        );
      }
      const time = typeof raw === "string" ? raw.trim() : null;
      if (time && !isValidTime(time)) {
        return NextResponse.json(
          { error: "reportScheduleTime must be in HH:MM 24-hour format (e.g. 07:00)" },
          { status: 400 },
        );
      }
      update.reportScheduleTime = time;
    }

    const before = await getSystemSettings();
    const settings = await updateSystemSettings(update);
    const changes = diffFields(
      before as unknown as Record<string, unknown>,
      settings as unknown as Record<string, unknown>,
      ["maxMeterCapacity", "alarmNotificationEmail", "reportScheduleTime"],
    );
    if (Object.keys(changes).length > 0) {
      await logActivity(req, user, {
        action: "SETTINGS_UPDATED",
        description: `Changed system settings (${Object.keys(changes).join(", ")})`,
        entityType: "SystemSettings",
        entityId: "singleton",
        metadata: { changes },
      });
    }
    logApi("PATCH /api/system/settings → 200", { update });
    return NextResponse.json(settings);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update system settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

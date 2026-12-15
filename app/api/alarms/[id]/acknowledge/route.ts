import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logApi } from "@/lib/api-log";
import { logActivity } from "@/lib/activity-log";
import { getGaScope, requireApiUser, unauthorizedResponse } from "@/lib/auth-api";

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    if (!user) return unauthorizedResponse();
    const { id } = await params;
    logApi("POST /api/alarms/[id]/acknowledge", { id });
    const gaId = getGaScope(user);
    const visibleAlarm = await db.alarm.findFirst({ where: { id, ...(gaId ? { device: { customer: { gaId } } } : {}) }, select: { id: true, type: true, forDate: true, device: { select: { deviceSerialNo: true } } } });
    if (!visibleAlarm) return NextResponse.json({ error: "Alarm not found" }, { status: 404 });
    const alarm = await db.alarm.update({
      where: { id },
      data: { acknowledged: true, acknowledgedAt: new Date() },
    });
    logApi("POST /api/alarms/[id]/acknowledge → 200", { alarmId: alarm.id });
    await logActivity(_req, user, {
      action: "ALARM_ACKNOWLEDGED",
      description: `Acknowledged ${visibleAlarm.type} alarm on meter ${visibleAlarm.device.deviceSerialNo} for ${visibleAlarm.forDate.toISOString().slice(0, 10)}`,
      entityType: "Alarm",
      entityId: alarm.id,
      metadata: { alarmType: visibleAlarm.type, deviceSerialNo: visibleAlarm.device.deviceSerialNo },
    });
    return NextResponse.json(alarm);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to acknowledge alarm";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

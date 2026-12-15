// Lists the audit trail of sign-ins and user actions. Administrators only.
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { ACTIVITY_ACTIONS } from "@/lib/activity-log";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Administrator access required" }, { status: 403 });

  try {
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get("limit") || "25", 10) || 25));
    const action = searchParams.get("action") || "";
    const userId = searchParams.get("userId") || "";
    const outcome = searchParams.get("outcome") || "";
    const search = searchParams.get("search")?.trim() || "";
    const from = searchParams.get("from") || "";
    const to = searchParams.get("to") || "";

    const where: Prisma.ActivityLogWhereInput = {};
    if (action && action in ACTIVITY_ACTIONS) where.action = action;
    if (userId) where.userId = userId;
    if (outcome === "success") where.success = true;
    if (outcome === "failure") where.success = false;
    if (search) {
      where.OR = [
        { username: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { ipAddress: { contains: search } },
      ];
    }
    const createdAt: Prisma.DateTimeFilter = {};
    if (DATE_PATTERN.test(from)) createdAt.gte = new Date(`${from}T00:00:00.000Z`);
    if (DATE_PATTERN.test(to)) createdAt.lte = new Date(`${to}T23:59:59.999Z`);
    if (createdAt.gte || createdAt.lte) where.createdAt = createdAt;

    const [items, totalCount, users] = await Promise.all([
      db.activityLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: { ga: { select: { name: true } } } } },
      }),
      db.activityLog.count({ where }),
      db.user.findMany({ select: { id: true, username: true }, orderBy: { username: "asc" } }),
    ]);

    return NextResponse.json(
      {
        items: items.map(({ user: linkedUser, ...log }) => ({ ...log, gaName: linkedUser?.ga.name ?? null })),
        users,
        actions: Object.entries(ACTIVITY_ACTIONS).map(([value, label]) => ({ value, label })),
        pagination: { page, limit, totalCount, totalPages: Math.max(1, Math.ceil(totalCount / limit)) },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Failed to list activity logs:", error);
    return NextResponse.json({ error: "Failed to load activity logs." }, { status: 500 });
  }
}

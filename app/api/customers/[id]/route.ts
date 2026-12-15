import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logApi } from "@/lib/api-log";
import { diffFields, logActivity } from "@/lib/activity-log";
import { getGaScope, requireApiUser, unauthorizedResponse } from "@/lib/auth-api";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    if (!user) return unauthorizedResponse();
    const { id } = await params;
    const gaId = getGaScope(user);
    const body = await req.json();
    logApi("PATCH /api/customers/[id]", { id, body });
    const before = await db.customer.findFirst({ where: { id, ...(gaId ? { gaId } : {}) } });
    const customer = await db.customer.update({
      where: { id, ...(gaId ? { gaId } : {}) },
      data: {
        name: body.name,
        address: body.address,
      },
    });
    logApi("PATCH /api/customers/[id] → 200", { id: customer.id });
    const changes = before ? diffFields(before, customer, ["name", "address"]) : {};
    if (Object.keys(changes).length > 0) {
      await logActivity(req, user, {
        action: "CUSTOMER_UPDATED",
        description: `Edited customer "${customer.name}" (${Object.keys(changes).join(", ")})`,
        entityType: "Customer",
        entityId: customer.id,
        metadata: { changes },
      });
    }
    return NextResponse.json(customer);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update Customer";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    if (!user) return unauthorizedResponse();
    const { id } = await params;
    const gaId = getGaScope(user);
    logApi("GET /api/customers/[id]", { id });
    const customer = await db.customer.findUnique({
      where: { id, ...(gaId ? { gaId } : {}) },
      include: {
        ga: true,
        devices: {
          include: {
            alarms: {
              where: { status: "OPEN" },
            },
            readings: {
              orderBy: { readingDate: "desc" },
              take: 1,
            },
          },
        },
      },
    });

    if (!customer) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    logApi("GET /api/customers/[id] → 200", { id: customer.id });
    return NextResponse.json(customer);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch Customer";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

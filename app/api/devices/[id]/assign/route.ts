import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { checkDeviceThresholds } from "@/features/alarms/threshold-check";
import {
  optionalNumber,
  parseCoordinate,
  validateThresholdPairs,
} from "@/lib/device-field-parse";
import { logApi } from "@/lib/api-log";
import { diffFields, logActivity } from "@/lib/activity-log";
import { CustomerCategory } from "@prisma/client";
import { getGaScope, requireApiUser, unauthorizedResponse } from "@/lib/auth-api";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiUser();
    if (!user) return unauthorizedResponse();
    const { id } = await params;
    
    // Find device by id (CUID) or deviceSerialNo
    const gaId = getGaScope(user);
    const foundDevice = await db.device.findFirst({
      where: {
        OR: [{ id }, { deviceSerialNo: id }],
        ...(gaId ? { AND: [{ OR: [{ customer: { gaId } }, { customerId: null }] }] } : {}),
      }
    });
    if (!foundDevice) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    const body = await req.json();
    logApi("PATCH /api/devices/[id]/assign", { id, body });
    let latitude: number | null | undefined;
    let longitude: number | null | undefined;
    try {
      latitude = parseCoordinate(body.latitude, -90, 90);
      longitude = parseCoordinate(body.longitude, -180, 180);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid coordinate" }, { status: 400 });
    }

    let customerId = body.customerId || null;
    let createdCustomer: { id: string; name: string; address: string | null; gaId: string } | null = null;

    // Support creating a customer on the fly (provisioning)
    if (body.provision) {
      if (body.existingCustomerId) {
        // User selected an existing customer
        const customer = await db.customer.findUnique({
          where: { id: body.existingCustomerId },
        });
        if (!customer) {
          return NextResponse.json({ error: "Selected customer not found" }, { status: 404 });
        }
        if (gaId && customer.gaId !== gaId) {
          return NextResponse.json({ error: "Selected customer is outside your geographical area." }, { status: 403 });
        }
        customerId = customer.id;
      } else {
        if (!body.customerName) {
          return NextResponse.json(
            { error: "Customer name is required for provisioning" },
            { status: 400 },
          );
        }

        const trimmedName = body.customerName.trim();

        // Guard against creating a second customer record with a name that
        // already exists — this is what causes a single real-world customer
        // to end up split across two Customer rows, each owning a different
        // subset of meters (e.g. reports only showing "half" of a customer).
        const existingByName = await db.customer.findFirst({
          where: { name: { equals: trimmedName, mode: "insensitive" } },
        });
        if (existingByName) {
          return NextResponse.json(
            {
              error: `A customer named "${existingByName.name}" already exists. Use "Existing Customer" and select it instead of creating a new one.`,
              existingCustomerId: existingByName.id,
            },
            { status: 409 },
          );
        }

        const customer = await db.customer.create({
          data: {
            name: trimmedName,
            address: body.address || null,
            gaId: user.role === "ADMIN" ? body.gaId : user.gaId,
          },
        });
        customerId = customer.id;
        createdCustomer = customer;
      }
    }

    let targetCustomerName: string | null = null;
    if (customerId) {
      const customer = await db.customer.findFirst({ where: { id: customerId, ...(gaId ? { gaId } : {}) }, select: { id: true, name: true } });
      targetCustomerName = customer?.name ?? null;
      if (!customer) return NextResponse.json({ error: "Selected customer is outside your geographical area." }, { status: 403 });
    }

    const category = body.category == null || body.category === "" ? null : body.category;
    if (category !== null && (typeof category !== "string" || !Object.values(CustomerCategory).includes(category as CustomerCategory))) {
      return NextResponse.json({ error: "Select a valid meter category." }, { status: 400 });
    }

    const pressureUpperLimit = optionalNumber(body.pressureUpperLimit);
    const pressureLowerLimit = optionalNumber(body.pressureLowerLimit);
    const temperatureUpperLimit = optionalNumber(body.temperatureUpperLimit);
    const temperatureLowerLimit = optionalNumber(body.temperatureLowerLimit);
    const consumptionUpperLimit = optionalNumber(body.consumptionUpperLimit);
    const consumptionLowerLimit = optionalNumber(body.consumptionLowerLimit);
    const batteryLowerLimit = optionalNumber(body.batteryLowerLimit);

    const pairError = validateThresholdPairs({
      pressureUpperLimit: pressureUpperLimit ?? null,
      pressureLowerLimit: pressureLowerLimit ?? null,
      temperatureUpperLimit: temperatureUpperLimit ?? null,
      temperatureLowerLimit: temperatureLowerLimit ?? null,
      consumptionUpperLimit: consumptionUpperLimit ?? null,
      consumptionLowerLimit: consumptionLowerLimit ?? null,
    });
    if (pairError) {
      return NextResponse.json({ error: pairError }, { status: 400 });
    }

    const device = await db.device.update({
      where: { id: foundDevice.id },
      data: {
        customerId: customerId,
        category: body.category === undefined ? undefined : category,
        meterSerialNo:
          body.meterSerialNo !== undefined ? body.meterSerialNo : undefined,
        latitude,
        longitude,
        pressureUpperLimit,
        pressureLowerLimit,
        temperatureUpperLimit,
        temperatureLowerLimit,
        consumptionUpperLimit,
        consumptionLowerLimit,
        batteryLowerLimit,
      },
    });

    // Evaluate thresholds immediately against the latest reading of this device
    const latestReading = await db.reading.findFirst({
      where: { deviceId: foundDevice.id },
      orderBy: { readingDate: "desc" },
    });
    if (latestReading) {
      await checkDeviceThresholds(foundDevice.id, latestReading.readingDate, {
        gasPressure: latestReading.gasPressure,
        gasTemperature: latestReading.gasTemperature,
        batteryLevel: latestReading.batteryLevel,
        correctedVolumeVb: latestReading.correctedVolumeVb,
      });
    }

    logApi("PATCH /api/devices/[id]/assign → 200", { id: device.id, customerId: device.customerId });

    if (createdCustomer) {
      await logActivity(req, user, {
        action: "CUSTOMER_CREATED",
        description: `Created customer "${createdCustomer.name}" while adding meter ${device.deviceSerialNo}`,
        entityType: "Customer",
        entityId: createdCustomer.id,
        metadata: { name: createdCustomer.name, address: createdCustomer.address, gaId: createdCustomer.gaId },
      });
    }
    const changes = diffFields(foundDevice, device, [
      "customerId", "category", "meterSerialNo", "latitude", "longitude",
      "pressureUpperLimit", "pressureLowerLimit", "temperatureUpperLimit", "temperatureLowerLimit",
      "consumptionUpperLimit", "consumptionLowerLimit", "batteryLowerLimit",
    ]);
    if (device.customerId && device.customerId !== foundDevice.customerId) {
      await logActivity(req, user, {
        action: "METER_ADDED",
        description: `Added meter ${device.deviceSerialNo} to customer "${targetCustomerName ?? device.customerId}"`,
        entityType: "Device",
        entityId: device.id,
        metadata: { deviceSerialNo: device.deviceSerialNo, customerId: device.customerId, customerName: targetCustomerName, changes },
      });
    } else if (!device.customerId && foundDevice.customerId) {
      const previousCustomer = await db.customer.findUnique({ where: { id: foundDevice.customerId }, select: { name: true } });
      await logActivity(req, user, {
        action: "METER_DETACHED",
        description: `Detached meter ${device.deviceSerialNo} from customer "${previousCustomer?.name ?? foundDevice.customerId}"`,
        entityType: "Device",
        entityId: device.id,
        metadata: { deviceSerialNo: device.deviceSerialNo, previousCustomerId: foundDevice.customerId, previousCustomerName: previousCustomer?.name ?? null },
      });
    } else if (Object.keys(changes).length > 0) {
      await logActivity(req, user, {
        action: "METER_UPDATED",
        description: `Edited meter ${device.deviceSerialNo} (${Object.keys(changes).join(", ")})`,
        entityType: "Device",
        entityId: device.id,
        metadata: { deviceSerialNo: device.deviceSerialNo, changes },
      });
    }
    return NextResponse.json(device);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to assign device";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

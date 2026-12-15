import { NextRequest, NextResponse } from "next/server";
import {
  getCustomerReport,
  ReportNotFoundError,
  ReportValidationError,
  FREQUENCY_OPTIONS,
  DataFrequency,
  ReportMode,
} from "@/features/reports";
import { logApi } from "@/lib/api-log";
import { logActivity } from "@/lib/activity-log";
import { getGaScope, requireApiUser, unauthorizedResponse } from "@/lib/auth-api";

export async function GET(req: NextRequest) {
  const user = await requireApiUser();
  if (!user) return unauthorizedResponse();
  const { searchParams } = new URL(req.url);
  const customerId = searchParams.get("customerId") || "";
  const startDate = searchParams.get("startDate") || "";
  const endDate = searchParams.get("endDate") || "";
  const frequency = (searchParams.get("frequency") || "1h") as DataFrequency;
  const mode = (searchParams.get("mode") || "dateRange") as ReportMode;
  logApi("GET /api/reports/customer", { customerId, startDate, endDate, frequency, mode });

  // Validate frequency
  const isValidFreq = FREQUENCY_OPTIONS.some(f => f.value === frequency);
  if (!isValidFreq) {
    return NextResponse.json({ error: "Invalid frequency parameter" }, { status: 400 });
  }

  try {
    const report = await getCustomerReport({ customerId, startDate, endDate, frequency, mode, gaId: getGaScope(user) });
    logApi("GET /api/reports/customer → 200", { customerId, frequency, mode });
    const modeLabel = mode === "rangeSelection" ? "range selection" : "date range";
    const frequencyLabel = FREQUENCY_OPTIONS.find((option) => option.value === frequency)?.label ?? frequency;
    await logActivity(req, user, {
      action: "REPORT_GENERATED",
      description: `Generated Customer Consumption report (${modeLabel}, ${frequencyLabel} interval) for ${customerId === "all" ? "all customers" : report.customerName}, ${report.startDate} to ${report.endDate}`,
      entityType: "Report",
      metadata: {
        reportType: "CUSTOMER_CONSUMPTION",
        mode,
        frequency,
        customerId,
        customerName: report.customerName,
        startDate: report.startDate,
        endDate: report.endDate,
        meterCount: report.meters.length,
        readingCount: report.readings.length,
      },
    });
    return NextResponse.json(report);
  } catch (err: unknown) {
    if (err instanceof ReportValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    if (err instanceof ReportNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }

    // Don't leak raw DB/backend errors to the client — log for diagnostics
    // and return a generic, user-friendly message instead.
    console.error("Failed to generate customer report:", err);
    return NextResponse.json(
      { error: "Failed to generate the report. Please try again later." },
      { status: 500 },
    );
  }
}

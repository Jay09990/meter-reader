"use client";

// Admin-only audit trail of sign-ins and user actions (access enforced by the admin layout and API).
import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ActivityLogItem {
  id: string;
  userId: string | null;
  username: string | null;
  userRole: "USER" | "ADMIN" | null;
  gaName: string | null;
  action: string;
  success: boolean;
  description: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface ActivityLogResponse {
  items: ActivityLogItem[];
  users: Array<{ id: string; username: string }>;
  actions: Array<{ value: string; label: string }>;
  pagination: { page: number; limit: number; totalCount: number; totalPages: number };
}

const selectClass =
  "h-9 px-3 py-1 rounded-md bg-secondary border border-border text-sm text-foreground focus:outline-none max-w-[200px]";

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = date.getHours();
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(hours % 12 || 12)}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${hours >= 12 ? "PM" : "AM"}`;
}

function actionColor(action: string, success: boolean): string {
  if (!success) return "var(--clr-alert)";
  if (action === "LOGIN" || action === "LOGOUT" || action === "REGISTER") return "var(--clr-online)";
  if (action === "REPORT_GENERATED" || action === "ALARMS_EXPORTED") return "var(--clr-new)";
  return "var(--clr-accent-hi)";
}

export default function ActivityLogsPage() {
  const [data, setData] = useState<ActivityLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [userId, setUserId] = useState("");
  const [outcome, setOutcome] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "25" });
      if (action) params.set("action", action);
      if (userId) params.set("userId", userId);
      if (outcome) params.set("outcome", outcome);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (appliedSearch) params.set("search", appliedSearch);
      const response = await fetch(`/api/admin/activity-logs?${params.toString()}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Failed to load activity logs.");
      setData(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load activity logs.");
    } finally {
      setLoading(false);
    }
  }, [page, action, userId, outcome, from, to, appliedSearch]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchLogs();
  }, [fetchLogs]);

  const actionLabels = new Map(data?.actions.map((item) => [item.value, item.label]) ?? []);
  const onFilterChange = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="space-y-6 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Activity Logs</h1>
            <Badge style={{ background: "var(--clr-accent-hi)18", color: "var(--clr-accent-hi)", border: "1px solid var(--clr-accent-mid)44" }}>
              <ShieldCheck className="w-3 h-3 mr-1" />
              Admin only
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Sign-ins and actions performed by every user, newest first.
          </p>
        </div>
        <Button
          onClick={fetchLogs}
          disabled={loading}
          variant="outline"
          size="sm"
          className="border-border bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground uppercase whitespace-nowrap">Action:</label>
            <select value={action} onChange={(e) => onFilterChange(setAction)(e.target.value)} className={selectClass}>
              <option value="">All actions</option>
              {data?.actions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground uppercase whitespace-nowrap">User:</label>
            <select value={userId} onChange={(e) => onFilterChange(setUserId)(e.target.value)} className={selectClass}>
              <option value="">All users</option>
              {data?.users.map((item) => (
                <option key={item.id} value={item.id}>{item.username}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground uppercase whitespace-nowrap">Outcome:</label>
            <select value={outcome} onChange={(e) => onFilterChange(setOutcome)(e.target.value)} className={selectClass}>
              <option value="">All</option>
              <option value="success">Succeeded</option>
              <option value="failure">Failed</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-muted-foreground uppercase whitespace-nowrap">From:</label>
            <input type="date" value={from} onChange={(e) => onFilterChange(setFrom)(e.target.value)} className={selectClass} />
            <label className="text-xs font-semibold text-muted-foreground uppercase whitespace-nowrap">To:</label>
            <input type="date" value={to} onChange={(e) => onFilterChange(setTo)(e.target.value)} className={selectClass} />
          </div>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search user, details, IP… (Enter)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setPage(1);
                setAppliedSearch(search.trim());
              }
            }}
            className="pl-9 h-9 bg-secondary border-border text-sm text-foreground placeholder:text-muted-foreground w-full"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg text-sm" style={{ background: "var(--clr-alert)18", border: "1px solid var(--clr-alert)44", color: "var(--clr-alert)" }}>
          {error}
        </div>
      )}

      <Card className="bg-card border-border overflow-hidden">
        <Table>
          <TableHeader className="bg-secondary border-b border-border">
            <TableRow className="border-border hover:bg-transparent">
              <TableHead className="w-8" />
              <TableHead className="text-muted-foreground font-semibold">Time (DD/MM/YYYY)</TableHead>
              <TableHead className="text-muted-foreground font-semibold">User</TableHead>
              <TableHead className="text-muted-foreground font-semibold">Action</TableHead>
              <TableHead className="text-muted-foreground font-semibold">Details</TableHead>
              <TableHead className="text-muted-foreground font-semibold">IP Address</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !data ? (
              <TableRow className="border-border">
                <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">Loading activity…</TableCell>
              </TableRow>
            ) : !data || data.items.length === 0 ? (
              <TableRow className="border-border">
                <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">No activity matches these filters.</TableCell>
              </TableRow>
            ) : (
              data.items.map((log) => {
                const expanded = expandedId === log.id;
                const color = actionColor(log.action, log.success);
                return (
                  <Fragment key={log.id}>
                    <TableRow
                      className="border-border cursor-pointer"
                      onClick={() => setExpandedId(expanded ? null : log.id)}
                      aria-expanded={expanded}
                    >
                      <TableCell className="text-muted-foreground">
                        {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatTimestamp(log.createdAt)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="text-sm font-medium text-foreground">{log.username ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">
                          {[log.userRole === "ADMIN" ? "Admin" : log.userRole ? "User" : "Unknown account", log.gaName].filter(Boolean).join(" · ")}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge style={{ background: `${color}18`, color, border: `1px solid ${color}44` }}>
                          {actionLabels.get(log.action) ?? log.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-foreground max-w-[520px] whitespace-normal">{log.description}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground font-mono">{log.ipAddress ?? "—"}</TableCell>
                    </TableRow>
                    {expanded && (
                      <TableRow className="border-border bg-secondary/40 hover:bg-secondary/40">
                        <TableCell />
                        <TableCell colSpan={5} className="py-3">
                          <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-[max-content_1fr]">
                            {log.entityType && (
                              <>
                                <dt className="font-semibold text-muted-foreground">Record</dt>
                                <dd className="text-foreground font-mono">{log.entityType}{log.entityId ? ` · ${log.entityId}` : ""}</dd>
                              </>
                            )}
                            <dt className="font-semibold text-muted-foreground">Browser</dt>
                            <dd className="text-foreground break-all">{log.userAgent ?? "—"}</dd>
                            {log.metadata && (
                              <>
                                <dt className="font-semibold text-muted-foreground">Data</dt>
                                <dd>
                                  <pre className="text-foreground whitespace-pre-wrap break-all font-mono">{JSON.stringify(log.metadata, null, 2)}</pre>
                                </dd>
                              </>
                            )}
                          </dl>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })
            )}
          </TableBody>
        </Table>
        {data && (
          <div className="flex items-center justify-between px-4 text-xs text-muted-foreground border-t border-border">
            <span className="py-4">{data.pagination.totalCount} entries</span>
            <PaginationControls currentPage={page} totalPages={data.pagination.totalPages} onPageChange={setPage} />
            <span />
          </div>
        )}
      </Card>
    </div>
  );
}

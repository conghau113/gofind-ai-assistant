// Nhật ký: các lần gọi model (CallLog), tổng token theo nhiệm vụ / lượt / agent, cached và estimated,
// tải JSON, xoá nhật ký, và audit các hành động cần xác nhận.
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type Agg, type AuditRow, type Logs, type LogTask } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

type Props = { refreshKey: unknown; busy: boolean; run: (fn: () => Promise<unknown>) => void };

const sum = (a: Agg[string]) => a.input_tokens + a.output_tokens;

/** Mọi lượt, kể cả lượt code xử lý (0 lần gọi); by_turn từ server chỉ có lượt có gọi model. */
function byTurn(t: LogTask): Agg {
  const out: Agg = {};
  const keys = [...new Set([...Object.keys(t.by_turn), ...t.turns.map((x) => String(x.turn))])].sort((a, b) => Number(a) - Number(b));
  for (const k of keys) out[k] = t.by_turn[k] ?? { calls: 0, input_tokens: 0, output_tokens: 0 };
  return out;
}

function AggTable({ title, data, label }: { title: string; data: Agg; label: (k: string) => string }) {
  const rows = Object.entries(data);
  if (rows.length === 0) return null;
  return (
    <div>
      <div className="text-xs font-medium">{title}</div>
      <Table>
        <TableHeader>
          <TableRow><TableHead /><TableHead className="text-right">Lần gọi</TableHead><TableHead className="text-right">Vào</TableHead><TableHead className="text-right">Ra</TableHead><TableHead className="text-right">Tổng</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(([k, v]) => (
            <TableRow key={k}>
              <TableCell>{label(k)}</TableCell>
              <TableCell className="text-right">{v.calls}</TableCell>
              <TableCell className="text-right">{v.input_tokens}</TableCell>
              <TableCell className="text-right">{v.output_tokens}</TableCell>
              <TableCell className="text-right">{sum(v)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function LogsPanel({ refreshKey, busy, run }: Props) {
  const [logs, setLogs] = useState<Logs | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = () => {
    setError(null);
    Promise.all([api.logs(), api.audit()])
      .then(([l, a]) => { setLogs(l); setAudit(a); })
      .catch((e) => setError((e as Error).message));
  };
  useEffect(() => { load(); }, [refreshKey]);

  const calls = logs?.tasks.flatMap((t) => t.calls.map((c) => ({ ...c, task_id: t.task_id }))) ?? [];

  return (
    <div className="space-y-4 pt-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={load}>Tải lại</Button>
        <Button size="sm" variant="outline" asChild><a href="/api/logs?download=1" download>Tải JSON</a></Button>
        {confirmClear ? (
          <>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirmClear(false); run(async () => { await api.clearLogs(); load(); }); }}>Xoá nhật ký token?</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>Thôi</Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClear(true)}>Xoá nhật ký</Button>
        )}
      </div>
      {error && <div className="text-destructive">{error}</div>}
      {logs && (
        <div className="text-xs text-muted-foreground">
          Model: {logs.model || "chưa có"} · máy chủ: {logs.provider_host || "chưa có"} · run {logs.run_id}
        </div>
      )}

      {logs && logs.tasks.length === 0 && <div className="text-muted-foreground">Chưa có lượt nào.</div>}
      {logs?.tasks.map((t) => {
        const cached = t.calls.reduce((a, c) => a + c.cached_input_tokens, 0);
        const est = t.calls.filter((c) => c.usage_source === "estimated").length;
        return (
          <section key={t.task_id} className="space-y-2 rounded-md border p-2">
            <div className="font-medium">Nhiệm vụ {t.task_id || "(chưa đặt mã)"}</div>
            <div className="text-xs">
              {t.totals.calls} lần gọi · vào {t.totals.input_tokens} (cached {cached}) · ra {t.totals.output_tokens} ·
              tổng <b>{t.totals.total_tokens}</b> token · {est} lần ước lượng · {t.turns.length} lượt, {Math.round(t.duration_ms / 100) / 10} s
            </div>
            <AggTable title="Theo lượt" data={byTurn(t)}label={(k) => (k === "0" ? "kiểm tra kết nối" : `lượt ${k}`)} />
            <AggTable title="Theo agent / module" data={t.by_agent} label={(k) => k} />
          </section>
        );
      })}

      <div>
        <div className="font-medium">Các lần gọi model ({calls.length})</div>
        {calls.length === 0 ? (
          <div className="text-xs text-muted-foreground">Chưa gọi model lần nào. Lượt do code xử lý thì 0 token.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>NV</TableHead><TableHead>Lượt</TableHead><TableHead>Agent</TableHead><TableHead>Task</TableHead><TableHead>Mục đích</TableHead>
                  <TableHead className="text-right">Vào</TableHead><TableHead className="text-right">Cached</TableHead><TableHead className="text-right">Ra</TableHead>
                  <TableHead>Nguồn</TableHead><TableHead>Retry của</TableHead><TableHead className="text-right">ms</TableHead><TableHead>Kết quả</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {calls.map((c) => (
                  <TableRow key={c.call_id}>
                    <TableCell>{c.task_id}</TableCell>
                    <TableCell>{c.turn}</TableCell>
                    <TableCell>{c.agent}</TableCell>
                    <TableCell>{c.subtask_id ?? "—"}</TableCell>
                    <TableCell>{c.purpose}</TableCell>
                    <TableCell className="text-right">{c.input_tokens}</TableCell>
                    <TableCell className="text-right">{c.cached_input_tokens}</TableCell>
                    <TableCell className="text-right">{c.output_tokens}</TableCell>
                    <TableCell>{c.usage_source === "estimated" ? <Badge variant="secondary">ước lượng</Badge> : "provider"}</TableCell>
                    <TableCell>{c.retry_of ? c.retry_of.slice(0, 8) : "—"}</TableCell>
                    <TableCell className="text-right">{c.latency_ms}</TableCell>
                    <TableCell>
                      <Badge variant={c.status === "ok" ? "outline" : "destructive"}>{c.status}{c.http_status ? ` ${c.http_status}` : ""}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div>
        <div className="font-medium">Audit hành động ({audit.length})</div>
        {audit.length === 0 ? (
          <div className="text-xs text-muted-foreground">Chưa có hành động nào cần xác nhận.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow><TableHead>Giờ VN</TableHead><TableHead>Ai</TableHead><TableHead>Hành động</TableHead><TableHead>Kết quả</TableHead><TableHead>Tham số</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {[...audit].reverse().map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{formatDateTime(a.at)}</TableCell>
                    <TableCell>{a.actor}</TableCell>
                    <TableCell>{a.action}</TableCell>
                    <TableCell>{a.result}</TableCell>
                    <TableCell className="max-w-64 truncate" title={JSON.stringify(a.params)}>{JSON.stringify(a.params)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}

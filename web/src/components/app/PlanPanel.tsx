// Kế hoạch nhiệm vụ: từng task con với trạng thái, phụ thuộc, agent, token đã dùng / ngân sách.
import type { TPlan } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

const STATUS: Record<string, string> = {
  pending: "chờ", running: "đang chạy", waiting_input: "chờ bạn trả lời", waiting_confirmation: "chờ xác nhận",
  done: "xong", failed: "lỗi", skipped: "bỏ qua",
};
const tone = (s: string) =>
  s === "done" ? "default" : s === "failed" ? "destructive" : s.startsWith("waiting") ? "secondary" : "outline";

export function PlanPanel({ plan }: { plan: TPlan | null }) {
  if (!plan) return <div className="pt-2 text-sm text-muted-foreground">Chưa có kế hoạch. Gửi một yêu cầu trong chat để app lập kế hoạch.</div>;
  const used = plan.subtasks.reduce((a, s) => a + s.tokens_used, 0);
  const budget = plan.total_budget.input_tokens + plan.total_budget.output_tokens;
  return (
    <div className="space-y-3 pt-2 text-sm">
      <div>
        <div className="font-medium">{plan.request}</div>
        <div className="text-xs text-muted-foreground">
          {plan.id} · phiên bản {plan.version} · nhiệm vụ {plan.task_id} · {formatDateTime(plan.created_at)}
        </div>
        <div className="text-xs">
          Token: <b>{used}</b> / {budget} · tối đa {plan.total_budget.model_calls} lần gọi model
          {budget > 0 && used >= budget * plan.budget_policy.warn_at && <span className="text-destructive"> · đã tới ngưỡng cảnh báo</span>}
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Task</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Phụ thuộc</TableHead>
            <TableHead>Agent</TableHead>
            <TableHead className="text-right">Token / ngân sách</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {plan.subtasks.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="whitespace-normal">
                <div><b>{s.id}</b> {s.goal}</div>
                {s.needs_confirmation && <div className="text-xs text-muted-foreground">cần bạn xác nhận</div>}
                {s.error && <div className="text-xs text-destructive">{s.error}</div>}
              </TableCell>
              <TableCell><Badge variant={tone(s.status)}>{STATUS[s.status] ?? s.status}</Badge></TableCell>
              <TableCell>{s.depends_on.join(", ") || "—"}</TableCell>
              <TableCell>{s.agent}</TableCell>
              <TableCell className="text-right">{s.tokens_used} / {s.budget.input_tokens + s.budget.output_tokens}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {plan.parallel_groups.length > 0 && (
        <div className="text-xs text-muted-foreground">
          Chạy song song: {plan.parallel_groups.map((g) => g.join(" ‖ ")).join(" → ")}
        </div>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Kế hoạch JSON</summary>
        <pre className="mt-1 max-h-96 overflow-auto rounded bg-muted p-2">{JSON.stringify(plan, null, 2)}</pre>
      </details>
    </div>
  );
}

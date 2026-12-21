import { useEffect, useState } from "react";
import type { TAppState } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImportDialog } from "@/components/app/ImportDialog";
import { api, type Owner } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

type Props = {
  state: TAppState;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => void; // chạy thao tác rồi tải lại state, lỗi hiện ở thanh báo chung
};

const sel = "h-8 rounded-md border bg-background px-2 text-sm";

export function TopBar({ state, busy, run }: Props) {
  const [owners, setOwners] = useState<Owner[]>([]);
  const [clock, setClock] = useState("");
  const [task, setTask] = useState(state.task_id);
  const [confirmReset, setConfirmReset] = useState(false);

  // tải lại mỗi khi state đổi: dữ liệu vừa nạp có thể có owner mới
  useEffect(() => { api.owners().then(setOwners).catch(() => setOwners([])); }, [state]);
  useEffect(() => { setTask(state.task_id); }, [state.task_id]);

  const pickRole = (role: string) => {
    if (role !== "owner") run(() => api.setRole(role));
    else if (owners[0]) run(() => api.setRole("owner", owners[0].owner_id));
  };

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2 text-sm">
      <div className="font-semibold">GoFind</div>

      <label className="flex items-center gap-1">
        Vai
        <select className={sel} value={state.role} disabled={busy} onChange={(e) => pickRole(e.target.value)}>
          <option value="guest">guest</option>
          <option value="renter">renter</option>
          <option value="owner" disabled={owners.length === 0}>owner</option>
        </select>
      </label>
      {state.role === "owner" && (
        <select className={sel} value={state.user_id} disabled={busy} onChange={(e) => run(() => api.setRole("owner", e.target.value))}>
          {owners.map((o) => <option key={o.owner_id} value={o.owner_id}>{o.name} ({o.owner_id})</option>)}
        </select>
      )}

      <div className="flex items-center gap-1">
        Giờ VN <Badge variant={state.clock_overridden ? "default" : "outline"}>{formatDateTime(state.now)}</Badge>
        <Input type="datetime-local" className="h-8 w-44" value={clock} onChange={(e) => setClock(e.target.value)} />
        <Button size="sm" variant="outline" disabled={busy || !clock} onClick={() => run(() => api.setClock(`${clock}:00+07:00`))}>Đặt</Button>
        {state.clock_overridden && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.setClock(null))}>Giờ thật</Button>}
      </div>

      <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); run(() => api.setTask(task)); }}>
        Mã nhiệm vụ
        <Input className="h-8 w-20" value={task} maxLength={32} placeholder="T1" onChange={(e) => setTask(e.target.value)} />
        <Button size="sm" variant="outline" type="submit" disabled={busy || task.trim() === state.task_id}>Lưu</Button>
      </form>

      <div className="ml-auto flex items-center gap-2">
        <ImportDialog busy={busy} run={run} />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.newSession())}>Phiên mới</Button>
        {confirmReset ? (
          <>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => { setConfirmReset(false); run(() => api.reset()); }}>Xoá hết state?</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmReset(false)}>Thôi</Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmReset(true)}>Reset</Button>
        )}
      </div>
    </header>
  );
}

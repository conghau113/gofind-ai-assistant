import { useEffect, useState } from "react";
import type { TConfirmation } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatSlot } from "@/lib/format";

const TITLE = { book_viewing: "Đặt lịch xem nhà", send_message: "Gửi tin cho chủ nhà" } as const;
const STATUS = {
  pending: { label: "chờ xác nhận", variant: "secondary" },
  executed: { label: "đã thực hiện", variant: "default" },
  cancelled: { label: "đã huỷ", variant: "outline" },
  expired: { label: "hết hạn", variant: "destructive" },
} as const;

type Params = TConfirmation["params"];
export type CardActions = {
  onSave: (id: string, params: Params) => Promise<boolean>;
  onConfirm: (c: TConfirmation) => void;
  onCancel: (id: string) => void;
};

/**
 * Thẻ xác nhận: hiện đủ tham số, sửa ngay trên thẻ. Sửa xong phải Lưu (server cấp token mới) rồi bấm Xác nhận lại.
 * Chỉ nút Xác nhận ở đây mới thực thi; gõ "ok" trong chat không có tác dụng.
 */
export function ConfirmationCard({ c, busy, onSave, onConfirm, onCancel }: { c: TConfirmation; busy: boolean } & CardActions) {
  const [draft, setDraft] = useState<Params>(c.params);
  const [justSaved, setJustSaved] = useState(false);
  // token đổi khi thẻ vừa được sửa ở server: lấy lại params mới
  useEffect(() => { setDraft(c.params); }, [c.token]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = c.status === "pending";
  const dirty = draft.slot !== c.params.slot || draft.message !== c.params.message;
  const slots = [...new Set([...(c.params.slot ? [c.params.slot] : []), ...c.slot_options])].sort();

  const save = async () => {
    if (await onSave(c.id, draft)) setJustSaved(true);
  };

  return (
    <div className="rounded-lg border-2 border-primary/40 bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{TITLE[c.action]}</div>
        <Badge variant={STATUS[c.status].variant}>{STATUS[c.status].label}</Badge>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">
        <dt className="text-muted-foreground">Căn</dt>
        <dd>{c.params.listing_id} · {c.listing_title}</dd>

        {(c.action === "book_viewing" || c.params.slot) && <dt className="text-muted-foreground">Giờ xem</dt>}
        {c.action === "book_viewing" ? (
          <dd>
            {pending ? (
              <select value={draft.slot ?? ""} disabled={busy} onChange={(e) => { setDraft({ ...draft, slot: e.target.value }); setJustSaved(false); }}
                className="h-8 rounded-md border bg-background px-2 text-sm">
                {slots.map((s) => <option key={s} value={s}>{formatSlot(s)}</option>)}
              </select>
            ) : (c.params.slot && formatSlot(c.params.slot))}
          </dd>
        ) : c.params.slot && <dd>{formatSlot(c.params.slot)}</dd>}

        {c.action === "send_message" && (
          <>
            <dt className="self-start pt-1 text-muted-foreground">Tin nhắn</dt>
            <dd>
              {pending ? (
                <Textarea value={draft.message ?? ""} disabled={busy} rows={4} maxLength={2000}
                  onChange={(e) => { setDraft({ ...draft, message: e.target.value }); setJustSaved(false); }} />
              ) : <div className="whitespace-pre-line">{c.params.message}</div>}
            </dd>
          </>
        )}
      </dl>

      {pending && (
        <>
          {justSaved && !dirty && <div className="mt-2 text-xs text-amber-700 dark:text-amber-400">Đã đổi tham số. Bấm Xác nhận để thực hiện với tham số mới.</div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {dirty ? (
              <>
                <Button size="sm" disabled={busy} onClick={save}>Lưu thay đổi</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDraft(c.params)}>Bỏ sửa</Button>
              </>
            ) : (
              <>
                <Button size="sm" disabled={busy} onClick={() => onConfirm(c)}>Xác nhận</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => onCancel(c.id)}>Huỷ</Button>
              </>
            )}
            <span className="text-xs text-muted-foreground">Hết hạn lúc {formatDateTime(c.expires_at)}</span>
          </div>
        </>
      )}
    </div>
  );
}

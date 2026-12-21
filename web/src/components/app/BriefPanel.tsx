import { useState } from "react";
import type { TSearchBrief } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Place } from "@/lib/api";
import { formatDateTime, KEY_LABEL, KEYS, PET_LABEL, showValue as show, SOURCE_LABEL, STATUS_LABEL, type Key } from "@/lib/format";

type Props = {
  brief: TSearchBrief;
  places: Place[];
  busy: boolean;
  onEdit: (key: Key, value: unknown) => Promise<boolean>;
  onRemove: (key: Key) => void;
};

const STATUS_VARIANT = { confirmed: "default", inferred: "secondary", missing: "outline", stale: "destructive" } as const;

/** Giá trị hiện tại → chuỗi cho ô sửa. Tiền nhập theo triệu. */
function toDraft(key: Key, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (key === "areas") return (v as string[]).join(", ");
  if (key === "budget_max" || key === "budget_min") return String(Number(v) / 1_000_000);
  return String(v);
}

/** Chuỗi trong ô sửa → giá trị gửi backend; null nếu không hợp lệ (backend vẫn kiểm lại bằng Zod). */
function fromDraft(key: Key, s: string): unknown {
  const t = s.trim();
  if (!t) return null;
  if (key === "areas") {
    const a = t.split(",").map((x) => x.trim()).filter(Boolean);
    return a.length ? a : null;
  }
  if (key === "pet" || key === "landmark" || key === "view_date") return t;
  const n = Number(t.replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  if (key === "budget_max" || key === "budget_min") return n > 0 ? Math.round(n * 1_000_000) : null;
  if (key === "bedrooms") return Number.isInteger(n) ? n : null;
  return n > 0 ? n : null; // size_min
}

function Editor({ k, draft, setDraft, places }: { k: Key; draft: string; setDraft: (s: string) => void; places: Place[] }) {
  if (k === "landmark") {
    // chọn trong danh sách hoặc gõ tên/alias; backend đổi tên thành mã
    return (
      <>
        <Input autoFocus list="gofind-places" value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder="Chọn hoặc gõ tên địa điểm" className="h-8" />
        <datalist id="gofind-places">
          {places.map((p) => <option key={p.id} value={p.name} />)}
        </datalist>
      </>
    );
  }
  if (k === "pet") {
    return (
      <select value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-sm">
        <option value="">— chọn —</option>
        {Object.entries(PET_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
  }
  const hint: Partial<Record<Key, string>> = {
    areas: "vd: Bình Thạnh, Quận 3", budget_max: "triệu, vd 10", budget_min: "triệu, vd 6",
    bedrooms: "0 = studio", size_min: "m²",
  };
  return (
    <Input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={hint[k]}
      type={k === "view_date" ? "date" : "text"} className="h-8" />
  );
}

export function BriefPanel({ brief, places, busy, onEdit, onRemove }: Props) {
  const [editing, setEditing] = useState<Key | null>(null);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  // mốc lưu dạng mã: luôn hiện tên địa điểm
  const placeName = (v: unknown) => places.find((p) => p.id === v)?.name ?? String(v);
  const showValue = (k: Key, v: unknown) => (k === "landmark" && v !== null && v !== undefined ? placeName(v) : show(k, v));

  const start = (k: Key) => { setEditing(k); setDraft(k === "landmark" && brief[k].value ? placeName(brief[k].value) : toDraft(k, brief[k].value)); setInvalid(false); };
  const save = async (k: Key) => {
    const v = fromDraft(k, draft);
    if (v === null) { setInvalid(true); return; }
    if (await onEdit(k, v)) setEditing(null);
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Nhu cầu được nhớ qua các phiên. Sửa tay thì tiêu chí thành “đã chốt”.</p>
      {KEYS.map((k) => {
        const c = brief[k];
        return (
          <div key={k} className="rounded-lg border p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium">{KEY_LABEL[k]}</div>
              <div className="flex items-center gap-1">
                <Badge variant={STATUS_VARIANT[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                {c.source !== "none" && <span className="text-xs text-muted-foreground">{SOURCE_LABEL[c.source]}</span>}
              </div>
            </div>

            {editing === k ? (
              <div className="mt-2 space-y-1">
                <div className="flex items-center gap-2">
                  <Editor k={k} draft={draft} places={places} setDraft={(s) => { setDraft(s); setInvalid(false); }} />
                  <Button size="sm" disabled={busy} onClick={() => save(k)}>Lưu</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Huỷ</Button>
                </div>
                {invalid && <div className="text-xs text-destructive">Giá trị chưa hợp lệ.</div>}
              </div>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2">
                <div className={c.value === null ? "text-muted-foreground" : ""}>{showValue(k, c.value)}</div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => start(k)}>Sửa</Button>
                  {c.value !== null && <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(k)}>Xoá</Button>}
                </div>
              </div>
            )}

            {c.updated_at && (
              <div className="mt-1 text-xs text-muted-foreground">
                Cập nhật {formatDateTime(c.updated_at)}{c.confirmed_at ? ` · chốt ${formatDateTime(c.confirmed_at)}` : ""}
              </div>
            )}

            {c.conflict && (
              <div className="mt-2 rounded-md border border-amber-400 bg-amber-50 p-2 text-xs dark:bg-amber-950">
                <div className="mb-1 font-medium">Hai giá trị mâu thuẫn, chọn một:</div>
                <div className="flex flex-wrap gap-2">
                  {c.value !== null && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(k, c.value)}>
                      Giữ: {showValue(k, c.value)}
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(k, c.conflict!.value)}>
                    Dùng mới: {showValue(k, c.conflict.value)}
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

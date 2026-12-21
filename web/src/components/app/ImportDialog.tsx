// Công cụ giám khảo: nạp tin đăng từ file JSON ({ places, listings }), nạp thêm hoặc xoá hết rồi nạp.
// Server kiểm từng phần tử; tin lỗi bị bỏ qua kèm lý do.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { api, type ImportResult } from "@/lib/api";

type Props = { busy: boolean; run: (fn: () => Promise<unknown>) => void };

export function ImportDialog({ busy, run }: Props) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const submit = async () => {
    if (!file) return;
    setFileError(null);
    setResult(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setFileError("File không phải JSON hợp lệ.");
      return;
    }
    if (!data || typeof data !== "object" || !Array.isArray((data as { listings?: unknown }).listings)) {
      setFileError("File cần có mảng \"listings\" (và \"places\" nếu có).");
      return;
    }
    run(async () => setResult(await api.importData(mode, data)));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setResult(null); setFileError(null); } }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={busy}>Nạp JSON</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nạp tin đăng</DialogTitle>
          <DialogDescription>File JSON có "places" và "listings". Tin lỗi bị bỏ qua, phần còn lại vẫn nạp.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <input type="file" accept=".json,application/json" className="block w-full text-sm"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); setFileError(null); }} />
          <div className="flex gap-4">
            <label className="flex items-center gap-1">
              <input type="radio" name="mode" checked={mode === "append"} onChange={() => setMode("append")} /> Nạp thêm
            </label>
            <label className="flex items-center gap-1">
              <input type="radio" name="mode" checked={mode === "replace"} onChange={() => setMode("replace")} /> Xoá hết rồi nạp
            </label>
          </div>
          <Button size="sm" disabled={busy || !file} onClick={submit}>Nạp</Button>
          {fileError && <div className="text-destructive">{fileError}</div>}
          {result && (
            <div className="space-y-1 rounded-md border p-2">
              <div>Đã nạp <b>{result.listings}</b> tin, <b>{result.places}</b> địa điểm. Tin trùng: <b>{result.duplicates}</b>. Bỏ qua: <b>{result.skipped.length}</b>.</div>
              {result.skipped.length > 0 && (
                <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-muted-foreground">
                  {result.skipped.map((s, i) => (
                    <li key={i}>#{s.index}{s.id ? ` (${s.id})` : ""}: {s.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// Cài đặt model (BYOK). Khoá chỉ nằm trong state của ô nhập; gửi xong xoá ngay. Server chỉ trả lại khoá đã che.
import { useState } from "react";
import type { TAppState } from "../../../../shared/contract.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

type Props = { settings: TAppState["settings"]; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> };

export function ModelSettings({ settings, busy, run }: Props) {
  const [baseUrl, setBaseUrl] = useState(settings.base_url ?? "");
  const [model, setModel] = useState(settings.model ?? "");
  const [key, setKey] = useState("");
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);

  const save = () => run(async () => {
    const k = key;
    setKey(""); // xoá khỏi ô nhập ngay, kể cả khi lỗi
    setTest(null);
    await api.saveModel({ base_url: baseUrl.trim(), model: model.trim(), ...(k.trim() ? { api_key: k.trim() } : {}) });
  });

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        Chế độ: <b>{settings.mode === "llm" ? "LLM" : "mock (chưa có khoá)"}</b>
        {settings.key_masked && <> · khoá <code>{settings.key_masked}</code></>}
      </p>
      <label className="block space-y-1">
        <span>Base URL (tương thích OpenAI Chat Completions)</span>
        <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
      </label>
      <label className="block space-y-1">
        <span>Tên model</span>
        <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="gpt-4o-mini" />
      </label>
      <label className="block space-y-1">
        <span>API Key {settings.key_masked && <span className="text-muted-foreground">(bỏ trống để giữ khoá cũ nếu không đổi base URL)</span>}</span>
        <Input type="password" autoComplete="off" name="gofind-model-key" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      <p className="text-xs text-muted-foreground">Khoá chỉ giữ trong RAM của backend, mất khi tắt server. Đổi base URL thì khoá cũ bị xoá.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy || !baseUrl.trim() || !model.trim()} onClick={save}>Lưu</Button>
        <Button size="sm" variant="outline" disabled={busy || settings.mode !== "llm"}
          onClick={() => run(async () => setTest(await api.testModel()))}>Kiểm tra kết nối</Button>
        <Button size="sm" variant="outline" disabled={busy || !settings.key_masked}
          onClick={() => run(async () => { setTest(null); await api.clearModelKey(); })}>Xoá khoá</Button>
      </div>
      {test && <p className={test.ok ? "text-green-700" : "text-destructive"}>{test.message}</p>}
    </div>
  );
}

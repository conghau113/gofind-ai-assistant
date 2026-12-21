// Cài đặt model (BYOK). Khoá chỉ nằm trong state của ô nhập; gửi xong xoá ngay. Server chỉ trả lại khoá đã che.
// Trạng thái hiện rõ: chưa cấu hình / đã lưu nhưng chưa kiểm tra / dùng được / lỗi (kèm lý do provider đã làm sạch).
import { useState } from "react";
import type { TAppState } from "../../../../shared/contract.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export type ModelTest = { ok: boolean; message: string; at: string; base_url: string; model: string };

type Props = {
  settings: TAppState["settings"];
  busy: boolean;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  test: ModelTest | null; // giữ ở App để chuyển tab không mất kết quả
  setTest: (t: ModelTest | null) => void;
};

const PRESETS = [
  { label: "OpenAI", base_url: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Gemini", base_url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.5-flash-lite" },
  { label: "Ollama (Docker)", base_url: "http://host.docker.internal:11434/v1", model: "qwen2.5:7b" },
];

export function ModelSettings({ settings, busy, run, test, setTest }: Props) {
  const [baseUrl, setBaseUrl] = useState(settings.base_url ?? "");
  const [model, setModel] = useState(settings.model ?? "");
  const [key, setKey] = useState("");
  const [testing, setTesting] = useState(false);

  const dirty = baseUrl.trim().replace(/\/+$/, "") !== (settings.base_url ?? "") || model.trim() !== (settings.model ?? "") || key.trim() !== "";
  // kết quả kiểm tra chỉ còn đúng nếu cấu hình chưa đổi từ lúc kiểm
  const current = test && test.base_url === settings.base_url && test.model === settings.model && settings.mode === "llm" ? test : null;

  const check = async () => {
    setTesting(true);
    try {
      const r = await api.testModel();
      const s = await api.state();
      setTest({ ok: r.ok, message: r.message, at: new Date().toLocaleTimeString("vi-VN"), base_url: s.settings.base_url ?? "", model: s.settings.model ?? "" });
    } finally {
      setTesting(false);
    }
  };

  const filled = !!baseUrl.trim() && !!model.trim();
  // kiểm tra được khi có khoá (vừa gõ, hoặc đã lưu và base URL không đổi)
  const sameUrl = baseUrl.trim().replace(/\/+$/, "") === (settings.base_url ?? "");
  const canTest = filled && (key.trim() !== "" || (!!settings.key_masked && sameUrl));

  const save = () => run(async () => {
    const k = key;
    setKey(""); // xoá khỏi ô nhập ngay, kể cả khi lỗi
    setTest(null);
    const v = await api.saveModel({ base_url: baseUrl.trim(), model: model.trim(), ...(k.trim() ? { api_key: k.trim() } : {}) });
    if (v.mode === "llm") await check(); // có khoá thì kiểm luôn, khỏi bấm thêm
  });

  let status: { tone: string; title: string; text: string };
  if (testing) status = { tone: "border-muted", title: "Đang kiểm tra…", text: "Gửi một câu \"ping\" nhỏ tới model (có ghi vào nhật ký)." };
  else if (settings.mode !== "llm") status = {
    tone: "border-muted",
    title: "Chưa dùng model (chế độ mock)",
    text: settings.base_url ? "Đã có base URL và model nhưng chưa có khoá." : "Chưa nhập cấu hình. App vẫn chạy: câu rõ ràng do code hiểu.",
  };
  else if (!current) status = { tone: "border-amber-400", title: "Đã lưu, chưa kiểm tra", text: "Bấm \"Kiểm tra kết nối\" để biết model có dùng được không." };
  else if (current.ok) status = { tone: "border-green-600", title: "Model dùng được", text: `${current.message} (kiểm lúc ${current.at})` };
  else status = { tone: "border-destructive", title: "Model chưa dùng được", text: `${current.message} (kiểm lúc ${current.at})` };

  return (
    <div className="space-y-3 pt-2 text-sm">
      <div className={`rounded-md border-l-4 border bg-muted/30 p-2 ${status.tone}`}>
        <div className="font-medium">{status.title}</div>
        <div className="text-xs break-words">{status.text}</div>
        {settings.base_url && (
          <div className="mt-1 text-xs text-muted-foreground break-all">
            Đang lưu: {settings.model} · {settings.base_url}{settings.key_masked && <> · khoá <code>{settings.key_masked}</code></>}
          </div>
        )}
      </div>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!busy && baseUrl.trim() && model.trim()) save(); }}>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <span className="text-muted-foreground">Điền nhanh:</span>
          {PRESETS.map((p) => (
            <Button key={p.label} type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs"
              onClick={() => { setBaseUrl(p.base_url); setModel(p.model); }}>{p.label}</Button>
          ))}
        </div>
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
        {dirty && settings.base_url && <p className="text-xs text-amber-700">Có thay đổi chưa lưu. Bấm "Kiểm tra kết nối" sẽ lưu rồi kiểm.</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit" disabled={busy || testing || !filled}>Lưu và kiểm tra</Button>
          <Button size="sm" type="button" variant="outline" disabled={busy || testing || !canTest}
            title={canTest ? undefined : "Nhập base URL, tên model và API Key trước"}
            onClick={() => (dirty ? save() : run(check))}>Kiểm tra kết nối</Button>
          <Button size="sm" type="button" variant="outline" disabled={busy || testing || !settings.key_masked}
            onClick={() => run(async () => { setTest(null); await api.clearModelKey(); })}>Xoá khoá</Button>
        </div>
      </form>
    </div>
  );
}

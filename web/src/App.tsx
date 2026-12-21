import { useCallback, useEffect, useState } from "react";
import type { TAppState } from "../../shared/contract.ts";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BriefPanel } from "@/components/app/BriefPanel";
import { Chat } from "@/components/app/Chat";
import { LogsPanel } from "@/components/app/LogsPanel";
import { ModelSettings, type ModelTest } from "@/components/app/ModelSettings";
import { PlanPanel } from "@/components/app/PlanPanel";
import { TopBar } from "@/components/app/TopBar";
import { api, type Place, type QR } from "@/lib/api";
import type { Key } from "@/lib/format";

export default function App() {
  const [state, setState] = useState<TAppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [modelTest, setModelTest] = useState<ModelTest | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setState(await api.state());
      setPlaces(await api.places());
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  /** Chạy một thao tác rồi tải lại state. Lỗi hiện ở thanh báo, không làm mất màn hình. */
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setState(await api.state());
      setPlaces(await api.places()); // dữ liệu có thể vừa nạp lại hoặc reset
    } catch (e) {
      setError((e as Error).message);
      api.state().then(setState).catch(() => {}); // lỗi 409 có thể đã đổi trạng thái ở server (thẻ hết hạn...)
    } finally {
      setBusy(false);
    }
  }, []);

  const send = (body: { message: string } | { quick_reply: QR }) => {
    setPendingText("message" in body ? body.message : body.quick_reply.label);
    setBusy(true);
    setError(null);
    api.chat(body)
      .then(setState)
      .catch((e) => setError((e as Error).message))
      .finally(() => { setBusy(false); setPendingText(null); });
  };

  const editBrief = async (key: Key, value: unknown) => {
    setError(null);
    try {
      const brief = await api.editBrief(key, value);
      setState((s) => (s ? { ...s, brief } : s));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  // Thẻ xác nhận: lỗi 409 (token cũ, hết hạn, slot vừa bị đặt) hiện ở thanh báo; state luôn tải lại để thẻ đúng trạng thái server
  const cards = {
    onSave: async (id: string, params: TAppState["confirmations"][number]["params"]) => {
      let ok = false;
      await run(async () => { await api.editConfirmation(id, params); ok = true; });
      return ok;
    },
    onConfirm: (c: TAppState["confirmations"][number]) => run(() => api.confirm(c.id, c.token)),
    onCancel: (id: string) => run(() => api.cancelConfirmation(id)),
  };
  const removeBrief = (key: Key) => {
    setError(null);
    api.removeBrief(key)
      .then((brief) => setState((s) => (s ? { ...s, brief } : s)))
      .catch((e) => setError((e as Error).message));
  };

  if (!state) {
    return (
      <main className="flex h-screen items-center justify-center text-sm">
        {loadError ? (
          <div className="space-y-2 text-center">
            <div className="text-destructive">{loadError}</div>
            <Button size="sm" variant="outline" onClick={load}>Thử lại</Button>
          </div>
        ) : (
          <div className="text-muted-foreground">Đang tải…</div>
        )}
      </main>
    );
  }

  return (
    <div className="flex h-screen flex-col">
      <TopBar state={state} busy={busy} run={run} />
      {error && (
        <div className="flex items-center justify-between bg-destructive/10 px-4 py-1.5 text-sm text-destructive">
          {error}
          <button className="text-xs underline" onClick={() => setError(null)}>Đóng</button>
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="min-h-0 border-r">
          <Chat messages={state.messages} confirmations={state.confirmations} cards={cards} busy={busy} pendingText={pendingText} onSend={send} />
        </section>
        <aside className="min-h-0 overflow-y-auto p-4">
          <Tabs defaultValue="brief">
            <TabsList>
              <TabsTrigger value="brief">Search Brief</TabsTrigger>
              <TabsTrigger value="plan">Kế hoạch</TabsTrigger>
              <TabsTrigger value="logs">Nhật ký</TabsTrigger>
              <TabsTrigger value="settings">Cài đặt model</TabsTrigger>
            </TabsList>
            <TabsContent value="brief">
              <BriefPanel brief={state.brief} places={places} busy={busy} onEdit={editBrief} onRemove={removeBrief} />
            </TabsContent>
            <TabsContent value="plan">
              <PlanPanel plan={state.plan} />
            </TabsContent>
            <TabsContent value="logs">
              <LogsPanel refreshKey={state} busy={busy} run={run} />
            </TabsContent>
            <TabsContent value="settings">
              <ModelSettings settings={state.settings} busy={busy} run={run} test={modelTest} setTest={setModelTest} />
            </TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import type { TAppState } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { QR } from "@/lib/api";
import { ConfirmationCard, type CardActions } from "./ConfirmationCard";
import { ListingCard } from "./ListingCard";

const MODE_LABEL = { mock: "mock", llm: "LLM", code: "code" } as const;

type Props = {
  messages: TAppState["messages"];
  confirmations: TAppState["confirmations"];
  cards: CardActions;
  busy: boolean;
  pendingText: string | null;
  onSend: (body: { message: string } | { quick_reply: QR }) => void;
};

export function Chat({ messages, confirmations, cards, busy, pendingText, onSend }: Props) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length, pendingText]);

  const submit = () => {
    const m = text.trim();
    if (!m || busy) return;
    onSend({ message: m });
    setText("");
  };
  const last = messages.at(-1);
  // mỗi thẻ chỉ hiện ở tin đầu tiên nhắc tới nó (tin "Đã đặt lịch" cũng mang id thẻ)
  const cardHome = new Map<string, string>();
  for (const m of messages) for (const id of m.confirmation_ids) if (!cardHome.has(id)) cardHome.set(id, m.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && !pendingText && (
          <div className="mt-10 text-center text-sm text-muted-foreground">
            Chưa có tin nhắn. Thử gõ: “Tìm căn 1 phòng ngủ ở Bình Thạnh dưới 10 triệu, có nuôi mèo”.
          </div>
        )}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="ml-auto w-fit max-w-[80%] whitespace-pre-line rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="max-w-[92%] space-y-2">
              <div className="rounded-lg bg-muted px-3 py-2 text-sm">
                <div className="mb-1">
                  <Badge variant="outline" className="text-[10px]">{MODE_LABEL[m.mode]}</Badge>
                </div>
                <div className="whitespace-pre-line">{m.text}</div>
                {m.assumptions.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
                    {m.assumptions.map((a) => <li key={a}>Giả định: {a}</li>)}
                  </ul>
                )}
                {m.question && <div className="mt-2 font-medium">{m.question}</div>}
              </div>
              {m.listings.length > 0 && (
                <div className="space-y-2">
                  {m.listings.map((l, i) => <ListingCard key={l.id} l={l} index={i} />)}
                </div>
              )}
              {m.confirmation_ids.filter((id) => cardHome.get(id) === m.id).map((id) => {
                const c = confirmations.find((x) => x.id === id);
                return c ? <ConfirmationCard key={id} c={c} busy={busy} {...cards} /> : null;
              })}
              {m.quick_replies.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {m.quick_replies.map((q) => (
                    <Button key={q.label + JSON.stringify(q.payload)} size="sm" variant="outline"
                      disabled={busy || m !== last} onClick={() => onSend({ quick_reply: q })}>
                      {q.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ),
        )}
        {pendingText && (
          <>
            <div className="ml-auto w-fit max-w-[80%] whitespace-pre-line rounded-lg bg-primary/70 px-3 py-2 text-sm text-primary-foreground">{pendingText}</div>
            <div className="text-sm text-muted-foreground">Đang xử lý…</div>
          </>
        )}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t p-3">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} rows={2}
          placeholder="Nhập yêu cầu… (Enter để gửi, Shift+Enter xuống dòng)" className="min-h-0 resize-none"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        <Button onClick={submit} disabled={busy || !text.trim()} className="self-end">Gửi</Button>
      </div>
    </div>
  );
}

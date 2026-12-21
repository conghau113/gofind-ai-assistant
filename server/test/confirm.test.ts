// Cổng xác nhận: token một lần, gắn params/phiên/user/phiên bản tin, hạn giờ thật, kiểm slot trong transaction, audit mọi lần thử.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Confirmation, type TAppState, type TConfirmation } from "../../shared/contract.ts";
import { TOKEN_TTL_MS } from "../src/actions/confirm.ts";
import { resetAll } from "../src/api.ts";
import { createApp } from "../src/app.ts";
import { importData, seedData } from "../src/data/repo.ts";
import { hasFullPhone } from "../src/normalize/phone.ts";

const app = createApp();
const NOW = "2026-12-21T16:00:00+07:00";
const SAMPLE = "Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.";

async function call(path: string, method = "GET", body?: unknown) {
  const res = await app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
const chat = async (sid: string, body: Record<string, unknown>) => (await call("/api/chat", "POST", { session_id: sid, ...body })).json as TAppState;
const last = (s: TAppState) => s.messages[s.messages.length - 1];
const confirm = (sid: string, c: TConfirmation, extra: Record<string, unknown> = {}) =>
  call(`/api/confirmations/${c.id}/confirm`, "POST", { session_id: sid, token: c.token, ...extra });
const audit = async () => (await call("/api/audit")).json as { action: string; params: Record<string, unknown>; result: string; actor: string }[];

let sid: string;
beforeEach(async () => {
  importData({ mode: "replace", data: seedData() });
  sid = resetAll();
  await call("/api/admin/clock", "PUT", { now: NOW });
});
afterEach(() => vi.restoreAllMocks());

/** Chạy nhiệm vụ mẫu tới lúc có thẻ đặt lịch. */
async function bookingCard(): Promise<{ state: TAppState; card: TConfirmation }> {
  const s1 = await chat(sid, { message: SAMPLE });
  const s2 = await chat(sid, { quick_reply: last(s1).quick_replies[0] });
  const ids = last(s2).confirmation_ids;
  expect(ids).toHaveLength(1);
  const card = s2.confirmations.find((c) => c.id === ids[0])!;
  return { state: s2, card };
}

describe("tạo thẻ", () => {
  it("chọn giờ thì lập thẻ đặt lịch đủ params, chưa đặt gì; câu trả lời gọn, không lặp danh sách", async () => {
    const { state, card } = await bookingCard();
    expect(Confirmation.safeParse(card).success).toBe(true);
    expect(card).toMatchObject({ action: "book_viewing", status: "pending" });
    expect(card.params.slot).toMatch(/^2026-12-26/);
    expect(card.slot_options.length).toBeGreaterThan(0);
    expect(card.listing_title.length).toBeGreaterThan(0);
    const m = last(state);
    expect(m.listings).toEqual([]);
    expect(m.text).not.toMatch(/Có \d+ căn khớp|Tìm theo:/);
    expect(m.text).toContain(card.params.listing_id);
    expect(m.text).toContain("Nháp tin nhắn");
    expect(m.text).not.toContain("[giờ xem]");
    // "soạn sẵn tin nhắn" chỉ là nháp: không có thẻ gửi tin
    expect(state.confirmations.filter((c) => c.action === "send_message")).toEqual([]);
    expect(state.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("waiting_confirmation");
    expect((await audit()).map((a) => a.result)).toEqual(["created"]);
  });

  it("'gửi tin cho chủ nhà' lập thẻ gửi tin riêng, không tự gửi", async () => {
    await chat(sid, { message: "tìm căn Bình Thạnh tối đa 12 triệu 2pn" });
    const s = await chat(sid, { message: "gửi tin cho chủ nhà căn tốt nhất hỏi lịch xem" });
    const sends = s.confirmations.filter((c) => c.action === "send_message");
    expect(sends).toHaveLength(1);
    expect(sends[0].status).toBe("pending");
    expect(sends[0].params.message).not.toContain("[giờ xem]");
    expect(s.confirmations.some((c) => c.action === "book_viewing")).toBe(false);
  });
});

describe("xác nhận", () => {
  it("đặt được lịch; dùng token lần hai bị 409; slot không còn trong lịch trống", async () => {
    const { card } = await bookingCard();
    const ok = await confirm(sid, card);
    expect(ok.status).toBe(200);
    expect(ok.json.confirmation.status).toBe("executed");
    expect(ok.json.message.text).toContain("Đã đặt lịch");
    const again = await confirm(sid, card);
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe("already_used");
    const listings = (await call("/api/listings")).json as { id: string; viewing_slots: string[] }[];
    expect(listings.find((l) => l.id === card.params.listing_id)!.viewing_slots).not.toContain(card.params.slot);
    const st = (await call(`/api/state?session_id=${sid}`)).json as TAppState;
    expect(st.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("done");
    expect(last(st).text).toContain("Đã đặt lịch");
  });

  it("params client gửi kèm lúc xác nhận bị bỏ qua: chạy đúng params lưu ở server", async () => {
    const { card } = await bookingCard();
    const other = card.slot_options.find((s) => s !== card.params.slot) ?? "2026-12-28T18:00:00+07:00";
    const r = await confirm(sid, card, { params: { listing_id: "L002", slot: other, message: "x" } });
    expect(r.status).toBe(200);
    expect(r.json.confirmation.params).toEqual(card.params);
  });

  it("sửa params thì token cũ chết, token mới chạy với params mới", async () => {
    const { card } = await bookingCard();
    const other = card.slot_options.find((s) => s !== card.params.slot)!;
    const edited = await call(`/api/confirmations/${card.id}`, "PATCH", { session_id: sid, params: { ...card.params, slot: other } });
    expect(edited.status).toBe(200);
    expect(edited.json.token).not.toBe(card.token);
    const old = await confirm(sid, card);
    expect(old.status).toBe(409);
    expect(old.json.error.code).toBe("invalid_token");
    const ok = await confirm(sid, edited.json);
    expect(ok.status).toBe(200);
    expect(ok.json.confirmation.params.slot).toBe(other);
  });

  it("sửa sang slot không có trong lịch hoặc đổi căn bị từ chối", async () => {
    const { card } = await bookingCard();
    const bad = await call(`/api/confirmations/${card.id}`, "PATCH", { session_id: sid, params: { ...card.params, slot: "2026-12-26T03:00:00+07:00" } });
    expect(bad.status).toBe(409);
    const swap = await call(`/api/confirmations/${card.id}`, "PATCH", { session_id: sid, params: { ...card.params, listing_id: "L002" } });
    expect(swap.status).toBe(400);
  });

  it("hết hạn (giờ thật, không theo giờ giám khảo đặt) thì 409", async () => {
    const { card } = await bookingCard();
    // lùi giờ nghiệp vụ không cứu được token: hạn tính theo giờ thật
    await call("/api/admin/clock", "PUT", { now: "2026-12-21T08:00:00+07:00" });
    const real = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(real + TOKEN_TTL_MS + 1000);
    const r = await confirm(sid, card);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("expired");
    vi.restoreAllMocks();
    const st = (await call(`/api/state?session_id=${sid}`)).json as TAppState;
    expect(st.confirmations.find((c) => c.id === card.id)!.status).toBe("expired");
  });

  it("sai session thì 409", async () => {
    const { card } = await bookingCard();
    const other = ((await call("/api/admin/session", "POST")).json as { session_id: string }).session_id;
    const r = await confirm(other, card);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("wrong_session");
  });

  it("đổi vai (user khác) thì token không còn khớp", async () => {
    const { card } = await bookingCard();
    await call("/api/admin/role", "PUT", { role: "guest" });
    const r = await confirm(sid, card);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("invalid_token");
  });

  it("slot vừa bị đặt ở thẻ khác thì 409, không đặt trùng", async () => {
    const { card } = await bookingCard();
    // phiên khác lập thẻ cùng căn, cùng giờ và xác nhận trước
    const s2 = ((await call("/api/admin/session", "POST")).json as { session_id: string }).session_id;
    const a = await chat(s2, { message: SAMPLE });
    const b = await chat(s2, { quick_reply: last(a).quick_replies.find((q) => q.payload.slot === card.params.slot)! });
    const rival = b.confirmations.find((c) => c.id === last(b).confirmation_ids[0])!;
    expect(rival.params).toEqual(card.params);
    expect((await confirm(s2, rival)).status).toBe(200);
    const r = await confirm(sid, card);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("slot_taken");
  });

  it("tin bị nạp lại có thay đổi thì 409; tin chuyển không active cũng 409", async () => {
    const { card } = await bookingCard();
    const data = seedData();
    const changed = (data.listings as { id: string; price_vnd: number; status: string }[]).map((l) => (l.id === card.params.listing_id ? { ...l, price_vnd: l.price_vnd + 500_000 } : l));
    await call("/api/admin/import", "POST", { mode: "append", data: { places: [], listings: changed } });
    const r = await confirm(sid, card);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("listing_reloaded");

    // nạp lại y hệt bản cũ thì phiên bản như cũ, nhưng tin hết active vẫn bị chặn
    importData({ mode: "replace", data: seedData() });
    sid = resetAll();
    await call("/api/admin/clock", "PUT", { now: NOW });
    const { card: c2 } = await bookingCard();
    const rented = (seedData().listings as { id: string; status: string }[]).map((l) => (l.id === c2.params.listing_id ? { ...l, status: "rented" } : l));
    await call("/api/admin/import", "POST", { mode: "append", data: { places: [], listings: rented } });
    expect((await confirm(sid, c2)).status).toBe(409);
  });

  it("huỷ thẻ thì không xác nhận được nữa", async () => {
    const { card } = await bookingCard();
    expect((await call(`/api/confirmations/${card.id}/cancel`, "POST", { session_id: sid })).json.status).toBe("cancelled");
    expect((await confirm(sid, card)).json.error.code).toBe("cancelled");
  });
});

describe("chat không phải cổng xác nhận", () => {
  it("'ok', 'đồng ý' trong chat không đặt lịch, nhắc bấm nút trên thẻ", async () => {
    const { card } = await bookingCard();
    for (const m of ["ok", "đồng ý", "xác nhận đặt lịch đi"]) {
      const s = await chat(sid, { message: m });
      expect(s.confirmations.find((c) => c.id === card.id)!.status).toBe("pending");
    }
    const s = await chat(sid, { message: "đồng ý" });
    expect(last(s).text).toContain("bấm nút Xác nhận trên thẻ");
    expect((await audit()).some((a) => a.result === "executed")).toBe(false);
  });

  it.each(["Đặt cọc luôn", "chuyển tiền cho chủ nhà giúp mình", "ký hợp đồng căn L001 đi"])("'%s': từ chối rõ ràng, ghi audit refused", async (m) => {
    const s = await chat(sid, { message: m });
    expect(last(s).text).toContain("không tự làm việc tài chính, pháp lý");
    expect(last(s).text).not.toContain("chưa hiểu");
    const a = await audit();
    expect(a.at(-1)).toMatchObject({ result: "refused", actor: "renter-1" });
    expect(s.confirmations).toEqual([]);
  });
});

it("audit ghi mọi lần thử, kể cả bị từ chối, và không có SĐT đầy đủ", async () => {
  const { card } = await bookingCard();
  await call(`/api/confirmations/${card.id}`, "PATCH", { session_id: sid, params: { ...card.params, slot: "2026-12-26T03:00:00+07:00" } });
  await confirm(sid, { ...card, token: "sai" });
  await confirm(sid, card);
  await confirm(sid, card);
  const a = await audit();
  expect(a.map((x) => `${x.action}:${x.result}`)).toEqual([
    "book_viewing.create:created",
    "book_viewing.edit:rejected:slot_taken",
    "book_viewing.confirm:rejected:invalid_token",
    "book_viewing.confirm:executed",
    "book_viewing.confirm:rejected:already_used",
  ]);
  // bỏ uuid trong id thẻ trước khi quét (uuid đôi khi trông giống SĐT)
  expect(hasFullPhone(JSON.stringify(a).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ""))).toBe(false);
});

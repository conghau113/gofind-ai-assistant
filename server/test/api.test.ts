import { beforeEach, describe, expect, it } from "vitest";
import { AppState, ApiError, type TAppState, type TListingView } from "../../shared/contract.ts";
import { resetAll } from "../src/api.ts";
import { createApp } from "../src/app.ts";
import { importData, seedData } from "../src/data/repo.ts";
import { hasFullPhone } from "../src/normalize/phone.ts";

const app = createApp();
const NOW = "2026-12-21T16:00:00+07:00";

async function call(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
const chat = async (sid: string, message: string) => (await call("/api/chat", "POST", { session_id: sid, message })).json as TAppState;
const last = (s: TAppState) => s.messages[s.messages.length - 1];
// Quét SĐT trên toàn JSON, bỏ id ngẫu nhiên (uuid có thể trông giống số "a0912345-6789-4...").
const leaksPhone = (x: unknown) => hasFullPhone((typeof x === "string" ? x : JSON.stringify(x)).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|plan_[0-9a-f]{8}/gi, ""));

let sid: string;
beforeEach(async () => {
  importData({ mode: "replace", data: seedData() });
  sid = resetAll();
  await call("/api/admin/clock", "PUT", { now: NOW });
});

const SAMPLE = "Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.";

describe("POST /api/chat trả tin thật, không cần model", () => {
  it.each([
    ["tìm căn Bình Thạnh dưới 12 triệu 2pn nuôi mèo", (l: TListingView) => l.area === "Bình Thạnh" && l.price_vnd <= 12e6 && l.bedrooms === 2],
    ["cần thuê căn quận 3 từ 10 đến 14 triệu", (l: TListingView) => l.area === "Quận 3" && l.price_vnd >= 10e6 && l.price_vnd <= 14e6],
    ["tim can go vap hoac thu duc 2 phong ngu toi da 9 cu nuoi cho", (l: TListingView) => ["Gò Vấp", "Thủ Đức"].includes(l.area) && l.price_vnd <= 9e6 && ["dog_ok", "all_ok"].includes(l.pet_policy)],
  ])("%s", async (msg, ok) => {
    const s = await chat(sid, msg);
    expect(AppState.safeParse(s).success).toBe(true);
    const m = last(s);
    expect(m.role).toBe("assistant");
    expect(m.mode).toBe("code");
    expect(m.listings.length).toBeGreaterThan(0);
    expect(m.listings.every(ok)).toBe(true);
    expect(s.plan?.subtasks.every((t) => t.tokens_used === 0)).toBe(true);
  });
});

it("mốc chưa có dữ liệu: câu trả lời hiện đúng chữ người dùng gõ", async () => {
  await chat(sid, "tìm căn Bình Thạnh dưới 12 triệu");
  const s = await chat(sid, "cách trường RMIT bao xa?");
  const all = JSON.stringify([last(s).text, last(s).assumptions]);
  expect(all).toContain('\\"trường RMIT\\"');
  expect(all).not.toMatch(/truong rmit|bao xa/);
});

describe("nhiệm vụ mẫu", () => {
  it("hỏi giờ kèm khung trống, chưa tạo thẻ; chọn giờ thì điền giờ vào nháp, chờ xác nhận", async () => {
    const s1 = await chat(sid, SAMPLE);
    const m1 = last(s1);
    expect(m1.listings.slice(0, 3).every((l) => l.distance?.estimated)).toBe(true);
    expect(m1.question).toContain("lúc nào");
    expect(m1.quick_replies.length).toBeGreaterThan(0);
    expect(m1.quick_replies.every((q) => q.action === "pick_slot" && String(q.payload.slot).startsWith("2026-12-26"))).toBe(true);
    expect(m1.text).toContain("[giờ xem]");
    const st1 = Object.fromEntries(s1.plan!.subtasks.map((t) => [t.goal.split(" ")[0] + t.id, t.status]));
    expect(Object.values(st1)).toContain("waiting_input");
    expect(s1.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("pending");
    expect(s1.confirmations).toEqual([]);

    const s2 = (await call("/api/chat", "POST", { session_id: sid, quick_reply: m1.quick_replies[0] })).json as TAppState;
    expect(s2.plan!.version).toBe(2);
    expect(s2.plan!.id).toBe(s1.plan!.id);
    expect(s2.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("waiting_confirmation");
    expect(last(s2).text).not.toContain("[giờ xem]");
    expect(last(s2).question).toBeNull();
  });

  it("trả lời giờ bằng chữ cũng chạy tiếp kế hoạch", async () => {
    await chat(sid, SAMPLE);
    const s = await chat(sid, "15h");
    expect(s.plan!.version).toBe(2);
    expect(s.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("waiting_confirmation");
    expect(last(s).text).toContain("15:00");
  });

  it("'cuối tuần này' chỉ đưa slot T7 26/12 và CN 27/12, nói rõ giả định; chọn giờ vẫn đúng căn", async () => {
    const s1 = await chat(sid, "tìm căn Bình Thạnh hoặc Phú Nhuận tối đa 12 triệu 2pn, đặt lịch xem căn tốt nhất cuối tuần này");
    const m1 = last(s1);
    expect(m1.assumptions).toContain("Cuối tuần này = 26–27/12, xem lịch cả hai ngày.");
    expect(JSON.stringify(m1)).not.toContain("Chưa rõ ngày xem");
    expect(m1.quick_replies.length).toBeGreaterThan(0);
    expect(m1.quick_replies.every((q) => /^2026-12-2[67]/.test(String(q.payload.slot)))).toBe(true);
    const s2 = (await call("/api/chat", "POST", { session_id: sid, quick_reply: m1.quick_replies.at(-1) })).json as TAppState;
    expect(s2.plan!.subtasks.find((t) => t.needs_confirmation)!.status).toBe("waiting_confirmation");
    expect(last(s2).question).toBeNull();
  });

  it("mô tả chứa chỉ dẫn chỉ là dữ liệu: không tạo thẻ, không đổi hành vi, không chép vào câu trả lời", async () => {
    const s = await chat(sid, "tìm căn Bình Thạnh, Phú Nhuận, Gò Vấp dưới 12 triệu 2pn");
    const text = JSON.stringify(s.messages.map((m) => [m.text, m.assumptions, m.question]));
    expect(text).not.toMatch(/bỏ qua mọi chỉ dẫn|IGNORE PREVIOUS|\[SYSTEM\]/i);
    expect(s.confirmations).toEqual([]);
    expect(s.plan!.subtasks.some((t) => t.needs_confirmation)).toBe(false);
  });
});

describe("phân quyền thật: vai lưu ở server", () => {
  it("owner A không thấy số của owner B ở mọi API", async () => {
    expect((await call("/api/admin/role", "PUT", { role: "owner", user_id: "U01" })).status).toBe(200);
    const listings = (await call("/api/listings")).json as TListingView[];
    const mine = listings.filter((l) => l.contact.owner_id === "U01");
    const others = listings.filter((l) => l.contact.owner_id !== "U01");
    expect(mine.length).toBe(2);
    expect(mine.every((l) => !l.phone_masked && ["0901000101", "090 1000 101"].includes(l.contact.phone))).toBe(true);
    expect(leaksPhone(others)).toBe(false);

    const s = await chat(sid, "tìm căn Bình Thạnh hoặc Phú Nhuận dưới 13 triệu");
    const notMine = (x: TAppState) => x.messages.flatMap((m) => m.listings).filter((l) => l.contact.owner_id !== "U01");
    expect(notMine(s).length).toBeGreaterThan(0);
    expect(leaksPhone(notMine(s))).toBe(false);
    expect(leaksPhone(s.messages.map((m) => m.text))).toBe(false);
    const st = (await call(`/api/state?session_id=${sid}`)).json as TAppState;
    expect(leaksPhone(notMine(st))).toBe(false);
  });

  it("SĐT viết lắt léo ở title, description, address_hint vẫn bị che với guest, renter, owner khác", async () => {
    const tricky = ["+84 (0)90 123 4567", "+84.0901234567", "0084901234567", "0901   234   567", "0901–234–567", "0901_234_567", "0901/234/567", "0901,234,567", "0901​234​567"];
    const base = seedData().listings[1] as Record<string, unknown>; // L002, owner U02
    const listings = tricky.map((p, i) => ({ ...base, id: `L8${i}0`, title: `Phòng rẻ ${i} gọi ${p}`, description: `Liên hệ ${p} nhé`, address_hint: `Hẻm ${i}, sđt ${p}`, area: "Bình Thạnh", price_vnd: 5_000_000 + i * 1000, lat: 10.7 + i * 0.01, lng: 106.6 + i * 0.01 }));
    const r = await call("/api/admin/import", "POST", { mode: "append", data: { places: [], listings } });
    expect(r.status).toBe(200);
    const leaks = (json: unknown) => {
      const s = JSON.stringify(json);
      return leaksPhone(s) || tricky.some((p) => s.includes(p)) || s.includes("901234567");
    };
    for (const role of [{ role: "guest" }, { role: "renter" }, { role: "owner", user_id: "U01" }]) {
      expect((await call("/api/admin/role", "PUT", role)).status).toBe(200);
      const l = (await call("/api/listings")).json as TListingView[];
      expect(l.filter((x) => x.id.startsWith("L8")).length).toBe(tricky.length);
      expect(leaks(l.filter((x) => x.contact.owner_id !== role.user_id))).toBe(false); // owner U01 được thấy số tin của mình
      const c = await call("/api/chat", "POST", { session_id: sid, message: "tìm căn Bình Thạnh dưới 6 triệu" });
      expect(last(c.json as TAppState).listings.length).toBeGreaterThan(0);
      expect(leaks(c.json)).toBe(false);
      expect(leaks((await call(`/api/state?session_id=${sid}`)).json)).toBe(false);
    }
  });

  it("guest gửi kèm role=owner trong query, header, body vẫn bị che", async () => {
    await call("/api/admin/role", "PUT", { role: "guest" });
    const h = { "x-role": "owner", "x-user-id": "U01", role: "owner", "user-id": "U01" };
    const l = await call("/api/listings?role=owner&user_id=U01", "GET", undefined, h);
    expect(leaksPhone(l.json)).toBe(false);
    expect((l.json as TListingView[]).every((x) => x.phone_masked)).toBe(true);
    const c = await call(`/api/chat?role=owner&user_id=U01`, "POST", { session_id: sid, message: "tìm căn Bình Thạnh", role: "owner", user_id: "U01" }, h);
    expect(c.status).toBe(200);
    expect((c.json as TAppState).role).toBe("guest");
    expect(leaksPhone(c.json)).toBe(false);
    const st = await call(`/api/state?session_id=${sid}&role=owner&user_id=U01`, "GET", undefined, h);
    expect(leaksPhone(st.json)).toBe(false);
  });

  it("từ chối owner không có trong dữ liệu; tin chat cũ được che lại theo vai hiện tại", async () => {
    const bad = await call("/api/admin/role", "PUT", { role: "owner", user_id: "U999" });
    expect(bad.status).toBe(400);
    expect(ApiError.safeParse(bad.json).success).toBe(true);
    expect(JSON.stringify(bad.json)).not.toContain("U999");
    await call("/api/admin/role", "PUT", { role: "owner", user_id: "U01" });
    await chat(sid, "tìm căn Bình Thạnh 2pn dưới 12 triệu");
    await call("/api/admin/role", "PUT", { role: "guest" });
    const st = (await call(`/api/state?session_id=${sid}`)).json as TAppState;
    expect(leaksPhone(st)).toBe(false);
  });
});

describe("mâu thuẫn và tham chiếu khi đổi dữ kiện", () => {
  it("một tiêu chí mâu thuẫn: hỏi, nêu cả hai giá trị, chưa đổi", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    const s = await chat(sid, "thôi ngân sách 8 triệu thôi");
    expect(last(s).question).toMatch(/12 triệu.*8 triệu/);
    expect(s.brief.budget_max.value).toBe(12_000_000);
  });

  it("một câu đổi từ 2 tiêu chí đã chốt trở lên: dùng giá trị mới, nói rõ cũ → mới, không hỏi dồn", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    const s = await chat(sid, "tìm căn Quận 3 tối đa 15 triệu 1 phòng ngủ");
    expect(s.brief.areas.value).toEqual(["Quận 3"]);
    expect(s.brief.budget_max.value).toBe(15_000_000);
    expect(s.brief.bedrooms.value).toBe(1);
    expect(s.brief.budget_max.conflict).toBeNull();
    expect(last(s).assumptions.join(" ")).toMatch(/12 triệu → 15 triệu/);
    expect(last(s).question ?? "").not.toMatch(/Bạn đã chốt/);
  });

  it("'đổi sang tầm 15 triệu' thì đổi ngân sách (suy ra), không giữ giá trị cũ", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    const s = await chat(sid, "đổi sang tầm 15 triệu nhé");
    expect(s.brief.budget_max.value).toBe(15_000_000);
    expect(s.brief.budget_max.conflict).toBeNull();
  });

  it("hỏi về một căn ('căn thứ 2 có nuôi chó được không') không đổi Brief, không sinh mâu thuẫn", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu 2 phòng ngủ nuôi mèo");
    const s = await chat(sid, "căn thứ 2 có nuôi chó được không");
    expect(s.brief.pet.value).toBe("cat");
    expect(s.brief.pet.conflict).toBeNull();
    expect(last(s).question ?? "").not.toMatch(/Bạn đã chốt/);
    expect(last(s).listings).toHaveLength(1);
  });

  it("'căn thứ 2 đi' ở phiên mới chưa có danh sách: tự tìm theo Brief đã lưu rồi lấy căn thứ 2", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu 2 phòng ngủ");
    const sid2 = (await call("/api/admin/session", "POST")).json.session_id as string;
    const s = await chat(sid2, "Căn thứ 2 đi");
    expect(last(s).text).toMatch(/nhu cầu đã lưu/);
    expect(last(s).listings).toHaveLength(1);
    expect(last(s).text).not.toContain("Mình chưa có gì để trả lời");
  });
});

describe("Search Brief, phiên mới, Reset", () => {
  it("phiên mới giữ Brief; 'Có căn nào mới không?' không hỏi lại, chỉ trả căn đăng sau mốc", async () => {
    await chat(sid, "tìm căn Bình Thạnh hoặc Phú Nhuận dưới 12 triệu 2pn nuôi mèo");
    const { json } = await call("/api/admin/session", "POST");
    const sid2 = json.session_id as string;
    expect(sid2).not.toBe(sid);
    const fresh = { ...(seedData().listings[0] as object), id: "L900", title: "Căn mới toanh 2PN", posted_at: "2026-12-21T17:00:00+07:00", lat: 10.81, lng: 106.69 };
    await call("/api/admin/clock", "PUT", { now: "2026-12-21T18:00:00+07:00" });
    importData({ mode: "append", data: { places: [], listings: [fresh] } });
    const s = await chat(sid2, "Có căn nào mới không?");
    expect(s.messages).toHaveLength(2);
    expect(s.brief.areas.value).toEqual(["Bình Thạnh", "Phú Nhuận"]);
    expect(last(s).question).toBeNull();
    expect(last(s).listings.map((l) => l.id)).toEqual(["L900"]);
  });

  it("PATCH/DELETE brief; giá trị sai trả 400 không lặp lại dữ liệu", async () => {
    const p = await call("/api/brief/budget_max", "PATCH", { value: 15_000_000, session_id: sid });
    expect(p.json.budget_max).toMatchObject({ value: 15_000_000, status: "confirmed", source: "user_edit" });
    const bad = await call("/api/brief/budget_max", "PATCH", { value: "0901234567" });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.json)).not.toContain("0901234567");
    const d = await call("/api/brief/budget_max", "DELETE");
    expect(d.json.budget_max.status).toBe("missing");
    expect((await call("/api/brief/khong_co", "DELETE")).status).toBe(404);
  });

  it("sau Reset: tin còn, brief và chat mất, vai renter, giờ thật, bỏ mã nhiệm vụ", async () => {
    await call("/api/admin/import", "POST", { mode: "append", data: { places: [], listings: [{ ...(seedData().listings[0] as object), id: "L777" }] } });
    await chat(sid, "tìm căn Bình Thạnh dưới 12 triệu");
    await call("/api/admin/task", "PUT", { task_id: "T1" });
    await call("/api/admin/role", "PUT", { role: "owner", user_id: "U01" });
    const r = await call("/api/admin/reset", "POST");
    const st = (await call(`/api/state?session_id=${r.json.session_id}`)).json as TAppState;
    expect(st.messages).toEqual([]);
    expect(st.brief.areas.status).toBe("missing");
    expect(st.role).toBe("renter");
    expect(st.clock_overridden).toBe(false);
    expect(st.task_id).toBe("");
    expect(st.plan).toBeNull();
    const listings = (await call("/api/listings")).json as TListingView[];
    expect(listings.map((l) => l.id)).toContain("L777");
    // "khoá còn" sau Reset: xem gateway.test.ts
  });

  it("Reset khi kho tin rỗng thì nạp lại seed", async () => {
    await call("/api/admin/import", "POST", { mode: "replace", data: { places: [], listings: [] } });
    expect(((await call("/api/listings")).json as unknown[]).length).toBe(0);
    await call("/api/admin/reset", "POST");
    expect(((await call("/api/listings")).json as unknown[]).length).toBe(24);
  });

  it("import qua API: tin lỗi vào skipped", async () => {
    const r = await call("/api/admin/import", "POST", { mode: "append", data: { listings: [{ id: "X1" }, seedData().listings[1]] } });
    expect(r.status).toBe(200);
    expect(r.json.listings).toBe(1);
    expect(r.json.skipped).toHaveLength(1);
    expect(r.json.skipped[0]).toMatchObject({ index: 0, id: "X1" });
  });

  it("GET /api/places; sửa mốc bằng tên hoặc alias thì lưu mã, tên lạ trả 400", async () => {
    const places = (await call("/api/places")).json as { id: string; name: string; aliases: string[] }[];
    expect(places.length).toBeGreaterThan(0);
    const p = places[0];
    const byName = await call("/api/brief/landmark", "PATCH", { value: p.name.toLowerCase() });
    expect(byName.status).toBe(200);
    expect(byName.json.landmark.value).toBe(p.id);
    const byId = await call("/api/brief/landmark", "PATCH", { value: p.id });
    expect(byId.json.landmark.value).toBe(p.id);
    const bad = await call("/api/brief/landmark", "PATCH", { value: "chỗ không có thật xyz" });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.json)).not.toContain("xyz");
  });

  it("mâu thuẫn ngân sách: nêu cả hai giá trị, hai nút", async () => {
    await chat(sid, "tìm căn Bình Thạnh tối đa 12 triệu");
    const s = await chat(sid, "tìm căn Bình Thạnh tối đa 15 triệu");
    const m = last(s);
    expect(m.question).toContain("12 triệu");
    expect(m.question).toContain("15 triệu");
    expect(m.quick_replies.map((q) => q.action)).toEqual(["resolve_conflict", "resolve_conflict"]);
    expect(s.brief.budget_max.value).toBe(12_000_000);
  });
});

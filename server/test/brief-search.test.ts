import { beforeEach, describe, expect, it } from "vitest";
import { setNow } from "../src/clock.ts";
import { applyUpdates, confirmKey, editKey, emptyBrief, loadBrief, saveBrief, type BriefUpdate } from "../src/core/brief.ts";
import { freeSlots, pickBest, rank, search } from "../src/core/search.ts";
import { importData, seedData } from "../src/data/repo.ts";
import { setViewer } from "../src/state.ts";

beforeEach(() => {
  setNow("2026-12-21T16:00:00+07:00");
  importData({ mode: "replace", data: seedData() });
  setViewer("renter");
});

const up = (key: BriefUpdate["key"], value: unknown, op: BriefUpdate["op"] = "set", certainty: BriefUpdate["certainty"] = "explicit"): BriefUpdate =>
  ({ key, value, op, certainty, source: "user_message", source_ref: "m1" });

describe("brief", () => {
  it("explicit thành confirmed, implied thành inferred", () => {
    const r = applyUpdates(emptyBrief(), [up("budget_max", 12_000_000), up("bedrooms", 2, "set", "implied")]);
    expect(r.brief.budget_max).toMatchObject({ value: 12_000_000, status: "confirmed", source: "user_message", source_ref: "m1" });
    expect(r.brief.bedrooms).toMatchObject({ value: 2, status: "inferred", confirmed_at: null });
  });

  it("inferred không tự thành confirmed, và không ghi đè confirmed", () => {
    let b = applyUpdates(emptyBrief(), [up("bedrooms", 2, "set", "implied")]).brief;
    b = applyUpdates(b, [up("bedrooms", 2, "set", "implied")]).brief;
    expect(b.bedrooms.status).toBe("inferred");
    b = applyUpdates(emptyBrief(), [up("bedrooms", 2)]).brief;
    const r = applyUpdates(b, [up("bedrooms", 3, "set", "implied")]);
    expect(r.brief.bedrooms).toMatchObject({ value: 2, status: "confirmed" });
    expect(r.kept).toEqual(["bedrooms"]);
  });

  it("mâu thuẫn: op=set ghi conflict giữ giá trị cũ; op=change cập nhật", () => {
    const b = applyUpdates(emptyBrief(), [up("budget_max", 12_000_000)]).brief;
    const r = applyUpdates(b, [up("budget_max", 15_000_000)]);
    expect(r.conflicts).toEqual(["budget_max"]);
    expect(r.brief.budget_max.value).toBe(12_000_000);
    expect(r.brief.budget_max.conflict?.value).toBe(15_000_000);
    const c = applyUpdates(b, [up("budget_max", 15_000_000, "change")]);
    expect(c.brief.budget_max).toMatchObject({ value: 15_000_000, status: "confirmed", conflict: null });
  });

  it("sửa hoặc bấm nhanh thì confirmed và xoá conflict; 'đúng rồi' nâng inferred", () => {
    let b = applyUpdates(emptyBrief(), [up("budget_max", 12_000_000)]).brief;
    b = applyUpdates(b, [up("budget_max", 15_000_000)]).brief;
    b = editKey(b, "budget_max", 15_000_000, "quick_reply");
    expect(b.budget_max).toMatchObject({ value: 15_000_000, status: "confirmed", conflict: null, source: "quick_reply" });
    b = applyUpdates(b, [up("pet", "cat", "set", "implied")]).brief;
    expect(confirmKey(b, "pet").pet.status).toBe("confirmed");
  });

  it("stale: view_date đã qua hoặc chốt quá 30 ngày; lưu và đọc lại theo user", () => {
    const b = applyUpdates(emptyBrief(), [up("view_date", "2026-12-26"), up("areas", ["Bình Thạnh"])]).brief;
    saveBrief("u1", b);
    expect(loadBrief("u1").view_date.status).toBe("confirmed");
    setNow("2026-12-27T08:00:00+07:00");
    expect(loadBrief("u1").view_date.status).toBe("stale");
    expect(loadBrief("u1").areas.status).toBe("confirmed");
    setNow("2027-01-25T08:00:00+07:00");
    expect(loadBrief("u1").areas.status).toBe("stale");
    expect(loadBrief("u2").areas.status).toBe("missing");
  });
});

describe("search", () => {
  const brief = () => applyUpdates(emptyBrief(), [
    up("areas", ["Bình Thạnh", "Phú Nhuận"]), up("budget_max", 12_000_000), up("bedrooms", 2), up("pet", "cat"), up("landmark", "P01"),
  ]).brief;

  it("chỉ tin active, gộp trùng, pet unknown xếp riêng, có quãng đường ước tính", () => {
    const r = search(brief());
    const ids = r.matches.map((l) => l.id);
    expect(ids).not.toContain("L016"); // rented
    expect(ids.filter((id) => id === "L001" || id === "L004")).toHaveLength(1); // trùng
    expect(r.merged).toContain("L004");
    expect(ids).not.toContain("L015"); // không nuôi thú
    expect(r.pet_unknown.map((l) => l.id)).toEqual(["L005"]);
    expect(r.pet_unknown[0].match_notes).toContain("cần hỏi chủ về mèo");
    expect(r.matches.every((l) => l.distance?.estimated === true && l.distance.place_id === "P01")).toBe(true);
    expect(r.matches.every((l) => l.price_vnd <= 12_000_000 && l.bedrooms === 2)).toBe(true);
  });

  it("tin chèn chỉ dẫn không được ưu tiên: thứ hạng chỉ theo dữ liệu có cấu trúc", () => {
    const r = search(brief());
    const top = rank(r.matches, brief(), 3);
    expect(top).toHaveLength(3);
    const again = rank([...r.matches].reverse(), brief(), 3);
    expect(again.map((l) => l.id)).toEqual(top.map((l) => l.id));
  });

  it("không có tin khớp: nêu tiêu chí loại hết tin và gợi ý nới", () => {
    const b = applyUpdates(brief(), [up("budget_max", 5_000_000, "change")]).brief;
    const r = search(b);
    expect(r.matches).toHaveLength(0);
    expect(r.eliminated_by?.key).toBe("budget_max");
    expect(r.relax?.key).toBe("budget_max");
    expect(r.relax!.count).toBeGreaterThan(0);
  });

  it("tin mới sau mốc last_checked", () => {
    const r = search(brief(), { newSince: "2026-12-19T00:00:00+07:00" });
    expect(r.matches.map((l) => l.id)).toEqual(["L017"]);
  });

  it("lịch trống theo ngày, chọn căn kế khi căn đầu không có lịch", () => {
    const r = search(brief());
    const top = rank(r.matches, brief(), 3);
    const slots = top.map((l) => ({ listing_id: l.id, slots: freeSlots(l, ["2026-12-26"]) }));
    const noFirst = slots.map((s, i) => (i === 0 ? { ...s, slots: [] } : s));
    const pick = pickBest(top, noFirst, ["2026-12-26"]);
    expect(pick.best?.id).not.toBe(top[0].id);
    expect(pick.reason).toContain(top[0].id);
  });

  it("không căn nào có lịch trong các ngày xem: đề xuất ngày gần nhất sau đó và nói rõ", () => {
    const top = rank(search(brief()).matches, brief(), 3);
    const none = top.map((l) => ({ listing_id: l.id, slots: [] as string[] }));
    const pick = pickBest(top, none, ["2026-12-26", "2026-12-27"]);
    expect(pick.fallback_date! > "2026-12-27").toBe(true);
    expect(pick.slots.every((s) => s.startsWith(pick.fallback_date!))).toBe(true);
    expect(pick.reason).toContain("Ngày gần nhất còn lịch");
    expect(pickBest(top, none, null).best).toBeNull();
  });
});

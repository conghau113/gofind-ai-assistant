import { beforeEach, describe, expect, it } from "vitest";
import { setNow } from "../src/clock.ts";
import { activeAreas, importData, owners, resolvePlace, seedData, viewById, views } from "../src/data/repo.ts";
import { hasFullPhone } from "../src/normalize/phone.ts";
import { setViewer } from "../src/state.ts";

beforeEach(() => {
  setNow("2026-12-21T16:00:00+07:00");
  importData({ mode: "replace", data: seedData() });
  setViewer("renter");
});

const allText = (x: unknown) => JSON.stringify(x);

describe("repo: che SĐT theo vai lưu ở server", () => {
  it("renter và guest không thấy số đầy đủ ở bất kỳ trường nào, kể cả mô tả", () => {
    for (const role of ["renter", "guest"] as const) {
      setViewer(role);
      const list = views();
      expect(list.length).toBe(24);
      expect(hasFullPhone(allText(list))).toBe(false);
      expect(list.every((l) => l.phone_masked)).toBe(true);
    }
    expect(viewById("L005")!.description).toContain("090****404");
    expect(viewById("L017")!.description).toContain("090****707");
  });

  it("owner chỉ thấy số đầy đủ trong tin của chính mình", () => {
    setViewer("owner", "U01");
    const list = views();
    const mine = list.filter((l) => l.contact.owner_id === "U01");
    const others = list.filter((l) => l.contact.owner_id !== "U01");
    expect(mine.map((l) => l.id).sort()).toEqual(["L001", "L004"]);
    expect(mine.every((l) => !l.phone_masked && l.contact.phone.startsWith("090") && !l.contact.phone.includes("*"))).toBe(true);
    expect(others.every((l) => l.phone_masked)).toBe(true);
    expect(hasFullPhone(allText(others))).toBe(false);
  });

  it("giá cũ: hơn 30 ngày là cũ, đúng 30 ngày chưa cũ", () => {
    expect(viewById("L003")!.price_stale).toBe(true);
    expect(viewById("L001")!.price_stale).toBe(false);
    setNow("2026-12-10T10:00:00+07:00");
    importData({ mode: "append", data: { places: [], listings: [{ ...(seedData().listings[0] as object), id: "X30", price_updated_at: "2026-11-10" }] } });
    expect(viewById("X30")!.price_stale).toBe(false);
    setNow("2026-12-11T10:00:00+07:00");
    expect(viewById("X30")!.price_stale).toBe(true);
  });

  it("phát hiện tin trùng khác id, khác câu chữ, khác mô tả địa chỉ", () => {
    expect(viewById("L001")!.duplicate_ids).toEqual(["L004"]);
    expect(viewById("L004")!.duplicate_ids).toEqual(["L001"]);
    expect(viewById("L009")!.duplicate_ids).toEqual(["L021"]);
    expect(viewById("L002")!.duplicate_ids).toEqual([]);
  });

  it("bỏ slot đã qua", () => {
    setNow("2026-12-26T12:00:00+07:00");
    expect(viewById("L001")!.viewing_slots).not.toContain("2026-12-26T09:00:00+07:00");
    expect(viewById("L001")!.viewing_slots).toContain("2026-12-26T15:00:00+07:00");
  });

  it("owners, areas, places", () => {
    expect(owners().find((o) => o.owner_id === "U01")?.name).toBe("Anh Minh");
    expect(activeAreas().map((a) => a.area)).toContain("Bình Thạnh");
    expect(resolvePlace("quận 1")?.id).toBe("P01");
    expect(resolvePlace("Q1")?.id).toBe("P01");
    expect(resolvePlace("cho ben thanh")?.id).toBe("P01");
    expect(resolvePlace("chợ Bà Chiểu")).toBeNull();
  });
});

describe("repo: nạp dữ liệu", () => {
  it("tin lỗi vào skipped, tin đúng vẫn nạp, lý do không lặp lại giá trị gửi lên", () => {
    const good = seedData().listings[0] as Record<string, unknown>;
    const r = importData({
      mode: "replace",
      data: {
        places: [{ id: "P9", name: "X", lat: 1, lng: 2 }, { id: "bad" }],
        listings: [good, { ...good, id: "B1", price_vnd: "0901234567" }, { id: "B2" }, "rác"],
      },
    });
    expect(r.listings).toBe(1);
    expect(r.places).toBe(1);
    expect(r.skipped.map((s) => s.id)).toEqual(["bad", "B1", "B2", ""]);
    expect(allText(r)).not.toContain("0901234567");
    expect(views().length).toBe(1);
  });

  it("append giữ tin cũ, replace xoá hết", () => {
    importData({ mode: "append", data: { places: [], listings: [{ ...(seedData().listings[0] as object), id: "NEW1" }] } });
    expect(views().length).toBe(25);
    importData({ mode: "replace", data: { places: [], listings: [{ ...(seedData().listings[0] as object), id: "NEW2" }] } });
    expect(views().map((l) => l.id)).toEqual(["NEW2"]);
  });
});

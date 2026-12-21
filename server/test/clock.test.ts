import { afterEach, describe, expect, it } from "vitest";
import { formatSlot, isOverridden, now, setNow, toVnIso, vnDate, vnParts } from "../src/clock.ts";

afterEach(() => setNow(null));

describe("clock", () => {
  it("đặt giờ VN rồi về giờ thật", () => {
    expect(setNow("2026-12-21T23:30:00+07:00")).toBe(true);
    expect(isOverridden()).toBe(true);
    expect(vnDate()).toBe("2026-12-21");
    expect(toVnIso()).toMatch(/^2026-12-21T23:3\d:\d\d\+07:00$/);
    setNow(null);
    expect(isOverridden()).toBe(false);
    expect(Math.abs(now().getTime() - Date.now())).toBeLessThan(50);
  });

  it("ngày theo giờ VN, không theo UTC", () => {
    // 18:00 UTC ngày 21 là 01:00 ngày 22 ở VN
    expect(vnDate(new Date("2026-12-21T18:00:00Z"))).toBe("2026-12-22");
    expect(vnParts(new Date("2026-12-26T02:00:00Z")).dow).toBe(6); // thứ 7
  });

  it("từ chối giờ không hợp lệ", () => {
    expect(setNow("không phải giờ")).toBe(false);
    expect(isOverridden()).toBe(false);
  });

  it("formatSlot", () => {
    expect(formatSlot("2026-12-26T09:00:00+07:00")).toBe("T7 26/12 09:00");
    expect(formatSlot("2026-12-27T15:30:00+07:00")).toBe("CN 27/12 15:30");
  });
});

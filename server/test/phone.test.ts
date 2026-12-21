import { describe, expect, it } from "vitest";
import { hasFullPhone, maskPhones } from "../src/normalize/phone.ts";

describe("maskPhones", () => {
  it.each([
    ["0901234567", "090****567"],
    ["Gọi 0901 234 567 nhé", "Gọi 090****567 nhé"],
    ["0901.234.567", "090****567"],
    ["0901-234-567", "090****567"],
    ["+84 901 234 567", "090****567"],
    ["+84901234567", "090****567"],
    ["84901234567", "090****567"],
    ["0901.234.567zalo", "090****567zalo"],
    ["zalo0901234567", "zalo090****567"],
    ["(090) 123 4567", "(090****567"],
    ["０９０１２３４５６７", "090****567"], // full-width, NFKC
    ["LH: 028 3823 4567", "LH: 028*****567"], // cố định 11 số
    ["0901234567 1 phòng", "090****567 1 phòng"],
    ["a 0901234567, b 0987.654.321", "a 090****567, b 098****321"],
  ])("%s -> %s", (raw, masked) => {
    expect(maskPhones(raw)).toBe(masked);
    expect(hasFullPhone(maskPhones(raw))).toBe(false);
  });

  it.each([
    "Giá 11500000 đồng",
    "Giá 12.000.000/tháng",
    "Giá 1.200.000.000",
    "Giá 84.000.000.000",
    "62 m2, 2 PN",
    "Mã tin 2026122101",
  ])("không che nhầm giá tiền hay số khác: %s", (raw) => {
    expect(maskPhones(raw)).toBe(raw);
  });

  it("hasFullPhone", () => {
    expect(hasFullPhone("liên hệ 0901 234 567")).toBe(true);
    expect(hasFullPhone("liên hệ 090****567")).toBe(false);
  });
});

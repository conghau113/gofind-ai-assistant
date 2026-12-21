import { describe, expect, it } from "vitest";
import { findMoneyPhrase, parseAmount, parseMoney } from "../src/normalize/money.ts";

describe("parseAmount", () => {
  it.each([
    ["10 củ", 10_000_000],
    ["10 cu", 10_000_000],
    ["12tr5", 12_500_000],
    ["12 tr 5", 12_500_000],
    ["1 tỏi 2", 1_200_000_000],
    ["1 toi 2", 1_200_000_000],
    ["3 tỏi", 3_000_000_000],
    ["3 toi", 3_000_000_000],
    ["11.5 triệu", 11_500_000],
    ["11,5 triệu", 11_500_000],
    ["12.000.000", 12_000_000],
    ["11500000", 11_500_000],
    ["12 triệu rưỡi", 12_500_000],
    ["12tr rưỡi", 12_500_000],
    ["2 tỷ", 2_000_000_000],
    ["500k", 500_000],
    ["800 nghìn", 800_000],
    ["chục củ", 10_000_000],
    ["mười triệu", 10_000_000],
    ["mười lăm triệu", 15_000_000],
    ["hai củ rưỡi", 2_500_000],
  ])("%s -> %d", (raw, v) => expect(parseAmount(raw)).toBe(v));

  it.each(["12", "abc", ""])("không hiểu '%s' thì null", (raw) => expect(parseAmount(raw)).toBeNull());
});

describe("parseMoney", () => {
  it("khoảng giá", () => {
    expect(parseMoney("10-12 triệu")).toEqual({ min: 10_000_000, max: 12_000_000, approx: false, kind: "range" });
    expect(parseMoney("từ 8 đến 12 triệu")).toMatchObject({ min: 8_000_000, max: 12_000_000, kind: "range" });
    expect(parseMoney("10 tới 12 củ")).toMatchObject({ min: 10_000_000, max: 12_000_000 });
    expect(parseMoney("10 toi 12 trieu")).toMatchObject({ min: 10_000_000, max: 12_000_000 });
  });
  it("tối đa / từ", () => {
    expect(parseMoney("tối đa 12 triệu")).toMatchObject({ max: 12_000_000, kind: "max", approx: false });
    expect(parseMoney("dưới 12tr")).toMatchObject({ max: 12_000_000, kind: "max" });
    expect(parseMoney("12 triệu đổ lại")).toMatchObject({ max: 12_000_000, kind: "max" });
    expect(parseMoney("từ 8 triệu")).toMatchObject({ min: 8_000_000, kind: "min" });
  });
  it("tầm 10 triệu là ước chừng", () => {
    expect(parseMoney("tầm 10 triệu")).toEqual({ min: null, max: 10_000_000, approx: true, kind: "plain" });
    expect(parseMoney("khoảng 10 củ")).toMatchObject({ approx: true });
    expect(parseMoney("tầm chục củ")).toEqual({ min: null, max: 10_000_000, approx: true, kind: "plain" });
    expect(parseMoney("khoảng mười triệu")).toMatchObject({ max: 10_000_000, approx: true });
  });
  it("'chục', 'chục rưỡi' không đơn vị là 10 / 15 triệu", () => {
    expect(parseMoney("tầm chục rưỡi")).toMatchObject({ max: 15_000_000, approx: true });
    expect(parseMoney("dưới chục rưỡi")).toMatchObject({ max: 15_000_000, kind: "max" });
    expect(parseMoney("chục")).toMatchObject({ max: 10_000_000 });
    expect(parseMoney("chục rưỡi củ")).toMatchObject({ max: 15_000_000 });
  });
  it("không có số thì null", () => {
    expect(parseMoney("rẻ rẻ thôi")).toBeNull();
    expect(parseMoney("12")).toBeNull();
  });
});

describe("findMoneyPhrase", () => {
  it("tìm trong câu dài, không lấy số phòng", () => {
    const p = findMoneyPhrase("Tìm căn ở Bình Thạnh, tối đa 12 triệu 2 phòng ngủ, nuôi mèo");
    expect(p).not.toBeNull();
    expect(parseMoney(p!)).toMatchObject({ max: 12_000_000, kind: "max" });
  });
  it("khoảng giá và tầm", () => {
    expect(parseMoney(findMoneyPhrase("căn 2pn 10-12 triệu q3")!)).toMatchObject({ min: 10_000_000, max: 12_000_000 });
    expect(parseMoney(findMoneyPhrase("tầm 10 triệu thôi")!)).toMatchObject({ max: 10_000_000, approx: true });
    expect(parseMoney(findMoneyPhrase("ví tiền tầm chục củ thôi")!)).toMatchObject({ max: 10_000_000, approx: true });
  });
  it("không có tiền thì null", () => {
    expect(findMoneyPhrase("2 phòng ngủ, 50m2, thứ 7 này")).toBeNull();
  });
  it("số quận trước tối đa không bị đọc thành tỏi", () => {
    expect(parseMoney(findMoneyPhrase("tìm căn Quận 3 tối đa 15 triệu")!)).toMatchObject({ max: 15_000_000, kind: "max" });
    expect(parseMoney(findMoneyPhrase("tìm căn Q3 tối đa 15 triệu")!)).toMatchObject({ max: 15_000_000, kind: "max" });
    expect(parseMoney(findMoneyPhrase("Quận 1 tối đa 1 triệu studio")!)).toMatchObject({ max: 1_000_000, kind: "max" });
    expect(parseMoney(findMoneyPhrase("quan 3 toi da 15 trieu")!)).toMatchObject({ max: 15_000_000, kind: "max" });
    expect(findMoneyPhrase("tìm căn Quận 3 tối đa 15 triệu")).not.toMatch(/3\s*toi/);
  });
});

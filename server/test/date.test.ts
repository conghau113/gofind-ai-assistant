import { describe, expect, it } from "vitest";
import { parseDateTime } from "../src/normalize/date.ts";

// Thứ 2, 21/12/2026, 16:00 giờ VN
const MON = new Date("2026-12-21T16:00:00+07:00");
const WED = new Date("2026-12-23T10:00:00+07:00");
const SUN = new Date("2026-12-27T08:00:00+07:00");

const p = (raw: string, at = MON) => parseDateTime(raw, at);

describe("parseDateTime", () => {
  it.each([
    ["thứ 7 này", "2026-12-26", null],
    ["thu 7 nay", "2026-12-26", null],
    ["t7 tuần sau", "2027-01-02", null],
    ["t7 tuan sau", "2027-01-02", null],
    ["thứ bảy tuần tới", "2027-01-02", null],
    ["mai", "2026-12-22", null],
    ["ngày mai", "2026-12-22", null],
    ["ngày mốt", "2026-12-23", null],
    ["ngay mot", "2026-12-23", null],
    ["9h sáng thứ 7 này", "2026-12-26", "09:00"],
    ["9h sang thu 7 nay", "2026-12-26", "09:00"],
    ["3 giờ chiều mai", "2026-12-22", "15:00"],
    ["3 gio chieu mai", "2026-12-22", "15:00"],
    ["26/12", "2026-12-26", null],
    ["5/1", "2027-01-05", null],
    ["27 tháng 12", "2026-12-27", null],
    ["ngày 27 tháng 12", "2026-12-27", null],
    ["ngay 27 thang 12", "2026-12-27", null],
    ["9h ngày 27 tháng 12", "2026-12-27", "09:00"],
    ["27 tháng 12 năm 2026", "2026-12-27", null],
    ["chủ nhật", "2026-12-27", null],
    ["14h30 hôm nay", "2026-12-21", "14:30"],
  ])("%s", (raw, date, time) => {
    expect(p(raw)).toMatchObject({ date, time, past: false });
  });

  it("chỉ có giờ", () => {
    expect(p("9 rưỡi")).toMatchObject({ date: null, time: "09:30" });
    expect(p("9 ruoi")).toMatchObject({ date: null, time: "09:30" });
    expect(p("lúc 9:30")).toMatchObject({ date: null, time: "09:30" });
  });

  it("cuối tuần là mơ hồ: trả hai ứng viên, không chọn hộ", () => {
    expect(p("cuối tuần")).toMatchObject({ date: null, candidates: ["2026-12-26", "2026-12-27"] });
    expect(p("cuoi tuan")).toMatchObject({ date: null, candidates: ["2026-12-26", "2026-12-27"] });
  });

  it("chủ nhật thì cuối tuần chỉ còn hôm nay", () => {
    expect(p("cuối tuần", SUN)).toMatchObject({ date: "2026-12-27" });
  });

  it("tuần bắt đầu thứ 2: 'thứ 2 này' khi đang thứ 4 là ngày đã qua", () => {
    expect(p("thứ 2 này", WED)).toMatchObject({ date: "2026-12-21", past: true });
  });

  it("chủ nhật: 'thứ 7 này' đã qua, 'thứ 7' (không nói tuần) là tuần sau", () => {
    expect(p("thứ 7 này", SUN)).toMatchObject({ date: "2026-12-26", past: true });
    expect(p("thứ 7", SUN)).toMatchObject({ date: "2027-01-02", past: false });
  });

  it.each(["abc", "căn thứ 2", "2 phòng ngủ", "12 triệu rưỡi", "32/13", "", "hợp đồng 6 tháng 12 triệu", "32 tháng 12"])("không hiểu '%s' thì null", (raw) => {
    expect(p(raw)).toBeNull();
  });
});

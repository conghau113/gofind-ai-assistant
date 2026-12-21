// Cổng dữ liệu DUY NHẤT đọc ListingRaw. Mọi thứ ra khỏi file này là ListingView đã che SĐT
// theo vai lưu ở server (state.viewer()), không theo bất cứ gì client gửi.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { z } from "zod";
import { ListingRaw, Place, type ImportBody, type TListingView } from "../../../shared/contract.ts";
import { daysBetween, formatDate, now, vnDate } from "../clock.ts";
import { db } from "../db.ts";
import { haversineKm } from "../geo.ts";
import { maskDigits, maskPhones, toLocalPhone } from "../normalize/phone.ts";
import { fold } from "../normalize/text.ts";
import { viewer } from "../state.ts";

type Raw = z.infer<typeof ListingRaw>;
export type TPlace = z.infer<typeof Place>;

const SEED_PATH = new URL("./seed.json", import.meta.url);

function allRaw(): Raw[] {
  return (db.prepare("SELECT data FROM listings ORDER BY id").all() as { data: string }[]).map((r) => JSON.parse(r.data));
}

export function places(): TPlace[] {
  return (db.prepare("SELECT data FROM places ORDER BY id").all() as { data: string }[]).map((r) => JSON.parse(r.data));
}

export function placeById(id: string): TPlace | null {
  return places().find((p) => p.id === id) ?? null;
}

/** Tìm mốc theo tên hoặc alias (có dấu hay không đều được). Không có thì null, không đoán. */
export function resolvePlace(text: string): TPlace | null {
  const t = fold(text);
  if (!t) return null;
  for (const p of places()) {
    const names = [p.name, ...p.aliases].map(fold);
    if (names.some((n) => n === t || new RegExp(`(^|\\s)${escapeRe(n)}($|\\s)`).test(t))) return p;
  }
  return null;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function owners(): { owner_id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const l of allRaw()) if (!seen.has(l.contact.owner_id)) seen.set(l.contact.owner_id, l.contact.name);
  return [...seen].map(([owner_id, name]) => ({ owner_id, name })).sort((a, b) => a.owner_id.localeCompare(b.owner_id));
}

export function ownerExists(id: string): boolean {
  return owners().some((o) => o.owner_id === id);
}

export function listingCount(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM listings").get() as { n: number }).n;
}

/** Khu vực có tin active, kèm số tin. */
export function activeAreas(): { area: string; count: number }[] {
  const m = new Map<string, number>();
  for (const l of allRaw()) if (l.status === "active") m.set(l.area, (m.get(l.area) ?? 0) + 1);
  return [...m].map(([area, count]) => ({ area, count })).sort((a, b) => b.count - a.count);
}

export function bookedKeys(): Set<string> {
  const rows = db.prepare("SELECT listing_id, slot FROM bookings").all() as { listing_id: string; slot: string }[];
  return new Set(rows.map((r) => `${r.listing_id}|${Date.parse(r.slot)}`));
}

/**
 * Dữ liệu cổng xác nhận cần về một tin: phiên bản (hash dữ liệu gốc, đổi khi tin được nạp lại khác đi),
 * còn active không, các slot gốc. Không trả SĐT hay trường nào khác.
 */
export function gateListing(id: string): { version: string; active: boolean; slots: string[] } | null {
  const row = db.prepare("SELECT data FROM listings WHERE id = ?").get(id) as { data: string } | undefined;
  if (!row) return null;
  const l = JSON.parse(row.data) as Raw;
  return { version: createHash("sha256").update(row.data).digest("hex").slice(0, 16), active: l.status === "active", slots: l.viewing_slots };
}

// ---------- Tin trùng ----------
// Cùng một căn đăng nhiều lần: gần nhau (≤ 150 m), cùng số PN, diện tích lệch ≤ 5%,
// và cùng SĐT / cùng owner / giá lệch ≤ 10%. Có thể khác id, câu chữ, mô tả địa chỉ.
function isDuplicate(a: Raw, b: Raw): boolean {
  if (a.bedrooms !== b.bedrooms) return false;
  if (haversineKm(a.lat, a.lng, b.lat, b.lng) > 0.15) return false;
  if (Math.abs(a.size_m2 - b.size_m2) > 0.05 * Math.max(a.size_m2, b.size_m2)) return false;
  const pa = toLocalPhone(a.contact.phone), pb = toLocalPhone(b.contact.phone);
  return (pa !== null && pa === pb) || a.contact.owner_id === b.contact.owner_id ||
    Math.abs(a.price_vnd - b.price_vnd) <= 0.1 * Math.max(a.price_vnd, b.price_vnd);
}

function duplicateMap(list: Raw[]): Map<string, string[]> {
  const active = list.filter((l) => l.status === "active");
  const parent = new Map(active.map((l) => [l.id, l.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (let i = 0; i < active.length; i++)
    for (let j = i + 1; j < active.length; j++)
      if (isDuplicate(active[i], active[j])) parent.set(find(active[i].id), find(active[j].id));
  const groups = new Map<string, string[]>();
  for (const l of active) groups.set(find(l.id), [...(groups.get(find(l.id)) ?? []), l.id]);
  const out = new Map<string, string[]>();
  for (const ids of groups.values()) for (const id of ids) out.set(id, ids.filter((x) => x !== id));
  return out;
}

// ---------- Chuyển sang ListingView ----------
export type ViewOpts = { landmarkId?: string | null };

function lastCheckedAt(userId: string): string | null {
  const row = db.prepare("SELECT last_checked_at FROM users WHERE user_id = ?").get(userId) as { last_checked_at: string | null } | undefined;
  return row?.last_checked_at ?? null;
}

function toView(l: Raw, ctx: { dups: Map<string, string[]>; booked: Set<string>; place: TPlace | null; lastChecked: string | null }): TListingView {
  const v = viewer();
  const own = v.role === "owner" && l.contact.owner_id === v.user_id;
  const text = own ? (s: string) => s : maskPhones;
  const local = toLocalPhone(l.contact.phone);
  const stale = daysBetween(l.price_updated_at, vnDate()) > 30;
  const nowMs = now().getTime();
  const dupIds = ctx.dups.get(l.id) ?? [];
  const notes: string[] = [];
  if (stale) notes.push(`giá cũ (cập nhật ${formatDate(l.price_updated_at)})`);
  if (dupIds.length) notes.push(`trùng với ${dupIds.join(", ")}`);
  return {
    ...l,
    title: text(l.title),
    area: text(l.area),
    address_hint: text(l.address_hint),
    description: text(l.description),
    contact: {
      owner_id: l.contact.owner_id,
      name: text(l.contact.name),
      phone: own ? l.contact.phone : local ? maskDigits(local) : "***",
    },
    viewing_slots: l.viewing_slots.filter((s) => Date.parse(s) > nowMs && !ctx.booked.has(`${l.id}|${Date.parse(s)}`)),
    phone_masked: !own,
    price_stale: stale,
    is_new: ctx.lastChecked !== null && Date.parse(l.posted_at) > Date.parse(ctx.lastChecked),
    duplicate_ids: dupIds,
    distance: ctx.place
      ? { place_id: ctx.place.id, place_name: ctx.place.name, km: haversineKm(l.lat, l.lng, ctx.place.lat, ctx.place.lng), estimated: true as const }
      : null,
    match_notes: notes,
  };
}

/** Mọi tin (kể cả không active), đã che theo vai đang lưu ở server. */
export function views(opts: ViewOpts = {}): TListingView[] {
  const list = allRaw();
  const ctx = {
    dups: duplicateMap(list),
    booked: bookedKeys(),
    place: opts.landmarkId ? placeById(opts.landmarkId) : null,
    lastChecked: lastCheckedAt(viewer().user_id),
  };
  return list.map((l) => toView(l, ctx));
}

export function viewById(id: string, opts: ViewOpts = {}): TListingView | null {
  return views(opts).find((l) => l.id === id) ?? null;
}

// ---------- Nạp dữ liệu ----------
type ImportResult = { listings: number; places: number; duplicates: number; skipped: { index: number; id: string; reason: string }[] };

/** Kiểm từng phần tử bằng Zod; phần tử lỗi vào skipped, không làm hỏng cả file. Lý do lỗi không chứa giá trị gửi lên. */
export function importData(body: z.infer<typeof ImportBody>): ImportResult {
  const skipped: ImportResult["skipped"] = [];
  const reason = (e: z.ZodError) => e.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(gốc)"}: ${i.code}`).join("; ");
  const idOf = (x: unknown) => (x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? String((x as { id: string }).id).slice(0, 64) : "");

  const okPlaces: TPlace[] = [];
  body.data.places.forEach((p, index) => {
    const r = Place.safeParse(p);
    if (r.success) okPlaces.push(r.data);
    else skipped.push({ index, id: idOf(p), reason: `place ${reason(r.error)}` });
  });
  const okListings: Raw[] = [];
  body.data.listings.forEach((l, index) => {
    const r = ListingRaw.safeParse(l);
    if (r.success) okListings.push(r.data);
    else skipped.push({ index, id: idOf(l), reason: reason(r.error) });
  });

  db.transaction(() => {
    if (body.mode === "replace") {
      db.prepare("DELETE FROM listings").run();
      db.prepare("DELETE FROM places").run();
    }
    const insL = db.prepare("INSERT INTO listings (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data");
    for (const l of okListings) insL.run(l.id, JSON.stringify(l));
    const insP = db.prepare("INSERT INTO places (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data");
    for (const p of okPlaces) insP.run(p.id, JSON.stringify(p));
  })();

  const dups = duplicateMap(allRaw());
  return {
    listings: okListings.length,
    places: okPlaces.length,
    duplicates: [...dups.values()].filter((d) => d.length > 0).length,
    skipped,
  };
}

export function seedData(): z.infer<typeof ImportBody>["data"] {
  return JSON.parse(readFileSync(SEED_PATH, "utf8"));
}

/** Kho tin rỗng thì nạp seed. */
export function ensureSeed(): void {
  if (listingCount() === 0) importData({ mode: "replace", data: seedData() });
}

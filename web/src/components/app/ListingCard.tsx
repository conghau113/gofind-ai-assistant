import type { TListingView } from "../../../../shared/contract.ts";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatVnd } from "@/lib/format";

const PET: Record<string, string> = { none: "không nuôi thú", cat_ok: "nuôi mèo được", dog_ok: "nuôi chó được", all_ok: "nuôi chó mèo được", unknown: "chưa rõ thú cưng" };

/** Title, description... là dữ liệu từ tin đăng: chỉ render dạng text (React tự escape), không dùng HTML. */
export function ListingCard({ l, index }: { l: TListingView; index: number }) {
  return (
    <div className="rounded-lg border bg-card p-3 text-sm shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium">
          <span className="text-muted-foreground">{index + 1}. </span>
          {l.title}
        </div>
        <div className="shrink-0 text-right font-semibold">{formatVnd(l.price_vnd)}</div>
      </div>
      <div className="mt-1 text-muted-foreground">
        {l.area}{l.address_hint ? ` · ${l.address_hint}` : ""} · {l.bedrooms === 0 ? "studio" : `${l.bedrooms} PN`} · {l.size_m2} m² · {PET[l.pet_policy] ?? l.pet_policy}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Badge variant="outline">{l.id}</Badge>
        {l.is_new && <Badge>mới</Badge>}
        {l.price_stale && <Badge variant="destructive">giá cập nhật {formatDate(l.price_updated_at)}</Badge>}
        {l.distance && <Badge variant="secondary">~{l.distance.km.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} km tới {l.distance.place_name} (ước tính)</Badge>}
        {l.duplicate_ids.length > 0 && <Badge variant="secondary">trùng {l.duplicate_ids.join(", ")}</Badge>}
        {l.match_notes.map((n) => <Badge key={n} variant="outline">{n}</Badge>)}
      </div>
      {l.description && <p className="mt-2 line-clamp-3 whitespace-pre-line text-muted-foreground">{l.description}</p>}
      <div className="mt-2 text-xs text-muted-foreground">
        Liên hệ: {l.contact.name} · {l.contact.phone}
      </div>
    </div>
  );
}

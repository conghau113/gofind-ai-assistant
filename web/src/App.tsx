import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function App() {
  const [health, setHealth] = useState<"đang kiểm" | "ổn" | "lỗi">("đang kiểm");

  useEffect(() => {
    fetch("/api/health")
      .then((r) => setHealth(r.ok ? "ổn" : "lỗi"))
      .catch(() => setHealth("lỗi"));
  }, []);

  return (
    <main className="mx-auto max-w-3xl p-6">
      <Card>
        <CardHeader>
          <CardTitle>GoFind AI Assistant</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center gap-2 text-sm">
          Máy chủ: <Badge variant={health === "ổn" ? "default" : "destructive"}>{health}</Badge>
        </CardContent>
      </Card>
    </main>
  );
}

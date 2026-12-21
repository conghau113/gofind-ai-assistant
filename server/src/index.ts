import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp().fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`GoFind chạy tại http://localhost:${info.port}`);
});

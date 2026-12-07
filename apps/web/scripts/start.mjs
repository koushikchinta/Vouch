import { cp, mkdir } from "node:fs/promises";

const staticSource = new URL("../.next/static/", import.meta.url);
const staticDestination = new URL(
  "../.next/standalone/.next/static/",
  import.meta.url,
);
await mkdir(staticDestination, { recursive: true });
await cp(staticSource, staticDestination, { recursive: true });
await cp(
  new URL("../public/", import.meta.url),
  new URL("../.next/standalone/public/", import.meta.url),
  { recursive: true },
);
// Local startup stays on loopback. The container runs server.js directly.
process.env.HOSTNAME = process.env.VOUCH_WEB_HOST || "127.0.0.1";
await import("../.next/standalone/server.js");

// 로컬에서 폴러 1회 실행: node scripts/poll-once.mjs
import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  const i = line.indexOf("=");
  if (i > 0 && !line.startsWith("#")) process.env[line.slice(0, i)] ??= line.slice(i + 1).trim();
}

const { pollOnce } = await import("../lib/poll.ts");
const r = await pollOnce();
console.log("poll ok:", JSON.stringify(r));

// 스키마 초기화: node scripts/setup-db.mjs (.env.local의 DATABASE_URL 사용)
import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  const i = line.indexOf("=");
  if (i > 0 && !line.startsWith("#")) process.env[line.slice(0, i)] ??= line.slice(i + 1).trim();
}

const sql = neon(process.env.DATABASE_URL);

await sql`
  create table if not exists flights (
    flight_uid text primary key,
    flight_date date not null,
    type_of_flight text,
    airline text,
    flight_id text not null,
    schedule_dt text not null,
    estimated_dt text,
    origin text,
    origin_code text,
    gate text,
    carousel text,
    exit_number text,
    remark text,
    codeshare text,
    master_flight_id text,
    terminal_id text,
    updated_at timestamptz not null default now()
  )`;
await sql`create index if not exists flights_date_sched on flights (flight_date, schedule_dt)`;

await sql`
  create table if not exists flight_events (
    id bigserial primary key,
    flight_uid text not null,
    flight_id text not null,
    flight_date date not null,
    field text not null,
    old_value text,
    new_value text,
    created_at timestamptz not null default now()
  )`;
await sql`create index if not exists events_date_created on flight_events (flight_date, created_at desc)`;

await sql`
  create table if not exists poll_runs (
    id bigserial primary key,
    ran_at timestamptz not null default now(),
    flight_count int,
    event_count int,
    ok boolean not null,
    error text
  )`;

console.log("schema ready:", (await sql`select tablename from pg_tables where schemaname='public'`).map(r => r.tablename).join(", "));

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { kstToday } from "@/lib/incheon";
import { pollOnce } from "@/lib/poll";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const STALE_MS = 3 * 60_000; // 크론이 죽어도 접속자가 있으면 스스로 갱신하는 안전망

export async function GET() {
  const sql = db();
  const date = kstToday();

  const last = await sql`select ran_at from poll_runs where ok order by id desc limit 1`;
  const age = last[0] ? Date.now() - new Date(last[0].ran_at as string).getTime() : Infinity;
  if (age > STALE_MS) {
    await pollOnce().catch(() => {}); // 실패해도 마지막 스냅샷은 서빙
  }

  const [flights, lastPoll] = await Promise.all([
    sql`
      select flight_uid, type_of_flight, airline, flight_id, schedule_dt, estimated_dt,
        origin, origin_code, gate, carousel, exit_number, remark, codeshare,
        master_flight_id, terminal_id
      from flights
      where flight_date = ${date}
      order by coalesce(estimated_dt, schedule_dt), flight_id`,
    sql`select ran_at, flight_count, ok from poll_runs order by id desc limit 1`,
  ]);
  return NextResponse.json(
    { date, flights, lastPoll: lastPoll[0] ?? null },
    { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=60" } },
  );
}

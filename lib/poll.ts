// 폴러: API 스냅샷 → flights upsert + 변화 diff → flight_events 기록
import { db } from "./db";
import { fetchArrivals, kstToday, type Arrival } from "./incheon";

const DIFF_FIELDS = ["remark", "estimated_dt", "exit_number", "carousel", "gate"] as const;

export interface PollResult {
  flightCount: number;
  eventCount: number;
}

export async function pollOnce(): Promise<PollResult> {
  const sql = db();
  const arrivals = await fetchArrivals();
  const date = kstToday();

  try {
    const existing = await sql`
      select flight_uid, remark, estimated_dt, exit_number, carousel, gate
      from flights where flight_date = ${date}`;
    const prev = new Map(existing.map((r) => [r.flight_uid as string, r]));

    const events: { flight_uid: string; flight_id: string; field: string; old_value: string | null; new_value: string | null }[] = [];
    for (const f of arrivals) {
      const p = prev.get(f.flight_uid);
      if (!p) continue;
      for (const field of DIFF_FIELDS) {
        const oldVal = (p[field] ?? null) as string | null;
        const newVal = f[field] ?? null;
        if (oldVal !== newVal) {
          events.push({ flight_uid: f.flight_uid, flight_id: f.flight_id, field, old_value: oldVal, new_value: newVal });
        }
      }
    }

    await sql`
      insert into flights (flight_uid, flight_date, type_of_flight, airline, flight_id, schedule_dt,
        estimated_dt, origin, origin_code, gate, carousel, exit_number, remark, codeshare,
        master_flight_id, terminal_id, updated_at)
      select x.flight_uid, x.flight_date::date, x.type_of_flight, x.airline, x.flight_id, x.schedule_dt,
        x.estimated_dt, x.origin, x.origin_code, x.gate, x.carousel, x.exit_number, x.remark, x.codeshare,
        x.master_flight_id, x.terminal_id, now()
      from jsonb_to_recordset(${JSON.stringify(arrivals)}::jsonb) as x(
        flight_uid text, flight_date text, type_of_flight text, airline text, flight_id text,
        schedule_dt text, estimated_dt text, origin text, origin_code text, gate text, carousel text,
        exit_number text, remark text, codeshare text, master_flight_id text, terminal_id text)
      on conflict (flight_uid) do update set
        estimated_dt = excluded.estimated_dt,
        gate = excluded.gate,
        carousel = excluded.carousel,
        exit_number = excluded.exit_number,
        remark = excluded.remark,
        codeshare = excluded.codeshare,
        master_flight_id = excluded.master_flight_id,
        terminal_id = excluded.terminal_id,
        updated_at = now()`;

    if (events.length > 0) {
      await sql`
        insert into flight_events (flight_uid, flight_id, flight_date, field, old_value, new_value)
        select x.flight_uid, x.flight_id, ${date}::date, x.field, x.old_value, x.new_value
        from jsonb_to_recordset(${JSON.stringify(events)}::jsonb) as x(
          flight_uid text, flight_id text, field text, old_value text, new_value text)`;
    }

    await sql`insert into poll_runs (flight_count, event_count, ok) values (${arrivals.length}, ${events.length}, true)`;
    return { flightCount: arrivals.length, eventCount: events.length };
  } catch (err) {
    await sql`insert into poll_runs (flight_count, event_count, ok, error) values (0, 0, false, ${String(err)})`.catch(() => {});
    throw err;
  }
}

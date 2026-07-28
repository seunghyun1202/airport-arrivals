// 인천공항 여객편 운항현황(다국어) API — 도착편 조회·정규화
const API_URL =
  "https://apis.data.go.kr/B551177/StatusOfPassengerFlightsOdp/getPassengerArrivalsOdp";

export interface RawArrival {
  typeOfFlight: string | null;
  airline: string | null;
  flightId: string;
  scheduleDateTime: string;
  estimatedDateTime: string | null;
  airport: string | null;
  gatenumber: string | null;
  carousel: string | null;
  exitnumber: string | null;
  remark: string | null;
  codeshare: string | null;
  masterflightid: string | null;
  terminalId: string | null;
  airportCode: string | null;
}

export interface Arrival {
  flight_uid: string;
  flight_date: string;
  type_of_flight: string | null;
  airline: string | null;
  flight_id: string;
  schedule_dt: string;
  estimated_dt: string | null;
  origin: string | null;
  origin_code: string | null;
  gate: string | null;
  carousel: string | null;
  exit_number: string | null;
  remark: string | null;
  codeshare: string | null;
  master_flight_id: string | null;
  terminal_id: string | null;
}

/** KST 기준 오늘 날짜 (YYYY-MM-DD) */
export function kstToday(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

export async function fetchArrivals(): Promise<Arrival[]> {
  const key = process.env.DATA_GO_KR_API_KEY;
  if (!key) throw new Error("DATA_GO_KR_API_KEY not set");
  const url = `${API_URL}?serviceKey=${key}&type=json&from_time=0000&to_time=2400&lang=K&numOfRows=2000&pageNo=1`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`IIAC API ${res.status}`);
  const data = await res.json();
  const header = data?.response?.header;
  if (header?.resultCode !== "00") throw new Error(`IIAC API result ${header?.resultCode}: ${header?.resultMsg}`);
  const items: RawArrival[] = data.response.body.items ?? [];
  const date = kstToday();
  return items
    .filter((i) => i.flightId && i.scheduleDateTime)
    .map((i) => ({
      flight_uid: `${date}:${i.flightId}:${i.scheduleDateTime}`,
      flight_date: date,
      type_of_flight: i.typeOfFlight,
      airline: i.airline,
      flight_id: i.flightId,
      schedule_dt: i.scheduleDateTime,
      estimated_dt: i.estimatedDateTime || null,
      origin: i.airport,
      origin_code: i.airportCode,
      gate: i.gatenumber || null,
      carousel: i.carousel || null,
      exit_number: i.exitnumber || null,
      remark: i.remark || null,
      codeshare: i.codeshare || null,
      master_flight_id: i.masterflightid || null,
      terminal_id: i.terminalId || null,
    }));
}

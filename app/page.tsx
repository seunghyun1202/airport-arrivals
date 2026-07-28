"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

interface Flight {
  flight_uid: string;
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

interface ApiResponse {
  date: string;
  flights: Flight[];
  lastPoll: { ran_at: string; flight_count: number; ok: boolean } | null;
}

/** 마스터 편명 기준으로 코드쉐어를 접은 그룹 */
interface Group {
  main: Flight;
  slaves: Flight[];
}

const REFRESH_MS = 60_000;

function terminalLabel(id: string | null): string {
  return id === "P02" ? "T2" : "T1"; // 탑승동(P03) 도착도 입국장·출구는 T1
}

function terminalGroup(id: string | null): "T1" | "T2" {
  return id === "P02" ? "T2" : "T1"; // 탑승동(P03) 도착도 출구는 T1
}

function hhmm(t: string | null): string {
  if (!t || t.length !== 4) return "--:--";
  return `${t.slice(0, 2)}:${t.slice(2)}`;
}

function toMin(t: string | null): number | null {
  if (!t || t.length !== 4) return null;
  return parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(2), 10);
}

/** 예정 대비 변경시각 지연(분). 자정 넘김 보정 포함 */
function delayMin(f: Flight): number {
  const s = toMin(f.schedule_dt);
  const e = toMin(f.estimated_dt);
  if (s === null || e === null) return 0;
  let d = e - s;
  if (d < -720) d += 1440;
  if (d > 720) d -= 1440;
  return d;
}

function nowKstMin(): number {
  const kst = new Date(Date.now() + 9 * 3600_000);
  return kst.getUTCHours() * 60 + kst.getUTCMinutes();
}

const STATUS_STYLE: Record<string, string> = {
  도착: "bg-emerald-100 text-emerald-800",
  착륙: "bg-sky-100 text-sky-800",
  지연: "bg-red-600 text-white",
  결항: "bg-neutral-800 text-white",
  회항: "bg-purple-600 text-white",
  예정: "bg-neutral-200 text-neutral-600",
};

export default function Board() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [terminal, setTerminal] = useState<"ALL" | "T1" | "T2">("ALL");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [bigText, setBigText] = useState(false);
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [tick, setTick] = useState(0); // 시간창 갱신용
  const [showGuide, setShowGuide] = useState(false);
  const prevRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    try {
      setFavs(new Set(JSON.parse(localStorage.getItem("fav-uids") ?? "[]")));
      setBigText(localStorage.getItem("big-text") === "1");
      if (localStorage.getItem("guide-seen") !== "1") setShowGuide(true); // 첫 방문 자동 안내
    } catch {}
  }, []);

  const closeGuide = () => {
    setShowGuide(false);
    try {
      localStorage.setItem("guide-seen", "1");
    } catch {}
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/arrivals", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d: ApiResponse = await res.json();

      // 상태·시각·출구 변화 감지 → 하이라이트, 즐겨찾기 편이면 진동
      const changed = new Set<string>();
      const prev = prevRef.current;
      const next = new Map<string, string>();
      for (const f of d.flights) {
        const sig = `${f.remark}|${f.estimated_dt}|${f.exit_number}|${f.carousel}`;
        next.set(f.flight_uid, sig);
        const old = prev.get(f.flight_uid);
        if (old !== undefined && old !== sig) changed.add(f.flight_uid);
      }
      prevRef.current = next;
      if (changed.size > 0) {
        setFlash(changed);
        setTimeout(() => setFlash(new Set()), 10_000);
        try {
          if ([...changed].some((uid) => favs.has(uid))) navigator.vibrate?.([200, 100, 200]);
        } catch {}
      }
      setData(d);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, [favs]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      load();
      setTick((t) => t + 1);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const toggleFav = (uid: string) => {
    setFavs((old) => {
      const next = new Set(old);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      localStorage.setItem("fav-uids", JSON.stringify([...next]));
      return next;
    });
  };

  const toggleBigText = () => {
    setBigText((v) => {
      localStorage.setItem("big-text", v ? "0" : "1");
      return !v;
    });
  };

  const groups = useMemo<Group[]>(() => {
    if (!data) return [];
    void tick;
    const byId = new Map(data.flights.map((f) => [f.flight_id, f]));
    const slavesOf = new Map<string, Flight[]>();
    const orphanSlaves = new Set<string>();

    for (const f of data.flights) {
      if (f.codeshare !== "Slave") continue;
      if (f.master_flight_id && byId.has(f.master_flight_id)) {
        const list = slavesOf.get(f.master_flight_id) ?? [];
        list.push(f);
        slavesOf.set(f.master_flight_id, list);
      } else {
        orphanSlaves.add(f.flight_uid);
      }
    }

    const result: Group[] = [];
    for (const f of data.flights) {
      if (f.codeshare === "Slave" && !orphanSlaves.has(f.flight_uid)) continue;
      result.push({ main: f, slaves: slavesOf.get(f.flight_id) ?? [] });
    }

    const now = nowKstMin();
    const q = query.trim().toUpperCase();
    return result.filter(({ main, slaves }) => {
      if (terminal !== "ALL" && terminalGroup(main.terminal_id) !== terminal) return false;
      if (q) {
        const hay = [main.flight_id, main.origin, main.origin_code, main.airline, ...slaves.map((s) => s.flight_id)]
          .filter(Boolean)
          .join(" ")
          .toUpperCase();
        if (!hay.includes(q)) return false;
      }
      if (!showAll && !favs.has(main.flight_uid)) {
        const t = toMin(main.estimated_dt) ?? toMin(main.schedule_dt);
        if (t !== null) {
          let diff = t - now;
          if (diff < -720) diff += 1440;
          if (diff > 720) diff -= 1440;
          if (diff < -60 || diff > 180) return false; // 기본: 1시간 전 ~ 3시간 후
        }
      }
      return true;
    });
  }, [data, terminal, query, showAll, favs, tick]);

  const pinned = groups.filter((g) => favs.has(g.main.flight_uid));
  const rest = groups.filter((g) => !favs.has(g.main.flight_uid));
  const delayedCount = useMemo(
    () => (data ? data.flights.filter((f) => f.remark === "지연").length : 0),
    [data],
  );

  const lastPollAgeMin = data?.lastPoll
    ? Math.max(0, Math.round((Date.now() - new Date(data.lastPoll.ran_at).getTime()) / 60_000))
    : null;

  return (
    <main className={`mx-auto w-full max-w-3xl px-2 pb-24 ${bigText ? "text-[1.15rem]" : ""}`}>
      <header className="sticky top-0 z-10 -mx-2 bg-neutral-100/95 px-2 pt-3 pb-2 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-bold whitespace-nowrap">
            ✈️ 인천공항 도착
            {delayedCount > 0 && (
              <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white align-middle">
                지연 {delayedCount}편
              </span>
            )}
          </h1>
          <div className="flex items-center gap-1.5 text-xs text-neutral-500">
            {lastPollAgeMin !== null && (
              <span className={lastPollAgeMin >= 5 ? "text-red-600 font-semibold" : ""}>
                {lastPollAgeMin === 0 ? "방금 갱신" : `${lastPollAgeMin}분 전`}
              </span>
            )}
            <button
              onClick={() => setShowGuide(true)}
              className="rounded-lg border border-neutral-300 bg-white px-2 py-1 font-semibold text-neutral-700"
            >
              처음이세요?
            </button>
            <button
              onClick={toggleBigText}
              className="rounded-lg border border-neutral-300 bg-white px-2 py-1 font-semibold text-neutral-700"
            >
              {bigText ? "가" : "가+"}
            </button>
          </div>
        </div>

        <div className="mt-2 flex gap-1.5">
          {(["ALL", "T1", "T2"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTerminal(t)}
              className={`flex-1 rounded-xl py-2.5 text-sm font-bold transition ${
                terminal === t ? "bg-neutral-900 text-white" : "bg-white text-neutral-600 border border-neutral-300"
              }`}
            >
              {t === "ALL" ? "전체" : t === "T1" ? "1터미널" : "2터미널"}
            </button>
          ))}
        </div>

        <div className="mt-2 flex gap-1.5">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="편명·도시·항공사 검색 (예: KE, 다낭)"
            className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-500"
          />
          <button
            onClick={() => setShowAll((v) => !v)}
            className={`whitespace-nowrap rounded-xl px-3 text-sm font-semibold ${
              showAll ? "bg-neutral-900 text-white" : "bg-white text-neutral-600 border border-neutral-300"
            }`}
          >
            {showAll ? "하루 전체" : "지금 전후"}
          </button>
        </div>
      </header>

      {error && (
        <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          데이터를 불러오지 못했습니다. 잠시 후 자동 재시도합니다. ({error})
        </p>
      )}
      {!data && !error && <p className="mt-8 text-center text-neutral-500">불러오는 중…</p>}

      {pinned.length > 0 && (
        <section className="mt-3">
          <h2 className="px-1 text-xs font-bold text-amber-600">★ 내 편명</h2>
          <ul className="mt-1 space-y-1.5">
            {pinned.map((g) => (
              <Row key={g.main.flight_uid} g={g} fav flash={flash.has(g.main.flight_uid)} onFav={toggleFav} query={query} />
            ))}
          </ul>
        </section>
      )}

      <ul className="mt-3 space-y-1.5">
        {rest.map((g) => (
          <Row key={g.main.flight_uid} g={g} fav={false} flash={flash.has(g.main.flight_uid)} onFav={toggleFav} query={query} />
        ))}
      </ul>

      {data && groups.length === 0 && (
        <p className="mt-8 text-center text-sm text-neutral-500">
          조건에 맞는 도착편이 없습니다. {!showAll && "“지금±”를 눌러 전체 시간을 확인해보세요."}
        </p>
      )}

      <footer className="mt-10 px-1 text-xs leading-5 text-neutral-400">
        데이터: 인천국제공항공사 공공데이터 (1~2분 간격 갱신) · 실제 운항과 차이가 있을 수 있습니다.
        <br />★를 누르면 해당 편이 상단에 고정되고, 지연·출구 변경 시 화면에서 강조됩니다.
      </footer>

      {showGuide && <Guide onClose={closeGuide} />}
    </main>
  );
}

function Guide({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold">이렇게 보시면 됩니다</h2>

        <ul className="mt-4 space-y-4 text-sm leading-6">
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center">
              <div className="text-xl font-bold text-red-600 tabular-nums">15:40</div>
              <div className="text-xs text-neutral-400 line-through tabular-nums">15:00</div>
              <div className="text-[11px] font-bold text-red-600">40분 지연</div>
            </div>
            <p>
              <b className="text-red-600">빨간 시각</b>은 늦어진 도착시각입니다. 원래 예정시각은 아래 취소선으로
              보여드려요.
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center">
              <div className="text-xl font-bold text-sky-600 tabular-nums">15:42</div>
              <div className="text-xs text-neutral-400 line-through tabular-nums">16:15</div>
              <div className="text-[11px] font-bold text-sky-600">33분 일찍</div>
            </div>
            <p>
              <b className="text-sky-600">파란 시각</b>은 예정보다 <b>일찍</b> 도착하는 편입니다. 마중 나가실 때 특히
              조심하세요!
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 space-y-1 text-center">
              <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">도착</span>
              <span className="inline-block rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-800">착륙</span>
              <span className="inline-block rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">지연</span>
            </div>
            <p>
              <b>착륙</b>은 방금 내린 상태(입국심사·수하물에 보통 20~40분), <b>도착</b>은 수속까지 끝난 상태입니다.
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center text-xs text-neutral-500">
              T1 <b className="text-neutral-800">B출구</b>
              <br />수취 15
            </div>
            <p>
              손님이 나오는 <b>터미널·출구 번호</b>와 수하물 찾는 곳입니다. 이 출구 앞에서 기다리시면 됩니다.
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center text-xs">
              <b>KE908</b>
              <br />
              <span className="text-neutral-400">+VS5502</span>
            </div>
            <p>
              편명 뒤의 <b>+회색 편명들</b>은 같은 비행기의 공동운항(코드쉐어) 번호입니다. 손님 티켓에 적힌 편명이
              어느 쪽이든 <b>검색하면 다 찾아집니다.</b>
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center text-2xl text-amber-500">★</div>
            <p>
              별을 누르면 그 편이 <b>맨 위에 고정</b>되고, 시간·출구가 바뀌면 노랗게 강조 + 진동으로 알려드립니다.
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center text-xs">
              <span className="rounded-lg border border-neutral-300 px-1.5 py-0.5 font-semibold text-neutral-700">가+</span>
            </div>
            <p>
              글씨가 작으면 <b>가+</b>를 눌러 큰 글씨로 바꾸세요. 화면은 1분마다 자동으로 새로고침됩니다.
            </p>
          </li>
          <li className="flex gap-3">
            <div className="w-16 shrink-0 text-center text-xs">
              <span className="rounded-lg bg-neutral-900 px-1.5 py-0.5 font-semibold text-white">지금 전후</span>
            </div>
            <p>
              기본은 <b>지금 기준 1시간 전~3시간 후</b> 편만 보여드려요. 하루 전체를 보려면 이 버튼을 누르세요.
            </p>
          </li>
        </ul>

        <button
          onClick={onClose}
          className="mt-5 w-full rounded-2xl bg-neutral-900 py-3.5 text-base font-bold text-white"
        >
          알겠습니다
        </button>
      </div>
    </div>
  );
}

function Row({
  g,
  fav,
  flash,
  onFav,
  query,
}: {
  g: Group;
  fav: boolean;
  flash: boolean;
  onFav: (uid: string) => void;
  query: string;
}) {
  const { main, slaves } = g;
  const d = delayMin(main);
  const landed = main.remark === "도착" || main.remark === "착륙";
  const delayed = main.remark === "지연" || (d >= 10 && !landed); // 이미 착륙/도착한 편은 강조 해제
  const canceled = main.remark === "결항";
  const changed = !!main.estimated_dt && main.estimated_dt !== main.schedule_dt;
  const q = query.trim().toUpperCase();
  const status = main.remark ?? "예정";

  return (
    <li
      className={`rounded-2xl border bg-white p-3 transition-colors ${
        flash ? "border-amber-400 bg-amber-50" : delayed ? "border-red-300" : "border-neutral-200"
      } ${canceled ? "opacity-70" : ""}`}
    >
      <div className="flex items-center gap-3">
        {/* 시각: 변경된 시각은 방향에 따라 항상 유색 (늦음=빨강, 당겨짐=파랑) */}
        <div className="w-[4.5rem] shrink-0 text-center">
          <div
            className={`text-xl font-bold tabular-nums ${canceled ? "line-through" : ""} ${
              changed ? (d > 0 ? (landed ? "text-amber-600" : "text-red-600") : "text-sky-600") : ""
            }`}
          >
            {hhmm(main.estimated_dt ?? main.schedule_dt)}
          </div>
          {changed && (
            <div className="text-xs text-neutral-400 line-through tabular-nums">{hhmm(main.schedule_dt)}</div>
          )}
          {changed && Math.abs(d) >= 10 && !canceled && (
            <div className={`text-[11px] font-bold ${d > 0 ? (landed ? "text-amber-600" : "text-red-600") : "text-sky-600"}`}>
              {d > 0 ? `${d}분 지연` : `${-d}분 일찍`}
            </div>
          )}
        </div>

        {/* 편명·출발지 */}
        <div className="min-w-0 flex-1">
          <div className="font-bold">{main.flight_id}</div>
          <div className="truncate text-sm text-neutral-500">
            {main.origin} · {main.airline}
          </div>
        </div>

        {/* 상태·위치 */}
        <div className="shrink-0 text-right">
          <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[status] ?? STATUS_STYLE["예정"]}`}>
            {status}
          </span>
          <div className="mt-1 text-xs text-neutral-500">
            {terminalLabel(main.terminal_id)}
            {main.exit_number && <b className="ml-1 text-neutral-800">{main.exit_number}출구</b>}
            {main.carousel && <span className="ml-1">수취 {main.carousel}</span>}
          </div>
        </div>

        {/* 즐겨찾기 */}
        <button
          onClick={() => onFav(main.flight_uid)}
          aria-label="즐겨찾기"
          className={`shrink-0 p-1 text-2xl leading-none ${fav ? "text-amber-500" : "text-neutral-300"}`}
        >
          ★
        </button>
      </div>

      {/* 공동운항 전용 영역: 손님 티켓의 편명이 여기 있을 수 있음 */}
      {slaves.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-neutral-100 pt-2 text-[11px]">
          <span className="mr-0.5 font-semibold text-neutral-400">공동운항</span>
          {slaves.map((s) => {
            const hit = q.length > 0 && s.flight_id.toUpperCase().includes(q);
            return (
              <span
                key={s.flight_uid}
                className={`rounded-md px-1.5 py-0.5 tabular-nums ${
                  hit ? "bg-amber-200 font-bold text-amber-900" : "bg-neutral-100 text-neutral-500"
                }`}
              >
                {s.flight_id}
              </span>
            );
          })}
        </div>
      )}
    </li>
  );
}

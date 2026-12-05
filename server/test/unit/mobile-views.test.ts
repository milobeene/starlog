/**
 * 모바일 뷰어 (V22) — 계정 권한, 뷰 넷의 모양·값, 실시간 플레이타임(homeops 뷰 포함).
 * 뷰는 실제 DB에서만 확인된다 (메모리 PGlite, 계정 갈아타기는 homeops-grant 테스트와 같다)
 */
import { describe, expect, it } from "vitest";
import { sql, type SQL } from "drizzle-orm";
import { openDb } from "../../src/db/client";
import { migrate } from "../../src/db/migrate";
import { grantHomeops, grantMobile, MOBILE_VIEWS } from "../../src/startup";
import { syncAllPlayTimes } from "../../src/domains/backlog/playtime";

type Db = Parameters<typeof grantMobile>[0];

async function q<T = Record<string, unknown>>(d: Db, s: SQL): Promise<T[]> {
  return ((await d.execute(s)) as unknown as { rows: T[] }).rows;
}
async function one<T = Record<string, unknown>>(d: Db, s: SQL): Promise<T> {
  return (await q<T>(d, s))[0]!;
}
async function data(d: Db, view: string, entryId?: number) {
  const r = await q<{ data: string }>(d, entryId === undefined
    ? sql`select data from ${sql.identifier(view)}`
    : sql`select data from ${sql.identifier(view)} where entry_id = ${entryId}`);
  return r.map((x) => {
    expect(typeof x.data).toBe("string"); // 계약: JSON 문자열
    return JSON.parse(x.data);
  });
}
/** drizzle이 원래 오류를 cause로 감싼다 — SQLSTATE로 본다 */
async function denied(p: Promise<unknown>) {
  const e = await p.then(() => null, (err: { cause?: { code?: string } }) => err);
  expect(e?.cause?.code).toBe("42501");
}

const T = "2026-10-01 12:00:00";

/** 여러 문장 — 준비된 문장은 하나씩만 받는다 */
async function run(d: Db, text: string) {
  for (const stmt of text.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await d.execute(sql.raw(stmt));
}

/** 작은 세계 하나 — 살아 있는 게임 둘 + 지운 것 하나 */
async function seed(d: Db) {
  await run(d, `
    insert into member (nickname, memo, created_at, updated_at) values ('밀로', '# 프로필 메모', '${T}', '${T}');
    insert into tag (name, color, sort_order, created_at, updated_at) values ('주력', '#AABBCC', 1, '${T}', '${T}'), ('안 씀', null, 2, '${T}', '${T}');
    insert into genre (name, created_at, updated_at) values ('내장르', '${T}', '${T}');
    insert into platform (name, created_at, updated_at) values ('Steam', '${T}', '${T}');
    insert into platform (name, deleted_at, created_at, updated_at) values ('지운플랫폼', '${T}', '${T}', '${T}');
    insert into device (device_type, label, memo, created_at, updated_at) values ('PC', '데스크탑', '기기 메모', '${T}', '${T}'), ('Switch', 'Switch', null, '${T}', '${T}');
    insert into emulator (name, memo, created_at, updated_at) values ('RetroArch', '에뮬 메모', '${T}', '${T}');
    insert into input_method (name, created_at, updated_at) values ('패드', '${T}', '${T}');
    insert into platform_account (platform_id, account_label, owner_key, created_at, updated_at)
      select id, 'beene', 'P' || id, '${T}', '${T}' from platform where name = 'Steam';
    insert into subscription (service_name, billing_cycle, fee_amount, fee_currency, started_on, ended_on, created_at, updated_at) values
      ('패스', 'MONTHLY', 10.00, 'USD', '2026-01-15', '2026-03-02', '${T}', '${T}'),
      ('연간', 'YEARLY', 120000.00, 'KRW', '2024-02-10', '2025-12-31', '${T}', '${T}');
    insert into game (source, name, summary, summary_ko, released_on, igdb_rating, igdb_rating_count, main_story_hours, list_price_amount, list_price_currency, cover_image_id, created_at, updated_at)
      values ('IGDB', 'Alpha Master', 'en', '한글', '2020-05-01', 86.4, 10, 30, 59.99, 'USD', 'co1abc', '${T}', '${T}'),
             ('MANUAL', 'Beta', null, null, null, null, null, null, null, null, null, '${T}', '${T}'),
             ('MANUAL', 'Gone', null, null, null, null, null, null, null, null, 'co9gone', '${T}', '${T}');
  `);
  const g = Object.fromEntries((await q<{ id: number; name: string }>(d, sql`select id, name from game`)).map((x) => [x.name, x.id]));
  await run(d, `
    insert into game_master_genre (game_id, genre) values (${g["Alpha Master"]}, 'RPG'), (${g["Beta"]}, 'Puzzle');
    insert into game_developer (game_id, developer) values (${g["Alpha Master"]}, 'MasterDev'), (${g["Beta"]}, 'BetaDev');
    insert into game_publisher (game_id, publisher) values (${g["Alpha Master"]}, 'Pub');
    insert into game_release_platform (game_id, platform_name) values (${g["Alpha Master"]}, 'PC');
    insert into backlog_entry (game_id, status, display_name, display_name_sort_key, name_override, rating, released_on_resolved, tag_id, memo, created_at, updated_at)
      values (${g["Alpha Master"]}, 'COMPLETED', '알파', '2|알파', '알파', 9.5, '2020-05-01', (select id from tag where name = '주력'), '메모 **굵게**', '2026-01-02 09:00:00', '${T}'),
             (${g["Beta"]}, 'PLAYING', 'Beta', '1|beta', null, null, null, null, null, '2026-02-01 09:00:00', '${T}');
    insert into backlog_entry (game_id, status, display_name, rating, memo, deleted_at, created_at, updated_at)
      values (${g["Gone"]}, 'BACKLOG', 'Gone', 3.0, '지운 게임 메모', '2026-09-09 10:11:12', '${T}', '${T}');
  `);
  const e = Object.fromEntries((await q<{ id: number; display_name: string }>(d, sql`select id, display_name from backlog_entry`)).map((x) => [x.display_name, x.id]));
  const a = e["알파"]!, b = e["Beta"]!, gone = e["Gone"]!;
  await run(d, `
    insert into backlog_entry_genre (backlog_entry_id, genre_id, created_at, updated_at) select ${a}, id, '${T}', '${T}' from genre where name = '내장르';
    insert into backlog_developer_override (backlog_entry_id, developer) values (${a}, 'MyDev');
    insert into playthrough (backlog_entry_id, sequence_no, status, label, started_on, finished_on, device_id, platform_id, platform_account_id, created_at, updated_at)
      values (${a}, 1, 'COMPLETED', '첫판', '2026-01-05', '2026-02-20',
              (select id from device where label = '데스크탑'), (select id from platform where name = 'Steam'), (select id from platform_account limit 1), '${T}', '${T}'),
             (${b}, 1, 'PLAYING', null, '2026-03-01', null, (select id from device where label = 'Switch'), null, null, '${T}', '${T}');
    update backlog_entry set last_playthrough_id = (select id from playthrough where backlog_entry_id = ${a}), last_played_on = '2026-02-20' where id = ${a};
    update backlog_entry set last_playthrough_id = (select id from playthrough where backlog_entry_id = ${b}), last_played_on = '2026-03-01' where id = ${b};
    insert into acquisition (backlog_entry_id, method, price_amount, price_currency, acquired_on, platform_id, created_at, updated_at)
      values (${a}, 'PURCHASED', 64000.00, 'KRW', '2026-01-03', (select id from platform where name = 'Steam'), '${T}', '${T}'),
             (${b}, 'FREE', 0, 'KRW', '2026-01-04', null, '${T}', '${T}'),
             (${gone}, 'PURCHASED', 999.00, 'KRW', '2026-01-03', null, '${T}', '${T}');
    insert into play_record (backlog_entry_id, kind, minutes, played_on, note, created_at, updated_at)
      values (${a}, 'BASELINE', 600.0, '2026-01-05', null, '2026-01-05 10:00:00', '2026-01-05 10:00:00'),
             (${a}, 'ADD', 90.5, '2026-02-01', '주말', '2026-02-01 10:00:00', '2026-02-01 10:00:00'),
             (${gone}, 'ADD', 30.0, '2026-01-05', null, '${T}', '${T}');
    insert into homeops_play_log (backlog_entry_id, external_id, started_at, ended_at, minutes, label) values
      (${a}, 'homeops:t:done', '2026-02-10 20:00:00', '2026-02-10 21:00:00', 60, '20:00-21:00'),
      (${b}, 'homeops:t:future', '2999-01-01 10:00:00', '2999-01-01 11:00:00', 45, null);
  `);
  return { a, b, gone };
}

describe("모바일 뷰어 (V22)", () => {
  it("계정은 뷰 넷만 읽는다 — 표·공용 조각·homeops 창·쓰기는 전부 거절", async () => {
    const o = await openDb({ kind: "pglite", dir: "memory://mobile-grant" });
    await migrate(o);
    const d = o.db;
    expect(await grantMobile(d)).toBe(false); // 계정 없는 DB(로컬 세이브)는 아무것도 안 한다
    await seed(d);

    await d.execute(sql`create role homeops_writer`);
    await grantHomeops(d);
    await d.execute(sql`create role starlog_mobile`);
    expect(await grantMobile(d)).toBe(true);
    expect(await grantMobile(d)).toBe(true); // 매 기동 다시 돌아도 같다

    await d.execute(sql`set role starlog_mobile`);
    try {
      for (const v of MOBILE_VIEWS) expect((await q(d, sql`select * from ${sql.identifier(v)}`)).length).toBeGreaterThan(0);
      for (const t of ["backlog_entry", "member", "play_record", "homeops_play_log", "app_setting", "cover_image",
                       "mobile_card", "mobile_entry_values", "mobile_spend_row", "entry_play_total", "homeops_game_choice"]) {
        await denied(d.execute(sql`select * from ${sql.identifier(t)} limit 1`));
      }
      await denied(d.execute(sql`insert into play_record (backlog_entry_id, kind, minutes, played_on) values (1, 'ADD', 1, '2026-10-25')`));
      await denied(d.execute(sql`select homeops_release(array['x']::text[])`));
    } finally {
      await d.execute(sql`reset role`);
    }
    await o.close();
  }, 30_000);

  it("플레이타임은 기록에서 실시간 — 캐시와 같은 규칙, 앱이 안 맞춰도 끝난 일정이 바로 보인다 (homeops 창 포함)", async () => {
    const o = await openDb({ kind: "pglite", dir: "memory://mobile-playtime" });
    await migrate(o);
    const d = o.db;
    const { a, b } = await seed(d);
    await syncAllPlayTimes(d);

    // 캐시(TS 규칙)와 뷰(SQL 규칙)가 같다 — 미래 일정만 있는 Beta는 둘 다 null
    const pairs = await q<{ id: number; cache: string | null; live: string | null }>(d, sql`
      select b.id, b.play_time_hours::text as cache, t.play_time_hours::text as live
        from backlog_entry b left join entry_play_total t on t.entry_id = b.id order by b.id`);
    for (const p of pairs) expect(p.live).toBe(p.cache);
    expect(pairs.find((p) => p.id === a)!.live).toBe("12.51"); // 600 + 90.5 + 60 = 750.5분
    expect(pairs.find((p) => p.id === b)!.live).toBeNull();

    // 일정이 끝났다(앱은 안 열림 = 캐시 그대로) → 창은 바로 바뀐다
    await d.execute(sql`update homeops_play_log set started_at = '2026-03-02 10:00:00', ended_at = '2026-03-02 10:45:00'
                         where external_id = 'homeops:t:future'`);
    expect((await one<{ c: string | null }>(d, sql`select play_time_hours::text as c from backlog_entry where id = ${b}`)).c).toBeNull();
    const choice = await one<{ h: string }>(d, sql`select play_time_hours::text as h from homeops_game_choice where entry_id = ${b}`);
    expect(choice.h).toBe("0.75");
    const card = (await data(d, "mobile_library"))[0].items.find((x: { id: number }) => x.id === b);
    expect(card.playMinutes).toBe(45);

    // homeops 창의 모양은 그대로 (칸 이름·타입)
    const cols = await q<{ column_name: string; data_type: string; numeric_precision: number | null; numeric_scale: number | null }>(d, sql`
      select column_name, data_type, numeric_precision, numeric_scale from information_schema.columns
       where table_name = 'homeops_game_choice' order by ordinal_position`);
    expect(cols.map((c) => c.column_name)).toEqual(["entry_id", "name", "status", "last_played_on", "play_time_hours", "cover_image_id"]);
    expect(cols[4]).toMatchObject({ data_type: "numeric", numeric_precision: 7, numeric_scale: 2 });

    // 0 밑은 0으로 자른다
    await d.execute(sql`insert into play_record (backlog_entry_id, kind, minutes, played_on, created_at, updated_at)
                         values (${a}, 'ADJUST', -9999, '2026-03-03', ${T}, ${T})`);
    expect((await one<{ h: string }>(d, sql`select play_time_hours::text as h from entry_play_total where entry_id = ${a}`)).h).toBe("0.00");
    await o.close();
  }, 30_000);

  it("뷰 넷의 모양과 값", async () => {
    const o = await openDb({ kind: "pglite", dir: "memory://mobile-shape" });
    await migrate(o);
    const d = o.db;
    const { a, b, gone } = await seed(d);

    // ── 라이브러리
    const [lib] = await data(d, "mobile_library");
    expect(lib.items.map((x: { id: number }) => x.id).sort()).toEqual([a, b].sort()); // 지운 것 없음
    const alpha = lib.items.find((x: { id: number }) => x.id === a);
    expect(alpha).toMatchObject({
      name: "알파", masterName: "Alpha Master", sortKey: "2|알파", status: "COMPLETED", rating: "9.5",
      playMinutes: 750.5, releasedOn: "2020-05-01", lastPlayedOn: "2026-02-20",
      genres: ["내장르"], developers: ["MyDev"], // 개인 값이 있으면 그것만
      tag: { name: "주력", color: "#AABBCC", sortOrder: 1 },
      lastPlaythrough: { sequenceNo: 1, startedOn: "2026-01-05", finishedOn: "2026-02-20" },
      acq: [{ method: "PURCHASED", currency: "KRW", amount: "64000.00", acquiredOn: "2026-01-03" }],
    });
    expect(alpha.pt).toHaveLength(1);
    expect(alpha.pt[0]).toMatchObject({ startedOn: "2026-01-05", finishedOn: "2026-02-20" });
    const beta = lib.items.find((x: { id: number }) => x.id === b);
    expect(beta).toMatchObject({ genres: ["Puzzle"], developers: ["BetaDev"], tag: null, rating: null, playMinutes: null });
    expect(lib.options.platforms.map((p: { name: string }) => p.name)).toEqual(["Steam"]); // 지운 플랫폼 없음
    expect(lib.options.devices.map((p: { name: string }) => p.name)).toEqual(["Switch", "데스크탑 (PC)"]);
    expect(lib.options.accounts.map((p: { name: string }) => p.name)).toEqual(["(Steam) beene"]);
    expect(lib.options.genres).toEqual(["Puzzle", "내장르"]);
    expect(lib.options.currencies).toEqual(["KRW"]);

    // ── 상세
    expect(await data(d, "mobile_entry", gone)).toEqual([]); // 지운 게임은 행이 없다
    const [det] = await data(d, "mobile_entry", a);
    expect(det).toMatchObject({
      id: a, name: "알파", memo: "메모 **굵게**", playMinutes: 750.5, playthroughCount: 1,
      info: {
        developers: ["MyDev"], publishers: ["Pub"], releasedOn: "2020-05-01", platforms: ["PC"],
        listPrice: { amount: "59.99", currency: "USD" },
        overridden: { name: true, developers: true, publishers: false, releasedOn: false, genres: true, listPrice: false },
      },
      about: { summary: "en", summaryKo: "한글", storyline: null, storylineKo: null },
      hltb: { main: 30, mainExtra: null },
      igdb: { rating: "86.40", count: 10 },
      timeline: { added: "2026-01-02", acquired: "2026-01-03", firstPlay: "2026-01-05", firstClear: "2026-02-20", lastPlay: "2026-02-20" },
      playthroughs: [{ sequenceNo: 1, status: "COMPLETED", label: "첫판", platform: "Steam", device: "데스크탑 (PC)", account: "beene", emulator: null }],
      acquisitions: [{ method: "PURCHASED", price: { amount: "64000.00", currency: "KRW" }, store: "Steam" }],
    });
    // 최신순 — 날짜 내림, HOMEOPS는 시작·끝 시각이 붙는다
    expect(det.playRecords.map((r: { kind: string }) => r.kind)).toEqual(["HOMEOPS", "ADD", "BASELINE"]);
    expect(det.playRecords[0]).toMatchObject({ minutes: 60, playedOn: "2026-02-10", startedAt: "2026-02-10T20:00:00", endedAt: "2026-02-10T21:00:00", counted: true });
    const [betaDet] = await data(d, "mobile_entry", b);
    expect(betaDet.playRecords[0]).toMatchObject({ kind: "HOMEOPS", counted: false }); // 예정
    expect(betaDet.info.listPrice).toBeNull();

    // ── 대시보드
    const [dash] = await data(d, "mobile_dashboard");
    expect(dash.nickname).toBe("밀로");
    expect(dash.counts).toMatchObject({ total: 2, COMPLETED: 1, PLAYING: 1, BACKLOG: 0 });
    expect(dash.totalPlayMinutes).toBe(750.5);
    expect(dash.recordedEntries).toBe(1);
    expect(dash.playing.map((c: { id: number }) => c.id)).toEqual([b]);
    expect(dash.recent.map((c: { id: number }) => c.id)).toEqual([b, a]); // PLAYING 먼저
    expect(dash.mostPlayed.map((c: { id: number }) => c.id)).toEqual([a, b]);
    expect(dash.topRated.map((c: { id: number }) => c.id)).toEqual([a, b]);
    expect(dash.completions).toEqual([{ month: "2026-02", count: 1, names: ["알파"] }]);
    // 구매(0원·지운 게임 뺌) + 구독 펼침: 월간 1~3월, 연간은 시작월에서 12개월 간격
    expect(dash.spending).toEqual([
      { month: "2024-02", amounts: { KRW: "120000.00" }, items: ["연간(구독)"] },
      { month: "2025-02", amounts: { KRW: "120000.00" }, items: ["연간(구독)"] },
      { month: "2026-01", amounts: { KRW: "64000.00", USD: "10.00" }, items: ["패스(구독)", "알파"] },
      { month: "2026-02", amounts: { USD: "10.00" }, items: ["패스(구독)"] },
      { month: "2026-03", amounts: { USD: "10.00" }, items: ["패스(구독)"] },
    ]);
    expect(dash.yearlyAverages).toEqual([
      { year: 2024, amounts: { KRW: "10000.00" } },
      { year: 2025, amounts: { KRW: "10000.00" } },
      { year: 2026, amounts: { KRW: "5333.33", USD: "2.50" } },
    ]);

    // ── 커버 (V23) — IGDB 커버가 있는 살아 있는 게임만 (Beta는 없음, Gone은 지움)
    expect(await q(d, sql`select entry_id, url from mobile_covers`)).toEqual([
      { entry_id: a, url: "https://images.igdb.com/igdb/image/upload/t_cover_big/co1abc.jpg" },
    ]);

    // ── 프로필
    const [prof] = await data(d, "mobile_profile");
    expect(prof).toMatchObject({
      nickname: "밀로", memo: "# 프로필 메모",
      devices: [{ name: "Switch", memo: null }, { name: "데스크탑 (PC)", memo: "기기 메모" }],
      emulators: [{ name: "RetroArch", memo: "에뮬 메모" }],
      platforms: ["Steam"],
      accounts: [{ owner: "Steam", label: "beene" }],
      inputMethods: ["패드"],
      tags: [{ name: "주력", color: "#AABBCC", count: 1 }], // 안 쓰는 태그는 없다
      genres: [{ name: "내장르", count: 1 }],
      developers: ["BetaDev", "MyDev"],
      publishers: ["Pub"],
      deleted: [{ name: "Gone", deletedAt: "2026-09-09T10:11:12", memo: "지운 게임 메모", playMinutes: 30, rating: "3.0", genres: [] }],
    });
    expect(prof.subscriptions.map((s: { service: string }) => s.service)).toEqual(["패스", "연간"]);
    expect(prof.subscriptions[0]).toMatchObject({ fee: { amount: "10.00", currency: "USD" }, cycle: "MONTHLY", active: false });
    await o.close();
  }, 30_000);
});

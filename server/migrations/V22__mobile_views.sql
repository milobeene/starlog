-- 모바일 뷰어(피클 미니 앱) 읽기 창 + homeops 뷰 플레이타임 실시간화 (v2, 2026-12-05). 계획 `docs/mobile-pickle.md`, 계약 `docs/mobile-pickle-spec.md` §4.
--
-- 모바일 계정(`starlog_mobile`)에는 **mobile_* 뷰 넷만** 연다 — 읽기 전용, 표는 하나도 안 보인다.
-- 뷰는 소유자 권한으로 돌아서 계정에 표 권한을 줄 필요가 없다 (V18과 같다). 권한(grant)은 기동 때 (`startup.ts`) — V18 머리말 참고.
--
-- 뷰가 내는 건 `data` 한 칸(JSON **문자열**) — Neon HTTP가 json 칸을 어떤 모양으로 주든 미니 앱은 `JSON.parse` 한 번이면 된다.
-- 금액·평점은 문자열(부동소수 오차 방지), 분은 숫자. 날짜는 'YYYY-MM-DD', 시각은 'YYYY-MM-DDTHH:MM:SS'(KST 벽시계 그대로).
--
-- ⚠️ "지금"은 `now() at time zone 'Asia/Seoul'` — 앱 시계를 못 쓰는 SQL 안이라 V19와 같은 예외다 (세션 시간대와 무관).
-- ⚠️ 이 뷰들이 읽는 칸을 나중 마이그레이션이 바꾸거나 지우면 Postgres가 거절한다 — 그때는 뷰를 먼저 drop하고 다시 만든다.

-- ───────────── 플레이타임 합계 (실시간) ─────────────
-- `playtime.ts` sumsByEntry + totalOf와 같은 규칙: STARLOG 기록 전부 + **끝난** homeops 일정. 행이 없으면 null(안 적음).
-- 0 밑·상한(99999.99시간 = 5999999.4분) 위는 자른다. 시간은 소수 둘째 자리 반올림(음수가 아니라 HALF_UP과 같다).
-- 캐시 칸(`backlog_entry.play_time_hours`)은 STARLOG가 켜져 있을 때만 맞춰져서, 앱이 꺼진 동안 끝난 일정이 안 보였다
create view entry_play_total as
with r as (
  select backlog_entry_id as id, minutes from play_record
  union all
  select backlog_entry_id, minutes from homeops_play_log
   where ended_at <= (now() at time zone 'Asia/Seoul')::timestamp
), s as (
  select id, greatest(0, least(sum(minutes), 5999999.4)) as m from r group by id
)
select id as entry_id,
       m::numeric(8,1) as play_minutes,
       round(m / 60, 2)::numeric(7,2) as play_time_hours
  from s;

-- homeops가 보는 창은 모양 그대로(칸 이름·타입·순서), 플레이타임만 실시간 합계로 — homeops 쪽은 고칠 것이 없다
create or replace view homeops_game_choice as
select b.id              as entry_id,
       b.display_name    as name,
       b.status,
       b.last_played_on,
       t.play_time_hours::numeric(7,2) as play_time_hours,
       g.cover_image_id
  from backlog_entry b
  join game g on g.id = b.game_id
  left join entry_play_total t on t.entry_id = b.id
 where b.deleted_at is null;

-- ───────────── 모바일: 공용 조각 (계정에 안 연다) ─────────────

-- 기기 표시 이름 — 선택지와 같은 문구 "거실 스위치 (Nintendo Switch)" (`platform/service.ts` deviceOptionLabel)
create view mobile_device_name as
select id, case when label = device_type then label else label || ' (' || device_type || ')' end as name
  from device;

-- 표시값 컬렉션 — "개인 값이 하나라도 있으면 그것만, 없으면 마스터" (`query.ts` toCards·findDetail)
create view mobile_entry_values as
select b.id as entry_id,
       coalesce(
         (select json_agg(gn.name order by l.id) from backlog_entry_genre l join genre gn on gn.id = l.genre_id where l.backlog_entry_id = b.id),
         (select json_agg(x.genre) from game_master_genre x where x.game_id = b.game_id),
         '[]'::json) as genres,
       coalesce(
         (select json_agg(o.developer) from backlog_developer_override o where o.backlog_entry_id = b.id),
         (select json_agg(x.developer) from game_developer x where x.game_id = b.game_id),
         '[]'::json) as developers,
       coalesce(
         (select json_agg(o.publisher) from backlog_publisher_override o where o.backlog_entry_id = b.id),
         (select json_agg(x.publisher) from game_publisher x where x.game_id = b.game_id),
         '[]'::json) as publishers
  from backlog_entry b;

-- 카드 한 장 — 라이브러리와 대시보드가 같은 모양을 쓴다. pt·acq는 라이브러리 거르기용(PC `predicates`와 같은 축)
create view mobile_card as
select b.id, b.status, b.rating, b.last_played_on, b.released_on_resolved, b.display_name, t.play_minutes,
       json_build_object(
         'id', b.id,
         'name', b.display_name,
         'masterName', g.name,
         'sortKey', b.display_name_sort_key,
         'status', b.status,
         'rating', b.rating::text,
         'playMinutes', t.play_minutes,
         'releasedOn', b.released_on_resolved,
         'lastPlayedOn', b.last_played_on,
         'genres', v.genres,
         'developers', v.developers,
         'tag', case when tg.id is null then null else
                json_build_object('id', tg.id, 'name', tg.name, 'color', tg.color, 'sortOrder', tg.sort_order) end,
         'lastPlaythrough', case when lp.id is null then null else
                json_build_object('sequenceNo', lp.sequence_no, 'startedOn', lp.started_on, 'finishedOn', lp.finished_on) end,
         'pt', coalesce((select json_agg(json_build_object(
                  'platformId', p.platform_id, 'deviceId', p.device_id, 'emulatorId', p.emulator_id, 'accountId', p.platform_account_id,
                  'startedOn', p.started_on, 'finishedOn', p.finished_on) order by p.sequence_no)
                  from playthrough p where p.backlog_entry_id = b.id), '[]'::json),
         'acq', coalesce((select json_agg(json_build_object(
                  'method', a.method, 'currency', a.price_currency, 'amount', a.price_amount::text,
                  'platformId', a.platform_id, 'accountId', a.platform_account_id, 'acquiredOn', a.acquired_on) order by a.id)
                  from acquisition a where a.backlog_entry_id = b.id), '[]'::json)
       ) as card
  from backlog_entry b
  join game g on g.id = b.game_id
  join mobile_entry_values v on v.entry_id = b.id
  left join entry_play_total t on t.entry_id = b.id
  left join tag tg on tg.id = b.tag_id
  left join playthrough lp on lp.id = b.last_playthrough_id
 where b.deleted_at is null;

-- 월별 지출 한 줄씩 — 구매(0원 초과·날짜 있음) + 구독 펼침(월간 매달, 연간은 시작월에서 12개월 간격, 이번 달까지).
-- `stats/routes.ts` /api/stats/spending/monthly와 같은 규칙
create view mobile_spend_row as
with today as (select (now() at time zone 'Asia/Seoul')::date as d)
-- 통화 null은 DB가 막지 않는다 — json_object_agg 키가 null이면 대시보드 전체가 터지므로 '?'로
select to_char(a.acquired_on, 'YYYY-MM') as month, coalesce(a.price_currency, '?') as currency, a.price_amount as amount,
       b.display_name as name, 2 as kind
  from acquisition a join backlog_entry b on b.id = a.backlog_entry_id
 where b.deleted_at is null and a.price_amount > 0 and a.acquired_on is not null
union all
select to_char(m, 'YYYY-MM'), coalesce(s.fee_currency, '?'), s.fee_amount, s.service_name || '(구독)', 1
  from subscription s, today,
       -- timestamp로 못 박는다 — date를 그냥 넘기면 timestamptz가 돼 세션 시간대를 탄다
       generate_series(date_trunc('month', s.started_on::timestamp),
                       least(date_trunc('month', coalesce(s.ended_on, today.d)::timestamp), date_trunc('month', today.d::timestamp)),
                       case s.billing_cycle when 'YEARLY' then interval '12 months' else interval '1 month' end) as m
 where s.fee_amount is not null and s.started_on <= today.d;

-- ───────────── 모바일: 계정에 여는 뷰 넷 ─────────────

-- 대시보드 — 한 행
create view mobile_dashboard as
select json_build_object(
  'nickname', (select nickname from member order by id limit 1),
  'counts', (select json_build_object(
                'total', count(*),
                'WISHLIST', count(*) filter (where status = 'WISHLIST'),
                'BACKLOG', count(*) filter (where status = 'BACKLOG'),
                'PLAYING', count(*) filter (where status = 'PLAYING'),
                'PAUSED', count(*) filter (where status = 'PAUSED'),
                'DROPPED', count(*) filter (where status = 'DROPPED'),
                'COMPLETED', count(*) filter (where status = 'COMPLETED'))
               from mobile_card),
  'totalPlayMinutes', (select sum(play_minutes) from mobile_card),
  'recordedEntries', (select count(play_minutes) from mobile_card),
  'playing', coalesce((select json_agg(card order by last_played_on desc nulls last, id desc)
                         from mobile_card where status = 'PLAYING'), '[]'::json),
  'recent', coalesce((select json_agg(card order by o) from (select card, row_number() over (
                         order by (status = 'PLAYING') desc, last_played_on desc nulls last, id desc) as o from mobile_card) x where o <= 10), '[]'::json),
  'mostPlayed', coalesce((select json_agg(card order by o) from (select card, row_number() over (
                         order by play_minutes desc nulls last, last_played_on desc nulls last, id desc) as o from mobile_card) x where o <= 10), '[]'::json),
  'topRated', coalesce((select json_agg(card order by o) from (select card, row_number() over (
                         order by rating desc nulls last, last_played_on desc nulls last, id desc) as o from mobile_card) x where o <= 10), '[]'::json),
  -- 완료 = 종료일 있는 COMPLETED 회차 (항목 상태가 아니다). 이름은 달 안에서 코드 순
  'completions', coalesce((select json_agg(json_build_object('month', month, 'count', n, 'names', names) order by month) from (
        select to_char(p.finished_on, 'YYYY-MM') as month, count(*) as n,
               json_agg(b.display_name order by b.display_name collate "C") as names
          from playthrough p join backlog_entry b on b.id = p.backlog_entry_id
         where b.deleted_at is null and p.status = 'COMPLETED' and p.finished_on is not null
         group by 1) c), '[]'::json),
  -- 통화는 합치지 않는다. 이름은 구독 먼저, 그다음 게임 — 각각 코드 순·중복 없음
  'spending', coalesce((select json_agg(json_build_object('month', month, 'amounts', amounts, 'items', items) order by month) from (
        select month,
               (select json_object_agg(currency, total order by currency) from (
                  select currency, sum(amount)::numeric(19,2)::text as total from mobile_spend_row r2
                   where r2.month = r.month group by currency) a) as amounts,
               (select json_agg(name order by kind, name collate "C") from (
                  select distinct kind, name from mobile_spend_row r3 where r3.month = r.month) n) as items
          from (select distinct month from mobile_spend_row) r) m), '[]'::json),
  -- 연 평균 — 그 해 통화별 합 ÷ 12 (분모 고정), 소수 둘째 자리 반올림
  'yearlyAverages', coalesce((select json_agg(json_build_object('year', year, 'amounts', amounts) order by year) from (
        select year, json_object_agg(currency, avg order by currency) as amounts from (
          select left(month, 4)::int as year, currency, round(sum(amount) / 12, 2)::numeric(19,2)::text as avg
            from mobile_spend_row group by 1, 2) y group by year) z), '[]'::json)
)::text as data;

-- 라이브러리 — 한 행 {options, items}. 거르기·정렬은 미니 앱이 한다
create view mobile_library as
select json_build_object(
  'options', json_build_object(
    'tags', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'color', color, 'sortOrder', sort_order)
                        order by sort_order, name) from tag), '[]'::json),
    'genres', coalesce((select json_agg(g order by lower(g), g) from (
                  select distinct value #>> '{}' as g from mobile_card c, json_array_elements(c.card -> 'genres')) x), '[]'::json),
    'developers', coalesce((select json_agg(g order by lower(g), g) from (
                  select distinct value #>> '{}' as g from mobile_card c, json_array_elements(c.card -> 'developers')) x), '[]'::json),
    'currencies', coalesce((select json_agg(distinct a.price_currency order by a.price_currency) from acquisition a
                  join backlog_entry b on b.id = a.backlog_entry_id where b.deleted_at is null and a.price_currency is not null), '[]'::json),
    'platforms', coalesce((select json_agg(json_build_object('id', id, 'name', name) order by name, id)
                  from platform where deleted_at is null), '[]'::json),
    'devices', coalesce((select json_agg(json_build_object('id', d.id, 'name', n.name) order by d.label, d.id)
                  from device d join mobile_device_name n on n.id = d.id where d.deleted_at is null), '[]'::json),
    'emulators', coalesce((select json_agg(json_build_object('id', id, 'name', name) order by name, id)
                  from emulator where deleted_at is null), '[]'::json),
    'accounts', coalesce((select json_agg(json_build_object('id', pa.id, 'name', '(' || coalesce(pl.name, em.name) || ') ' || pa.account_label)
                    order by coalesce(pl.name, em.name), pa.account_label, pa.id)
                  from platform_account pa left join platform pl on pl.id = pa.platform_id left join emulator em on em.id = pa.emulator_id
                 where pa.deleted_at is null), '[]'::json)
  ),
  'items', coalesce((select json_agg(card order by display_name, id) from mobile_card), '[]'::json)
)::text as data;

-- 게임 상세 — 살아 있는 항목마다 한 행 (`where entry_id = $1`)
create view mobile_entry as
select b.id as entry_id,
  json_build_object(
    'id', b.id,
    'name', b.display_name,
    'status', b.status,
    'rating', b.rating::text,
    'memo', b.memo,
    'playMinutes', t.play_minutes,
    'playthroughCount', (select count(*) from playthrough p where p.backlog_entry_id = b.id),
    'tag', case when tg.id is null then null else json_build_object('name', tg.name, 'color', tg.color) end,
    'genres', v.genres,
    'info', json_build_object(
      'developers', v.developers,
      'publishers', v.publishers,
      'releasedOn', b.released_on_resolved,
      'platforms', coalesce((select json_agg(x.platform_name) from game_release_platform x where x.game_id = b.game_id), '[]'::json),
      -- 둘 중 하나라도 있으면 그쪽 (`json.ts` moneyJson과 같은 모양)
      'listPrice', case
        when b.list_price_override_amount is not null or b.list_price_override_currency is not null
          then json_build_object('amount', b.list_price_override_amount::text, 'currency', b.list_price_override_currency)
        when g.list_price_amount is not null or g.list_price_currency is not null
          then json_build_object('amount', g.list_price_amount::text, 'currency', g.list_price_currency)
        end,
      'overridden', json_build_object(
        'name', b.name_override is not null,
        'developers', exists (select 1 from backlog_developer_override o where o.backlog_entry_id = b.id),
        'publishers', exists (select 1 from backlog_publisher_override o where o.backlog_entry_id = b.id),
        'releasedOn', b.released_on_override is not null,
        'genres', exists (select 1 from backlog_entry_genre l where l.backlog_entry_id = b.id),
        'listPrice', b.list_price_override_amount is not null or b.list_price_override_currency is not null)
    ),
    'about', json_build_object('summary', g.summary, 'summaryKo', g.summary_ko, 'storyline', g.storyline, 'storylineKo', g.storyline_ko),
    'hltb', json_build_object('main', g.main_story_hours, 'mainExtra', g.main_extra_hours,
                              'completionist', g.completionist_hours, 'samples', g.time_to_beat_samples),
    'igdb', json_build_object('rating', g.igdb_rating::text, 'count', g.igdb_rating_count),
    -- 타임라인 날짜 다섯 — 같은 날 합치기는 미니 앱이 한다 (`Timeline.tsx` buildPoints)
    'timeline', json_build_object(
      'added', b.created_at::date,
      'acquired', (select min(a.acquired_on) from acquisition a where a.backlog_entry_id = b.id),
      'firstPlay', (select min(p.started_on) from playthrough p where p.backlog_entry_id = b.id),
      'firstClear', (select min(p.finished_on) from playthrough p where p.backlog_entry_id = b.id and p.status = 'COMPLETED'),
      'lastPlay', (select max(coalesce(p.finished_on, p.started_on)) from playthrough p where p.backlog_entry_id = b.id)),
    -- 지운 기기·계정도 이름은 그대로 보인다 (PC 상세와 같다)
    'playthroughs', coalesce((select json_agg(json_build_object(
        'sequenceNo', p.sequence_no, 'status', p.status, 'startedOn', p.started_on, 'finishedOn', p.finished_on, 'label', p.label,
        'platform', pl.name, 'device', dn.name, 'account', pa.account_label, 'emulator', em.name, 'inputMethod', im.name)
        order by p.sequence_no)
        from playthrough p
        left join platform pl on pl.id = p.platform_id
        left join mobile_device_name dn on dn.id = p.device_id
        left join platform_account pa on pa.id = p.platform_account_id
        left join emulator em on em.id = p.emulator_id
        left join input_method im on im.id = p.input_method_id
       where p.backlog_entry_id = b.id), '[]'::json),
    'acquisitions', coalesce((select json_agg(json_build_object(
        'method', a.method,
        'price', case when a.price_amount is not null or a.price_currency is not null
                      then json_build_object('amount', a.price_amount::text, 'currency', a.price_currency) end,
        'acquiredOn', a.acquired_on, 'store', coalesce(s.service_name, pl.name), 'account', pa.account_label, 'label', a.label)
        order by a.id)
        from acquisition a
        left join platform pl on pl.id = a.platform_id
        left join platform_account pa on pa.id = a.platform_account_id
        left join subscription s on s.id = a.subscription_id
       where a.backlog_entry_id = b.id), '[]'::json),
    -- 두 출처를 최신순 (`playtime.ts` listPlayRecords와 같은 순서). HOMEOPS의 counted = 끝났는가
    'playRecords', coalesce((select json_agg(json_build_object(
        'kind', r.kind, 'minutes', r.minutes, 'playedOn', r.played_on,
        'startedAt', to_char(r.started_at, 'YYYY-MM-DD"T"HH24:MI:SS'), 'endedAt', to_char(r.ended_at, 'YYYY-MM-DD"T"HH24:MI:SS'),
        'note', r.note, 'counted', r.counted)
        order by r.played_on desc, r.at desc nulls last, r.source desc, r.rid desc)
        from (
          select id as rid, 'STARLOG' as source, kind, minutes, played_on, null::timestamp as started_at, null::timestamp as ended_at,
                 note, true as counted, created_at as at
            from play_record where backlog_entry_id = b.id
          union all
          select id, 'HOMEOPS', 'HOMEOPS', minutes::numeric(8,1), started_at::date, started_at, ended_at, label,
                 ended_at <= (now() at time zone 'Asia/Seoul')::timestamp, started_at
            from homeops_play_log where backlog_entry_id = b.id
        ) r), '[]'::json)
  )::text as data
  from backlog_entry b
  join game g on g.id = b.game_id
  join mobile_entry_values v on v.entry_id = b.id
  left join entry_play_total t on t.entry_id = b.id
  left join tag tg on tg.id = b.tag_id
 where b.deleted_at is null;

-- 프로필 — 한 행. 선택지는 지운 것 빼고, 사전은 살아 있는 항목에 붙은 것만 (PC `/api/me`·facets·findCompanies와 같다)
create view mobile_profile as
select json_build_object(
  'nickname', m.nickname,
  'memo', m.memo,
  'devices', coalesce((select json_agg(json_build_object('name', n.name, 'memo', d.memo) order by d.label, d.id)
                from device d join mobile_device_name n on n.id = d.id where d.deleted_at is null), '[]'::json),
  'emulators', coalesce((select json_agg(json_build_object('name', name, 'memo', memo) order by name, id)
                from emulator where deleted_at is null), '[]'::json),
  'platforms', coalesce((select json_agg(name order by name, id) from platform where deleted_at is null), '[]'::json),
  'accounts', coalesce((select json_agg(json_build_object('owner', coalesce(pl.name, em.name), 'label', pa.account_label)
                  order by coalesce(pl.name, em.name), pa.account_label, pa.id)
                from platform_account pa left join platform pl on pl.id = pa.platform_id left join emulator em on em.id = pa.emulator_id
               where pa.deleted_at is null), '[]'::json),
  'inputMethods', coalesce((select json_agg(name order by name, id) from input_method where deleted_at is null), '[]'::json),
  'subscriptions', coalesce((select json_agg(json_build_object(
                  'service', s.service_name,
                  'fee', case when s.fee_amount is not null or s.fee_currency is not null
                              then json_build_object('amount', s.fee_amount::text, 'currency', s.fee_currency) end,
                  'cycle', s.billing_cycle, 'startedOn', s.started_on, 'endedOn', s.ended_on, 'active', s.ended_on is null)
                  order by s.started_on desc, s.id desc) from subscription s), '[]'::json),
  'tags', coalesce((select json_agg(json_build_object('name', name, 'color', color, 'count', n) order by sort_order, name) from (
                select t.name, t.color, t.sort_order, count(*) as n from backlog_entry b join tag t on t.id = b.tag_id
                 where b.deleted_at is null group by t.id) x), '[]'::json),
  'genres', coalesce((select json_agg(json_build_object('name', name, 'count', n) order by name) from (
                select g.name, count(distinct l.backlog_entry_id) as n from backlog_entry_genre l
                  join genre g on g.id = l.genre_id join backlog_entry b on b.id = l.backlog_entry_id
                 where b.deleted_at is null group by g.id) x), '[]'::json),
  'developers', coalesce((select json_agg(g order by lower(g), g) from (
                select distinct value #>> '{}' as g from backlog_entry b join mobile_entry_values v on v.entry_id = b.id,
                       json_array_elements(v.developers) where b.deleted_at is null) x), '[]'::json),
  'publishers', coalesce((select json_agg(g order by lower(g), g) from (
                select distinct value #>> '{}' as g from backlog_entry b join mobile_entry_values v on v.entry_id = b.id,
                       json_array_elements(v.publishers) where b.deleted_at is null) x), '[]'::json),
  'deleted', coalesce((select json_agg(json_build_object(
                  'name', b.display_name, 'deletedAt', to_char(b.deleted_at, 'YYYY-MM-DD"T"HH24:MI:SS'), 'memo', b.memo,
                  'playMinutes', t.play_minutes, 'rating', b.rating::text, 'genres', v.genres)
                  order by b.deleted_at desc, b.id desc)
                from backlog_entry b join mobile_entry_values v on v.entry_id = b.id
                left join entry_play_total t on t.entry_id = b.id
               where b.deleted_at is not null), '[]'::json)
)::text as data
  from (select nickname, memo from member order by id limit 1) m;

-- 모바일 뷰어 커버 — 살아 있는 항목의 IGDB 마스터 커버 주소 (v2, 2026-12-05).
--
-- 사용자가 Neon SQL Editor에서 **이 뷰를 먼저 손으로 만들었다**(배포 없이 바로 쓰려고) — 그래서 `create or replace`다.
-- 이미 있으면 같은 정의로 덮고, 없으면 만든다. 앱 접속 계정과 SQL Editor 계정이 같은 소유자(neondb_owner)라 덮을 수 있다.
--
-- 개인 커버(cover_image — DB·로컬·스토리지)는 싣지 않는다 — 사진을 넘기지 않고 공개 주소만 주기로 했다(사용자 결정).
-- 크기는 화면 `lib/cover.ts`와 같은 IGDB 규칙(t_cover_big = 264×374)
create or replace view mobile_covers as
select b.id as entry_id,
       'https://images.igdb.com/igdb/image/upload/t_cover_big/' || g.cover_image_id || '.jpg' as url
  from backlog_entry b
  join game g on g.id = b.game_id
 where b.deleted_at is null and g.cover_image_id is not null;

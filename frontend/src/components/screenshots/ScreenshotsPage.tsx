"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import EmptyState from "@/components/ui/EmptyState";
import { getBridge, type ExternalSource, type InboxGroup } from "@/lib/desktop";
import { onMediaChanged } from "@/lib/mediaEvents";
import { useApi } from "@/lib/useApi";
import { useSourceScan } from "@/lib/useSourceScan";
import { useSteamLinks } from "@/lib/useSteamLinks";
import type { GalleryResponse } from "@/lib/types";
import ExternalPane from "./ExternalPane";
import Rail, { type RailSegment } from "./Rail";
import { useStoredState } from "@/lib/useStoredState";
import StarlogPane from "./StarlogPane";

/**
 * 스크린샷 화면 하나 — 예전의 전체 화면 갤러리(오버레이)와 스크린샷 인박스(`/screenshots-inbox`)를 합쳤다.
 *
 * 무엇을 보는지는 **주소**가 정한다 (정적 내보내기라 동적 경로가 없다 → 쿼리):
 *   `?entry=57`                    STARLOG의 게임 하나
 *   `?source=<id>&group=<key>`     외부 폴더(와 그 묶음)
 * 아무것도 없으면 스크린샷이 있는 첫 게임, 그것도 없으면 첫 외부 폴더. 선택은 `router.replace`로 바꾼다 (뒤로가기가 선택마다 쌓이지 않게)
 */
type SourceView = { kind: "source"; id: string; group: string };
type LastView = { kind: "game"; id: number } | SourceView;
const LAST_KEY = "starlog.shots.last";
function readLast(): LastView | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(LAST_KEY) ?? "null") as LastView | null;
    if (v?.kind === "game" && Number.isInteger(v.id)) return v;
    if (v?.kind === "source" && typeof v.id === "string" && typeof v.group === "string") return v;
  } catch { /* 못 읽으면 기억 없음 */ }
  return null;
}
function writeLast(v: LastView) {
  try { window.sessionStorage.setItem(LAST_KEY, JSON.stringify(v)); } catch { /* 기억 못 해도 동작한다 */ }
}

export default function ScreenshotsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const entryParam = params.get("entry");
  const sourceParam = params.get("source");
  const groupParam = params.get("group");

  const desktop = Boolean(getBridge()?.sources);
  /* 폰에서만 의미가 있는 드로어 열림 — lg 이상은 늘 떠 있다 (라이브러리 사이드바와 같다) */
  const [railOpen, setRailOpen] = useState(false);

  /*
   * 레일은 STARLOG / 외부 폴더 중 하나만 보인다. 주소(?entry= → STARLOG, ?source= → 외부)가 이기고,
   * 주소가 없으면 지금 여는 대상의 종류를 따라간다. 사용자가 탭을 누르면 그게 이긴다 (마지막 선택은 localStorage에도 남긴다)
   */
  const [, storeSeg] = useStoredState<RailSegment>("starlog.shots.railSegment", "starlog", ["starlog", "external"]);
  const urlSeg: RailSegment | null = entryParam !== null ? "starlog" : sourceParam !== null ? "external" : null;
  const [pickedSeg, setPickedSeg] = useState<RailSegment | null>(null);
  const [seenUrlSeg, setSeenUrlSeg] = useState(urlSeg);
  if (seenUrlSeg !== urlSeg) {
    setSeenUrlSeg(urlSeg);
    setPickedSeg(urlSeg);
  }
  const chooseSegment = (seg: RailSegment) => { setPickedSeg(seg); storeSeg(seg); };

  /*
   * 이번 실행(창이 닫힐 때까지) 마지막으로 본 것 — sessionStorage. 정적 내보내기라 첫 렌더는 모르는 상태(undefined)이고
   * 마운트 뒤에 읽는다. 막힌 환경이면 null(기억 없음)
   */
  const [remembered, setRemembered] = useState<LastView | null | undefined>(undefined);
  useEffect(() => { queueMicrotask(() => setRemembered(readLast())); }, []);

  /* 레일의 게임 목록 — 개수만 (`summary`). 폴더 감시가 알리면 다시 읽는다 */
  const gallery = useApi<GalleryResponse>("/api/screenshots?summary=true");
  const reloadGallery = gallery.reload;
  useEffect(() => onMediaChanged(reloadGallery), [reloadGallery]);
  const games = useMemo(
    () => gallery.data ? gallery.data.games.map((g) => ({ entryId: g.entryId, gameName: g.gameName, count: g.imageCount + g.videoCount, latestMs: g.latestAt ? Date.parse(g.latestAt) : null })) : null,
    [gallery.data],
  );

  const [sources, setSources] = useState<ExternalSource[] | null>(null);
  useEffect(() => {
    const api = getBridge()?.sources;
    if (!api) return;
    let alive = true;
    api.list().then((l) => { if (alive) setSources(l); }).catch(() => { if (alive) setSources([]); });
    return () => { alive = false; };
  }, []);

  /* 무엇을 보나 — 주소가 이기고, 없으면 (탭을 눌렀으면 그쪽) 이번 실행에 본 것 → 가장 최근 사진이 있는 게임 → 가장 최근 외부 사진 */
  const entryId = entryParam !== null && /^\d+$/.test(entryParam) ? Number(entryParam) : null;
  const sourceOk = sourceParam !== null && (sources ?? []).some((s) => s.id === sourceParam && s.ok);
  const okSources = (sources ?? []).filter((s) => s.ok);
  const newest = games && games.length > 0 ? [...games].filter((g) => g.count > 0).sort((a, b) => (b.latestMs ?? 0) - (a.latestMs ?? 0))[0] ?? null : null;
  const noParams = entryParam === null && sourceParam === null;
  const rememberedOk: LastView | null =
    remembered?.kind === "game" ? remembered
    : remembered?.kind === "source" && okSources.some((s) => s.id === remembered.id) ? remembered
    : null;
  const prefSeg: RailSegment | null = pickedSeg ?? (rememberedOk ? (rememberedOk.kind === "game" ? "starlog" : "external") : null);
  /* 외부 사진이 가장 최근인 묶음 — 게임에 사진이 하나도 없고 기억도 없을 때만 훑어서 찾는다 */
  const needsAutoPick = noParams && desktop && remembered === null && games !== null && newest === null && sources !== null && okSources.length > 0 && prefSeg === null;
  const [autoPick, setAutoPick] = useState<SourceView | null | undefined>(undefined);
  useEffect(() => {
    if (!needsAutoPick || autoPick !== undefined) return;
    const api = getBridge()?.sources;
    if (!api) return;
    let alive = true;
    void (async () => {
      let best: { at: number; pick: SourceView } | null = null;
      for (const src of okSources) {
        try {
          const scan = await api.scan(src.id, null);
          for (const g of scan.groups) for (const it of g.items) {
            if (!best || it.takenAtMs > best.at) best = { at: it.takenAtMs, pick: { kind: "source", id: src.id, group: g.key } };
          }
        } catch { /* 못 읽는 폴더는 건너뛴다 */ }
      }
      if (alive) setAutoPick(best?.pick ?? null);
    })();
    return () => { alive = false; };
    // okSources는 sources에서 매번 새로 만들어진다 — 읽기 시작 조건(needsAutoPick)만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsAutoPick, autoPick]);
  const autoScanning = needsAutoPick && autoPick === undefined;

  let view: { kind: "game"; id: number } | { kind: "source"; id: string } | null = null;
  let defaultGroup: string | null = null;
  if (entryId !== null) view = { kind: "game", id: entryId };
  else if (sourceOk) view = { kind: "source", id: sourceParam! };
  else if (noParams && remembered !== undefined) {
    const firstSource = okSources[0];
    if (prefSeg === "external") {
      if (rememberedOk?.kind === "source") { view = { kind: "source", id: rememberedOk.id }; defaultGroup = rememberedOk.group; }
      else if (firstSource) view = { kind: "source", id: firstSource.id };
    } else if (prefSeg === "starlog") {
      if (rememberedOk?.kind === "game") view = { kind: "game", id: rememberedOk.id };
      else if (newest) view = { kind: "game", id: newest.entryId };
    } else if (newest) view = { kind: "game", id: newest.entryId };
    else if (autoPick) { view = { kind: "source", id: autoPick.id }; defaultGroup = autoPick.group; }
  }
  const segment: RailSegment = pickedSeg ?? urlSeg ?? (view ? (view.kind === "game" ? "starlog" : "external") : "starlog");
  const activeSource = view?.kind === "source" ? view.id : null;

  const groupKey = groupParam ?? defaultGroup;
  const scanState = useSourceScan(activeSource, groupKey);
  const groups = scanState.scan?.groups ?? null;
  const activeKind = sources?.find((s) => s.id === activeSource)?.kind ?? null;
  /* 주소에 묶음이 없으면: 폴더 종류는 그 폴더 바로 아래 사진(있으면), 아니면 첫 묶음 */
  const group = groups
    ? groups.find((g) => g.key === groupKey) ?? (activeKind === "folder" ? groups.find((g) => g.key === "") : undefined) ?? groups[0] ?? null
    : null;

  /* 지금 보는 것을 이번 실행 동안 기억한다 — 라이브러리에 갔다 와도 같은 자리가 열린다 */
  const viewKind = view?.kind ?? null;
  const viewId = view ? String(view.id) : null;
  const groupNow = group?.key ?? null;
  useEffect(() => {
    if (viewKind === "game" && viewId) writeLast({ kind: "game", id: Number(viewId) });
    else if (viewKind === "source" && viewId && groupNow !== null) writeLast({ kind: "source", id: viewId, group: groupNow });
  }, [viewKind, viewId, groupNow]);

  /* 이미 스팀에서 복사해 간 사진은 기본으로 숨긴다 */
  const [showMoved, setShowMoved] = useState(false);
  const countOf = useCallback((g: InboxGroup) => (showMoved ? g.count : g.items.filter((it) => !it.moved).length), [showMoved]);

  const steamIds = useMemo(() => (activeKind === "steam" && groups ? groups.map((g) => g.key) : []), [activeKind, groups]);
  const steamLinks = useSteamLinks(steamIds, activeKind === "steam");

  const go = useCallback((query: Record<string, string>) => {
    router.replace(`${pathname}?${new URLSearchParams(query).toString()}`);
  }, [router, pathname]);

  const gameName = view?.kind === "game"
    ? games?.find((g) => g.entryId === view.id)?.gameName ?? null
    : null;
  /* 스크린샷이 0장인 게임으로 들어온 경우(상세에서 [전체 보기]) 이름은 상세가 아니라 카드에서 가져온다 */
  const cards = useApi<{ entryId: number; displayName: string }[]>(view?.kind === "game" && gameName === null ? "/api/backlog/cards" : null);
  const title = gameName ?? cards.data?.find((c) => c.entryId === (view?.kind === "game" ? view.id : -1))?.displayName ?? "게임";

  const activeSrc = sources?.find((s) => s.id === activeSource) ?? null;

  /* main이 아니라 div — 전역 CSS가 main에 스크롤바 거터를 잡아 판넬이 라이브러리보다 6px 밀린다 */
  return (
    <div className="flex h-full w-full overflow-hidden" data-shots-page>
      <Rail
        open={railOpen}
        onOpenChange={setRailOpen}
        segment={segment}
        onSegment={chooseSegment}
        games={games}
        activeEntry={view?.kind === "game" ? view.id : null}
        sources={sources}
        activeSource={activeSource}
        groups={groups}
        activeGroup={group?.key ?? null}
        desktop={desktop}
        onSource={(id) => go({ source: id })}
        onGroup={(key) => go({ source: activeSource ?? "", group: key })}
        countOf={countOf}
        links={steamLinks.links}
      />

      <div className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {view?.kind === "game" ? (
        <StarlogPane key={view.id} entryId={view.id} gameName={title} />
      ) : view?.kind === "source" && activeSrc ? (
        <ExternalPane
          key={`${activeSrc.id}/${group?.key ?? ""}`}
          source={activeSrc}
          group={group}
          scan={scanState.scan}
          loading={scanState.loading}
          error={scanState.error}
          onRetry={() => scanState.reload(activeSrc.id)}
          onMoved={() => scanState.reload(activeSrc.id)}
          onDrop={(rels) => scanState.drop(activeSrc.id, rels)}
          link={group ? steamLinks.links[group.key] ?? null : null}
          onLink={(appid, entryId, name) => void steamLinks.setManual(appid, entryId, name)}
          showMoved={showMoved}
          onShowMoved={setShowMoved}
        />
      ) : (
        <div className="flex min-w-0 flex-1 items-center justify-center pt-16">
          {gallery.loading || (desktop && sources === null) || remembered === undefined || autoScanning ? (
            <div data-loading className="image-placeholder h-24 w-48 animate-pulse rounded-lg" />
          ) : (
            <EmptyState
              title="아직 스크린샷이 없습니다"
              hint="게임 상세의 Screenshots 구역이나 이 화면의 왼쪽에서 게임을 골라 파일을 끌어다 놓을 수 있습니다. 스팀·ShareX 폴더는 시스템에서 등록합니다."
            />
          )}
        </div>
      )}
      </div>
    </div>
  );
}

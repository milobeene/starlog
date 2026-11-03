"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useStoredState } from "@/lib/useStoredState";
import { CollapseAllButton, GameTree, useGameTree } from "@/components/library/GameTree";
import Marquee from "@/components/ui/Marquee";
import SidePanel, { PanelTitle } from "@/components/ui/SidePanel";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ExternalSource, InboxGroup } from "@/lib/desktop";
import { buildFolderTree, type FolderNode } from "@/lib/folderTree";
import type { SteamLink } from "@/lib/types";

export interface RailGame { entryId: number; gameName: string; count: number; /** 가장 최근 사진 시각(ms) — 없으면 null */ latestMs: number | null }
export type RailSegment = "starlog" | "external";

/** 라이브러리 사이드바의 게임 줄과 같은 결 — 한 줄, 같은 높이 */
const item = (active: boolean) =>
  `flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors ${
    active ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"
  }`;
const COUNT = "num shrink-0 text-[11px] text-white/30";

export default function Rail({
  open,
  onOpenChange,
  segment,
  onSegment,
  games,
  activeEntry,
  sources,
  activeSource,
  groups,
  activeGroup,
  onSource,
  onGroup,
  desktop,
  countOf,
  links,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  segment: RailSegment;
  onSegment: (s: RailSegment) => void;
  games: RailGame[] | null;
  activeEntry: number | null;
  sources: ExternalSource[] | null;
  activeSource: string | null;
  /** 열려 있는 폴더의 묶음 (아직 읽는 중이면 null) */
  groups: InboxGroup[] | null;
  activeGroup: string | null;
  onSource: (id: string) => void;
  onGroup: (key: string) => void;
  desktop: boolean;
  /** 묶음의 보이는 개수 (옮긴 것을 숨기면 그만큼 빠진다) */
  countOf: (g: InboxGroup) => number;
  /** 스팀 appid → 연결된 게임 */
  links: Record<string, SteamLink>;
}) {
  /* 라이브러리 사이드바와 같은 목록 — 게임 전부, 같은 태그 묶음. 스크린샷 수는 줄 오른쪽에 흐리게만 얹는다 */
  const tree = useGameTree();
  const counts = useMemo(() => new Map((games ?? []).map((g) => [g.entryId, g.count])), [games]);
  /* 기본은 라이브러리와 같은 태그 묶음. [최근]은 묶음 없이 사진이 있는 게임만 최신 사진 순 — 방금 찍은 게임을 바로 찾는 길 */
  const [mode, setMode] = useStoredState<"group" | "recent">("starlog.shots.railMode", "group", ["group", "recent"]);
  const recent = mode === "recent";
  const recentItems = useMemo(() => {
    const latest = new Map((games ?? []).map((g) => [g.entryId, g.latestMs ?? 0]));
    return (tree.names ?? [])
      .filter((n) => (counts.get(n.entryId) ?? 0) > 0)
      .sort((a, b) => (latest.get(b.entryId) ?? 0) - (latest.get(a.entryId) ?? 0) || a.displayName.localeCompare(b.displayName, "ko"));
  }, [tree.names, games, counts]);
  const total = useMemo(() => (games ?? []).reduce((n, g) => n + g.count, 0), [games]);

  /* 폰에서는 고르면 드로어를 닫는다 — 안 그러면 목록이 화면을 덮은 채로 남는다 */
  const closeAfter = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => { fn(...a); onOpenChange(false); };

  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      openLabel="목록"
      ariaLabel="스크린샷 목록"
      dataAttr={{ "data-rail": "" }}
      header={
        <>
          <PanelTitle count={total}>Screenshots</PanelTitle>
          {/* 라이브러리 사이드바와 같은 자리·글씨 */}
          {segment === "starlog" && (
            <button
              type="button"
              data-rail-sort
              aria-pressed={recent}
              onClick={() => setMode(recent ? "group" : "recent")}
              title={recent ? "최근 사진순 — 누르면 태그 묶음" : "누르면 최근 사진순"}
              className={`shrink-0 text-[10px] tracking-widest uppercase transition-colors hover:text-white ${recent ? "text-white" : "text-white/35"}`}
            >
              최근
            </button>
          )}
          {segment === "starlog" && !recent && <CollapseAllButton tree={tree} />}
        </>
      }
      footer={
        /* 라이브러리 사이드바 바닥의 [Add Game +][카메라]와 같은 크기·비율 — 넓은 쪽은 폴더 등록, 작은 쪽은 라이브러리로 */
        <div className="flex shrink-0 gap-2 border-t border-white/10 p-3">
          {desktop && (
            <Link
              href="/system?tab=settings"
              onClick={() => onOpenChange(false)}
              className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-md border border-white/15 py-2.5 text-sm font-medium whitespace-nowrap transition-all hover:bg-white hover:text-black"
            >
              폴더 등록 <span className="text-lg leading-none">+</span>
            </Link>
          )}
          <Link
            href="/library"
            onClick={() => onOpenChange(false)}
            aria-label="라이브러리로"
            title="라이브러리로"
            data-rail-back
            className={`flex shrink-0 items-center justify-center rounded-md border border-white/15 px-3.5 transition-all hover:bg-white hover:text-black ${desktop ? "" : "flex-1 py-2.5"}`}
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
          </Link>
        </div>
      }
    >
      {/* 둘 중 하나만 보인다 — 외부 폴더가 긴 게임 목록 아래로 밀려 안 보이던 것 */}
      <div role="tablist" aria-label="목록 종류" className="sticky top-0 z-10 mb-1.5 flex gap-0.5 rounded-md border border-white/10 bg-black/30 p-0.5 backdrop-blur-md">
        {(["starlog", "external"] as const).map((seg) => (
          <button
            key={seg}
            type="button"
            role="tab"
            aria-selected={segment === seg}
            data-rail-segment={seg}
            onClick={() => onSegment(seg)}
            className={`flex-1 rounded px-2 py-1.5 text-[11px] font-semibold tracking-widest uppercase transition-colors ${
              segment === seg ? "bg-white/15 text-white" : "text-white/45 hover:text-white"
            }`}
          >
            {seg === "starlog" ? "STARLOG" : "외부 폴더"}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        {segment === "starlog" ? (
        <section aria-label="STARLOG">
          {recent && !tree.loading && recentItems.length === 0 && (
            <p className="px-2 py-2 text-xs text-white/30">스크린샷이 있는 게임이 없습니다.</p>
          )}
          <GameTree
            tree={tree}
            activeId={activeEntry === null ? undefined : String(activeEntry)}
            hrefOf={(id) => `/screenshots?entry=${id}`}
            replace
            onNavigate={() => onOpenChange(false)}
            countOf={(id) => counts.get(id) ?? 0}
            /* 라이브러리는 안 해 본 게임을 흐리게, 여기는 사진 없는 게임을 흐리게 — 같은 모양, 조건만 다르다 */
            dimmed={(id) => (counts.get(id) ?? 0) === 0}
            flatItems={recent ? recentItems : undefined}
          />
        </section>
        ) : (
        <section aria-label="외부 폴더">
          {!desktop ? (
            <p className="px-2 py-2 text-xs text-white/30">데스크탑 앱에서만 쓸 수 있습니다.</p>
          ) : sources === null ? (
            <div className="p-2"><Skeleton className="h-6 w-full" /></div>
          ) : sources.length === 0 ? (
            <p className="px-2 py-2 text-xs leading-relaxed text-white/30">
              등록한 폴더가 없습니다. 아래 [폴더 등록]에서 스팀·ShareX 폴더를 추가할 수 있습니다.
            </p>
          ) : (
            <ul className="mt-1 flex flex-col gap-0.5">
              {/* 스팀은 늘 마지막 — 메인도 그렇게 주지만 화면에서도 한 번 더 (안정 분할이라 등록 순서는 유지) */}
              {[...sources.filter((x) => x.kind !== "steam"), ...sources.filter((x) => x.kind === "steam")].map((s) => {
                const open = s.id === activeSource;
                const flat = open && (groups === null || groups.length <= 1 || (s.kind === "folder" && activeGroup === ""));
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-rail-source={s.id}
                      aria-current={open || undefined}
                      disabled={!s.ok}
                      title={s.ok ? s.path : `${s.path} — ${s.reason}`}
                      onClick={() => onSource(s.id)}
                      className={`${item(flat)} disabled:opacity-30`}
                    >
                      <Marquee>{s.name}</Marquee>
                      <span className="shrink-0 text-[10px] tracking-widest text-white/30 uppercase">{s.kind === "steam" ? "Steam" : "Folder"}</span>
                    </button>
                    {open && groups && groups.length > 1 && (
                      s.kind === "steam" ? (
                        <ul className="mt-0.5 mb-1 ml-3 flex flex-col gap-0.5 border-l border-white/10 pl-2">
                          {groups.map((g) => {
                            /* 연결된 게임이 있으면 그 이름이 줄의 이름이다 — 두 줄이 되면 높이가 들쭉날쭉하다 */
                            const linked = links[g.key]?.entryName ?? null;
                            return (
                              <li key={g.key}>
                                <button
                                  type="button"
                                  data-rail-group={g.key}
                                  aria-current={g.key === activeGroup || undefined}
                                  onClick={closeAfter(() => onGroup(g.key))}
                                  title={linked ? undefined : "복사할 때 어느 게임으로 보낼지 고를 수 있습니다"}
                                  className={item(g.key === activeGroup)}
                                >
                                  <Marquee>{linked ?? g.title}</Marquee>
                                  <span className={COUNT}>{countOf(g)}</span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <FolderTree groups={groups} activeGroup={activeGroup} onGroup={closeAfter(onGroup)} countOf={countOf} />
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        )}
      </div>
    </SidePanel>
  );
}

/** 폴더 종류의 하위 폴더 트리 — 사진이 바로 들어 있는 폴더만, 사진 없는 중간 폴더는 한 칸으로 접힌다 */
function FolderTree({
  groups,
  activeGroup,
  onGroup,
  countOf,
}: {
  groups: InboxGroup[];
  activeGroup: string | null;
  onGroup: (key: string) => void;
  countOf: (g: InboxGroup) => number;
}) {
  const tree = useMemo(() => buildFolderTree(groups.map((g) => ({ key: g.key, count: countOf(g) }))), [groups, countOf]);
  const render = (nodes: FolderNode[], depth: number): React.ReactNode => (
    <ul className={`flex flex-col gap-0.5 ${depth === 0 ? "mt-0.5 mb-1 ml-3 border-l border-white/10 pl-2" : "ml-3 border-l border-white/10 pl-2"}`}>
      {nodes.map((n) => (
        <li key={n.key}>
          <button type="button" data-rail-group={n.key} aria-current={n.key === activeGroup || undefined} onClick={() => onGroup(n.key)} title={n.key} className={item(n.key === activeGroup)}>
            <Marquee>{n.title}</Marquee>
            <span className={COUNT}>{n.count}</span>
          </button>
          {n.children.length > 0 && render(n.children, depth + 1)}
        </li>
      ))}
    </ul>
  );
  return <>{render(tree.nodes, 0)}</>;
}

"use client";

import { toneOf } from "@/lib/tagColors";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/useApi";
import { Skeleton } from "@/components/ui/Skeleton";
import { coverSrc } from "@/lib/cover";
import type { BacklogCard, BacklogName, FacetsResponse } from "@/lib/types";

/** 태그 없는 게임을 담는 그룹 키. 실제 태그 이름과 겹치지 않게 화면 문구와 분리해 둔다 */
export const UNTAGGED = "\u0000untagged";

/**
 * 태그로 묶은 전체 게임 목록의 데이터·접힘 상태 — 라이브러리 사이드바와 스크린샷 레일이 **같은 것**을 쓴다.
 * 둘이 따로 자라면 묶음 순서·줄 모양·흐림 규칙이 어긋난다 (레일을 처음 만들 때 실제로 그랬다).
 * 머리의 [모두 접기]가 판넬 머리에 있어 접힘 상태는 이 훅이 들고 부모가 둘 다에 나눠 준다.
 *
 * 이름은 전용 엔드포인트(`/api/backlog/names`)로, 썸네일과 태그는 목록 API로 따로 받는다.
 * 썸네일은 **있으면 좋은 것**이라 늦게 도착해도 이름 목록이 먼저 뜨는 편이 낫다.
 *
 * **태그로 묶는다** (design-request.md §3-1). 태그가 항목당 하나라 한 게임은 한 그룹에만 든다 —
 * 중복이 없어서 "이동용 목록"으로서 스캔이 깨지지 않는다.
 * 그룹 헤더는 일부러 얇다. 이건 필터 UI가 아니라 **목록에 결을 주는 장치**다 (필터는 FilterBox 담당)
 */
export function useGameTree() {
  const names = useApi<BacklogName[]>("/api/backlog/names");
  /*
   * ⚠️ FolderView와 같은 이유로 **전량**이다 (v1.1.2). 여기가 잘리면 `tagById`에
   * 항목이 없어 `?? null`로 떨어지고, 멀쩡히 태그가 있는 게임이 "태그 없음"에 담긴다
   */
  const covers = useApi<BacklogCard[]>("/api/backlog/cards");
  /** 태그 순서를 받으려고 파셋도 받는다 — 사용자가 프로필에서 정한 순서다 (v1.1) */
  const facets = useApi<FacetsResponse>("/api/backlog/facets");
  /* useMemo 의존성은 응답 객체의 멤버 접근이 아니라 꺼낸 값으로 둔다 */
  const nameList = names.data;
  const cardList = covers.data;
  const facetTags = facets.data?.tags;

  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const coverById = useMemo(() => {
    const map = new Map<number, string | null>();
    for (const card of cardList ?? []) {
      map.set(card.entryId, coverSrc(card.coverUrl, card.coverImageId, "t_thumb"));
    }
    return map;
  }, [cardList]);

  const tagById = useMemo(() => {
    const map = new Map<number, string | null>();
    for (const card of cardList ?? []) map.set(card.entryId, card.tag);
    return map;
  }, [cardList]);

  /*
   * 제목 색을 상태로 가른다 (v1.1.3, 사용자 지정).
   * **아직 손 안 댄 것(백로그·위시리스트)만 흐리게** 두고 나머지는 흰 글씨다 —
   * 전부 흐리면 목록이 통째로 배경처럼 읽혀서 "내가 한 게임"이 눈에 안 들어온다
   */
  const statusById = useMemo(() => {
    const map = new Map<number, string>();
    for (const card of cardList ?? []) map.set(card.entryId, card.status);
    return map;
  }, [cardList]);

  /*
   * 태그별로 묶는다. **정렬은 항상 이름순** — 그룹 안에서도, 그룹 자체도 (다른 정렬 옵션 없음).
   * names가 이미 이름순으로 오므로 그룹 안은 순서를 그대로 쓰면 된다.
   *
   * 태그 없는 게임은 맨 아래 한 덩어리로 몬다. 실데이터는 태그 안 붙은 항목이 더 많아서
   * 이 그룹이 없으면 게임이 사라져 보인다.
   *
   * ⚠️ **태그가 도착하기 전에는 그리지 않는다** (v1.2, 사용자 요청).
   * 예전엔 목록을 먼저 띄우고 태그가 오면 재배치했는데, **전부 '태그 없음'으로 한 번
   * 그려졌다가 흩어지는 게** 로딩이 아니라 고장으로 보였다. 스켈레톤이 낫다
   */
  const groups = useMemo(() => {
    const buckets = new Map<string, BacklogName[]>();
    for (const entry of nameList ?? []) {
      const tag = tagById.get(entry.entryId) ?? null;
      const key = tag ?? UNTAGGED;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(entry);
    }

    /*
     * ⚠️ **파셋이 준 순서를 따른다** (v1.1). 이름순으로 정렬하면 프로필의 사전에서
     * 끌어 옮긴 순서가 무시되고, 같은 목록이 화면마다 다르게 보인다.
     * 파셋에 없는 태그(도착 전)는 뒤에 이름순으로 붙인다
     */
    const rank = new Map((facetTags ?? []).map((tag, index) => [tag.name, index]));
    const tagged = [...buckets.keys()]
      .filter((key) => key !== UNTAGGED)
      .sort((a, b) => {
        const ra = rank.get(a);
        const rb = rank.get(b);
        if (ra != null && rb != null) return ra - rb;
        if (ra != null) return -1;
        if (rb != null) return 1;
        return a.localeCompare(b, "ko");
      });

    /*
     * ⚠️ **'태그 없음'은 비어 있어도 항상 마지막에 둔다** (2026-08-29, 사용자 요청).
     * 여기가 드롭 대상이기 때문이다 — 태그를 떼려면 놓을 자리가 있어야 하는데,
     * 항목이 0이라고 사라지면 마지막 하나를 뗀 순간 뗄 곳이 없어진다
     */
    return [...tagged, UNTAGGED].map((key) => ({
      key,
      items: buckets.get(key) ?? [],
    }));
  }, [nameList, tagById, facetTags]);

  const allCollapsed = groups.length > 0 && collapsed.size >= groups.length;
  const toggleAll = () =>
    setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.key)));
  const toggleGroup = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return {
    total: nameList?.length ?? null,
    names: nameList,
    // 태그(covers)까지 와야 그린다 — 하나라도 없으면 스켈레톤
    loading: names.loading || covers.loading || !covers.data,
    groups,
    facetTags,
    coverById,
    tagById,
    statusById,
    collapsed,
    allCollapsed,
    toggleAll,
    toggleGroup,
  };
}

export type GameTreeState = ReturnType<typeof useGameTree>;

/** 판넬 머리 오른쪽의 [모두 접기 / 모두 펴기] — 한 번에 접기·펴기 (2026-08-29). 전부 접혀 있으면 다음 누름은 펴기다 */
export function CollapseAllButton({ tree }: { tree: GameTreeState }) {
  if (tree.groups.length === 0) return null;
  return (
    <button
      onClick={tree.toggleAll}
      className="shrink-0 text-[10px] tracking-widest text-white/35 uppercase transition-colors hover:text-white"
    >
      {tree.allCollapsed ? "모두 펴기" : "모두 접기"}
    </button>
  );
}

/**
 * 태그 그룹 + 게임 줄. 줄을 눌렀을 때 어디로 가는지는 부모가 정한다 (`hrefOf`).
 * `onMoveToTag`가 있을 때만 줄을 끌어 다른 태그로 옮길 수 있다 (라이브러리 전용)
 */
export function GameTree({
  tree,
  activeId,
  hrefOf,
  replace,
  onNavigate,
  onMoveToTag,
  countOf,
  dimmed,
  flatItems,
}: {
  tree: GameTreeState;
  activeId: string | undefined;
  hrefOf: (entryId: number) => string;
  replace?: boolean;
  /** 줄을 눌렀을 때 — 폰 드로어를 닫는 용도 */
  onNavigate?: () => void;
  onMoveToTag?: (entryId: number, tagKey: string) => void;
  /** 줄 오른쪽에 흐리게 붙는 숫자 (0이면 안 그린다) */
  countOf?: (entryId: number) => number;
  /** 흐리게 둘 줄. 없으면 라이브러리 규칙(아직 손 안 댄 백로그·위시리스트) */
  dimmed?: (entryId: number) => boolean;
  /** 주면 태그 묶음 없이 이 순서 그대로 한 줄 목록으로 그린다 (스크린샷 레일의 최근순) */
  flatItems?: BacklogName[];
}) {
  const { groups, facetTags, coverById, statusById, collapsed, toggleGroup } = tree;
  /** 드래그가 얹혀 있는 그룹. 놓을 자리를 눈에 보이게 한다 */
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  if (tree.loading) {
    return (
      <div className="flex flex-col gap-2 p-2">
        {Array.from({ length: 12 }, (_, index) => (
          <Skeleton key={index} className="h-6 w-full" />
        ))}
      </div>
    );
  }

  const renderRow = (entry: BacklogName) => {
    const active = String(entry.entryId) === activeId;
    const thumb = coverById.get(entry.entryId);
    const status = statusById.get(entry.entryId);
    const untouched = dimmed ? dimmed(entry.entryId) : status === "BACKLOG" || status === "WISHLIST";
    const count = countOf?.(entry.entryId) ?? 0;
    return (
      <li key={entry.entryId}>
        <Link
          /*
            끌어서 다른 태그로 옮긴다. Link라 기본 드래그가 주소를
            실어 보내는데, 우리 키를 하나 더 얹어 그걸 읽는다
          */
          draggable={onMoveToTag ? true : undefined}
          onDragStart={
            onMoveToTag
              ? (e) => e.dataTransfer.setData("text/entry-id", String(entry.entryId))
              : undefined
          }
          href={hrefOf(entry.entryId)}
          replace={replace}
          onClick={onNavigate}
          data-tree-game={entry.entryId}
          aria-current={active || undefined}
          className={`flex items-center gap-2.5 rounded px-2 py-1.5 text-sm transition-colors ${
            active
              ? "bg-white/10 text-white"
              : untouched
                ? "text-white/45 hover:bg-white/5 hover:text-white"
                : "text-white/90 hover:bg-white/5 hover:text-white"
          }`}
          title={entry.displayName}
        >
          {thumb ? (
            <img
              src={thumb}
              alt=""
              loading="lazy"
              className="h-5 w-5 shrink-0 rounded-[3px] object-cover"
            />
          ) : (
            <span className="image-placeholder h-5 w-5 shrink-0 rounded-[3px]" />
          )}
          <span className="min-w-0 flex-1 truncate">{entry.displayName}</span>
          {count > 0 && <span className="num shrink-0 text-[11px] text-white/30">{count}</span>}
        </Link>
      </li>
    );
  };

  if (flatItems) {
    return <ul className="flex flex-col gap-0.5">{flatItems.map(renderRow)}</ul>;
  }

  return (
    <div className="flex flex-col gap-1">
      {groups.map((group) => {
        const isOpen = !collapsed.has(group.key);
        const label = group.key === UNTAGGED ? "태그 없음" : group.key;
        /* 파셋이 색을 준다. '태그 없음'과 아직 안 온 태그는 중립 */
        const tone = toneOf((facetTags ?? []).find((t) => t.name === group.key)?.color);
        return (
          <section
            key={group.key}
            /*
              ⚠️ **그룹 전체가 드롭 영역이다** (v1.2). 헤더 줄에만 받으면
              펼쳐진 게임 목록 위에 놓았을 때 아무 일도 안 일어나 — 사용자 눈에는
              "그 태그 안에 놓았는데" 실패한 것으로 보인다
            */
            onDragOver={
              onMoveToTag
                ? (e) => {
                    e.preventDefault();
                    setDropTarget(group.key);
                  }
                : undefined
            }
            onDragLeave={
              onMoveToTag
                ? (e) => {
                    // 자식으로 옮겨가는 것도 leave로 온다 — 진짜로 밖으로 나갔을 때만 끈다
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropTarget((t) => (t === group.key ? null : t));
                    }
                  }
                : undefined
            }
            onDrop={
              onMoveToTag
                ? (e) => {
                    e.preventDefault();
                    setDropTarget(null);
                    const id = Number(e.dataTransfer.getData("text/entry-id"));
                    if (id) onMoveToTag(id, group.key);
                  }
                : undefined
            }
            className={`rounded-md transition-colors ${
              dropTarget === group.key ? "bg-white/[0.07]" : ""
            }`}
          >
            {/*
              헤더를 버튼으로 두되 생김새는 라벨에 가깝게 — 얇은 글씨 + 개수.
              필터처럼 보이면 사용자가 여기서 걸러질 거라 기대하는데, 그건 FilterBox의 몫이다
            */}
            <button
              onClick={() => toggleGroup(group.key)}
              data-tree-group={group.key === UNTAGGED ? "" : group.key}
              /*
                태그 줄에 흐린 배경을 깐다 (v1.2). 게임 목록과 같은 무게로 흐르니까
                **어디가 그룹 머리인지 눈에 안 걸렸다** — 배경 한 겹이 결을 만든다
              */
              /* 색은 인라인이다 — Tailwind는 런타임 값으로 클래스를 못 만든다 */
              style={
                dropTarget === group.key
                  ? undefined
                  : /*
                    ⚠️ **글씨는 흰색이다** (v1.2, 사용자 지정). 색으로 쓰면 태그마다
                    밝기가 달라 어떤 줄은 잘 읽히고 어떤 줄은 안 읽힌다 —
                    색은 배경 한 겹으로만 말하고 글씨는 어디서나 같은 무게로 둔다
                  */
                    { background: tone.dim, borderColor: tone.dim }
              }
              className={`flex w-full items-center gap-2 rounded-md border px-2 py-2 text-xs font-semibold tracking-widest uppercase transition-colors ${
                dropTarget === group.key
                  ? "border-white/30 bg-white/15 text-white ring-1 ring-white/30"
                  : "border-transparent text-white/90 hover:brightness-125"
              }`}
            >
              <span
                className={`text-[10px] transition-transform ${isOpen ? "rotate-90" : ""}`}
                aria-hidden
              >
                ▶
              </span>
              <span className="truncate">{label}</span>
              <span className="num font-normal text-white/30">{group.items.length}</span>
            </button>

            {isOpen && (
              /* 태그 줄과의 사이도 항목 사이와 같게 (v1.1.3) — 첫 게임만 붙어 있었다 */
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {group.items.map(renderRow)}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

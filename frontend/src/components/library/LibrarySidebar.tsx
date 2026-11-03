"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { invalidateQueries } from "@/lib/useApi";
import { api, errorMessage } from "@/lib/api";
import { reportTagMoveFailure } from "@/lib/tasks";
import SidePanel from "@/components/ui/SidePanel";
import { useDragAutoScroll } from "@/components/library/useDragAutoScroll";
import { CollapseAllButton, GameTree, UNTAGGED, useGameTree } from "@/components/library/GameTree";

/**
 * 전체 게임 목록 — 이름순, 페이징 없음. 필터는 여기 없다 (툴바의 필터 박스가 전부 맡는다).
 * 태그 묶음·줄 모양은 스크린샷 레일과 공유하는 `GameTree`가 그린다. 여기는 드로어·태그 옮기기·바닥 버튼만 맡는다
 */
export default function LibrarySidebar() {
  const tree = useGameTree();
  const { tagById } = tree;
  // 상세 경로가 `/library/detail?entry=57`로 바뀌었다 (정적 내보내기 때문)
  const currentId = useSearchParams().get("entry") ?? undefined;

  /*
   * 드로어 열림 (lg 미만에서만 의미가 있다).
   *
   * 게임을 고르면 닫아야 한다 — 안 그러면 목록이 상세를 덮은 채로 남는다.
   * currentId를 key처럼 써서 **바뀔 때만** 닫는다: 렌더마다 setState를 부르면 무한 루프다
   */
  const [open, setOpen] = useState(false);
  const [openedFor, setOpenedFor] = useState(currentId);
  if (openedFor !== currentId) {
    setOpenedFor(currentId);
    if (open) setOpen(false);
  }


  /**
   * 게임을 태그로 옮긴다 (2026-08-29).
   *
   * ⚠️ **`tagById` 아래에 둔다.** 위에 두면 아직 선언 전인 const를 클로저가 잡아서
   * React Compiler가 아래 useMemo들의 메모를 못 지킨다 ("Existing memoization could not be preserved")
   *
   * ⚠️ **놓은 뒤 둘 다 새로 받는다.** 사이드바는 `names`와 `covers` 두 응답을 겹쳐 쓰는데
   * (태그가 covers에서 온다) 하나만 갱신하면 목록과 그룹이 어긋난 채로 남는다
   */
  const moveToTag = async (entryId: number, tagKey: string) => {
    /*
     * ⚠️ **원래 있던 태그면 아무것도 안 한다** (v1.2). 예전엔 같은 자리에 놓아도
     * 요청이 나가고 목록이 새로 그려져서, 안 바뀐 화면이 한 번 깜빡였다
     */
    const current = tagById.get(entryId) ?? null;
    const next = tagKey === UNTAGGED ? null : tagKey;
    if (current === next) return;

    // 엔드포인트가 **이름**을 받는다(다이얼로그와 같은 길). null이면 태그가 벗겨진다
    try {
      await api.put(`/api/backlog/${entryId}/tag`, {
        name: tagKey === UNTAGGED ? null : tagKey,
      });
    } catch (caught) {
      reportTagMoveFailure(errorMessage(caught, "잠시 후 다시 시도해 주세요."));
      return;
    }
    /*
     * ⚠️ **화면 전체를 무를 수 있다.** 예전엔 사이드바의 세 응답만 다시 받아서
     * **폴더 탭은 옛 상태로 남았다** — 반대도 마찬가지였다.
     * `invalidateQueries`는 useApi로 받은 모든 것을 무르므로 어느 쪽에서 놓든 둘 다 맞는다
     */
    invalidateQueries();
  };

  /* 끌고 있을 때 목록이 가장자리에서 저절로 밀린다 */
  const listRef = useRef<HTMLDivElement>(null);
  useDragAutoScroll(listRef);

  return (
    <SidePanel
      open={open}
      onOpenChange={setOpen}
      openLabel="목록"
      listRef={listRef}
      header={
        <>
        <h3 className="flex-1 text-[10px] tracking-widest text-white/40 uppercase">
          All Games {tree.total != null && <span className="num text-white/25">({tree.total})</span>}
        </h3>
        <CollapseAllButton tree={tree} />
        </>
      }
      footer={
      <div className="flex shrink-0 gap-2 border-t border-white/10 p-3">
        <Link
          href="/add"
          className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-md border border-white/15 py-2.5 text-sm font-medium whitespace-nowrap transition-all hover:bg-white hover:text-black"
        >
          Add Game <span className="text-lg leading-none">+</span>
        </Link>
        {/* 글자 없이 아이콘만 — 드로어 폭(16rem)에서 Add Game과 나란히 두려는 것. 같은 줄이라 높이는 늘어나 맞는다 */}
        {/* 스크린샷 화면 — STARLOG 게임과 스팀·ShareX 같은 외부 폴더를 한 곳에서 */}
        <Link
          href="/screenshots"
          onClick={() => setOpen(false)}   // 드로어가 열려 있었다면 화면이 가려지지 않게
          aria-label="스크린샷"
          title="스크린샷"
          className="flex shrink-0 items-center justify-center rounded-md border border-white/15 px-3.5 transition-all hover:bg-white hover:text-black"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M3 7a2 2 0 012-2h2.5l1.2-1.5h6.6L16.5 5H19a2 2 0 012 2v11a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
            <circle cx="12" cy="12.5" r="3.5" strokeWidth="1.75" />
          </svg>
        </Link>
      </div>
      }
    >
        <GameTree
          tree={tree}
          activeId={currentId}
          hrefOf={(id) => `/library/detail?entry=${id}`}
          onMoveToTag={moveToTag}
        />
    </SidePanel>
  );
}

import { useDashboardMotion } from "../hooks/useDashboardMotion";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type MutableRefObject,
} from "react";
import { PROJECT_CARD_COMPACT_LIMIT } from "../app/constants";
import { SlidingFace } from "./SlidingFace";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";

type Props = {
  children: ReactNode;
  upper: ReactNode;
  actions: ReactNode;
  summary: ReactNode;
  total: number;
  revealHiddenProjects?: () => void;
  wishes: number;
  transfer?: { toWishlist: boolean; active: boolean };
  inbox: boolean;
  open: boolean;
  expanded: boolean;
  running: boolean;
  hideToday: boolean;
  showMenu: (wishlist: boolean, x: number, y: number, opener: HTMLElement) => void;
  toggleOpen: () => void;
  select: (inbox: boolean) => void;
  expand: (all: boolean) => void;
  scrollRef: MutableRefObject<HTMLDivElement | null>;
};

export function DashboardList({
  children,
  upper,
  actions,
  summary,
  total,
  revealHiddenProjects,
  wishes,
  inbox,
  open,
  expanded,
  running,
  hideToday,
  transfer,
  toggleOpen,
  select,
  expand,
  scrollRef,
  showMenu,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const captureFilter = useDashboardMotion(root, scrollRef, hideToday, compact, open, inbox);
  const [range, setRange] = useState("");
  const [pastTop, setPastTop] = useState(false);
  const showBar = open && !inbox && total > PROJECT_CARD_COMPACT_LIMIT;
  const lostFocus = useRef(false);
  const focusTab = () =>
    root.current
      ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      ?.focus({ preventScroll: true });

  function top() {
    setCompact(false);
    setPastTop(false);
    scrollRef.current?.scrollTo({ top: 0, behavior: "instant" });
  }

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setCompact(false);
    setPastTop(false);
  }, [inbox, open, scrollRef]);

  useLayoutEffect(() => {
    if (!showBar && lostFocus.current) {
      lostFocus.current = false;
      focusTab();
    }
  }, [showBar]);

  useEffect(() => {
    const area = scrollRef.current!;
    const deck = root.current!;
    const wheel = (event: WheelEvent) => {
      if (
        !open ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        Math.abs(event.deltaY) <= Math.abs(event.deltaX) ||
        document.querySelector(".modalBackdrop,.expandedTimerBackdrop")
      )
        return;
      if (event.deltaY < 0 && area.scrollTop === 0) setCompact(false);
      if (event.deltaY > 0 && area.scrollHeight > area.clientHeight && !deck.querySelector(".victoryInput")) setCompact(true);
      if (!area.contains(event.target as Node) && getComputedStyle(area).overflowY === "auto") {
        event.preventDefault();
        area.scrollTop += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      }
    };
    const viewport = deck.closest<HTMLElement>(".dashboardViewport") ?? deck;
    viewport.addEventListener("wheel", wheel, { passive: false });
    return () => viewport.removeEventListener("wheel", wheel);
  }, [open, scrollRef]);

  // On a timer transition the toolbar can briefly reflow before focus moves.
  // Keep the end anchored only if the user was there before that render.
  const atEnd = useRef(false);
  useLayoutEffect(() => {
    if (!atEnd.current) return;
    const area = scrollRef.current!;
    area.scrollTop = area.scrollHeight;
    const frame = requestAnimationFrame(() => {
      if (atEnd.current) area.scrollTop = area.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [running, scrollRef]);

  useEffect(() => {
    if (!showBar) return;
    const area = scrollRef.current!;
    // Match the approved mock: a sliver at either end is not a readable row.
    const visibleFraction = 0.42;
    const visible = new Set<Element>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.intersectionRect.height > entry.boundingClientRect.height * visibleFraction)
            visible.add(entry.target);
          else visible.delete(entry.target);
        }
        const indexes = Array.from(visible, (el) => Number(el.getAttribute("aria-posinset")));
        setRange(
          indexes.length
            ? Math.min(...indexes) + "–" + Math.max(...indexes) + " / " + total + "件"
            : total + "件",
        );
      },
      { root: area, threshold: [0, visibleFraction] },
    );
    const watch = () => {
      observer.disconnect();
      visible.clear();
      area.querySelectorAll(".nextStepCard").forEach((row) => observer.observe(row));
    };
    watch();
    const changes = new MutationObserver(watch);
    const grid = area.querySelector(".projectGrid");
    if (grid) changes.observe(grid, { childList: true });
    return () => {
      observer.disconnect();
      changes.disconnect();
    };
  }, [scrollRef, showBar, total, expanded]);

  return (
    <div className="dashboardList" ref={root} data-compact={compact} data-inbox={inbox}>
      <div className="dashboardUpper">{upper}</div>
      <div className="listToolbar" data-inbox-header={inbox ? "" : undefined}>
        <button
          id="listToggle"
          type="button"
          className="disclosure"
          aria-label="一覧を開閉"
          aria-describedby={inbox && !open ? "wishlist-group-summary" : undefined}
          aria-controls="list"
          aria-expanded={open}
          onClick={toggleOpen}
          {...tip("一覧を開閉")}
        >
          <UiIcon name={open ? "chevronDown" : "chevronRight"} size={16} />
        </button>
        <div className="sourceTabs" role="tablist" aria-label="候補の一覧">
          {["次の一手", "やりたいこと"].map((label, i) => {
            const count = i ? wishes : total;
            const active = !!i === inbox;
            const dropTarget = transfer?.toWishlist === !!i;
            return (
              <button
                type="button"
                key={label}
                className={i ? "wishlistTab" : "projectsTab"}
                data-transfer={dropTarget ? (transfer.active ? "active" : "target") : undefined}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  showMenu(!!i, event.clientX, event.clientY, event.currentTarget);
                }}
                aria-controls="list"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                aria-label={label + " " + count + "件"}
                onClick={() => {
                  if (!active || !open) select(!!i);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    showMenu(!!i, rect.left, rect.bottom, event.currentTarget);
                    return;
                  }
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  select(!inbox);
                  requestAnimationFrame(focusTab);
                }}
              >
                {active && <SlidingFace className="sourceTabFace" layoutId="source-tab-face" />}
                <span className="sourceTabLabel">{label}</span>
                <span className="disclosureCount">{count}</span>
                {dropTarget && (
                  <span className="tabDropHint">
                    <UiIcon name={i ? "back" : "add"} size={16} />
                    {i ? "やりたいことへ戻す" : "次の一手にする"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {inbox && !open && summary}
        <div className="disclosureHeaderActions" onClickCapture={event => {
          if ((event.target as Element).closest(".hideToday")) captureFilter();
        }}>{actions}</div>
      </div>
      <div
        className="mainScrollArea app-scrollbar"
        id="list"
        ref={scrollRef}
        role="tabpanel"
        aria-label={inbox ? "やりたいこと" : "次の一手"}
        onScroll={(event) => {
          const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
          const down = scrollTop > 0;
          atEnd.current = down && scrollHeight - scrollTop - clientHeight <= 1;
          setPastTop(down);
          if (down && !root.current?.querySelector(".victoryInput")) setCompact(true);
          else if (pastTop && event.currentTarget.scrollHeight > event.currentTarget.clientHeight)
            setCompact(false);
        }}
      >
        {open && !inbox && revealHiddenProjects && (
          <button
            className="showHidden"
            type="button"
            aria-controls="list"
            aria-description="今日の3件を隠す設定をオフにします"
            onClick={() => {
              captureFilter();
              root.current?.querySelector<HTMLButtonElement>(".hideToday")?.focus({ preventScroll: true });
              revealHiddenProjects();
            }}
          >
            <UiIcon name="chevronDown" size={16} />
            すべて今日の3件に入っています。
          </button>
        )}
        {children}
      </div>
      {showBar && (
        <div
          className="nextStepCardControls"
          onFocus={() => {
            lostFocus.current = true;
          }}
          onBlur={() => {
            lostFocus.current = false;
          }}
        >
          <span>{range}</span>
          <button
            id="rangeButton"
            type="button"
            aria-expanded={expanded}
            aria-controls="list"
            onClick={() => {
              expand(!expanded);
              top();
              if (!expanded) setCompact(true);
            }}
          >
            <UiIcon name="chevronDown" size={16} />
            {expanded ? "折りたたむ" : "残り" + (total - PROJECT_CARD_COMPACT_LIMIT) + "件を表示"}
          </button>
          {pastTop && (
            <button
              type="button"
              onClick={() => {
                top();
                focusTab();
              }}
            >
              先頭に戻る
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import { motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { TodayPickerDialogProps } from "./todayPickerTypes";
import { ProjectIcon } from "./ProjectIcon";
import { SlidingFace } from "./SlidingFace";
import { UiIcon } from "./UiIcon";
import { tip } from "../tooltip/tooltip";

type Filters = Pick<
  TodayPickerDialogProps,
  "todayPickerPills" | "todayPickerFilter" | "setTodayPickerFilter"
> &
  Pick<TodayPickerDialogProps["rows"], "projectsById">;

export function TodayPickerFilters({
  todayPickerPills: pills,
  todayPickerFilter: filter,
  setTodayPickerFilter: select,
  projectsById,
}: Filters) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ overflow: false, start: true, end: true });
  const reduced = useReducedMotion();
  const behavior = reduced ? "instant" : "smooth";

  useLayoutEffect(() => {
    const bar = track.current!;
    const frame = bar.parentElement!;
    function measure() {
      // Measure the pills independently of the space reserved for the two arrows.
      const style = getComputedStyle(frame);
      const available =
        frame.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const overflow = bar.scrollWidth > available + 1;
      const start = bar.scrollLeft <= 1;
      const end = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1;
      setEdges((old) =>
        old.start === start && old.end === end && old.overflow === overflow
          ? old
          : { start, end, overflow },
      );
    }
    function wheel(event: WheelEvent) {
      if (
        event.ctrlKey ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
        bar.scrollWidth <= bar.clientWidth
      )
        return;
      event.preventDefault();
      bar.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    for (const pill of bar.children) observer.observe(pill);
    measure();
    bar.addEventListener("scroll", measure);
    bar.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      bar.removeEventListener("scroll", measure);
      bar.removeEventListener("wheel", wheel);
    };
  }, [pills, edges.overflow]);

  function scrollButton(direction: number) {
    return (
      <button
        type="button"
        className="todayPickerFilterScroll"
        aria-label={direction < 0 ? "前のプロジェクト" : "次のプロジェクト"}
        disabled={direction < 0 ? edges.start : edges.end}
        onClick={() => {
          const bar = track.current!;
          bar.scrollBy({ left: direction * bar.clientWidth * 0.72, behavior });
        }}
      >
        <UiIcon name={direction < 0 ? "chevronLeft" : "chevronRight"} size={16} />
      </button>
    );
  }

  function reveal(button: HTMLButtonElement) {
    const bar = track.current!;
    const view = bar.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    if (rect.left < view.left + 28 || rect.right > view.right - 28)
      bar.scrollBy({ left: rect.left - view.left + (rect.width - view.width) / 2, behavior });
  }
  return (
    <div
      className="todayPickerFilterWrap"
      data-overflow={edges.overflow}
      data-start={edges.start}
      data-end={edges.end}
    >
      {edges.overflow && scrollButton(-1)}
      <motion.div
        ref={track}
        layoutScroll
        aria-label="プロジェクトで絞り込む"
        className="todayPickerFilterBar"
        role="group"
      >
        {pills.map((pill, index) => {
          const iconId = projectsById.get(pill.key)?.iconId;
          const active = filter === pill.key;
          return (
            <button
              key={pill.key}
              aria-pressed={active}
              className="todayPickerFilterPill"
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) reveal(event.currentTarget);
              }}
              onClick={(event) => {
                select(pill.key);
                reveal(event.currentTarget);
              }}
              onKeyDown={(event) => {
                if (event.altKey || event.ctrlKey || event.metaKey) return;
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? pills.length - 1
                      : event.key === "ArrowLeft"
                        ? index - 1
                        : event.key === "ArrowRight"
                          ? index + 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                const button = track.current?.children[next];
                if (button instanceof HTMLButtonElement) {
                  button.focus({ preventScroll: true });
                  select(pills[next]!.key);
                }
              }}
              type="button"
            >
              {active && !reduced && (
                <SlidingFace className="todayPickerFilterFace" layoutId="today-picker-project" />
              )}
              {pill.color !== null &&
                (iconId ? (
                  <span className="todayPickerFilterIcon" data-project-color={pill.color}>
                    <ProjectIcon iconId={iconId} />
                  </span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="todayPickerFilterDot"
                    data-project-color={pill.color}
                  />
                ))}
              <span className="todayPickerFilterLabel" {...tip(pill.label, { overflow: true })}>
                {pill.label}
              </span>
            </button>
          );
        })}
      </motion.div>
      {edges.overflow && scrollButton(1)}
    </div>
  );
}

type Sources = Pick<
  TodayPickerDialogProps,
  "todayPickerVisibleNextSteps" | "todayPickerVisibleWishlist" | "todayPickerFilter"
> & {
  renderRow: (
    candidate: TodayPickerDialogProps["todayPickerVisibleNextSteps"][number],
  ) => ReactNode;
};

export function TodayPickerSources({
  todayPickerVisibleNextSteps: steps,
  todayPickerVisibleWishlist: wishes,
  todayPickerFilter,
  renderRow,
}: Sources) {
  const scroller = useRef<HTMLDivElement>(null);
  const previous = useRef(todayPickerFilter);
  const reduced = useReducedMotion();
  const many = steps.length + wishes.length >= 7 && steps.length > 0 && wishes.length > 0;
  useLayoutEffect(() => {
    if (previous.current === todayPickerFilter) return;
    previous.current = todayPickerFilter;
    const area = scroller.current!;
    area.scrollTop = 0;
    if (reduced) return;
    const fade = area.animate([{ opacity: 0.12 }, { opacity: 1 }], {
      duration: 240,
      easing: "cubic-bezier(.23,1,.32,1)",
    });
    return () => fade.cancel();
  }, [todayPickerFilter, reduced]);

  const groups = [
    { id: "next-step", title: "次の一手", items: steps },
    { id: "wishlist", title: "やりたいこと", items: wishes },
  ];
  function jump(index: number) {
    const area = scroller.current!;
    const target = area.children[index];
    if (!target) return;
    target.querySelector("button")?.focus({ preventScroll: true });
    area.scrollTo({
      top:
        index === 0
          ? 0
          : area.scrollTop + target.getBoundingClientRect().top - area.getBoundingClientRect().top,
      behavior: reduced ? "instant" : "smooth",
    });
  }
  return (
    <div className="todayPickerSource" ref={scroller} data-many={many}>
      {groups.map(({ id, title, items }, index) => {
        const other = groups[1 - index]!;
        return (
          <div key={id} className="todayPickerSourceGroup" data-today-picker-section={id}>
            <div className="todayPickerGroupHead">
              <h3 className="todayPickerGroupTitle">
                {title}
                {many && <small>{items.length}件</small>}
              </h3>
              {many && (
                <button type="button" onClick={() => jump(1 - index)}>
                  {other.title} {other.items.length}件<UiIcon name="chevronDown" size={16} />
                </button>
              )}
            </div>
            <div className="todayPickerList">
              {items.length === 0 ? (
                <p className="todayPickerEmpty">追加できる{title}はありません</p>
              ) : (
                items.map(renderRow)
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

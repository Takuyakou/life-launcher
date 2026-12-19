import { useId, type ReactNode, type KeyboardEvent } from "react";
import { UiIcon } from "../UiIcon";
import { SectionCollapse } from "../SectionCollapse";
import { tip } from "../../tooltip/tooltip";
import type { InstructionEntry } from "../../types";
import {
  fileStem,
  instructionFileIcon,
  instructionFileTone,
  orderEntries,
  pathKey,
} from "./instructionTreeUtils";
import {
  sections,
  sectionFor,
  placeItem,
  type Library,
  type SectionId,
} from "./libraryPreferences";
import { useLibraryDrag } from "./useLibraryDrag";

type Props = {
  library: Library;
  update: (value: Library) => void;
  entries: InstructionEntry[];
  roots: number;
  open: SectionId[];
  toggle: (id: SectionId, open: boolean) => void;
  create: (kind: "create-file" | "create-clips") => void;
  select: (path: string) => void;
  selectedPath: string | null;
  reducedMotion: boolean;
  menu: (entry: InstructionEntry, x: number, y: number) => void;
  partial: boolean;
  children: ReactNode;
};

export function InstructionLibrary({
  library,
  update,
  entries,
  roots,
  open,
  toggle,
  create,
  select,
  selectedPath,
  reducedMotion,
  menu,
  partial,
  children,
}: Props) {
  const prefix = useId();
  const items = (id: SectionId) =>
    orderEntries(
      entries.filter((e) => sectionFor(e.name) === id),
      library.items[id] ?? [],
    );
  const ids = (list: SectionId | "sections") =>
    list === "sections" ? library.order : items(list).map((e) => e.path);
  const move = (list: SectionId | "sections", from: string, to: string, after: boolean) => {
    if (from === to) return;
    if (list === "sections")
      update({ ...library, order: placeItem(library.order, from, to, after) });
    else
      update({
        ...library,
        items: { ...library.items, [list]: placeItem(ids(list), from, to, after) },
      });
  };
  const drag = useLibraryDrag(move);
  function key(e: KeyboardEvent<HTMLButtonElement>, list: SectionId | "sections", id: string) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    const down = e.key === "ArrowDown";
    const all = ids(list),
      to = all[all.indexOf(id) + (down ? 1 : -1)];
    e.preventDefault();
    if (!to) return;
    if (e.altKey || e.shiftKey) move(list, id, to, down);
    else {
      const parent = e.currentTarget.closest("[data-library-id]")?.parentElement;
      const node = Array.from(parent?.children ?? []).find(
        (el) => el.getAttribute("data-library-id") === to,
      );
      (node?.matches("button")
        ? (node as HTMLButtonElement)
        : node?.querySelector("button")
      )?.focus();
    }
  }
  return (
    <div className="instructionLibrary">
      {library.order.map((id) => {
        const group = sections[id],
          isOpen = open.includes(id),
          rows = items(id);
        const selected = rows.find(
          (e) => selectedPath && pathKey(e.path) === pathKey(selectedPath),
        );
        const count = id === "folders" ? roots : rows.length;
        return (
          <div
            className="librarySection"
            key={id}
            data-library-id={id}
            data-dragging={drag.source === id || undefined}
          >
            <div className="guideGroup">
              <button
                className="libraryToggle"
                type="button"
                aria-label={group.name}
                aria-expanded={isOpen}
                aria-controls={prefix + id}
                {...(!isOpen && selected ? tip(selected.path) : {})}
                {...drag.bind("sections", id, group.name, <UiIcon name={group.icon} size={16} />)}
                onClick={() => toggle(id, !isOpen)}
                onKeyDown={(e) => {
                  if (
                    !e.altKey &&
                    !e.shiftKey &&
                    (e.key === "ArrowLeft" || e.key === "ArrowRight")
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    toggle(id, e.key === "ArrowRight");
                  } else key(e, "sections", id);
                }}
              >
                <UiIcon name={group.icon} className="libraryType" size={18} />
                <span>{group.name}</span>
                <small>{count}</small>
                <UiIcon name="chevronRight" className="libraryChevron" size={16} />
              </button>
              {(id === "folders" || id === "clips" || id === "docs") && (
                <button
                  type="button"
                  aria-label={
                    id === "clips"
                      ? "クリップ集を作成"
                      : id === "docs"
                        ? "手順書・メモから作成"
                        : "手順書を作成"
                  }
                  {...tip(id === "clips" ? "クリップ集を作成" : "手順書を作成")}
                  onClick={() => create(id === "clips" ? "create-clips" : "create-file")}
                >
                  <UiIcon name="add" size={16} />
                </button>
              )}
            </div>
            <div className="libraryBranch" id={prefix + id} {...(isOpen ? {} : { inert: "" })}>
              <SectionCollapse open={isOpen} dragActive={reducedMotion || !!drag.source}>
                {id === "folders" ? (
                  children
                ) : (
                  <>
                    {rows.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        className="guideShortcut"
                        data-library-id={entry.path}
                        data-dragging={drag.source === entry.path || undefined}
                        aria-current={selected === entry ? "page" : undefined}
                        {...tip(entry.path)}
                        {...drag.bind(
                          id,
                          entry.path,
                          fileStem(entry.name),
                          <UiIcon name={instructionFileIcon(entry.name)} size={16} />,
                        )}
                        onClick={() => select(entry.path)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          menu(entry, e.clientX, e.clientY);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowLeft") {
                            e.preventDefault();
                            e.currentTarget
                              .closest(".librarySection")
                              ?.querySelector<HTMLButtonElement>(".libraryToggle")
                              ?.focus();
                          } else key(e, id, entry.path);
                        }}
                      >
                        <span
                          className={
                            "instructionFileIcon instructionFileIcon--" +
                            instructionFileTone(entry.name)
                          }
                        >
                          <UiIcon name={instructionFileIcon(entry.name)} size={16} />
                        </span>
                        <span>{fileStem(entry.name)}</span>
                      </button>
                    ))}
                    {!count && !partial && (
                      <small className="guideHint">
                        {id === "clips"
                          ? "＋ からクリップ集を作れます"
                          : "該当するファイルがありません"}
                      </small>
                    )}
                    {partial && (
                      <small className="guideHint">一部の項目は「フォルダ」から開けます</small>
                    )}
                  </>
                )}
              </SectionCollapse>
            </div>
          </div>
        );
      })}
      {drag.ghost}
    </div>
  );
}

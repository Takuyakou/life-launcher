import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { ProjectIcon } from "../ProjectIcon";
import type { useLibraryDrag } from "./useLibraryDrag";
import type { ProjectIconId } from "../../types";
import { UiIcon } from "../UiIcon";
import { tip } from "../../tooltip/tooltip";
import {
  pathKey,
  instructionFileIcon,
  instructionFileTone,
  type VisibleTreeNode,
  type ContextTarget,
} from "./instructionTreeUtils";
type InstructionTreeRowProps = {
  node: VisibleTreeNode;
  bindDrag: ReturnType<typeof useLibraryDrag>["bind"];
  icons: Record<string, ProjectIconId>;
  onIcon: (path: string, opener: HTMLElement) => void;
  expanded: Record<string, string>;
  selectedPath: string | null;
  loadingPaths: Set<string>;
  draggedPath: string | null;
  setDraggedPath: Dispatch<SetStateAction<string | null>>;
  dropPath: string | null;
  setDropPath: Dispatch<SetStateAction<string | null>>;
  activePath: string | null;
  setActivePath: Dispatch<SetStateAction<string | null>>;
  suppressTreeClickRef: MutableRefObject<boolean>;
  rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  visibleNodes: VisibleTreeNode[];
  onSelectFile: (path: string) => void;
  setFolderExpanded: (path: string, shouldExpand: boolean) => Promise<void>;
  moveInstructionNode: (sourcePath: string, targetPath: string) => void;
  openContextMenu: (target: ContextTarget, x: number, y: number) => void;
  handleTreeKeyDown: (event: KeyboardEvent<HTMLElement>, node: VisibleTreeNode) => Promise<void>;
};

/** One row of the instruction tree (a root, a folder or a file). */
export function InstructionTreeRow({
  node,
  bindDrag,
  icons,
  onIcon,
  expanded,
  selectedPath,
  loadingPaths,
  draggedPath,
  setDraggedPath,
  dropPath,
  setDropPath,
  activePath,
  setActivePath,
  suppressTreeClickRef,
  rowRefs,
  visibleNodes,
  onSelectFile,
  setFolderExpanded,
  moveInstructionNode,
  openContextMenu,
  handleTreeKeyDown,
}: InstructionTreeRowProps) {
  const key = pathKey(node.path);
  const expandable = node.kind !== "file" && node.available;
  const isExpanded = Boolean(expanded[key]);
  const isSelected = node.kind === "file" && pathKey(selectedPath ?? "") === key;
  const isLoading = loadingPaths.has(key);
  const icon = node.kind !== "file" && icons[key] ? (
    <ProjectIcon iconId={icons[key]} />
  ) : (
    <UiIcon name={node.kind === "file" ? instructionFileIcon(node.name) : "folder"} size={16} />
  );
  return (
    <div
      aria-expanded={expandable ? isExpanded : undefined}
      aria-level={node.level}
      aria-selected={isSelected}
      className={`instructionTreeRow${isSelected ? " instructionTreeRow--selected" : ""}${!node.available ? " instructionTreeRow--unavailable" : ""}${draggedPath && pathKey(draggedPath) === key ? " instructionTreeRow--dragging" : ""}${dropPath && pathKey(dropPath) === key && pathKey(draggedPath ?? "") !== key ? " instructionTreeRow--dropTarget" : ""}`}
      draggable={node.available}
      {...(node.available ? bindDrag("folders", "tree:" + node.path, node.name, icon) : {})}
      key={node.path}
      onClick={() => {
        if (suppressTreeClickRef.current) return;
        setActivePath(node.path);
        if (node.kind === "file") onSelectFile(node.path);
        else if (expandable) void setFolderExpanded(node.path, !isExpanded);
      }}
      onDragEnd={() => {
        setDraggedPath(null);
        setDropPath(null);
        window.setTimeout(() => {
          suppressTreeClickRef.current = false;
        }, 0);
      }}
      onDragOver={(event) => {
        if (!draggedPath) return;
        const source = visibleNodes.find((entry) => pathKey(entry.path) === pathKey(draggedPath));
        if (!source || pathKey(source.parentPath ?? "") !== pathKey(node.parentPath ?? "")) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropPath(node.path);
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", node.path);
        suppressTreeClickRef.current = true;
        setDraggedPath(node.path);
        setDropPath(node.path);
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (draggedPath) moveInstructionNode(draggedPath, node.path);
        setDraggedPath(null);
        setDropPath(null);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        openContextMenu(node, event.clientX, event.clientY);
      }}
      onKeyDown={(event) => void handleTreeKeyDown(event, node)}
      ref={(element) => {
        if (element) rowRefs.current.set(key, element);
        else rowRefs.current.delete(key);
      }}
      role="treeitem"
      style={
        {
          "--instruction-tree-level": Math.min(node.level, 8),
        } as CSSProperties
      }
      tabIndex={activePath && pathKey(activePath) === key ? 0 : -1}
      {...tip(node.error ?? node.path)}
    >
      {expandable ? (
        <button
          aria-label={isExpanded ? `${node.name}を折りたたむ` : `${node.name}を展開する`}
          className="instructionTreeDisclosure"
          onClick={(event) => {
            event.stopPropagation();
            void setFolderExpanded(node.path, !isExpanded);
          }}
          tabIndex={-1}
          type="button"
        >
          {isLoading ? (
            <span aria-hidden="true">·</span>
          ) : (
            <UiIcon name={isExpanded ? "chevronDown" : "chevronRight"} size={16} />
          )}
        </button>
      ) : (
        <span className="instructionTreeDisclosure" aria-hidden="true" />
      )}
      {expandable ? (
        <button
          type="button"
          tabIndex={-1}
          className="instructionTreeKind libraryFolderIcon"
          aria-label={node.name + "のアイコンを変更"}
          {...tip("アイコンを変更")}
          onClick={(e) => {
            e.stopPropagation();
            onIcon(node.path, e.currentTarget);
          }}
        >
          {icon}
        </button>
      ) : (
        <span
          className={`instructionTreeKind${
            node.kind === "file"
              ? ` instructionFileIcon instructionFileIcon--${instructionFileTone(node.name)}`
              : ""
          }`}
          aria-hidden="true"
        >
          {icon}
        </span>
      )}
      <span className="instructionTreeName">{node.name}</span>
      {!node.available ? <span className="instructionTreeUnavailable">!</span> : null}
      {node.available ? (
        <button
          aria-label={`${node.name}のメニューを開く`}
          className="instructionTreeMore"
          onClick={(event) => {
            event.stopPropagation();
            const bounds = event.currentTarget.getBoundingClientRect();
            openContextMenu(node, bounds.right, bounds.bottom + 3);
          }}
          tabIndex={-1}
          type="button"
        >
          <span aria-hidden="true">…</span>
        </button>
      ) : null}
    </div>
  );
}

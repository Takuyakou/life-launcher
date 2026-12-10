import { isInstructionBookName } from "../../instructionBook";
import type { AppConfig, InstructionEntry, InstructionRoot, ProjectColorId } from "../../types";
import type { UiIconName } from "../UiIcon";

// V170 S2: the parts of the instruction tree that use neither React nor the DOM (paths, extensions,
// the saved order and the localStorage keys), moved out of InstructionTree.tsx as they were.
export const EXPANDED_FOLDERS_KEY = "life-launcher-instruction-expanded-folders";
export const MAX_SAVED_EXPANDED_FOLDERS = 500;
export const INSTRUCTION_ORDER_KEY = "life-launcher-instruction-tree-order-v1";
export const ROOT_ORDER_KEY = "__roots__";

export type VisibleTreeNode = {
  path: string;
  name: string;
  kind: "root" | "folder" | "file";
  level: number;
  parentPath: string | null;
  available: boolean;
  error?: string;
};

export type ContextTarget = VisibleTreeNode | { kind: "blank"; path: ""; name: "" };

export type ContextMenuState = {
  target: ContextTarget;
  x: number;
  y: number;
};

export type OperationDialogState = {
  kind: "create-file" | "create-folder" | "create-clips" | "rename-file" | "rename-folder";
  targetPath?: string;
  parentPath?: string;
  initialName?: string;
  extension?: InstructionExtension;
};

export type InstructionExtension = "md" | "txt" | "html" | "mhtml" | "mht" | "zip" | "clips";

export type ConfirmState = {
  target: VisibleTreeNode;
  message: string;
};

export type ProjectLinkDialogState = {
  path: string;
  name: string;
  projectId: string;
  projects: Array<{
    id: string;
    name: string;
    nextStepText: string;
    colorId: ProjectColorId;
    instructionPath?: string;
  }>;
};

export function pathKey(path: string): string {
  return path.replace(/\//g, "\\").replace(/\\+$/, "").toLocaleLowerCase();
}

export function isWithinPath(path: string, root: string): boolean {
  const normalizedPath = pathKey(path);
  const normalizedRoot = pathKey(root);
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}\\`);
}

export function parentPath(path: string): string | null {
  const normalized = path.replace(/\//g, "\\").replace(/\\+$/, "");
  const separator = normalized.lastIndexOf("\\");
  return separator > 2 ? normalized.slice(0, separator) : null;
}

export function readExpandedFolders(): Record<string, string> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(EXPANDED_FOLDERS_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return {};
    return parsed
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
      .slice(0, MAX_SAVED_EXPANDED_FOLDERS)
      .reduce<Record<string, string>>((result, path) => {
        result[pathKey(path)] = path;
        return result;
      }, {});
  } catch {
    return {};
  }
}

export function writeExpandedFolders(expanded: Record<string, string>) {
  window.localStorage.setItem(
    EXPANDED_FOLDERS_KEY,
    JSON.stringify(Object.values(expanded).slice(0, MAX_SAVED_EXPANDED_FOLDERS)),
  );
}

export function matchingRoot(path: string, roots: InstructionRoot[]): InstructionRoot | null {
  return (
    roots
      .filter((root) => isWithinPath(path, root.path))
      .sort((left, right) => right.path.length - left.path.length)[0] ?? null
  );
}

export function resultBreadcrumb(entry: InstructionEntry, roots: InstructionRoot[]): string {
  const root = matchingRoot(entry.path, roots);
  if (!root) return "";
  const parent = parentPath(entry.path);
  if (!parent || pathKey(parent) === pathKey(root.path)) return root.name;
  const relative = parent.slice(root.path.length).replace(/^[\\/]+/, "");
  return [root.name, ...relative.split(/[\\/]+/).filter(Boolean)].join(" / ");
}

export function fileStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function instructionFileIcon(name: string): UiIconName {
  if (isClipCollectionName(name)) return "clips";
  if (isInstructionBookName(name)) return "fileImages";
  if (isMhtmlInstruction(name)) return "fileWeb";
  if (isHtmlLikeInstruction(name)) return "fileCode";
  if (name.toLocaleLowerCase().endsWith(".txt")) return "fileText";
  return "book";
}

export function instructionFileTone(
  name: string,
): "html" | "mhtml" | "markdown" | "text" | "images" | "clips" {
  if (isClipCollectionName(name)) return "clips";
  if (isInstructionBookName(name)) return "images";
  if (isMhtmlInstruction(name)) return "mhtml";
  if (isHtmlLikeInstruction(name)) return "html";
  if (name.toLocaleLowerCase().endsWith(".txt")) return "text";
  return "markdown";
}

/** v1.8.0 C1: a clip collection is a folder `名前.clips`, shown in the tree as one item. */
export function isClipCollectionName(name: string): boolean {
  return /[^\\/]\.clips$/i.test(name.replace(/[\\/]+$/, ""));
}

export function isMhtmlInstruction(name: string): boolean {
  const lowerName = name.toLocaleLowerCase();
  return lowerName.endsWith(".mhtml") || lowerName.endsWith(".mht");
}

export function isHtmlLikeInstruction(name: string): boolean {
  const lowerName = name.toLocaleLowerCase();
  return lowerName.endsWith(".html") || lowerName.endsWith(".mhtml") || lowerName.endsWith(".mht");
}

export function instructionExtension(name: string): InstructionExtension {
  const lowerName = name.toLocaleLowerCase();
  if (isClipCollectionName(name)) return "clips";
  if (isInstructionBookName(name)) return "zip";
  if (lowerName.endsWith(".mhtml")) return "mhtml";
  if (lowerName.endsWith(".mht")) return "mht";
  if (lowerName.endsWith(".html")) return "html";
  if (lowerName.endsWith(".txt")) return "txt";
  return "md";
}

export function readInstructionOrder(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(INSTRUCTION_ORDER_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).flatMap(([parent, paths]) =>
        Array.isArray(paths)
          ? [[parent, paths.filter((path): path is string => typeof path === "string")]]
          : [],
      ),
    );
  } catch {
    return {};
  }
}

export function orderEntries<T extends { path: string }>(entries: T[], savedOrder: string[]): T[] {
  const order = new Map(savedOrder.map((path, index) => [pathKey(path), index]));
  return [...entries].sort((left, right) => {
    const leftIndex = order.get(pathKey(left.path));
    const rightIndex = order.get(pathKey(right.path));
    if (leftIndex === undefined && rightIndex === undefined) return 0;
    if (leftIndex === undefined) return 1;
    if (rightIndex === undefined) return -1;
    return leftIndex - rightIndex;
  });
}

export function isEditableInstruction(name: string): boolean {
  const lowerName = name.toLocaleLowerCase();
  return lowerName.endsWith(".md") || lowerName.endsWith(".txt");
}

export function replacePathPrefix(path: string, oldPath: string, newPath: string): string | null {
  if (!isWithinPath(path, oldPath)) return null;
  return `${newPath}${path.slice(oldPath.length)}`;
}

export function rewriteProjectReferences(
  config: AppConfig,
  oldPath: string,
  newPath: string | null,
): { config: AppConfig; projectNames: string[]; changed: boolean } {
  const projectNames: string[] = [];
  const projects = config.projects.map((project) => {
    const nextStepPath = project.nextStep?.instructionPath;
    const legacyPath = project.legacyNextStepSettings?.instructionPath;
    if (
      (!nextStepPath || !isWithinPath(nextStepPath, oldPath)) &&
      (!legacyPath || !isWithinPath(legacyPath, oldPath))
    )
      return project;
    projectNames.push(project.name);
    const rewrite = <T extends { instructionPath?: string; instructionOpenOnStart?: boolean }>(
      value: T | undefined,
    ): T | undefined => {
      if (!value?.instructionPath || !isWithinPath(value.instructionPath, oldPath)) return value;
      const updated = { ...value };
      if (newPath) {
        updated.instructionPath =
          replacePathPrefix(value.instructionPath, oldPath, newPath) ?? newPath;
      } else {
        delete updated.instructionPath;
        delete updated.instructionOpenOnStart;
      }
      return updated;
    };
    return {
      ...project,
      nextStep: rewrite(project.nextStep),
      legacyNextStepSettings: rewrite(project.legacyNextStepSettings),
    };
  });
  return {
    config: { ...config, projects },
    projectNames,
    changed: projectNames.length > 0,
  };
}

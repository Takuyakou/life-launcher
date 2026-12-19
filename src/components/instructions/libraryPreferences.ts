import { ProjectIconIdSchema, type ProjectIconId } from "../../types";
import {
  instructionFileTone,
  isWithinPath,
  pathKey,
  replacePathPrefix,
} from "./instructionTreeUtils";

export const libraryKey = "life-launcher-instruction-library-v1";
export const sections = {
  folders: { name: "フォルダ", icon: "folders" },
  clips: { name: "クリップ集", icon: "clips" },
  docs: { name: "手順書・メモ", icon: "book" },
  web: { name: "Webページ", icon: "fileWeb" },
  books: { name: "本", icon: "fileImages" },
} as const;
export type SectionId = keyof typeof sections;
export const sectionIds = Object.keys(sections) as SectionId[];
export function sectionFor(name: string): SectionId {
  switch (instructionFileTone(name)) {
    case "clips":
      return "clips";
    case "images":
      return "books";
    case "html":
    case "mhtml":
      return "web";
    default:
      return "docs";
  }
}
export type Library = {
  order: SectionId[];
  items: Partial<Record<SectionId, string[]>>;
  icons: Record<string, ProjectIconId>;
};
export function readLibrary(): Library {
  const initial: Library = { order: sectionIds, items: {}, icons: {} };
  try {
    const data = JSON.parse(localStorage.getItem(libraryKey) ?? "null");
    if (!data) return initial;
    const order: SectionId[] = Array.isArray(data.order)
      ? data.order.filter((s: SectionId) => sectionIds.includes(s))
      : [];
    initial.order = [...new Set([...order, ...sectionIds])];
    for (const id of sectionIds) {
      const paths = data.items?.[id];
      if (Array.isArray(paths))
        initial.items[id] = paths.filter((v: unknown) => typeof v === "string");
    }
    for (const [k, v] of Object.entries(data.icons ?? {})) {
      const icon = ProjectIconIdSchema.safeParse(v);
      if (icon.success) initial.icons[k] = icon.data;
    }
  } catch {
    /* A damaged local preference should not stop the viewer. */
  }
  return initial;
}

export function remapLibrary(data: Library, from: string, to: string | null): Library {
  const map = (path: string) =>
    to ? (replacePathPrefix(path, from, to) ?? path) : isWithinPath(path, from) ? null : path;
  const icons: Library["icons"] = {};
  for (const [key, value] of Object.entries(data.icons)) {
    const path = map(key);
    if (path) icons[pathKey(path)] = value;
  }
  const items: Library["items"] = {};
  for (const id of sectionIds) {
    items[id] = data.items[id]?.flatMap((path) => map(path) ?? []);
  }
  return { ...data, items, icons };
}
export function placeItem<T extends string>(ids: T[], from: string, to: string, after: boolean) {
  const start = ids.indexOf(from as T),
    end = ids.indexOf(to as T);
  if (start === -1 || end === -1 || start === end) return ids;
  const next = [...ids];
  const [item] = next.splice(start, 1);
  if (item === undefined) return ids;
  next.splice(end + Number(after) - Number(start < end), 0, item);
  return next;
}

import { useRef, useState } from "react";
import { iconForAction, uniqueButtonId } from "../app/helpers";
import { DEFAULT_BUTTON_GROUP } from "../constants";
import { chooseLauncherTarget, resolveDropItem } from "../tauri";
import type { DropDialogOpening, DropDialogState, ToastTone } from "../app/dashboardTypes";
import type { AppConfig, LauncherButton, OverlayPage } from "../types";
import { overlayPageIdForGroup } from "../overlayPages";
import type { PersistResult } from "../app/saveQueue";

// V170 A3: the drop register / Button Builder dialog keeps what is being typed and picked (the
// draft, which kind of source, the source, whether the label was typed, the per-kind memory and
// the busy flag). App keeps only the value it was opened with (DropDialogOpening), which is also
// its "open" flag. The four functions are the ones that were in useLauncherButtons, same order and
// same checks; they now read and write this state.

type BuilderKind = "file" | "folder" | "url";
type BuilderModeDraft = { source: string; label: string; labelTouched: boolean };

type DropRegisterState = {
  opening: DropDialogOpening;
  draft: DropDialogState;
  builderKind: BuilderKind | null;
  builderSource: string;
  builderLabelTouched: boolean;
  builderModeDrafts: Partial<Record<BuilderKind, BuilderModeDraft>>;
};

function fresh(opening: DropDialogOpening, overlayPages?: OverlayPage[]): DropRegisterState {
  const draft = opening.draft;
  // v1.8.0 D2: an item put in a group starts on the dictionary page of the same name.
  const group = draft.groupMode === "existing" ? draft.existingGroup : draft.newGroup;
  return {
    opening,
    draft:
      draft.overlayPageId === null
        ? { ...draft, overlayPageId: overlayPageIdForGroup(overlayPages, group) }
        : draft,
    builderKind: opening.builderKind,
    builderSource: "",
    builderLabelTouched: false,
    builderModeDrafts: {},
  };
}

export type DropRegisterDeps = {
  opening: DropDialogOpening;
  config: AppConfig;
  persistConfig: (
    nextConfig: AppConfig,
    applySettingsAfterSave?: boolean,
    options?: { errorToastMessage?: string },
  ) => Promise<PersistResult>;
  refreshButtonIcon: (button: LauncherButton, force?: boolean) => Promise<void>;
  showToast: (tone: ToastTone, message: string) => void;
  /** Closes the dialog (App sets its opening value to null). */
  close: () => void;
};

export function useDropRegister({
  opening,
  config,
  persistConfig,
  refreshButtonIcon,
  showToast,
  close,
}: DropRegisterDeps) {
  const [state, setState] = useState(() => fresh(opening, config.overlayPages));
  const latestConfigRef = useRef(config);
  latestConfigRef.current = config;
  const [builderBusy, setBuilderBusy] = useState(false);
  // Opened again with a new value (for example a second drop): start from it, as App's setters did.
  const current = state.opening === opening ? state : fresh(opening, config.overlayPages);
  if (current !== state) setState(current);
  const {
    draft: dropDraft,
    builderKind,
    builderSource,
    builderLabelTouched,
    builderModeDrafts,
  } = current;

  const registeringRef = useRef(false);
  const setDropDraft = (next: DropDialogState) => setState((s) => ({ ...s, draft: next }));
  const setBuilderLabelTouched = (next: boolean) =>
    setState((s) => ({ ...s, builderLabelTouched: next }));

  const confirmDropRegistration = async () => {
    // v1.8.0 E3 (敵対的レビュー M-10): one registration at a time (a double click registered the
    // same item twice, with the same id).
    if (builderBusy || registeringRef.current) return;
    registeringRef.current = true;
    try {
      await registerDrop();
    } finally {
      registeringRef.current = false;
    }
  };

  const registerDrop = async () => {
    let resolved = dropDraft;
    if (builderKind) {
      const source = builderSource.trim();
      if (!source) {
        showToast("warn", "登録先を入力してください");
        return;
      }
      try {
        setBuilderBusy(true);
        const target = await resolveDropItem(
          builderKind === "url" ? { kind: "url", value: source } : { kind: "path", value: source },
        );
        if (
          (builderKind === "folder" && target.action.type !== "open_folder") ||
          (builderKind === "file" &&
            target.action.type === "open_folder" &&
            !source.toLowerCase().endsWith(".lnk"))
        ) {
          showToast(
            "warn",
            builderKind === "file" ? "ファイルを選んでください" : "フォルダを選んでください",
          );
          return;
        }
        resolved = {
          ...dropDraft,
          action: target.action,
          iconSource: target.iconSource,
          source: target.source,
        };
      } catch (error) {
        showToast(
          "error",
          `登録先を確認できません: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      } finally {
        setBuilderBusy(false);
      }
    }
    const label = resolved.label.trim();
    if (!label) {
      showToast("warn", "ラベルを入力してください");
      return;
    }

    const group =
      dropDraft.groupMode === "existing"
        ? dropDraft.existingGroup.trim()
        : dropDraft.newGroup.trim();
    // v2.0.1 R2 (敵対的レビュー M-20): the settings as they are now, not as they were when the
    // registration began (finding the item can take seconds, and a change made meanwhile stays).
    const latest = latestConfigRef.current;
    const button: LauncherButton = {
      id: uniqueButtonId(label, latest.buttons),
      label,
      icon: iconForAction(resolved.action),
      iconSource: resolved.iconSource ?? undefined,
      group: group && group !== DEFAULT_BUTTON_GROUP ? group : undefined,
      showInSidebar: dropDraft.showInSidebar,
      showInOverlay: dropDraft.showInOverlay,
      overlayPageId: dropDraft.overlayPageId ?? undefined,
      aliases: [],
      actions: [resolved.action],
    };

    const saved = await persistConfig({
      ...latest,
      groups:
        group && !latest.groups.includes(group) && group !== DEFAULT_BUTTON_GROUP
          ? [...latest.groups, group]
          : latest.groups,
      buttons: [...latest.buttons, button],
    });
    if (saved !== "ok") return;
    close();
    void refreshButtonIcon(button, true);
    showToast("ok", `${label} を登録しました`);
  };

  const updateBuilderSource = (source: string) => {
    if (!builderKind) {
      setState((s) => ({ ...s, builderSource: source }));
      return;
    }
    const basename =
      source
        .trim()
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() ?? "";
    // v1.8.0 D2: a folder keeps its whole name; a file loses only a real extension (1 to 10
    // letters or digits), so `01.資料 - docs` is not cut to `01`.
    let suggestion =
      builderKind === "folder" ? basename : basename.replace(/(.)\.[A-Za-z0-9]{1,10}$/, "$1");
    if (builderKind === "url") {
      try {
        suggestion = new URL(source).hostname;
      } catch {
        suggestion = "";
      }
    }
    setState((s) => ({
      ...s,
      builderSource: source,
      draft: builderLabelTouched ? s.draft : { ...dropDraft, label: suggestion },
    }));
  };

  const switchBuilderKind = (kind: BuilderKind) => {
    if (!builderKind || builderKind === kind) return;
    const restored = builderModeDrafts[kind];
    setState((s) => ({
      ...s,
      builderModeDrafts: {
        ...builderModeDrafts,
        [builderKind]: {
          source: builderSource,
          label: dropDraft.label,
          labelTouched: builderLabelTouched,
        },
      },
      builderKind: kind,
      builderSource: restored?.source ?? "",
      builderLabelTouched: restored?.labelTouched ?? false,
      draft: { ...dropDraft, label: restored?.label ?? "" },
    }));
  };

  const pickBuilderSource = async () => {
    if (!builderKind || builderKind === "url") return;
    try {
      const source = await chooseLauncherTarget(builderKind);
      if (source) updateBuilderSource(source);
    } catch (error) {
      showToast(
        "error",
        `選択できません: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  return {
    builderBusy,
    builderKind,
    builderSource,
    confirmDropRegistration,
    dropDraft,
    pickBuilderSource,
    setBuilderLabelTouched,
    setDropDraft,
    switchBuilderKind,
    updateBuilderSource,
  };
}

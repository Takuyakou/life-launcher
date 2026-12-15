import { useEffect, useRef } from "react";
import { AnimatePresence } from "motion/react";
import { dialogOpener } from "../../app/menuFocusReturn";
import { OVERLAY_PAGE_NAME_MAX_CHARS } from "../../constants";
import { PROJECT_COLOR_IDS, PROJECT_COLOR_LABELS } from "../../projectIdentity";
import type { LauncherAction, LauncherButton, ProjectColorId } from "../../types";
import { ConfirmDialog } from "../ConfirmDialog";
import { ContextMenu, ContextMenuItem } from "../ContextMenu";
import { makeAction, setValue, valueOf } from "./dictionaryItemModel";
import type { DictionaryItemActionsController } from "./useDictionaryItemActions";
import { UiIcon } from "../UiIcon";
import { GroupModeField } from "../GroupModeField";
import { ExitPresence } from "../ExitPresence";
import { tip } from "../../tooltip/tooltip";

const DIALOG_FOCUSABLE =
  "summary, button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

function DictionaryDialogBehavior({
  exiting = false,
  onRequestClose,
  suspended,
}: {
  /** V164: true while the close motion plays. Focus goes back to the opener at once. */
  exiting?: boolean;
  onRequestClose: () => void;
  suspended: boolean;
}) {
  const markerRef = useRef<HTMLSpanElement | null>(null);
  const closeRef = useRef(onRequestClose);
  closeRef.current = onRequestClose;
  const openerRef = useRef<HTMLElement | null>(null);
  const focusReturnedRef = useRef(false);

  useEffect(() => {
    const dialog = markerRef.current?.closest<HTMLElement>("[role='dialog']");
    if (!dialog) return;
    const opener = dialogOpener();
    openerRef.current = opener;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const target = dialog.querySelector<HTMLElement>("[autofocus], " + DIALOG_FOCUSABLE);
      (target ?? dialog).focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      if (!focusReturnedRef.current) opener?.focus();
    };
  }, []);

  useEffect(() => {
    if (!exiting || focusReturnedRef.current) return;
    focusReturnedRef.current = true;
    openerRef.current?.focus();
  }, [exiting]);

  useEffect(() => {
    if (suspended || exiting) return;
    const dialog = markerRef.current?.closest<HTMLElement>("[role='dialog']");
    if (!dialog) return;
    const focusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE)).filter(
        (element) => !element.hidden && element.getClientRects().length > 0,
      );
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target))
        (focusable()[0] ?? dialog).focus();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
    };
  }, [exiting, suspended]);

  return <span aria-hidden="true" ref={markerRef} style={{ display: "none" }} />;
}

/** V165 PR 4a.4 / 4a.5: the color block of a tab menu. `separator` draws the rule above it, which the
 *  fixed tabs do not need because the block is their whole menu. */
function TabColorPicker({
  colorId,
  onPick,
  separator = false,
}: {
  colorId: ProjectColorId | null;
  onPick: (colorId: ProjectColorId | null) => void;
  separator?: boolean;
}) {
  return (
    <div
      aria-label="タブの色"
      className={
        separator ? "contextMenuColors contextMenuSeparatorBefore" : "contextMenuColors"
      }
      role="group"
    >
      <div className="contextMenuColorsHeader">
        <span>タブの色</span>
        <button
          aria-pressed={colorId === null}
          className="contextMenuColorNone"
          onClick={() => onPick(null)}
          type="button"
        >
          色なし
        </button>
      </div>
      <div className="contextMenuColorGrid">
        {PROJECT_COLOR_IDS.map((color) => (
          <button
            aria-label={PROJECT_COLOR_LABELS[color]}
            aria-pressed={colorId === color}
            className="contextMenuColorSwatch"
            data-project-color={color}
            key={color}
            onClick={() => onPick(color)}
            type="button"
            {...tip(PROJECT_COLOR_LABELS[color])}
          />
        ))}
      </div>
    </div>
  );
}

export function DictionaryActionModals({
  c,
  openKeepingDictionary,
}: {
  c: DictionaryItemActionsController;
  /** v1.8.0 D3: open the item and leave the dictionary open (the same as Ctrl+click). */
  openKeepingDictionary: (button: LauncherButton) => void;
}) {
  const {
    addButtonToSidebar,
    buttonDraft,
    canRevealButton,
    canMoveButton,
    confirmation,
    deleteButton,
    deletePage,
    duplicatePage,
    editButton,
    error,
    groups,
    menu,
    moveButton,
    movePage,
    pageDraft,
    pageError,
    pages,
    revealButton,
    requestCloseButtonEdit,
    saveButton,
    savePage,
    setButtonDraft,
    setConfirmation,
    setError,
    setFixedPageColor,
    setMenu,
    setPageColor,
    setPageDraft,
    searchActive,
  } = c;
  return (
    <>
      {menu ? (
        <ContextMenu
          ariaLabel="辞書の操作メニュー"
          onClose={() => setMenu(null)}
          opener={menu.opener}
          x={menu.x}
          y={menu.y}
        >
          {menu.kind === "button" ? (
            <>
              <ContextMenuItem
                onClick={() => {
                  const button = menu.button;
                  setMenu(null);
                  openKeepingDictionary(button);
                }}
              >
                新しいウィンドウで開く
              </ContextMenuItem>
              {!searchActive ? (
                <>
                  <ContextMenuItem
                    className="contextMenuSeparatorBefore"
                    disabled={!canMoveButton(menu.button.id, -1)}
                    onClick={() => void moveButton(menu.button, -1, menu.opener)}
                  >
                    前へ移動
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={!canMoveButton(menu.button.id, 1)}
                    onClick={() => void moveButton(menu.button, 1, menu.opener)}
                  >
                    後ろへ移動
                  </ContextMenuItem>
                </>
              ) : null}
              <ContextMenuItem
                className={searchActive ? "contextMenuSeparatorBefore" : undefined}
                disabled={menu.button.showInSidebar !== false}
                onClick={() => void addButtonToSidebar(menu.button.id)}
              >
                サイドバーに移動
              </ContextMenuItem>
              <ContextMenuItem onClick={() => editButton(menu.button)}>編集</ContextMenuItem>
              {canRevealButton(menu.button) ? (
                <ContextMenuItem onClick={() => void revealButton(menu.button)}>
                  エクスプローラーで表示する
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                className="contextMenuDanger contextMenuSeparatorBefore"
                onClick={() => deleteButton(menu.button)}
              >
                削除
              </ContextMenuItem>
            </>
          ) : menu.kind === "fixedPage" ? (
            // V165 PR 4a.5: a fixed tab offers its color and nothing else (no move, rename or
            // delete), so the block is the whole menu and needs no rule above it.
            <>
              {/* v1.8.0 D1: a page added here goes before every custom page. */}
              <ContextMenuItem
                onClick={() => {
                  setMenu(null);
                  setPageDraft({ mode: "add", name: "", afterPageId: "" });
                }}
              >
                ページを追加
              </ContextMenuItem>
              <TabColorPicker
                colorId={menu.colorId}
                onPick={(colorId) => void setFixedPageColor(menu.fixedPageKey, colorId)}
                separator
              />
            </>
          ) : (
            <>
              <ContextMenuItem
                disabled={pages.findIndex((page) => page.id === menu.page.id) <= 0}
                onClick={() => {
                  const opener = menu.opener;
                  void movePage(menu.page.id, -1).finally(() => {
                    window.requestAnimationFrame(() => opener.focus());
                  });
                }}
              >
                上へ移動
              </ContextMenuItem>
              <ContextMenuItem
                disabled={pages.findIndex((page) => page.id === menu.page.id) >= pages.length - 1}
                onClick={() => {
                  const opener = menu.opener;
                  void movePage(menu.page.id, 1).finally(() => {
                    window.requestAnimationFrame(() => opener.focus());
                  });
                }}
              >
                下へ移動
              </ContextMenuItem>
              <ContextMenuItem
                onClick={() =>
                  setPageDraft({ mode: "rename", pageId: menu.page.id, name: menu.page.name })
                }
              >
                名前を変更
              </ContextMenuItem>
              {/* v1.8.0 D1: a new page right after this one, or a copy of it with its items. */}
              <ContextMenuItem
                className="contextMenuSeparatorBefore"
                onClick={() => {
                  setMenu(null);
                  setPageDraft({ mode: "add", name: "", afterPageId: menu.page.id });
                }}
              >
                ページを追加
              </ContextMenuItem>
              <ContextMenuItem onClick={() => void duplicatePage(menu.page)}>
                ページを複製
              </ContextMenuItem>
              {/* V165 PR 4a.4: the color of this custom tab, saved as soon as it is picked. */}
              <TabColorPicker
                colorId={menu.page.colorId ?? null}
                onPick={(colorId) => void setPageColor(menu.page, colorId)}
                separator
              />
              <ContextMenuItem
                className="contextMenuDanger contextMenuSeparatorBefore"
                onClick={() => deletePage(menu.page)}
              >
                ページを削除
              </ContextMenuItem>
            </>
          )}
        </ContextMenu>
      ) : null}
      <AnimatePresence initial={false}>
        {pageDraft && (
          <ExitPresence key="dictionary-page-dialog">
            {(exiting, exitProps) => (
              <div className="modalBackdrop" role="presentation" {...exitProps}>
                <section
                  aria-label={pageDraft.mode === "add" ? "辞書ページ追加" : "辞書ページ名変更"}
                  aria-modal="true"
                  className="dropDialog dictionaryParityDialog"
                  role="dialog"
                  tabIndex={-1}
                >
                  <DictionaryDialogBehavior
                    onRequestClose={() => {
                      setError(null);
                      setPageDraft(null);
                    }}
                    exiting={exiting}
                    suspended={Boolean(confirmation)}
                  />
                  <div>
                    <p className="eyebrow">Dictionary page</p>
                    <h2>{pageDraft.mode === "add" ? "ページを追加" : "名前を変更"}</h2>
                  </div>
                  <label className="fieldStack">
                    <span>ページ名</span>
                    <input autoComplete="off"
                      autoFocus
                      className="textInput"
                      maxLength={OVERLAY_PAGE_NAME_MAX_CHARS}
                      onChange={(event) => setPageDraft({ ...pageDraft, name: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229 && !c.savingItem && !pageError(pageDraft.name, pageDraft.pageId))
                          void savePage();
                        if (event.key === "Escape") setPageDraft(null);
                      }}
                      value={pageDraft.name}
                    />
                    {pageError(pageDraft.name, pageDraft.pageId) ? (
                      <small className="fieldError">{pageError(pageDraft.name, pageDraft.pageId)}</small>
                    ) : null}
                  </label>
                  {pageDraft.mode === "add" ? (
                    // v1.8.0 D1: the tab's color can be chosen while adding (色なし by default).
                    <div className="fieldStack">
                      <span>タブの色</span>
                      <div aria-label="タブの色" className="projectColorPalette" role="radiogroup">
                        <button
                          aria-checked={!pageDraft.colorId}
                          aria-label="色なし"
                          className={
                            !pageDraft.colorId
                              ? "projectColorSwatch projectColorSwatch--none projectColorSwatch--selected"
                              : "projectColorSwatch projectColorSwatch--none"
                          }
                          onClick={() => setPageDraft({ ...pageDraft, colorId: null })}
                          role="radio"
                          {...tip("色なし")}
                          type="button"
                        >
                          <span aria-hidden="true" />
                        </button>
                        {PROJECT_COLOR_IDS.map((color) => (
                          <button
                            aria-checked={pageDraft.colorId === color}
                            aria-label={PROJECT_COLOR_LABELS[color]}
                            className={
                              pageDraft.colorId === color
                                ? "projectColorSwatch projectColorSwatch--selected"
                                : "projectColorSwatch"
                            }
                            data-project-color={color}
                            key={color}
                            onClick={() => setPageDraft({ ...pageDraft, colorId: color })}
                            role="radio"
                            {...tip(PROJECT_COLOR_LABELS[color])}
                            type="button"
                          >
                            <span aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {error ? (
                    <p className="fieldError" role="alert">
                      {error}
                    </p>
                  ) : null}
                  <div className="dialogActions formDialogActions">
                    <button
                      className="primaryButton"
                      disabled={c.savingItem || Boolean(pageError(pageDraft.name, pageDraft.pageId))}
                      onClick={() => void savePage()}
                      type="button"
                    >
                      {pageDraft.mode === "add" ? "追加" : "保存"}
                    </button>
                    <button
                      className="secondaryButton dialogCancelButton"
                      onClick={() => {
                        setError(null);
                        setPageDraft(null);
                      }}
                      type="button"
                    >
                      キャンセル
                    </button>
                  </div>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>{" "}
      <AnimatePresence initial={false}>
        {buttonDraft && (
          <ExitPresence key="dictionary-button-dialog">
            {(exiting, exitProps) => (
              <div className="modalBackdrop" role="presentation" {...exitProps}>
                <section
                  aria-modal={buttonDraft.creating ? true : undefined}
                  aria-label={buttonDraft.creating ? "辞書に登録" : "ボタン編集"}
                  className="dropDialog editDialog dictionaryParityDialog buttonEditDialog"
                  role="dialog"
                  tabIndex={-1}
                >
                  <DictionaryDialogBehavior
                    onRequestClose={requestCloseButtonEdit}
                    exiting={exiting}
                    suspended={Boolean(confirmation)}
                  />
                  <div className="buttonEditDialogHeader modalTitleRow">
                    <div>
                      <p className="eyebrow">Button</p>
                      <h2>{buttonDraft.creating ? "辞書に登録" : "ボタンを編集"}</h2>
                    </div>
                    <button
                      aria-label={buttonDraft.creating ? "登録を閉じる" : "ボタン編集を閉じる"}
                      className="iconButton"
                      onClick={requestCloseButtonEdit}
                      {...tip("閉じる")}
                      type="button"
                    >
                      <UiIcon name="close" size={16} />
                    </button>
                  </div>
                  <div className="buttonEditDialogBody app-scrollbar">
                    <section className="buttonEditSection">
                      <h3>基本</h3>
                      <label className="fieldStack">
                        <span>ラベル</span>
                        <input autoComplete="off"
                          autoFocus
                          className="textInput"
                          maxLength={48}
                          onChange={(event) =>
                            setButtonDraft({ ...buttonDraft, label: event.target.value })
                          }
                          value={buttonDraft.label}
                        />
                      </label>
                      <GroupModeField
                        existingGroup={buttonDraft.existingGroup}
                        groupMode={buttonDraft.groupMode}
                        groups={groups}
                        newGroup={buttonDraft.newGroup}
                        onExistingGroupChange={(existingGroup) =>
                          setButtonDraft({ ...buttonDraft, existingGroup })
                        }
                        onGroupModeChange={(groupMode) =>
                          setButtonDraft({
                            ...buttonDraft,
                            groupMode,
                            existingGroup: buttonDraft.existingGroup || groups[0] || "未分類",
                          })
                        }
                        onNewGroupChange={(newGroup) => setButtonDraft({ ...buttonDraft, newGroup })}
                      />
                    </section>
                    <section className="buttonEditSection">
                      <h3>表示先</h3>
                      <div className="displayTargetList">
                        <label className="displayTargetItem">
                          <input
                            checked={buttonDraft.showInSidebar}
                            onChange={(event) =>
                              setButtonDraft({ ...buttonDraft, showInSidebar: event.target.checked })
                            }
                            type="checkbox"
                          />
                          <strong>左サイドバーに表示</strong>
                        </label>
                        <label className="displayTargetItem">
                          <input
                            checked={buttonDraft.showInOverlay}
                            disabled={buttonDraft.creating}
                            onChange={(event) =>
                              setButtonDraft({ ...buttonDraft, showInOverlay: event.target.checked })
                            }
                            type="checkbox"
                          />
                          <strong>辞書に表示</strong>
                        </label>
                      </div>
                      {buttonDraft.showInOverlay ? (
                        <div className="fieldStack">
                          <span>辞書ページ</span>
                          <select
                            className="textInput"
                            onChange={(event) =>
                              setButtonDraft({
                                ...buttonDraft,
                                overlayPageId: event.target.value || null,
                              })
                            }
                            value={buttonDraft.overlayPageId ?? ""}
                          >
                            <option value="">未分類</option>
                            {pages.map((page) => (
                              <option key={page.id} value={page.id}>
                                {page.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : null}
                    </section>
                    <details className="buttonEditOptional">
                      <summary>検索・説明（任意）</summary>
                      <div className="buttonEditOptionalBody">
                        <label className="fieldStack">
                          <span>検索キーワード</span>
                          <textarea autoComplete="off"
                            className="textInput aliasesInput"
                            onChange={(event) =>
                              setButtonDraft({ ...buttonDraft, aliasesInput: event.target.value })
                            }
                            value={buttonDraft.aliasesInput}
                          />
                        </label>
                        <label className="fieldStack">
                          <span>説明</span>
                          <textarea autoComplete="off"
                            className="textInput aliasesInput"
                            onChange={(event) =>
                              setButtonDraft({ ...buttonDraft, description: event.target.value })
                            }
                            value={buttonDraft.description}
                          />
                        </label>
                      </div>
                    </details>
                    <section className="buttonEditSection">
                      <h3>実行アクション</h3>
                      <div className="actionEditor">
                        {buttonDraft.actions.map((action, index) => (
                          <div className="actionRow buttonEditActionRow" key={action.draftId}>
                            <select
                              onChange={(event) => {
                                const next = makeAction(
                                  event.target.value as LauncherAction["type"],
                                  valueOf(action),
                                );
                                setButtonDraft({
                                  ...buttonDraft,
                                  actions: buttonDraft.actions.map((item) =>
                                    item.draftId === action.draftId ? next : item,
                                  ),
                                });
                              }}
                              value={action.type}
                            >
                              <option value="open_app">アプリ</option>
                              <option value="open_folder">フォルダ</option>
                              <option value="open_file">ファイル</option>
                              <option value="open_url">URL</option>
                              <option value="run_script">スクリプト</option>
                              <option value="open_shell_special">Windows特殊項目</option>
                            </select>
                            <input autoComplete="off"
                              className="textInput"
                              disabled={action.type === "open_shell_special"}
                              onChange={(event) =>
                                setButtonDraft({
                                  ...buttonDraft,
                                  actions: buttonDraft.actions.map((item) =>
                                    item.draftId === action.draftId
                                      ? setValue(action, event.target.value)
                                      : item,
                                  ),
                                })
                              }
                              value={valueOf(action)}
                            />
                            <div className="buttonEditActionButtons">
                              {buttonDraft.actions.length > 1 ? (
                                <>
                                  <button
                                    aria-label="アクションを上へ"
                                    className="iconButton"
                                    disabled={index === 0}
                                    onClick={() => {
                                      const actions = [...buttonDraft.actions];
                                      const above = actions[index - 1];
                                      const here = actions[index];
                                      if (!above || !here) return;
                                      [actions[index - 1], actions[index]] = [here, above];
                                      setButtonDraft({ ...buttonDraft, actions });
                                    }}
                                    type="button"
                                  >
                                    ↑
                                  </button>
                                  <button
                                    aria-label="アクションを下へ"
                                    className="iconButton"
                                    disabled={index === buttonDraft.actions.length - 1}
                                    onClick={() => {
                                      const actions = [...buttonDraft.actions];
                                      const below = actions[index + 1];
                                      const here = actions[index];
                                      if (!below || !here) return;
                                      [actions[index + 1], actions[index]] = [here, below];
                                      setButtonDraft({ ...buttonDraft, actions });
                                    }}
                                    type="button"
                                  >
                                    ↓
                                  </button>
                                </>
                              ) : null}
                              <button
                                aria-label="アクションを削除"
                                className="iconButton"
                                onClick={() =>
                                  setButtonDraft({
                                    ...buttonDraft,
                                    actions: buttonDraft.actions.filter(
                                      (item) => item.draftId !== action.draftId,
                                    ),
                                  })
                                }
                                type="button"
                              >
                                <UiIcon name="close" size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                        <button
                          className="primaryButton buttonEditAddAction"
                          onClick={() =>
                            setButtonDraft({
                              ...buttonDraft,
                              actions: [...buttonDraft.actions, makeAction("open_app")],
                            })
                          }
                          type="button"
                        >
                          ＋ アクションを追加
                        </button>
                      </div>
                    </section>
                    {error ? (
                      <p className="fieldError" role="alert">
                        {error}
                      </p>
                    ) : null}
                  </div>
                  <div className="dialogActions formDialogActions buttonEditDialogFooter">
                    <button className="primaryButton" disabled={c.savingItem} aria-busy={c.savingItem} onClick={() => void saveButton()} type="button">
                      {buttonDraft.creating ? "登録" : "保存"}
                    </button>
                    <button
                      className="secondaryButton dialogCancelButton"
                      onClick={requestCloseButtonEdit}
                      type="button"
                    >
                      キャンセル
                    </button>
                  </div>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <ConfirmDialog
        {...(confirmation ?? { title: "", confirmLabel: "確定", onConfirm: () => undefined })}
        onCancel={() => setConfirmation(null)}
        open={Boolean(confirmation)}
      />
    </>
  );
}

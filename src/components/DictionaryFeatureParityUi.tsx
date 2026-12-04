import { useEffect, useRef } from "react";
import { AnimatePresence } from "motion/react";
import { OVERLAY_PAGE_NAME_MAX_CHARS } from "../constants";
import type { LauncherAction } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContextMenu, ContextMenuItem } from "./ContextMenu";
import {
  makeAction,
  setValue,
  valueOf,
  type DictionaryFeatureParityController,
} from "./DictionaryFeatureParity";
import { UiIcon } from "./UiIcon";
import { GroupModeField } from "./GroupModeField";
import { ExitPresence } from "./ExitPresence";
import { tip } from "../tooltip/tooltip";

const DIALOG_FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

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
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
        (element) => !element.hidden,
      );
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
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

export function DictionaryFeatureParityUi({ c }: { c: DictionaryFeatureParityController }) {
  const {
    addButtonToSidebar,
    buttonDraft,
    canRevealButton,
    canMoveButton,
    confirmation,
    deleteButton,
    deletePage,
    dropDraft,
    editButton,
    error,
    groups,
    menu,
    moveButton,
    movePage,
    pageDraft,
    pageError,
    pages,
    register,
    revealButton,
    requestCloseButtonEdit,
    saveButton,
    savePage,
    setButtonDraft,
    setConfirmation,
    setDropDraft,
    setError,
    setMenu,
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
              {!searchActive ? (
                <>
                  <ContextMenuItem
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
              <ContextMenuItem className="contextMenuDanger" onClick={() => deletePage(menu.page)}>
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
                        if (event.key === "Enter" && !pageError(pageDraft.name, pageDraft.pageId))
                          void savePage();
                        if (event.key === "Escape") setPageDraft(null);
                      }}
                      value={pageDraft.name}
                    />
                    {pageError(pageDraft.name, pageDraft.pageId) ? (
                      <small className="fieldError">{pageError(pageDraft.name, pageDraft.pageId)}</small>
                    ) : null}
                  </label>
                  {error ? (
                    <p className="fieldError" role="alert">
                      {error}
                    </p>
                  ) : null}
                  <div className="dialogActions">
                    <button
                      className="secondaryButton"
                      onClick={() => {
                        setError(null);
                        setPageDraft(null);
                      }}
                      type="button"
                    >
                      キャンセル
                    </button>
                    <button
                      className="primaryButton"
                      disabled={Boolean(pageError(pageDraft.name, pageDraft.pageId))}
                      onClick={() => void savePage()}
                      type="button"
                    >
                      {pageDraft.mode === "add" ? "追加" : "保存"}
                    </button>
                  </div>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>{" "}
      <AnimatePresence initial={false}>
        {dropDraft && (
          <ExitPresence key="dictionary-drop-dialog">
            {(exiting, exitProps) => (
              <div className="modalBackdrop" role="presentation" {...exitProps}>
                <section
                  aria-label="ボタン登録"
                  aria-modal="true"
                  className="dropDialog modalLongForm dictionaryParityDialog app-scrollbar"
                  role="dialog"
                  tabIndex={-1}
                >
                  <DictionaryDialogBehavior
                    onRequestClose={() => {
                      setError(null);
                      setDropDraft(null);
                    }}
                    exiting={exiting}
                    suspended={Boolean(confirmation)}
                  />
                  <div>
                    <p className="eyebrow">Register</p>
                    <h2>辞書へ登録</h2>
                  </div>
                  <label className="fieldStack">
                    <span>ラベル</span>
                    <input autoComplete="off"
                      autoFocus
                      className="textInput"
                      maxLength={48}
                      onChange={(event) => setDropDraft({ ...dropDraft, label: event.target.value })}
                      value={dropDraft.label}
                    />
                  </label>
                  <label className="fieldStack">
                    <span>グループ</span>
                    <input autoComplete="off"
                      className="textInput"
                      list="dictionary-groups"
                      onChange={(event) => setDropDraft({ ...dropDraft, group: event.target.value })}
                      value={dropDraft.group}
                    />
                  </label>
                  <datalist id="dictionary-groups">
                    {groups.map((group) => (
                      <option key={group} value={group} />
                    ))}
                  </datalist>
                  <div className="displayTargetList">
                    <label className="displayTargetItem">
                      <input
                        checked={dropDraft.showInSidebar}
                        onChange={(event) =>
                          setDropDraft({ ...dropDraft, showInSidebar: event.target.checked })
                        }
                        type="checkbox"
                      />
                      <strong>左サイドバーに表示</strong>
                    </label>
                    <label className="displayTargetItem">
                      <input
                        checked={dropDraft.showInOverlay}
                        onChange={(event) =>
                          setDropDraft({ ...dropDraft, showInOverlay: event.target.checked })
                        }
                        type="checkbox"
                      />
                      <strong>辞書に表示</strong>
                    </label>
                  </div>
                  {dropDraft.showInOverlay ? (
                    <label className="fieldStack">
                      <span>辞書ページ</span>
                      <select
                        className="textInput"
                        onChange={(event) =>
                          setDropDraft({ ...dropDraft, overlayPageId: event.target.value || null })
                        }
                        value={dropDraft.overlayPageId ?? ""}
                      >
                        <option value="">未分類</option>
                        {pages.map((page) => (
                          <option key={page.id} value={page.id}>
                            {page.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <p className="dropSource">{dropDraft.source}</p>
                  {error ? (
                    <p className="fieldError" role="alert">
                      {error}
                    </p>
                  ) : null}
                  <div className="dialogActions">
                    <button
                      className="secondaryButton"
                      onClick={() => {
                        setError(null);
                        setDropDraft(null);
                      }}
                      type="button"
                    >
                      キャンセル
                    </button>
                    <button className="primaryButton" onClick={() => void register()} type="button">
                      登録
                    </button>
                  </div>
                </section>
              </div>
            )}
          </ExitPresence>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {buttonDraft && (
          <ExitPresence key="dictionary-button-dialog">
            {(exiting, exitProps) => (
              <div className="modalBackdrop" role="presentation" {...exitProps}>
                <section
                  aria-label="ボタン編集"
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
                      <h2>ボタンを編集</h2>
                    </div>
                    <button
                      aria-label="ボタン編集を閉じる"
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
                                      [actions[index - 1], actions[index]] = [
                                        actions[index],
                                        actions[index - 1],
                                      ];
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
                                      [actions[index + 1], actions[index]] = [
                                        actions[index],
                                        actions[index + 1],
                                      ];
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
                    <button className="primaryButton" onClick={() => void saveButton()} type="button">
                      保存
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

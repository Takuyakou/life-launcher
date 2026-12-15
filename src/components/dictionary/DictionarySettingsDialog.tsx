import { ExitPresence } from "../ExitPresence";
import { DictionaryTaskbarSetting } from "../DictionaryTaskbarSetting";
import { UiIcon } from "../UiIcon";
import { SlidingFace } from "../SlidingFace";
import { AnimatePresence } from "motion/react";
import { tip } from "../../tooltip/tooltip";

import type { DictionaryWindowLifecycle } from "./useDictionaryWindowLifecycle";

type DictionarySettingsDialogProps = {
  tileSizeDraft: DictionaryWindowLifecycle["tileSizeDraft"];
  setTileSizeDraft: DictionaryWindowLifecycle["setTileSizeDraft"];
  viewModeDraft: DictionaryWindowLifecycle["viewModeDraft"];
  setViewModeDraft: DictionaryWindowLifecycle["setViewModeDraft"];
  settingsOpen: DictionaryWindowLifecycle["settingsOpen"];
  settingsDialogRef: DictionaryWindowLifecycle["settingsDialogRef"];
  closeDictionarySettings: DictionaryWindowLifecycle["closeDictionarySettings"];
  saveDictionarySettings: DictionaryWindowLifecycle["saveDictionarySettings"];
};

/** The dictionary settings dialog (view mode, icon size, Start menu). */
export function DictionarySettingsDialog({
  tileSizeDraft,
  setTileSizeDraft,
  viewModeDraft,
  setViewModeDraft,
  settingsOpen,
  settingsDialogRef,
  closeDictionarySettings,
  saveDictionarySettings,
}: DictionarySettingsDialogProps) {
  return (
    <AnimatePresence initial={false}>
      {settingsOpen && (
        <ExitPresence key="dictionary-settings">
          {(_exiting, exitProps) => (
            <div className="dictionarySettingsBackdrop" role="presentation" {...exitProps}>
              <section
                aria-labelledby="dictionary-settings-title"
                className="dictionarySettingsDialog app-scrollbar"
                onPointerDown={(event) => event.stopPropagation()}
                ref={settingsDialogRef}
                role="dialog"
              >
                <header className="dictionarySettingsHeader">
                  <div>
                    <p className="eyebrow">Dictionary</p>
                    <h2 id="dictionary-settings-title">辞書の設定</h2>
                  </div>
                  <button
                    aria-label="辞書の設定を閉じる"
                    className="dictionaryWindowClose"
                    onClick={closeDictionarySettings}
                    {...tip("閉じる")}
                    type="button"
                  >
                    <UiIcon name="close" size={16} />
                  </button>
                </header>
                <fieldset className="dictionarySizeFieldset dictionaryViewFieldset">
                  <legend>表示形式</legend>
                  <div
                    aria-label="表示形式"
                    className="dictionarySizeOptions dictionaryViewOptions"
                    role="radiogroup"
                  >
                    {(
                      [
                        ["tile", "タイル"],
                        ["list", "リスト"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        aria-checked={viewModeDraft === value}
                        className={viewModeDraft === value ? "isSelected" : undefined}
                        key={value}
                        onClick={() => setViewModeDraft(value)}
                        role="radio"
                        type="button"
                      >
                        {viewModeDraft === value && (
                          <SlidingFace className="dictionaryChoiceFace" layoutId="dictionary-view-choice" />
                        )}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="dictionarySizeFieldset">
                  <legend>アイコンサイズ</legend>
                  <p>項目の密度を選びます。自動ではウィンドウ幅に合わせます。</p>
                  <div
                    aria-label="アイコンサイズ"
                    className="dictionarySizeOptions"
                    role="radiogroup"
                  >
                    {(
                      [
                        ["auto", "自動"],
                        ["tiny", "極小"],
                        ["small", "小"],
                        ["medium", "中"],
                        ["large", "大"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        aria-checked={tileSizeDraft === value}
                        className={tileSizeDraft === value ? "isSelected" : undefined}
                        key={value}
                        onClick={() => setTileSizeDraft(value)}
                        role="radio"
                        type="button"
                      >
                        {tileSizeDraft === value && (
                          <SlidingFace className="dictionaryChoiceFace" layoutId="dictionary-size-choice" />
                        )}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                {/* V165 PR 4a: the taskbar button can be made from the dictionary too. It acts at
                      once (not on 保存), like in the main settings. */}
                <fieldset className="dictionarySizeFieldset dictionaryTaskbarFieldset">
                  <legend>辞書をスタートメニューに置く</legend>
                  <DictionaryTaskbarSetting placement="dictionary" />
                </fieldset>
                <footer className="dictionarySettingsActions">
                  <button className="primaryButton" onClick={saveDictionarySettings} type="button">
                    保存
                  </button>
                  <button className="dangerButton" onClick={closeDictionarySettings} type="button">
                    キャンセル
                  </button>
                </footer>
              </section>
            </div>
          )}
        </ExitPresence>
      )}
    </AnimatePresence>
  );
}

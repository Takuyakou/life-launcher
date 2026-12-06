import { useEffect, useRef, useState } from "react";
import {
  createDictionaryShortcut,
  loadDictionaryShortcutStatus,
  type DictionaryShortcutStatus,
} from "../tauri";

/**
 * V165 PR 3.11: 辞書だけをタスクバーに置く。
 * Windows はアプリから直接ピン留めできないので、スタートメニューに「Life Launcher 辞書」
 * (辞書だけを開く・辞書のアイコン)を作り、ピン留めは利用者がそこから行う。
 */
/**
 * V165 PR 4a: the same control in the dictionary's own settings. There the dialog's legend is the
 * title, so the heading is left out and the frame of the main settings is not drawn.
 */
type DictionaryTaskbarSettingProps = { placement?: "settings" | "dictionary" };

export function DictionaryTaskbarSetting({ placement = "settings" }: DictionaryTaskbarSettingProps) {
  const [status, setStatus] = useState<DictionaryShortcutStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const messageRef = useRef<HTMLParagraphElement | null>(null);

  // V165 PR 4a: in a short window the result can be below the fold; bring it into view.
  useEffect(() => {
    if (message) messageRef.current?.scrollIntoView({ block: "nearest" });
  }, [message]);

  useEffect(() => {
    let disposed = false;
    void loadDictionaryShortcutStatus()
      .then((next) => {
        if (!disposed) setStatus(next);
      })
      .catch(() => {
        if (!disposed) setStatus({ supported: false, exists: false });
      });
    return () => {
      disposed = true;
    };
  }, []);

  const create = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await createDictionaryShortcut();
      setStatus({ supported: true, exists: true });
      setMessage({
        tone: "ok",
        // V165 PR 4a: just the result (the owner: the how-to is not needed here).
        text: "スタートメニューに「Life Launcher 辞書」を作りました。",
      });
    } catch (error) {
      setMessage({
        tone: "error",
        text: `作れませんでした: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const supported = status?.supported ?? false;
  const messageLine = message && (
    <p
      className={
        message.tone === "error"
          ? "dictionaryTaskbarMessage dictionaryTaskbarMessage--error"
          : "dictionaryTaskbarMessage"
      }
      ref={messageRef}
      role="status"
    >
      {message.text}
    </p>
  );

  // V165 PR 4a: in the dictionary's settings it is one more choice like the others above it — the
  // legend says what it is, one button of the same size says 「設定」, and only the result follows.
  if (placement === "dictionary") {
    return (
      <section
        aria-label="辞書をスタートメニューに置く"
        className="dictionaryTaskbarSetting dictionaryTaskbarSetting--inDictionary"
      >
        <div className="dictionarySizeOptions">
          <button
            disabled={!supported || busy}
            onClick={() => void create()}
            type="button"
          >
            {busy ? "設定しています" : "設定"}
          </button>
          {status?.exists && !message && <span className="dictionaryTaskbarState">設定済み</span>}
        </div>
        {status && !status.supported && <p>この起動では使えません</p>}
        {messageLine}
      </section>
    );
  }

  return (
    <section aria-labelledby="settings-dictionary-taskbar-title" className="dictionaryTaskbarSetting">
      <h4 id="settings-dictionary-taskbar-title">辞書をスタートメニューに置く</h4>
      <p>
        スタートメニューに「Life Launcher 辞書」を作ります。タスクバーにピン留めすると、辞書だけを開くボタンになります。
      </p>
      <div className="settingsButtonRow">
        <button
          className="secondaryButton settingsButton--neutral"
          disabled={!supported || busy}
          onClick={() => void create()}
          type="button"
        >
          {busy ? "作っています" : status?.exists ? "作り直す" : "スタートメニューに作る"}
        </button>
        {status?.exists && !message && <span className="dictionaryTaskbarState">作成済み</span>}
      </div>
      {status && !status.supported && (
        <p>この起動では作れません(テスト用の起動、または Windows 以外)。</p>
      )}
      {messageLine}
    </section>
  );
}

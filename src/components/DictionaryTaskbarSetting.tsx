import { useEffect, useState } from "react";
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
export function DictionaryTaskbarSetting() {
  const [status, setStatus] = useState<DictionaryShortcutStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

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
        text: "スタートメニューに「Life Launcher 辞書」を作りました。右クリックして「タスクバーにピン留めする」を選んでください(「詳細」の中にあることもあります)。",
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
  return (
    <section aria-labelledby="settings-dictionary-taskbar-title" className="dictionaryTaskbarSetting">
      <h4 id="settings-dictionary-taskbar-title">辞書をタスクバーに置く</h4>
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
      {message && (
        <p
          className={
            message.tone === "error"
              ? "dictionaryTaskbarMessage dictionaryTaskbarMessage--error"
              : "dictionaryTaskbarMessage"
          }
          role="status"
        >
          {message.text}
        </p>
      )}
    </section>
  );
}

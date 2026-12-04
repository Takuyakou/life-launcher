import { tip } from "../tooltip/tooltip";

type ShortcutBadgeProps = {
  label: string;
  shortcut: string | null | undefined;
  registered: boolean;
  tone?: "accent" | "muted";
  /** v1.6.5 PR 3.6: the badge stands alone (no words beside it say what the key does), so its
   * tooltip says it. Leave it off inside a button whose words already say it. */
  describe?: boolean;
};

export function ShortcutBadge({
  label,
  shortcut,
  registered,
  tone = "accent",
  describe = false,
}: ShortcutBadgeProps) {
  const value = shortcut?.trim();
  if (!value) return null;

  const title = registered
    ? `${label}: ${value}`
    : `${label}: ${value}（ショートカットを登録できていません）`;
  // A badge standing alone says what its key does. Inside a button whose words say it, the badge
  // only repeats its key when the key is cut off. A key that could not be registered says so.
  const tooltip = describe
    ? tip(registered ? label : `${label}（ショートカットを登録できていません）`, { key: value })
    : registered
      ? tip(null, { key: value, overflow: true })
      : tip("ショートカットを登録できていません", { key: value });
  return (
    <kbd
      className={`uiKey${tone === "accent" ? " uiKey--accent" : ""}${
        registered ? "" : " shortcutBadge--unavailable"
      }`}
      {...tooltip}
      aria-label={title}
    >
      {value}
    </kbd>
  );
}

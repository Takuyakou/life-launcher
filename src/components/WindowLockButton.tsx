import { tip } from "../tooltip/tooltip";
import { UiIcon } from "./UiIcon";

export function WindowLockButton({
  locked,
  onToggle,
  className,
  size,
}: {
  locked: boolean;
  onToggle: () => void;
  className: string;
  size: 16 | 18;
}) {
  const description = locked
    ? "ロック中: 常に手前に表示します"
    : "ロック解除中: 範囲外クリックで閉じます";
  return (
    <button
      aria-label={locked ? "範囲外クリックで閉じる: オフ" : "範囲外クリックで閉じる: オン"}
      aria-description={description}
      aria-pressed={locked}
      className={className}
      onClick={onToggle}
      {...tip(description)}
      type="button"
    >
      <UiIcon name={locked ? "lock" : "unlock"} size={size} />
    </button>
  );
}

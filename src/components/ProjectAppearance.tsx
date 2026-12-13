import type { ProjectEditDraft } from "../app/dashboardTypes";
import { PROJECT_ICON_IDS } from "../types";
import { PROJECT_COLOR_IDS, PROJECT_COLOR_LABELS, PROJECT_ICON_LABELS, resolveProjectColorId } from "../projectIdentity";
import { tip } from "../tooltip/tooltip";
import { ProjectIcon } from "./ProjectIcon";
import { UiIcon } from "./UiIcon";

type Props = {
  draft: ProjectEditDraft;
  update: (draft: ProjectEditDraft) => void;
  disabled: boolean;
};

export function ProjectAppearance({ draft, update, disabled }: Props) {
  const color = resolveProjectColorId(draft.id, draft.colorId);
  const step = draft.nextStep?.text.trim();
  return (
    <fieldset className="projectAppearance" data-project-color={color} disabled={disabled}>
      <div className="appearancePreview">
        <span className="appearanceTile">
          {draft.iconId ? <ProjectIcon iconId={draft.iconId} /> : <span className="projectIdentityDot" />}
        </span>
        <div>
          <strong>{draft.name.trim() || "プロジェクト名"}</strong>
          {step && <small>{step}</small>}
        </div>
      </div>
      <div className="appearanceLabel">
        プロジェクトカラー
        {!draft.isNew && (
          <button type="button" aria-pressed={!draft.colorId} onClick={() => update({ ...draft, colorId: undefined })}>
            自動
          </button>
        )}
      </div>
      <div className="projectColorPalette" role="radiogroup" aria-label="プロジェクトカラー">
        {PROJECT_COLOR_IDS.map((id) => (
          <button
            aria-label={PROJECT_COLOR_LABELS[id]}
            role="radio"
            className={color === id ? "projectColorSwatch projectColorSwatch--selected" : "projectColorSwatch"}
            aria-checked={color === id}
            data-project-color={id}
            key={id}
            onClick={() => update({ ...draft, colorId: id })}
            type="button"
            {...tip(PROJECT_COLOR_LABELS[id])}
          >
            <span>{draft.appearanceOnly && color === id && <UiIcon name="check" size={16} />}</span>
          </button>
        ))}
      </div>
      <div className="appearanceLabel">
        アイコン
        <button
          aria-pressed={!draft.iconId}
          onClick={() => update({ ...draft, iconId: undefined })}
          type="button"
        >
          色のみ
        </button>
      </div>
      <div className="appearanceIcons" role="group" aria-label="プロジェクトアイコン">
        {PROJECT_ICON_IDS.map((id) => (
          <button
            key={id}
            aria-pressed={draft.iconId === id}
            aria-label={PROJECT_ICON_LABELS[id]}
            onClick={() => update({ ...draft, iconId: id })}
            type="button"
            {...tip(PROJECT_ICON_LABELS[id])}
          >
            <ProjectIcon iconId={id} />
          </button>
        ))}
      </div>
    </fieldset>
  );
}

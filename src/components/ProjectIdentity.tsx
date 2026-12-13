import { ProjectIcon } from "./ProjectIcon";
import type { ProjectColorId, ProjectIconId } from "../types";
import { resolveProjectColorId } from "../projectIdentity";
import { tip } from "../tooltip/tooltip";

type ProjectIdentityProps = {
  projectId: string;
  name: string;
  colorId?: ProjectColorId | null;
  iconId?: ProjectIconId;
  compact?: boolean;
  onEditAppearance?: () => void;
};

export function ProjectIdentity({
  projectId,
  name,
  colorId,
  iconId,
  compact = false,
  onEditAppearance,
}: ProjectIdentityProps) {
  const resolvedColor = resolveProjectColorId(projectId, colorId);
  const mark = iconId ? <ProjectIcon iconId={iconId} /> : <span aria-hidden="true" className="projectIdentityDot" />;
  return (
    <span
      className={compact ? "projectIdentity projectIdentity--compact" : "projectIdentity"}
      data-project-color={resolvedColor}
    >
      {onEditAppearance ? (
        <button
          className="projectAppearanceButton"
          type="button"
          aria-label={`${name}の色とアイコン`}
          {...tip("色とアイコン")}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
            onEditAppearance();
          }}
        >
          {mark}
        </button>
      ) : mark}
      <span className="projectIdentityName" {...tip(name, { overflow: true })}>
        {name}
      </span>
    </span>
  );
}

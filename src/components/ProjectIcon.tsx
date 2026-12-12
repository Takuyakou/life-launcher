import type { ProjectIconId } from "../types";

// Only paths shipped with the app may be rendered, including in the import preview.
const paths: Record<ProjectIconId, string> = {
  code: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  terminal: "M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2zM6 9l3 3-3 3m6 0h5",
  pen: "M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  music: "M9 18V6l11-3v12M9 18a3.3 2.6 0 1 1-6.6 0 3.3 2.6 0 1 1 6.6 0M20 15a3.3 2.6 0 1 1-6.6 0 3.3 2.6 0 1 1 6.6 0",
  brush: "M8 14 18 3q1.5-1.5 3 0t0 3L11 16m-3-2q-4 0-4 4 0 2-2 3 10 2 9-5z",
  caseWork: "M4 7h16q2 0 2 2v10q0 1-2 1H4q-2 0-2-1V9q0-2 2-2zm4 0V4q0-1 1-1h6q1 0 1 1v3M2 11q10 5 20 0M12 13v2",
  folder: "M2 6q0-2 2-2h6l2 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z",
  box: "M12 2 2.5 7v10l9.5 5 9.5-5V7zM2.5 7l9.5 5 9.5-5M12 12v10M7 4.5l9.5 5",
  camera: "M3 7h4l2-3h6l2 3h4q1 0 1 1v11q0 1-1 1H3q-1 0-1-1V8q0-1 1-1zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  mountain: "M2 19 9 6l4 7 3-5 6 11zM6 12l3 1 2-2M17 4h.1",
  coffee: "M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 10h2a3 3 0 0 1 0 6h-2M6 3v2m5-2v2",
  home: "M3 10l9-7 9 7v11h-7v-7h-4v7H3z",
  heart: "M12 21 3 12C-2 4 8 0 12 7c4-7 14-3 9 5z",
  plant: "M12 21v-8M12 16C5 16 3 12 3 8c6 0 9 2 9 8ZM12 13C12 6 16 3 22 3c0 6-3 10-10 10Z",
  cup: "M7 3h10v6a5 5 0 0 1-10 0zM7 5H3q0 7 5 7M17 5h4q0 7-5 7M12 14v6M7 21h10",
  spark: "M11 3q0 8 8 9-8 1-8 9-1-8-9-9 8-1 9-9M19 2v5m-2.5-2.5h5",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
};

export function ProjectIcon({ iconId }: { iconId: ProjectIconId }) {
  return (
    <svg
      aria-hidden="true"
      className="projectIcon"
      data-project-icon={iconId}
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      width="16"
    >
      <path d={paths[iconId]} />
    </svg>
  );
}

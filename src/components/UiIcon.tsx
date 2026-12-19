import type { SVGProps } from "react";

export type UiIconName =
  | "add"
  | "alert"
  | "back"
  | "bolt"
  | "book"
  | "clock"
  | "check"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "clips"
  | "close"
  | "collapse"
  | "copy"
  | "download"
  | "edit"
  | "external"
  | "fileCode"
  | "fileImages"
  | "fileText"
  | "fileUpload"
  | "flag"
  | "fileWeb"
  | "folder"
  | "folders"
  | "list"
  | "grid"
  | "grip"
  | "heart"
  | "help"
  | "link"
  | "lock"
  | "maximize"
  | "miniMode"
  | "more"
  | "pause"
  | "pin"
  | "play"
  | "power"
  | "records"
  | "refresh"
  | "rename"
  | "search"
  | "settings"
  | "stop"
  | "unlink"
  | "unlock"
  | "window"
  | "windowClose"
  | "windowMaximize"
  | "windowMinimize"
  | "windowRestore";

type UiIconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  name: UiIconName;
  size?: 12 | 16 | 18 | 20 | 24;
};

export function UiIcon({ name, size = 18, className, ...props }: UiIconProps) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
  };

  const content =
    name === "add" ? (
      <path {...common} d="M12 5v14M5 12h14" />
    ) : name === "alert" ? (
      <>
        <path {...common} d="M12 4 3 20h18L12 4Z" />
        <path {...common} d="M12 10v4.5M12 17.5h.01" />
      </>
    ) : name === "back" ? (
      <path {...common} d="m14.5 6-6 6 6 6M9 12h10" />
    ) : name === "book" ? (
      <>
        <path {...common} d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
        <path {...common} d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5Z" />
      </>
    ) : name === "flag" ? (
      <path {...common} d="M6 21V4M6 5h11l-2 4 2 4H6" />
    ) : name === "clock" ? (
      <>
        <circle {...common} cx="12" cy="12" r="8.5" />
        <path {...common} d="M12 7.5V12l3 2" />
      </>
    ) : name === "chevronDown" ? (
      <path {...common} d="m6 9 6 6 6-6" />
    ) : name === "chevronLeft" ? (
      <path {...common} d="m15 6-6 6 6 6" />
    ) : name === "chevronRight" ? (
      <path {...common} d="m9 6 6 6-6 6" />
    ) : name === "close" ? (
      <path {...common} d="m6 6 12 12M18 6 6 18" />
    ) : name === "edit" ? (
      <>
        <path {...common} d="m4 20 4.2-1 10.5-10.5a2.1 2.1 0 0 0-3-3L5.2 16 4 20Z" />
        <path {...common} d="m13.8 7.4 2.8 2.8" />
      </>
    ) : name === "external" ? (
      <>
        <path {...common} d="M14 4h6v6M20 4l-9 9" />
        <path {...common} d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5" />
      </>
    ) : name === "fileCode" ? (
      <>
        <path {...common} d="M6 3.5h8l4 4V21H6V3.5Z" />
        <path {...common} d="M14 3.5V8h4M11 12l-2 2 2 2M15 12l2 2-2 2" />
      </>
    ) : name === "clips" ? (
      // v1.8.0 C1: a clip collection — stacked cards with a bookmark.
      <>
        <path {...common} d="M8 3.5h10.5A1.5 1.5 0 0 1 20 5v12" />
        <rect {...common} height="14" rx="1.5" width="12.5" x="4" y="6.5" />
        <path {...common} d="M8 6.5v6l2-1.5 2 1.5v-6M7 16h6.5M7 18.5h4" />
      </>
    ) : name === "more" ? (
      // v1.8.0 C6: 「…」 (more operations).
      <path {...common} d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth={3} />
    ) : name === "link" ? (
      // v1.8.0 C6: 「次の一手に紐づける」.
      <>
        <path {...common} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
        <path {...common} d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </>
    ) : name === "rename" ? (
      // v1.8.0 C6: 「名前を変更」 (a text cursor in a field).
      <>
        <path {...common} d="M4 7.5h7M4 16.5h7M4 7.5v9" />
        <path {...common} d="M14 5h4M14 19h4M16 5v14" />
      </>
    ) : name === "unlink" ? (
      // v1.8.0 C6: 「登録を解除」 (the tree forgets it; the files stay).
      <>
        <path {...common} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7" />
        <path {...common} d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7" />
        <path {...common} d="M4 4l16 16" />
      </>
    ) : name === "bolt" ? (
      // v1.8.0 C5: 「自動」 (take a link as soon as it is pasted).
      <path {...common} d="M13 3.5 6 13.5h5.5L11 20.5l7-10h-5.5L13 3.5Z" />
    ) : name === "fileUpload" ? (
      // v1.8.0 C5: 「ファイルから取り込む」 (a sheet with an arrow up).
      <>
        <path {...common} d="M6 3.5h8l4 4V21H6V3.5Z" />
        <path {...common} d="M14 3.5V8h4M12 18v-6.5M9.5 14 12 11.5l2.5 2.5" />
      </>
    ) : name === "download" ? (
      // v1.8.0 C3: 「取り込む」.
      <path {...common} d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />
    ) : name === "grip" ? (
      // v1.8.0 G1: the handle a clip card is dragged by (six dots).
      <g fill="currentColor" stroke="none">
        <circle cx="9" cy="6.5" r="1.4" />
        <circle cx="15" cy="6.5" r="1.4" />
        <circle cx="9" cy="12" r="1.4" />
        <circle cx="15" cy="12" r="1.4" />
        <circle cx="9" cy="17.5" r="1.4" />
        <circle cx="15" cy="17.5" r="1.4" />
      </g>
    ) : name === "heart" ? (
      // v1.8.0 C2: a clip's favorite (filled by CSS when it is on).
      <path {...common} d="M12 19.5s-7.5-4.6-7.5-10.1A4.1 4.1 0 0 1 12 7a4.1 4.1 0 0 1 7.5 2.4c0 5.5-7.5 10.1-7.5 10.1Z" />
    ) : name === "fileImages" ? (
      <>
        <path {...common} d="M8.5 3.5h9.5a1.5 1.5 0 0 1 1.5 1.5v11.5" />
        <rect {...common} height="13.5" rx="1.5" width="12" x="4.5" y="7" />
        <path {...common} d="m6.5 18.5 3.2-3.6 2.3 2.3 1.4-1.4 1.6 2.7" />
        <circle {...common} cx="9" cy="11" r="1.2" />
      </>
    ) : name === "fileText" ? (
      <>
        <path {...common} d="M6 3.5h8l4 4V21H6V3.5Z" />
        <path {...common} d="M14 3.5V8h4M9 12h6M9 15h6M9 18h4" />
      </>
    ) : name === "fileWeb" ? (
      <>
        <path {...common} d="M6 3.5h8l4 4V21H6V3.5Z" />
        <path {...common} d="M14 3.5V8h4" />
        <circle {...common} cx="15" cy="16" r="4" />
        <path {...common} d="M11 16h8M15 12c1.1 1.2 1.1 6.8 0 8M15 12c-1.1 1.2-1.1 6.8 0 8" />
      </>
    ) : name === "collapse" ? (
      <>
        <path {...common} d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
        <path {...common} d="m4 9 5-5M20 9l-5-5M4 15l5 5M20 15l-5 5" />
      </>
    ) : name === "folders" ? (
      <path {...common} d="M2 8h6l2 2h9v11H2zM5 5h6l2 2h9v11" />
    ) : name === "folder" ? (
      <path
        {...common}
        d="M3.5 6.5h6l2 2h9v9.8A1.7 1.7 0 0 1 18.8 20H5.2a1.7 1.7 0 0 1-1.7-1.7V6.5Z"
      />
    ) : name === "list" ? (
      <path {...common} d="M4 5h1M9 5h11M4 12h1M9 12h11M4 19h1M9 19h11" />
    ) : name === "grid" ? (
      <>
        <rect {...common} height="7" rx="1.6" width="7" x="4" y="4" />
        <rect {...common} height="7" rx="1.6" width="7" x="13" y="4" />
        <rect {...common} height="7" rx="1.6" width="7" x="4" y="13" />
        <rect {...common} height="7" rx="1.6" width="7" x="13" y="13" />
      </>
    ) : name === "help" ? (
      <>
        <path {...common} d="M9.6 9a2.5 2.5 0 1 1 4.3 1.7c-1.2 1-1.9 1.5-1.9 3.3" />
        <path {...common} d="M12 17.5h.01" />
        <circle {...common} cx="12" cy="12" r="9" />
      </>
    ) : name === "lock" ? (
      <>
        <rect {...common} height="10" rx="2" width="14" x="5" y="10" />
        <path {...common} d="M8 10V7a4 4 0 0 1 8 0v3" />
      </>
    ) : name === "maximize" ? (
      <>
        <path {...common} d="M8 3H3v5M3 3l6 6" />
        <path {...common} d="M16 21h5v-5M21 21l-6-6" />
      </>
    ) : name === "miniMode" ? (
      <>
        <rect {...common} height="15" rx="2" width="17" x="3.5" y="4.5" />
        <path {...common} d="M13 4.5v6h7.5M13 10.5h7.5" />
      </>
    ) : name === "check" ? (
      <path {...common} strokeWidth={2.4} d="m5 12.5 4.5 4.5L19 7.5" />
    ) : name === "copy" ? (
      <>
        <rect {...common} height="12" rx="2" width="12" x="9" y="9" />
        <path {...common} d="M5 15V6a2 2 0 0 1 2-2h8" />
      </>
    ) : name === "pause" ? (
      <path {...common} d="M9 6v12M15 6v12" />
    ) : name === "pin" ? (
      <>
        <path {...common} d="m9 4 6 6m-7 1 5 5m-3-9 6 6M7 17l-3 3" />
        <path {...common} d="m14 4 2 2-3 3 2 2-3 3-5-5 3-3 2 2 3-3Z" />
      </>
    ) : name === "play" ? (
      <path d="m9 6 9 6-9 6V6Z" fill="currentColor" stroke="none" />
    ) : name === "power" ? (
      <>
        <path {...common} d="M12 3v9" />
        <path {...common} d="M7.1 5.7a7 7 0 1 0 9.8 0" />
      </>
    ) : name === "records" ? (
      <>
        <rect {...common} height="16" rx="2" width="14" x="5" y="4" />
        <path {...common} d="M9 9h6M9 13h6M9 17h4" />
      </>
    ) : name === "refresh" ? (
      <>
        <path {...common} d="M20 12a8 8 0 0 0-14.4-4.8L4 9" />
        <path {...common} d="M4 4v5h5M4 12a8 8 0 0 0 14.4 4.8L20 15" />
        <path {...common} d="M20 20v-5h-5" />
      </>
    ) : name === "search" ? (
      <>
        <circle {...common} cx="10.8" cy="10.8" r="6.8" />
        <path {...common} d="m16 16 4.2 4.2" />
      </>
    ) : name === "stop" ? (
      <rect {...common} height="12" rx="1.5" width="12" x="6" y="6" />
    ) : name === "unlock" ? (
      <>
        <rect {...common} height="10" rx="2" width="14" x="5" y="10" />
        <path {...common} d="M16 10V7a4 4 0 0 0-7.5-2" />
      </>
    ) : name === "window" ? (
      <>
        <rect {...common} height="16" rx="2" width="18" x="3" y="4" />
        <path {...common} d="M3 8h18M7 6h.01M10 6h.01" />
      </>
    ) : name === "windowClose" ? (
      <path {...common} strokeWidth={1.2} d="M5 5l14 14M19 5L5 19" />
    ) : name === "windowMaximize" ? (
      <rect {...common} height="16" rx="3" strokeWidth={1.2} width="16" x="4" y="4" />
    ) : name === "windowMinimize" ? (
      <path {...common} strokeWidth={1.2} d="M4 12.5h16" />
    ) : name === "windowRestore" ? (
      <>
        <rect {...common} height="11" rx="2" strokeWidth={1.2} width="11" x="9" y="4" />
        <rect {...common} height="11" rx="2" strokeWidth={1.2} width="11" x="4" y="9" />
      </>
    ) : (
      <>
        <circle {...common} cx="12" cy="12" r="3" />
        <path
          {...common}
          d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.3 2.3-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2h-3.2v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-2.3-2.3.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H4.7v-3.2h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L6 7.7l2.3-2.3.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.2h3.2v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 2.3 2.3-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.2v3.2h-.2a1.7 1.7 0 0 0-1.4 1.2Z"
        />
      </>
    );

  return (
    <svg
      aria-hidden="true"
      className={className ? `uiIcon ${className}` : "uiIcon"}
      data-icon={name}
      focusable="false"
      height={size}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {content}
    </svg>
  );
}

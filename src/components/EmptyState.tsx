import type { MouseEventHandler } from "react";
import { UiIcon, type UiIconName } from "./UiIcon";

type EmptyIcon = UiIconName | "bookmark";

function EmptyMark({ icon }: { icon: EmptyIcon }) {
  return (
    <span aria-hidden="true" className="emptyMark" data-icon={icon}>
      {icon === "bookmark" ? (
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinejoin="round">
          <path d="M6 3h12v18l-6-4-6 4z" />
        </svg>
      ) : <UiIcon name={icon} size={24} />}
    </span>
  );
}

function TodayCards() {
  return (
    <span className="todayCards" aria-hidden="true">
      <span><UiIcon name="book" size={18} /></span>
      <span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round">
          <path d="M5 5v14M2 9v6M8 7v10M16 7v10M19 5v14M22 9v6M8 12h8" />
        </svg>
      </span>
      <span><UiIcon name="add" size={24} /></span>
    </span>
  );
}

type EntryProps = {
  icon: EmptyIcon | "today";
  heading: string;
  detail: string;
  onClick: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
};

/** A single action across the entire card, including its illustration and padding. */
export function EmptyEntry({ icon, heading, detail, onClick, disabled }: EntryProps) {
  const today = icon === "today";
  return (
    <button
      className={today
        ? "emptyEntry todayEmptyStateContent mainActionButton mainActionButton--gold"
        : "emptyEntry sectionEmptyStateContent mainActionButton mainActionButton--gold"}
      aria-label={heading}
      aria-description={detail}
      type="button"
      disabled={disabled}
      onClick={onClick}
    >
      {today ? <TodayCards /> : <EmptyMark icon={icon} />}
      <strong><UiIcon name="add" size={16} />{heading}</strong>
      <span className="emptyEntryDetail">{detail}</span>
    </button>
  );
}

/** Informational states deliberately have no dashed border or pointer feedback. */
export function EmptyHint({ icon, heading, detail }: { icon: EmptyIcon; heading: string; detail: string }) {
  return (
    <div className="emptyHint">
      <EmptyMark icon={icon} />
      <strong>{heading}</strong>
      <span>{detail}</span>
    </div>
  );
}

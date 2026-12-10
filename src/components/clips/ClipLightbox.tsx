import { useEffect, useRef } from "react";
import type { ClipMedia } from "../../types";
import { clipMediaUrl } from "../../tauri";
import { tip } from "../../tooltip/tooltip";
import { UiIcon } from "../UiIcon";

// v1.8.0 C2: a photo at its own size (at most the window). ← → move through the post's photos,
// Escape or a click outside the photo closes.

type ClipLightboxProps = {
  collectionPath: string;
  photos: ClipMedia[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
};

export function ClipLightbox({
  collectionPath,
  photos,
  index,
  onIndexChange,
  onClose,
}: ClipLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(
    typeof document === "undefined" ? null : document.activeElement,
  );
  const photo = photos[index];

  useEffect(() => {
    dialogRef.current?.focus();
    const opener = openerRef.current;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  if (!photo?.file) return null;
  const move = (delta: number) => {
    if (photos.length < 2) return;
    onIndexChange((index + delta + photos.length) % photos.length);
  };

  return (
    <div
      aria-label="画像"
      aria-modal="true"
      className="clipLightbox"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          move(-1);
        }
      }}
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
    >
      <img
        alt={photo.alt ?? ""}
        className="clipLightboxImage"
        src={clipMediaUrl(collectionPath, photo.file)}
        style={{
          maxWidth: photo.width ? `min(${photo.width}px, 100%)` : undefined,
          maxHeight: photo.height ? `min(${photo.height}px, 100%)` : undefined,
        }}
      />
      {photos.length > 1 ? (
        <>
          <button
            aria-label="前の画像"
            className="clipLightboxNav clipLightboxNav--prev"
            onClick={() => move(-1)}
            type="button"
          >
            <UiIcon name="chevronLeft" size={24} />
          </button>
          <button
            aria-label="次の画像"
            className="clipLightboxNav clipLightboxNav--next"
            onClick={() => move(1)}
            type="button"
          >
            <UiIcon name="chevronRight" size={24} />
          </button>
          <span className="clipLightboxCount">
            {index + 1} / {photos.length}
          </span>
        </>
      ) : null}
      <button
        aria-label="閉じる"
        className="clipLightboxClose"
        onClick={onClose}
        {...tip("閉じる (Esc)")}
        type="button"
      >
        <UiIcon name="close" size={20} />
      </button>
    </div>
  );
}

import { createPortal } from "react-dom";

export default function ZoomBadge({ percent }: { percent: number }) {
  if (percent <= 100) return null;
  return createPortal(
    <div className="zoom-badge mono" aria-hidden="true">
      {percent}%
    </div>,
    document.body,
  );
}

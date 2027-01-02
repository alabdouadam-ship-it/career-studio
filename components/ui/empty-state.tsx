"use client";
import type { ReactNode } from "react";
import { Plus } from "lucide-react";

export function EmptyState({
  icon,
  title,
  detail,
  action,
  onAction,
  secondaryAction,
  onSecondaryAction,
  primary = false,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  action?: string;
  onAction?: () => void;
  secondaryAction?: string;
  onSecondaryAction?: () => void;
  primary?: boolean;
}) {
  return (
    <div className="empty-state" role="status">
      <div className="empty-state-icon" aria-hidden="true">
        {icon}
      </div>
      <h2>{title}</h2>
      <p>{detail}</p>
      {(action && onAction) || (secondaryAction && onSecondaryAction) ? (
        <div className="empty-state-actions">
          {action && onAction && (
            <button
              className={"button " + (primary ? "button-primary" : "button-outline")}
              onClick={onAction}
              type="button"
            >
              <Plus size={15} aria-hidden="true" /> {action}
            </button>
          )}
          {secondaryAction && onSecondaryAction && (
            <button className="button button-quiet" onClick={onSecondaryAction} type="button">
              {secondaryAction}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

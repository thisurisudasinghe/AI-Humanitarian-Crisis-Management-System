"use client";

/**
 * One refresh control for dashboards and portals. The action is single-flight,
 * exposes a busy state to assistive technology, and reports real API failures
 * through the application toast surface instead of silently ignoring them.
 */
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useToast } from "@/components/ToastProvider";
import { Icon } from "./Icon";

export function RefreshButton({
  onRefresh,
  label,
  refreshingLabel,
  className = "",
  disabled = false,
  showLabel = true
}: {
  onRefresh: () => Promise<void>;
  label: string;
  refreshingLabel?: string;
  className?: string;
  disabled?: boolean;
  showLabel?: boolean;
}) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function refresh() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      await onRefresh();
    } catch (error) {
      toast.error(localizedErrorMessage(error, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={`btn btn-outline refresh-button ${busy ? "is-refreshing" : ""} ${className}`.trim()}
      onClick={() => void refresh()}
      disabled={disabled || busy}
      aria-busy={busy}
    >
      <span className={`refresh-button__spin ${busy ? "is-spinning" : ""}`}>
        <Icon name="refresh" size={16} />
      </span>
      {showLabel ? (
        <span>{busy ? refreshingLabel ?? t("common.refreshing") : label}</span>
      ) : null}
    </button>
  );
}

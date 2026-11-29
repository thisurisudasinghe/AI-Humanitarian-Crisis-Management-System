"use client";

/**
 * Application-level feedback surface.
 *
 * Messages are never invented: callers pass the server error text or a
 * translation key. Toasts are announced with role=alert/status and are placed
 * above the sticky navigation so feedback is visible without scrolling.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "@/components/safeway/Icon";

type Tone = "success" | "error";

interface ToastMessage {
  id: number;
  message: string;
  tone: Tone;
}

interface ToastContextValue {
  notify: (message: string, tone?: Tone) => void;
  success: (message: string) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
let nextToastId = 1;

function ToastItem({
  toast,
  onDismiss,
  dismissLabel
}: {
  toast: ToastMessage;
  onDismiss: (id: number) => void;
  dismissLabel: string;
}) {
  useEffect(() => {
    const timeout = window.setTimeout(
      () => onDismiss(toast.id),
      toast.tone === "error" ? 9000 : 5500
    );
    return () => window.clearTimeout(timeout);
  }, [toast.id, toast.tone, onDismiss]);

  return (
    <div
      className={`toast toast--${toast.tone} toast--floating`}
      role={toast.tone === "error" ? "alert" : "status"}
    >
      <Icon name={toast.tone === "error" ? "info" : "checkCircle"} size={18} />
      <span>{toast.message}</span>
      <button
        type="button"
        className="toast__dismiss"
        onClick={() => onDismiss(toast.id)}
        aria-label={dismissLabel}
      >
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: Tone = "error") => {
    const text = message.trim();
    if (!text) return;
    setToasts((current) => {
      if (current.some((item) => item.message === text && item.tone === tone)) {
        return current;
      }
      return [
        ...current.slice(-3),
        { id: nextToastId++, message: text, tone }
      ];
    });
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (message) => notify(message, "success"),
      error: (message) => notify(message, "error")
    }),
    [notify]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-label={t("common.notifications")}>
        {toasts.map((toast) => (
          <ToastItem
            key={toast.id}
            toast={toast}
            onDismiss={dismiss}
            dismissLabel={t("ui.dismissMessage")}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider.");
  }
  return context;
}

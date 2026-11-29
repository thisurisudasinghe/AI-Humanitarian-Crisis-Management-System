"use client";

import Link from "next/link";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useCallback, useEffect, useState } from "react";
import { Skeleton } from "@/components/ui";
import { useToast } from "@/components/ToastProvider";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { Icon } from "@/components/safeway/Icon";
import { useT } from "@/lib/i18n";
import { EmptyPanel } from "@/components/safeway/EmptyPanel";
import { formatDate } from "@/lib/admin";

import {
  getInbox,
  markAllRead,
  markRead,
  type NotificationChannel,
  type NotificationDto,
  type NotificationInboxDto,
  type NotificationStatus
} from "@/lib/notifications";

type Filter = "all" | "unread";

const filters: [Filter, string][] = [
  ["all", "notifications.allMessages"],
  ["unread", "notifications.unread"]
];

const channelLabels: Record<NotificationChannel, string> = {
  InApp: "notifications.channelInApp",
  Email: "notifications.channelEmail"
};

const statusLabels: Record<NotificationStatus, string> = {
  Pending: "notifications.statusPending",
  Sent: "notifications.statusSent",
  Failed: "notifications.statusFailed"
};

export default function NotificationsPage() {
  const t = useT();
  const toast = useToast();
  const [inbox, setInbox] = useState<NotificationInboxDto | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const loadInbox = useCallback(async () => {
    setLoading(true);

    try {
      const result = await getInbox({ limit: 100 });
      setInbox(result);
      setLoadFailed(false);
      window.dispatchEvent(new Event("cms:notifications-changed"));
    } catch (error) {
      setLoadFailed(true);
      throw error;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox().catch((error) => {
      toast.error(localizedErrorMessage(error, t));
    });
  }, [loadInbox, t, toast]);

  const items = inbox?.items ?? [];
  const unreadCount = inbox?.unreadCount ?? "—";
  const visibleItems =
    filter === "unread" ? items.filter((notification) => !notification.isRead) : items;

  function notificationMeta(notification: NotificationDto): string {
    const parts = [
      t("notifications.aboutUpdate"),
      t("notifications.updateTime", {
        date: formatDate(notification.sentAt ?? notification.createdAt)
      }),
      t("notifications.updateType", { type: t(channelLabels[notification.channel]) }),
      t("notifications.deliveryStatus", { status: t(statusLabels[notification.status]) }),
      notification.requestId
        ? t("notifications.relatedRequest", { id: notification.requestId })
        : "",
      notification.isRead ? t("notifications.read") : t("notifications.unread")
    ];

    return parts.filter(Boolean).join(" · ");
  }

  async function handleMarkRead(notification: NotificationDto) {
    setBusyId(notification.id);

    try {
      await markRead(notification.id);
      await loadInbox();
    } catch (error) {
      toast.error(localizedErrorMessage(error, t));
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);

    try {
      const result = await markAllRead();
      toast.success(
        result.updated === 0
          ? t("notifications.alreadyRead")
          : t("notifications.markedRead", { count: String(result.updated) })
      );
      await loadInbox();
    } catch (error) {
      toast.error(localizedErrorMessage(error, t));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <>
      <div className="reports-page-head">
        <div>
          <p>{t("notifications.eyebrow")}</p>
          <h1>{t("notifications.title")}</h1>
          <span>{t("notifications.intro")}</span>
        </div>
        <div className="page-header-actions">
          <RefreshButton onRefresh={loadInbox} label={t("common.refresh")} />
          <button
            className="btn btn-outline"
            type="button"
            onClick={handleMarkAllRead}
            disabled={markingAll || unreadCount === 0}
            aria-busy={markingAll}
          >
            <Icon name="check" />
            {markingAll ? t("notifications.marking") : t("notifications.markAllRead")}
          </button>
          <Link className="btn btn-primary" href="/report">
            <Icon name="alert" /> {t("notifications.reportCrisis")}
          </Link>
        </div>
      </div>

      <div className="report-summary">
        {filters.map(([value, label]) => (
          <button
            className={filter === value ? "active" : ""}
            type="button"
            onClick={() => setFilter(value)}
            key={value}
            aria-pressed={filter === value}
          >
            <i>
              <Icon name={value === "unread" ? "bell" : "file"} />
            </i>
            <span>
              <b>{value === "unread" ? unreadCount : inbox?.totalCount ?? "—"}</b>
              <small>{t(label)}</small>
            </span>
          </button>
        ))}
      </div>

      <section className="reports-detail-list" aria-label={t("notifications.title")}>
        {loading ? (
          <div style={{ padding: 24 }}>
            <Skeleton rows={4} />
          </div>
        ) : loadFailed ? (
          <div className="kpi-error-panel" role="alert">
            <p className="error">{t("notifications.loadFailed")}</p>
            <RefreshButton onRefresh={loadInbox} label={t("common.retry")} disabled={loading} />
          </div>
        ) : visibleItems.length === 0 ? (
          <EmptyPanel
            title={filter === "unread" ? t("notifications.allCaughtUp") : t("notifications.noNotifications")}
          >
            {filter === "unread"
              ? t("notifications.allReadCopy")
              : t("notifications.noNotificationsCopy")}
          </EmptyPanel>
        ) : (
          visibleItems.map((notification) => (
            <article className={`notice${notification.isRead ? " notice--read" : ""}`} key={notification.id}>
              <i aria-hidden="true" />
              <div className="notice__content">
                <b>{notification.subject ?? notification.templateKey}</b>
                <p>{notification.body ?? t("notifications.noDetails")}</p>
                <small className="notice__meta">{notificationMeta(notification)}</small>
                {!notification.isRead ? (
                  <button
                    className="btn btn-outline notice__action"
                    type="button"
                    onClick={() => handleMarkRead(notification)}
                    disabled={busyId === notification.id}
                    aria-busy={busyId === notification.id}
                  >
                    {busyId === notification.id
                      ? t("notifications.savingRead")
                      : t("notifications.markRead")}
                  </button>
                ) : null}
              </div>
            </article>
          ))
        )}
      </section>
    </>
  );
}

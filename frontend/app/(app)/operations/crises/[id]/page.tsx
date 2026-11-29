"use client";

import Link from "next/link";
import { formatDate as formatDateForLocale, resolveLocale } from "@/lib/i18n/core";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { useToast } from "@/components/ToastProvider";
import { Icon } from "@/components/safeway/Icon";
import { EmptyPanel } from "@/components/safeway/EmptyPanel";
import { useT } from "@/lib/i18n";
import { StaffRoles } from "@/lib/roles";
import {
  assignCrisisOrganisation,
  caseRequestErrorMessage,
  getCrisisSummary,
  listAssignableOrganisations,
  listAreas,
  listCrises,
  listStaffCaseRequests,
  type AreaRecord,
  type AssignableOrganisation,
  type CaseRequestListItem,
  type CrisisRecord,
  type CrisisSummaryRecord
} from "@/lib/crisis";

function formatDate(value: string): string {
  const resolved = typeof document === "undefined" ? "en" : resolveLocale(document.documentElement.lang);
  return formatDateForLocale(value, resolved);
}

function totalByStatus(summary?: CrisisSummaryRecord): number {
  if (!summary) return 0;
  return Object.values(summary.byStatus).reduce((total, count) => total + count, 0);
}

export default function CrisisDetailPage() {
  const t = useT();
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? params.id : "";

  const [crisis, setCrisis] = useState<CrisisRecord | null>(null);
  const [summary, setSummary] = useState<CrisisSummaryRecord | null>(null);
  const [areas, setAreas] = useState<AreaRecord[]>([]);
  const [requests, setRequests] = useState<CaseRequestListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [organisations, setOrganisations] = useState<AssignableOrganisation[]>([]);
  const [selectedOrganisationId, setSelectedOrganisationId] = useState("");
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [assignmentSuccess, setAssignmentSuccess] = useState("");

  useEffect(() => {
    if (!id) {
      setError(t("operations.crisisDetail.noReference"));
      setLoading(false);
      return;
    }

    let active = true;

    (async () => {
      try {
        setLoading(true);
        setError("");

        const [crises, areaList, requestPage] = await Promise.all([
          listCrises(),
          listAreas(id),
          listStaffCaseRequests({ crisisId: id })
        ]);

        let summaryResult: CrisisSummaryRecord | null = null;
        try {
          summaryResult = await getCrisisSummary(id);
        } catch {
          summaryResult = null;
        }

        if (active) {
          setCrisis(crises.find((item) => item.id === id) ?? null);
          setSummary(summaryResult);
          setAreas(areaList);
          setRequests(requestPage.items);
        }
      } catch (cause) {
        if (active) {
          const message = caseRequestErrorMessage(cause, t("operations.crisisDetail.loadError"), t);
          setError(message);
          toast.error(message);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [id]);

  async function openAssignment() {
    setAssignmentOpen(true);
    setAssignmentError("");
    setAssignmentSuccess("");
    setAssignmentLoading(true);

    try {
      const available = await listAssignableOrganisations();
      setOrganisations(available);
      setSelectedOrganisationId(
        crisis?.assignedOrganisationId ?? available[0]?.id ?? ""
      );
    } catch (cause) {
      const message = caseRequestErrorMessage(
        cause,
        t("operations.crisisDetail.assignmentLoadError"),
        t
      );
      setAssignmentError(message);
      toast.error(message);
    } finally {
      setAssignmentLoading(false);
    }
  }

  async function handleAssignOrganisation() {
    if (!id || !selectedOrganisationId || assignmentSaving) return;

    setAssignmentSaving(true);
    setAssignmentError("");
    setAssignmentSuccess("");

    try {
      await assignCrisisOrganisation(id, selectedOrganisationId);

      const selected = organisations.find(
        (organisation) => organisation.id === selectedOrganisationId
      );

      setCrisis((current) =>
        current
          ? {
              ...current,
              assignedOrganisationId: selectedOrganisationId,
              assignedOrganisationName: selected?.name ?? null
            }
          : current
      );

      setAssignmentSuccess(t("operations.crisisDetail.assignmentSuccess"));
      toast.success(t("operations.crisisDetail.assignmentSuccess"));
      setAssignmentOpen(false);
    } catch (cause) {
      const message = caseRequestErrorMessage(
        cause,
        t("operations.crisisDetail.assignmentSaveError"),
        t
      );
      setAssignmentError(message);
      toast.error(message);
    } finally {
      setAssignmentSaving(false);
    }
  }
  const total = useMemo(() => totalByStatus(summary ?? undefined), [summary]);
  const statusEntries = useMemo(
    () => Object.entries(summary?.byStatus ?? {}).filter(([, count]) => count > 0),
    [summary]
  );

  return (
    <AuthGuard allowedRoles={StaffRoles}>
      <Link className="back-link ops-back" href="/operations/crises">
        {t("operations.crisisDetail.back")}
      </Link>

      <div className="case-header">
        <div>
          <div className="case-kicker">
            <span className={`badge ${crisis?.status === "Active" ? "green" : "amber"}`}>
              <i /> {loading ? t("operations.crisisDetail.loadingBadge") : (crisis?.status ?? t("operations.crisisDetail.notFound"))}
            </span>
            <span>{crisis?.id ?? id}</span>
          </div>
          <h1>{crisis?.name ?? t("operations.crisisDetail.fallbackTitle")}</h1>
          <p>
            <Icon name="pin" size={16} />{" "}
            {crisis
              ? `${crisis.type} · ${t("operations.crisisDetail.started", { date: formatDate(crisis.startedAt) })}`
              : t("operations.crisisDetail.detailsUnavailable")}
          </p>
        </div>
        <div>
          <button className="btn btn-outline" type="button" disabled>
            {t("operations.crisisDetail.moreActions")}
          </button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={!crisis || assignmentLoading || assignmentSaving}
            aria-busy={assignmentLoading || assignmentSaving}
            onClick={() => {
              if (assignmentOpen) {
                setAssignmentOpen(false);
              } else {
                void openAssignment();
              }
            }}
          >
            {assignmentLoading
              ? t("operations.crisisDetail.loadingOrganisations")
              : t("operations.crisisDetail.assignTeam")}
          </button>
        </div>
      </div>

      {error ? (
        <div className="form-error" role="alert" style={{ marginBottom: 16 }}>
          {error}
        </div>
      ) : null}

      {assignmentSuccess ? (
        <div role="status" style={{ marginBottom: 16 }}>
          {assignmentSuccess}
        </div>
      ) : null}

      {crisis?.assignedOrganisationName ? (
        <p style={{ marginBottom: 16 }}>
          <strong>{t("operations.crisisDetail.assignedResponseTeam")}</strong>{" "}
          {crisis.assignedOrganisationName}
        </p>
      ) : null}

      {assignmentOpen ? (
        <section className="ops-card" style={{ padding: 20, marginBottom: 16 }}>
          <h3>{t("operations.crisisDetail.assignTeam")}</h3>
          <p>{t("operations.crisisDetail.assignmentHint")}</p>

          <label htmlFor="crisis-assigned-organisation">
            {t("operations.crisisDetail.organisation")}
          </label>

          <select
            id="crisis-assigned-organisation"
            value={selectedOrganisationId}
            onChange={(event) =>
              setSelectedOrganisationId(event.target.value)
            }
            disabled={assignmentLoading || assignmentSaving}
            style={{ display: "block", width: "100%", margin: "12px 0" }}
          >
            <option value="">{t("operations.crisisDetail.selectOrganisation")}</option>
            {organisations.map((organisation) => (
              <option key={organisation.id} value={organisation.id}>
                {organisation.name}
              </option>
            ))}
          </select>

          {assignmentError ? (
            <div className="form-error" role="alert">
              {assignmentError}
            </div>
          ) : null}

          <button
            className="btn btn-primary"
            type="button"
            disabled={
              assignmentLoading ||
              assignmentSaving ||
              !selectedOrganisationId
            }
            aria-busy={assignmentSaving}
            onClick={() => void handleAssignOrganisation()}
          >
            {assignmentSaving
              ? t("operations.crisisDetail.assigningTeam")
              : t("operations.crisisDetail.confirmAssignment")}
          </button>
        </section>
      ) : null}
      <div className="case-tabs">
        <button className="active" type="button">
          {t("operations.crisisDetail.tabOverview")}
        </button>
        <button type="button" disabled>
          {t("operations.crisisDetail.tabReports")} <i>{total || "—"}</i>
        </button>
        <button type="button" disabled>
          {t("operations.crisisDetail.tabResponse")}
        </button>
        <button type="button" disabled>
          {t("operations.crisisDetail.tabResources")}
        </button>
        <button type="button" disabled>
          {t("operations.shared.decisionHistory")}
        </button>
      </div>

      <div className="case-layout">
        <div className="case-main">
          <section className="ops-card situation-card">
            <div className="card-heading">
              <div>
                <h3>{t("operations.crisisDetail.situationTitle")}</h3>
                <p>{t("operations.crisisDetail.situationSubtitle")}</p>
              </div>
              <span className={`badge ${summary?.overdueTotal ? "coral" : "green"}`}>
                <i /> {summary?.overdueTotal ? t("operations.crisisDetail.overdueBadge") : t("operations.crisisDetail.onTrackBadge")}
              </span>
            </div>
            <div className="situation-stats">
              {[
                [t("operations.crisisDetail.affectedAreas"), loading ? "—" : areas.length],
                [t("operations.crisisDetail.peopleAtRisk"), t("operations.crisisDetail.notCaptured")],
                [t("operations.crisisDetail.reports"), loading ? "—" : total],
                [
                  t("operations.crisisDetail.firstReported"),
                  crisis ? formatDate(crisis.startedAt) : "—"
                ]
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <b>{value}</b>
                </div>
              ))}
            </div>
            {crisis?.description ? (
              <p style={{ padding: "0 22px 20px", color: "var(--muted)", fontSize: 12 }}>
                {crisis.description}
              </p>
            ) : null}
          </section>

          <section className="ops-card ai-review">
            <div className="ai-review-title">
              <span>
                <Icon name="brain" />
              </span>
              <div>
                <i>{t("operations.shared.aiDecisionSupport")}</i>
                <h3>{t("operations.crisisDetail.riskRecommendation")}</h3>
              </div>
              <small>
                <Icon name="shield" size={13} /> {t("operations.shared.requiresHumanReview")}
              </small>
            </div>
            <div className="recommendation">
              <div className="rec-score">
                <span>{t("operations.crisisDetail.recommendedPriority")}</span>
                <b>—</b>
                <em>{t("operations.crisisDetail.noRecommendation")}</em>
              </div>
              <div className="confidence-ring">
                <span>
                  —<small>%</small>
                </span>
              </div>
            </div>
            <div className="reasoning">
              <b>{t("operations.shared.supportingSignals")}</b>
              <ul>
                <li>{t("operations.crisisDetail.recommendationNotice")}</li>
              </ul>
            </div>
            <div className="review-actions">
              <button className="btn btn-outline" type="button" disabled>
                {t("operations.crisisDetail.requestInfo")}
              </button>
              <button className="btn btn-primary" type="button" disabled>
                <Icon name="check" /> {t("operations.crisisDetail.approve")}
              </button>
            </div>
            <p className="metric__label" style={{ padding: "0 22px 20px" }}>
              {t("operations.crisisDetail.humanApprovalNote")}
            </p>
          </section>

          <section className="ops-card" style={{ marginTop: 16 }}>
            <div className="card-heading">
              <div>
                <h3>{t("operations.crisisDetail.submittedReports")}</h3>
                <p>{t("operations.crisisDetail.reportsSubtitle")}</p>
              </div>
            </div>
            {loading ? (
              <EmptyPanel title={t("operations.crisisDetail.loadingReports")}>{t("operations.crisisDetail.loadingReportsBody")}</EmptyPanel>
            ) : requests.length === 0 ? (
              <EmptyPanel title={t("operations.crisisDetail.noLinkedReports")}>
                {t("operations.crisisDetail.noLinkedBody")}
              </EmptyPanel>
            ) : (
              <div className="reports-detail-list">
                {requests.slice(0, 8).map((request) => (
                  <article key={request.id}>
                    <span className={`badge ${request.urgency === "Critical" ? "coral" : "amber"}`}>
                      <i /> {request.urgency}
                    </span>
                    <div className="report-detail-main">
                      <span>
                        <b>{request.category} {t("operations.crisisDetail.reportSuffix")}</b>
                      </span>
                      <p>{request.description}</p>
                      <small>{formatDate(request.submittedAt)}</small>
                    </div>
                    <span className="badge green">
                      <i /> {request.status}
                    </span>
                    <span>{request.isOverdue ? t("operations.crisisDetail.overdue") : t("operations.crisisDetail.onTrack")}</span>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="case-side">
          <section className="ops-card">
            <div className="card-heading">
              <div>
                <h3>{t("operations.crisisDetail.responseStatus")}</h3>
                <p>{t("operations.crisisDetail.responseSubtitle")}</p>
              </div>
            </div>
            <div className="response-progress">
              <span>
                <b>{loading ? "—" : summary ? summary.openTotal : t("common.notAvailable")}</b>{" "}
                {t("operations.crisisDetail.openSuffix")}
              </span>
              <em>
                {summary ? (
                  <i
                    style={{
                      width: `${total ? Math.round((summary.openTotal / total) * 100) : 0}%`
                    }}
                  />
                ) : null}
              </em>
            </div>
            <div className="timeline">
              {statusEntries.length === 0 ? (
                <EmptyPanel title={t("operations.crisisDetail.noStatusHistory")}>{t("operations.crisisDetail.noStatusBody")}</EmptyPanel>
              ) : (
                statusEntries.slice(0, 6).map(([label, count], index) => (
                  <div className={index === 0 ? "active" : ""} key={label}>
                    <i />
                    <span>
                      <b>{label}</b>
                      <small>{t("operations.crisisDetail.requestCount", { count })}</small>
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="ops-card assigned-card">
            <div className="card-heading">
              <div>
                <h3>{t("operations.crisisDetail.assignedTeam")}</h3>
              </div>
            </div>
            <EmptyPanel title={t("operations.crisisDetail.noTeam")}>
              {t("operations.crisisDetail.noTeamBody")}
            </EmptyPanel>
          </section>

          <section className="ops-card audit-note">
            <Icon name="shield" />
            <div>
              <b>{t("operations.crisisDetail.governance")}</b>
              <p>{t("operations.crisisDetail.governanceBody")}</p>
              <Link href="/admin/audit">
                {t("operations.shared.viewAuditLog")} <Icon name="arrow" size={14} />
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </AuthGuard>
  );
}

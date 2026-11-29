"use client";

import Link from "next/link";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { Icon } from "@/components/safeway/Icon";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { useToast } from "@/components/ToastProvider";
import {
  Badge,
  Button,
  Input,
  ServerTable,
  Skeleton,
  type Column
} from "@/components/ui";
import { formatDate } from "@/lib/admin";
import { focusFirstInvalid } from "@/lib/form-feedback";

import {
  DecisionOutcomes,
  getDecisionReviews,
  type DecisionOutcome,
  type ReviewEntryDto
} from "@/lib/decisions";
import type { CmsPagedResult } from "@/lib/admin";
import { StaffRoles } from "@/lib/roles";
import { useT } from "@/lib/i18n";

const guidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pageSize = 20;

const outcomeLabels: Record<DecisionOutcome, string> = {
  Approved: "operations.decisions.outcomeApproved",
  Modified: "operations.decisions.outcomeModified",
  Rejected: "operations.decisions.outcomeRejected",
  Deferred: "operations.decisions.outcomeDeferred"
};

function isGuid(value: string): boolean {
  return guidPattern.test(value.trim());
}

function confidencePercent(value: number): number {
  const scaled = value <= 1 ? value * 100 : value;
  return Math.round(Math.min(100, Math.max(0, scaled)));
}

/** Date inputs are local calendar dates; the review feed takes UTC bounds. */
function toUtcBound(value: string, endOfDay: boolean): string {
  return `${value}T${endOfDay ? "23:59:59" : "00:00:00"}Z`;
}

function JsonSnippet({ value, label }: { value?: string | null; label: string }) {
  if (!value) {
    return <span>—</span>;
  }

  return (
    <details>
      <summary>{label}</summary>
      <pre className="json-pre">{value}</pre>
    </details>
  );
}

export default function DecisionsReviewPage() {
  const t = useT();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [crisisInput, setCrisisInput] = useState("");
  const [crisisId, setCrisisId] = useState("");
  const [fromInput, setFromInput] = useState("");
  const [toInput, setToInput] = useState("");
  const [outcomeInput, setOutcomeInput] = useState("");
  const [filters, setFilters] = useState({
    from: "",
    to: "",
    outcome: ""
  });
  const [fieldErrors, setFieldErrors] = useState({ crisisId: "", dateRange: "" });
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<CmsPagedResult<ReviewEntryDto> | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReviews = useCallback(async () => {
    setLoading(true);

    try {
      setResult(
        await getDecisionReviews({
          crisisId,
          page,
          pageSize,
          from: filters.from ? toUtcBound(filters.from, false) : undefined,
          to: filters.to ? toUtcBound(filters.to, true) : undefined,
          outcome: filters.outcome || undefined
        })
      );
    } finally {
      setLoading(false);
    }
  }, [crisisId, filters, page]);

  useEffect(() => {
    void loadReviews().catch((error) => {
      toast.error(localizedErrorMessage(error, t));
    });
  }, [loadReviews, t, toast]);

  function applyFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const crisisError = crisisInput.trim() && !isGuid(crisisInput)
      ? t("operations.decisions.errCrisisId")
      : "";
    const dateError =
      fromInput.trim() && toInput.trim() && fromInput.trim() > toInput.trim()
        ? t("operations.decisions.errDateRange")
        : "";

    setFieldErrors({ crisisId: crisisError, dateRange: dateError });

    if (crisisError || dateError) {
      toast.error(crisisError || dateError);
      window.requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }

    const nextCrisisId = crisisInput.trim();
    const nextFrom = fromInput.trim();
    const nextTo = toInput.trim();
    const nextOutcome = outcomeInput;

    setPage(1);

    const unchanged =
      nextCrisisId === crisisId &&
      nextFrom === filters.from &&
      nextTo === filters.to &&
      nextOutcome === filters.outcome;

    if (unchanged) {
      void loadReviews().catch((error) => {
        toast.error(localizedErrorMessage(error, t));
      });
      return;
    }

    setCrisisId(nextCrisisId);
    setFilters({ from: nextFrom, to: nextTo, outcome: nextOutcome });
  }

  function humanOutcomeLabel(value?: string | null): string {
    if (!value) return t("operations.decisions.awaitingDecision");
    const key = outcomeLabels[value as DecisionOutcome];
    return key ? t(key) : t("operations.decisions.outcomeUnknown", { value });
  }

  const columns: Column<ReviewEntryDto>[] = [
    {
      key: "recommendation",
      header: t("operations.decisions.colRecommendation"),
      render: (entry) => (
        <div>
          <strong>{entry.type}</strong>
          <div className="metric__label">
            <code>{entry.recommendationId}</code>
          </div>
          <div className="metric__label">
            {t("operations.shared.target")} <code>{entry.targetId}</code>
          </div>
        </div>
      )
    },
    {
      key: "ai",
      header: t("operations.decisions.colAiOutput"),
      render: (entry) => (
        <div>
          <Badge>{t("operations.decisions.confidence", { value: confidencePercent(entry.confidence) })}</Badge>
          <p className="metric__label">{entry.rationale}</p>
          <small>{t("operations.shared.source", { source: entry.source })}</small>
          <JsonSnippet value={entry.payloadJson} label={t("operations.decisions.aiPayload")} />
        </div>
      )
    },
    {
      key: "outcome",
      header: t("operations.decisions.colHumanOutcome"),
      render: (entry) => (
        <div className="actions">
          <Badge>{humanOutcomeLabel(entry.outcome)}</Badge>
          <span className={`badge ${entry.isOverride ? "badge--danger" : "badge--muted"}`}>
            {entry.isOverride ? t("operations.decisions.override") : t("operations.decisions.noOverride")}
          </span>
        </div>
      )
    },
    {
      key: "finalRequestStatus",
      header: t("operations.decisions.colFinalStatus"),
      render: (entry) => (
        <span>{entry.finalRequestStatus ?? "—"}</span>
      )
    },
    {
      key: "reason",
      header: t("operations.decisions.colReasonPayload"),
      render: (entry) => (
        <div>
          <span>{entry.reason ?? "—"}</span>
          <JsonSnippet value={entry.finalPayloadJson} label={t("operations.decisions.finalPayload")} />
        </div>
      )
    },
    {
      key: "decider",
      header: t("operations.decisions.colDecider"),
      render: (entry) => (
        <div>
          {entry.decidedBy ? <code>{entry.decidedBy}</code> : <span>—</span>}
          <div className="metric__label">{formatDate(entry.decidedAt)}</div>
        </div>
      )
    }
  ];

  return (
    <AuthGuard allowedRoles={StaffRoles}>
      <div className="ops-title">
        <div>
          <p>{t("operations.decisions.eyebrow")}</p>
          <h1>{t("operations.decisions.title")}</h1>
          <span>{t("operations.decisions.subtitle")}</span>
          <small className="metric__label">{t("operations.decisions.guidanceOnly")}</small>
        </div>
        <div className="page-header-actions">
          <Link className="btn btn-outline" href="/operations/ai">
            <Icon name="brain" /> {t("operations.shared.recommendationQueue")}
          </Link>
        </div>
      </div>

      <section className="ops-card">
        <div className="card-heading">
          <div>
            <h3>{t("operations.shared.decisionHistory")}</h3>
            <p>{t("operations.decisions.historySubtitle")}</p>
          </div>
          <RefreshButton
            onRefresh={loadReviews}
            label={t("operations.shared.refresh")}
            disabled={loading}
          />
        </div>

        <form
          className="filters"
          onSubmit={applyFilter}
          style={{ padding: 20 }}
          ref={formRef}
          noValidate
        >
          <Input
            label={t("operations.decisions.crisisIdLabel")}
            placeholder={t("operations.shared.guid")}
            value={crisisInput}
            onChange={(event) => {
              setCrisisInput(event.target.value);
              if (fieldErrors.crisisId) {
                setFieldErrors((current) => ({ ...current, crisisId: "" }));
              }
            }}
            error={fieldErrors.crisisId}
          />
          <Input
            label={t("operations.decisions.fromDate")}
            type="date"
            value={fromInput}
            onChange={(event) => {
              setFromInput(event.target.value);
              if (fieldErrors.dateRange) {
                setFieldErrors((current) => ({ ...current, dateRange: "" }));
              }
            }}
          />
          <Input
            label={t("operations.decisions.toDate")}
            type="date"
            value={toInput}
            onChange={(event) => {
              setToInput(event.target.value);
              if (fieldErrors.dateRange) {
                setFieldErrors((current) => ({ ...current, dateRange: "" }));
              }
            }}
            error={fieldErrors.dateRange}
          />
          <label className="field">
            <span className="field__label">{t("operations.decisions.outcomeLabel")}</span>
            <select
              className="input"
              value={outcomeInput}
              onChange={(event) => setOutcomeInput(event.target.value)}
            >
              <option value="">{t("operations.decisions.anyOutcome")}</option>
              {DecisionOutcomes.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {humanOutcomeLabel(outcome)}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={loading}>
            {t("operations.shared.applyFilters")}
          </Button>
        </form>

        <div style={{ padding: "0 20px 20px" }}>
          {loading ? (
            <Skeleton rows={6} />
          ) : (
            <ServerTable
              columns={columns}
              rows={result?.items ?? []}
              page={result?.page ?? page}
              pageSize={result?.pageSize ?? pageSize}
              totalCount={result ? result.total : null}
              onPageChange={setPage}
              emptyMessage={t("operations.decisions.empty")}
            />
          )}
        </div>
      </section>
    </AuthGuard>
  );
}

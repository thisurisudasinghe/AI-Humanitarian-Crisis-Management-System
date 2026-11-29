"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AuthGuard } from "@/components/AuthGuard";
import { useToast } from "@/components/ToastProvider";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { RoleNames } from "@/lib/roles";
import { fetchDemandForecast, type DemandForecast } from "@/lib/demandForecast";
import { formatDate, useI18n, useT } from "@/lib/i18n";
import { localizedErrorMessage } from "@/lib/i18n/errors";

const allowedRoles = [RoleNames.SystemAdmin, RoleNames.EmergencyCoordinator, RoleNames.PartnerOfficer];

export default function ForecastPage() {
  const t = useT();
  const toast = useToast();
  const { locale } = useI18n();
  const [historyDays, setHistoryDays] = useState(30);
  const [forecastDays, setForecastDays] = useState(7);
  const [report, setReport] = useState<DemandForecast | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async (signal?: { cancelled: boolean }) => {
    setLoading(true);
    setError("");
    try {
      const result = await fetchDemandForecast(historyDays, forecastDays);
      if (!signal?.cancelled) setReport(result);
    } catch (cause) {
      if (!signal?.cancelled) {
        setReport(null);
        const message = localizedErrorMessage(cause, t);
        setError(message);
        toast.error(message);
      }
    } finally {
      if (!signal?.cancelled) setLoading(false);
    }
  }, [historyDays, forecastDays, t, toast]);
  useEffect(() => {
    const signal = { cancelled: false };
    void load(signal);
    return () => { signal.cancelled = true; };
  }, [load]);
  const max = Math.max(1, ...(report?.categories.map(item => item.predictedRequests) ?? []));
  return (
    <AuthGuard allowedRoles={allowedRoles}>
      <main className="page">
        <section className="card">
          <p><Link href="/operations">← {t("operations.forecast.backToOverview")}</Link></p>
          <h1>{t("operations.forecast.title")}</h1>
          <p>{t("operations.forecast.subtitle")}</p>
          <div className="forecast-controls">
            <label className="forecast-field">
              <span className="forecast-field__label">{t("operations.forecast.historyWindow")}</span>
              <select className="input" value={historyDays} onChange={e=>setHistoryDays(Number(e.target.value))}>
                <option value={7}>7</option><option value={14}>14</option><option value={30}>30</option><option value={90}>90</option>
              </select>
            </label>
            <label className="forecast-field">
              <span className="forecast-field__label">{t("operations.forecast.forecastWindow")}</span>
              <select className="input" value={forecastDays} onChange={e=>setForecastDays(Number(e.target.value))}>
                <option value={7}>7</option><option value={14}>14</option><option value={30}>30</option>
              </select>
            </label>
            <RefreshButton
              className="forecast-controls__refresh"
              onRefresh={() => load()}
              label={t("operations.forecast.refresh")}
              disabled={loading}
            />
          </div>
          {loading && <p role="status">{t("operations.forecast.loading")}</p>}
          {error && <p role="alert">{t("operations.forecast.unavailable", { error })}</p>}
          {!loading && report && <>
            <div className="forecast-meta">
              <span className="forecast-meta__item">
                {t("operations.forecast.meta", { method: report.method, generated: formatDate(report.generatedAtUtc, locale) })}
              </span>
              <span className="forecast-meta__item">
                {t("operations.forecast.period", { from: formatDate(report.historyFromUtc, locale), to: formatDate(report.historyToUtc, locale) })}
              </span>
            </div>
            {report.categories.length === 0 ? <p>{t("operations.forecast.noCategories")}</p> : <div className="table-wrap forecast-table-wrap">
              <table className="table forecast-table">
                <thead>
                  <tr>
                    <th scope="col">{t("operations.forecast.category")}</th>
                    <th scope="col">{t("operations.forecast.historicalRequests")}</th>
                    <th scope="col">{t("operations.forecast.dailyAverage")}</th>
                    <th scope="col">{t("operations.forecast.predictedRequests")}</th>
                    <th scope="col">{t("operations.forecast.comparison")}</th>
                  </tr>
                </thead>
                <tbody>{report.categories.map(item=><tr key={item.category}>
                  <th scope="row">{item.category}</th>
                  <td className="forecast-table__num">{item.historicalRequests}</td>
                  <td className="forecast-table__num">{item.averageDailyRequests.toFixed(2)}</td>
                  <td className="forecast-table__num"><strong>{item.predictedRequests}</strong></td>
                  <td className="forecast-table__bar-cell">
                    <div
                      className="forecast-bar"
                      role="img"
                      aria-label={t("operations.forecast.predictedBar", { count: item.predictedRequests })}
                    >
                      <div
                        className="forecast-bar__fill"
                        style={{ width: `${100*item.predictedRequests/max}%` }}
                      />
                    </div>
                  </td>
                </tr>)}</tbody>
              </table>
            </div>}
            <p><small>{t("operations.forecast.disclaimer")}</small></p>
          </>}
        </section>
      </main>
    </AuthGuard>
  );
}

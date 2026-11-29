"use client";

import { AuthGuard } from "@/components/AuthGuard";
import { useToast } from "@/components/ToastProvider";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { hasAnyRole, RoleNames } from "@/lib/roles";

// Member 4 / D4-11 shelter admin. Capacity and occupancy guards are enforced by
// the SQL CHECK constraint and the guarded UPDATE; messages here only explain
// the server's ProblemDetails response.

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConfirmDialog, Modal } from "@/components/ui";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { focusFirstInvalid } from "@/lib/form-feedback";
import { parseValidCoordinatePair } from "@/lib/map-coordinates";
import { api, Paged } from "@/lib/operations-api";
import { getDecisionReviews, type ReviewEntryDto } from "@/lib/decisions";
import type { OrganisationDto } from "@/lib/admin";

const MapPicker = dynamic(() => import("@/components/map/MapPicker"), { ssr: false });

interface Shelter {
  id: string;
  name: string;
  capacity: number;
  occupancy: number;
  freePlaces: number;
  facilities: string;
  accessibilityFeatures: string;
  services: string;
  lat: number;
  lng: number;
  orgId: string;
  approved: boolean;
}

interface ResourceType { id: string; name: string; unit: string; }
interface AssistanceRequest { id: string; fromOrgId: string; resourceTypeId: string; quantity: number; reason: string; status: string; shelterId?: string | null; createdAt: string; }
interface FormState {
  name: string;
  capacity: string;
  facilities: string;
  accessibilityFeatures: string;
  services: string;
  lat: string;
  lng: string;
  orgId: string;
}
type ShelterFieldErrors = Partial<Record<"name" | "capacity" | "coordinates" | "lists" | "orgId", string>>;
type AssistanceFieldErrors = Partial<Record<"shelter" | "type" | "quantity" | "reason", string>>;
type Confirmation =
  | { kind: "approve"; id: string }
  | { kind: "allocate" }
  | { kind: "assistance" };

const EMPTY_FORM: FormState = {
  name: "",
  capacity: "",
  facilities: "[]",
  accessibilityFeatures: "[]",
  services: "[]",
  lat: "7.8731",
  lng: "80.7718",
  orgId: "",
};

const EMPTY_PAGE: Paged<Shelter> = { items: [], total: 0, page: 1, pageSize: 50 };
const EMPTY_REQUEST_PAGE: Paged<AssistanceRequest> = { items: [], total: 0, page: 1, pageSize: 50 };

function isJsonArray(value: string): boolean {
  try {
    return Array.isArray(JSON.parse(value));
  } catch {
    return false;
  }
}

function SheltersContent() {
  const { user } = useAuth();
  const t = useT();
  const toast = useToast();
  const roles = user?.roles ?? [];
  const canManageShelters = roles.includes(RoleNames.ShelterAdmin) || roles.includes(RoleNames.SystemAdmin);
  const canApproveShelters = roles.includes(RoleNames.EmergencyCoordinator) || roles.includes(RoleNames.SystemAdmin);
  const canAllocateShelter = roles.includes(RoleNames.ShelterAdmin) || roles.includes(RoleNames.EmergencyCoordinator);
  const canMatchShelters = roles.includes(RoleNames.ShelterAdmin) || roles.includes(RoleNames.EmergencyCoordinator);
  const canRequestAssistance = roles.includes(RoleNames.ShelterAdmin) || roles.includes(RoleNames.SystemAdmin);
  const canListOrganisations = hasAnyRole(roles, [RoleNames.SystemAdmin, RoleNames.EmergencyCoordinator]);

  const [shelters, setShelters] = useState<Paged<Shelter>>(EMPTY_PAGE);
  const [publicShelters, setPublicShelters] = useState<Shelter[]>([]);
  const [resourceTypes, setResourceTypes] = useState<ResourceType[]>([]);
  const [assistanceRequests, setAssistanceRequests] = useState<Paged<AssistanceRequest>>(EMPTY_REQUEST_PAGE);
  const [organisations, setOrganisations] = useState<OrganisationDto[]>([]);
  const [organisationError, setOrganisationError] = useState("");
  const [decisionOptions, setDecisionOptions] = useState<ReviewEntryDto[]>([]);
  const [decisionError, setDecisionError] = useState("");
  const [assistanceShelterId, setAssistanceShelterId] = useState("");
  const [assistanceTypeId, setAssistanceTypeId] = useState("");
  const [assistanceQuantity, setAssistanceQuantity] = useState("1");
  const [assistanceReason, setAssistanceReason] = useState("");
  const [assistanceError, setAssistanceError] = useState("");
  const [assistanceFieldErrors, setAssistanceFieldErrors] = useState<AssistanceFieldErrors>({});
  const [matchRequestId, setMatchRequestId] = useState("");
  const [shelterMatches, setShelterMatches] = useState<Array<{ targetId: string; score: number; rationale: string; isApproximate: boolean }> | null>(null);
  const [matchError, setMatchError] = useState("");
  const [previewPublic, setPreviewPublic] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [formFieldErrors, setFormFieldErrors] = useState<ShelterFieldErrors>({});
  const [capacityHint, setCapacityHint] = useState("");

  const [allocationOpen, setAllocationOpen] = useState(false);
  const [allocationDecision, setAllocationDecision] = useState("");
  const [allocationError, setAllocationError] = useState("");
  const [allocationFieldError, setAllocationFieldError] = useState("");
  const [allocationResult, setAllocationResult] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const formRef = useRef<HTMLDivElement>(null);
  const assistanceRef = useRef<HTMLElement>(null);
  const allocationRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const [staff, publicRows, types, requests] = await Promise.all([
        api<Paged<Shelter>>("/shelters"),
        api<Shelter[]>("/shelters/public"),
        api<ResourceType[]>("/resources/types"),
        canRequestAssistance
          ? api<Paged<AssistanceRequest>>("/assistance-requests?direction=out")
          : Promise.resolve(EMPTY_REQUEST_PAGE),
      ]);
      setShelters(staff);
      setPublicShelters(publicRows);
      setResourceTypes(types);
      setAssistanceRequests(requests);
    } finally {
      setBusy(false);
    }
  }, [canRequestAssistance]);

  const refresh = useCallback(async () => {
    try {
      await load();
    } catch (loadError) {
      const message = localizedErrorMessage(loadError, t);
      setError(message);
      throw loadError;
    }
  }, [load, t]);

  useEffect(() => {
    void refresh().catch(() => {
      // The retry panel already shows the real server message.
    });
  }, [refresh]);

  useEffect(() => {
    if (!canListOrganisations) return;
    api<Paged<OrganisationDto>>("/organisations?page=1&pageSize=100")
      .then((result) => setOrganisations(result.items.filter((item) => item.isActive)))
      .catch((loadError) => {
        const message = localizedErrorMessage(loadError, t);
        setOrganisationError(t("shelters.organisationLoadError"));
        toast.error(message);
      });
  }, [canListOrganisations, t, toast]);

  useEffect(() => {
    if (!canAllocateShelter) return;
    getDecisionReviews({ page: 1, pageSize: 50, outcome: "Approved" })
      .then((result) =>
        setDecisionOptions(
          result.items.filter(
            (item) => item.decisionId && ["Approved", "Modified"].includes(item.outcome ?? "")
          )
        )
      )
      .catch((loadError) => {
        setDecisionError(t("shelters.decisionLoadError"));
        toast.error(localizedErrorMessage(loadError, t));
      });
  }, [canAllocateShelter, t, toast]);

  const decisionLabels = useMemo(
    () =>
      new Map(
        decisionOptions
          .filter((option) => option.decisionId)
          .map((option) => [
            option.decisionId as string,
            `${option.type} → ${option.targetId.slice(0, 8)}`,
          ])
      ),
    [decisionOptions]
  );

  function startEdit(shelter: Shelter) {
    setEditingId(shelter.id);
    setForm({
      name: shelter.name,
      capacity: String(shelter.capacity),
      facilities: shelter.facilities,
      accessibilityFeatures: shelter.accessibilityFeatures,
      services: shelter.services,
      lat: String(shelter.lat),
      lng: String(shelter.lng),
      orgId: shelter.orgId,
    });
    setCapacityHint(t("shelters.currentOccupancy", { occupancy: shelter.occupancy }));
    setFormError("");
    setFormFieldErrors({});
  }

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setCapacityHint("");
    setFormError("");
    setFormFieldErrors({});
  }

  function validateShelterForm(): ShelterFieldErrors {
    const errors: ShelterFieldErrors = {};
    if (!form.name.trim()) errors.name = t("shelters.validationName");
    const capacity = Number(form.capacity);
    if (!form.capacity.trim() || !Number.isInteger(capacity) || capacity < 1) {
      errors.capacity = t("shelters.validationCapacity");
    }
    if (!parseValidCoordinatePair(finite(form.lat), finite(form.lng))) {
      errors.coordinates = t("shelters.validationCoordinates");
    }
    if (![form.facilities, form.accessibilityFeatures, form.services].every(isJsonArray)) {
      errors.lists = t("shelters.validationLists");
    }
    if (!editingId && !form.orgId.trim()) errors.orgId = t("shelters.validationOrgId");
    return errors;
  }

  function finite(value: string): number | null {
    if (!value.trim()) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  async function saveShelter() {
    if (busy) return;
    const errors = validateShelterForm();
    setFormFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      window.requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }

    setBusy(true);
    setFormError("");
    try {
      const payload = {
        name: form.name,
        capacity: Number(form.capacity),
        facilities: form.facilities || "[]",
        accessibilityFeatures: form.accessibilityFeatures || "[]",
        services: form.services || "[]",
        lat: Number(form.lat),
        lng: Number(form.lng),
        ...(editingId ? {} : { occupancy: 0, orgId: form.orgId }),
      };
      if (editingId) await api(`/shelters/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await api("/shelters", { method: "POST", body: JSON.stringify(payload) });
      resetForm();
      await refresh().catch(() => {
        // The refresh failure is already reported by the shared error panel/toast.
      });
    } catch (saveError) {
      const message = localizedErrorMessage(saveError, t);
      setFormError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function requestApproval(id: string) {
    setConfirmation({ kind: "approve", id });
  }

  async function approve(id: string) {
    setBusy(true);
    setFormError("");
    try {
      await api(`/shelters/${id}/approve`, { method: "POST" });
      await refresh().catch(() => {
        // The refresh failure is already reported by the shared error panel/toast.
      });
    } catch (approveError) {
      const message = localizedErrorMessage(approveError, t);
      setFormError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function openAllocation() {
    setAllocationError("");
    setAllocationFieldError("");
    setAllocationResult("");
    setAllocationOpen(true);
  }

  function requestAllocation() {
    const value = allocationDecision.trim();
    if (!value) {
      setAllocationFieldError(t("shelters.validationDecision"));
      window.requestAnimationFrame(() => focusFirstInvalid(allocationRef.current));
      return;
    }
    setAllocationFieldError("");
    setConfirmation({ kind: "allocate" });
  }

  async function allocateShelter() {
    if (busy) return;
    setBusy(true);
    setAllocationError("");
    setAllocationResult("");
    try {
      const created = await api<{ id: string; householdSize: number }>("/shelters/allocations", {
        method: "POST",
        body: JSON.stringify({ decisionId: allocationDecision.trim() }),
      });
      const message = t("shelters.allocationResult", { id: created.id, householdSize: created.householdSize });
      setAllocationResult(message);
      toast.success(message);
      setAllocationOpen(false);
      await refresh().catch(() => {
        // The refresh failure is already reported by the shared error panel/toast.
      });
    } catch (allocationErrorValue) {
      const message = localizedErrorMessage(allocationErrorValue, t);
      setAllocationError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function findShelterMatches() {
    if (!matchRequestId.trim()) return;
    setBusy(true);
    setMatchError("");
    try {
      const result = await api<Array<{ targetId: string; score: number; rationale: string; isApproximate: boolean }>>(`/recommendations/match/shelters/${matchRequestId.trim()}`);
      setShelterMatches(result);
    } catch (matchRequestError) {
      const message = localizedErrorMessage(matchRequestError, t);
      setMatchError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function validateAssistance(): AssistanceFieldErrors {
    const errors: AssistanceFieldErrors = {};
    if (!assistanceShelterId) errors.shelter = t("shelters.validationShelter");
    if (!assistanceTypeId) errors.type = t("shelters.validationResourceType");
    if (!(Number(assistanceQuantity) > 0)) errors.quantity = t("shelters.validationQuantity");
    if (!assistanceReason.trim()) errors.reason = t("shelters.validationReason");
    return errors;
  }

  function requestAssistance() {
    const errors = validateAssistance();
    setAssistanceFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      window.requestAnimationFrame(() => focusFirstInvalid(assistanceRef.current));
      return;
    }
    setAssistanceError("");
    setConfirmation({ kind: "assistance" });
  }

  async function createShelterAssistanceRequest() {
    const shelter = shelters.items.find((row) => row.id === assistanceShelterId);
    if (!shelter) return;
    setBusy(true);
    setAssistanceError("");
    try {
      await api("/assistance-requests", {
        method: "POST",
        body: JSON.stringify({
          fromOrgId: shelter.orgId,
          toOrgId: null,
          resourceTypeId: assistanceTypeId,
          quantity: Number(assistanceQuantity),
          reason: assistanceReason.trim(),
          shelterId: shelter.id,
        }),
      });
      setAssistanceReason("");
      await refresh().catch(() => {
        // The refresh failure is already reported by the shared error panel/toast.
      });
    } catch (requestError) {
      const message = localizedErrorMessage(requestError, t);
      setAssistanceError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const rows = previewPublic ? publicShelters : shelters.items;

  const confirmationCopy = (() => {
    if (!confirmation) return null;
    if (confirmation.kind === "approve") {
      return {
        title: t("shelters.confirmApprove"),
        message: t("shelters.confirmApproveBody"),
        confirmLabel: t("shelters.confirmApproveAction"),
        run: () => approve(confirmation.id),
      };
    }
    if (confirmation.kind === "allocate") {
      return {
        title: t("shelters.confirmAllocate"),
        message: t("shelters.confirmAllocateBody"),
        confirmLabel: t("shelters.confirmAllocateAction"),
        run: () => allocateShelter(),
      };
    }
    return {
      title: t("shelters.confirmAssistance"),
      message: t("shelters.confirmAssistanceBody"),
      confirmLabel: t("shelters.confirmAssistanceAction"),
      run: () => createShelterAssistanceRequest(),
    };
  })();

  return (
    <>
      <header className="page__header">
        <div>
          <h1>{t("shelters.title")}</h1>
          <p className="muted">{t("shelters.subtitle")}</p>
        </div>
      </header>

      {error && (
        <div className="kpi-error-panel" role="alert">
          <p className="error">{error}</p>
          <RefreshButton onRefresh={refresh} label={t("common.retry")} disabled={busy} />
        </div>
      )}
      {formError && <p className="error" role="alert">{formError}</p>}

      <section className="panel" aria-labelledby="shelter-list-heading">
        <div className="inline">
          <h2 id="shelter-list-heading">{previewPublic ? t("shelters.publicPreview") : t("shelters.shelters")}</h2>
          <button className="btn btn-outline" type="button" onClick={() => setPreviewPublic((current) => !current)}>
            {previewPublic ? t("shelters.showInternalList") : t("shelters.showPublicPreview")}
          </button>
          <RefreshButton onRefresh={refresh} label={t("shelters.refresh")} disabled={busy} />
          {canAllocateShelter && (
            <button className="btn btn-outline" type="button" onClick={openAllocation}>
              {t("shelters.allocateWithDecision")}
            </button>
          )}
        </div>
        {previewPublic && <p className="muted small">{t("shelters.anonymousHint")}</p>}
        <div className="grid">
          {rows.length === 0 ? (
            <p className="muted">{t("shelters.noShelters")}</p>
          ) : (
            rows.map((shelter) => {
              const percentage = shelter.capacity > 0 ? Math.min(100, Math.round((shelter.occupancy / shelter.capacity) * 100)) : 0;
              const tone = shelter.capacity > 0 && shelter.occupancy >= shelter.capacity
                ? "full"
                : percentage >= 85
                  ? "warn"
                  : "ok";
              return (
                <article className="panel" key={shelter.id}>
                  <h3 title={shelter.id}>{shelter.name}</h3>
                  <p>{t("shelters.occupancyLine", { occupancy: shelter.occupancy, capacity: shelter.capacity, freePlaces: shelter.freePlaces })}</p>
                  <progress
                    className={`shelter-occupancy-bar shelter-occupancy-bar--${tone}`}
                    value={shelter.occupancy}
                    max={shelter.capacity}
                    aria-label={t("shelters.occupancyAriaLabel", { name: shelter.name })}
                  />
                  <p className="small muted">{t("shelters.occupancyPercent", { percentage })} · {shelter.approved ? t("shelters.approved") : t("shelters.pendingApproval")}</p>
                  {!previewPublic && (
                    <div className="inline">
                      {canManageShelters && (
                        <button type="button" onClick={() => startEdit(shelter)} disabled={busy}>
                          {t("shelters.edit")}
                        </button>
                      )}
                      {canApproveShelters && !shelter.approved && (
                        <button type="button" onClick={() => requestApproval(shelter.id)} disabled={busy}>
                          {t("shelters.approve")}
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      {!previewPublic && canManageShelters && (
        <section className="panel" aria-labelledby="shelter-form-heading" ref={formRef}>
          <h2 id="shelter-form-heading">{editingId ? t("shelters.editShelter") : t("shelters.createShelter")}</h2>
          <div className="form-grid">
            <label htmlFor="shelter-name">{t("shelters.name")}</label>
            <input
              id="shelter-name"
              value={form.name}
              aria-invalid={Boolean(formFieldErrors.name)}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
            {formFieldErrors.name && <p className="form-error">{formFieldErrors.name}</p>}

            <label htmlFor="shelter-capacity">{t("shelters.capacity")}</label>
            <input
              id="shelter-capacity"
              type="number"
              min={1}
              value={form.capacity}
              aria-invalid={Boolean(formFieldErrors.capacity)}
              onChange={(event) => setForm({ ...form, capacity: event.target.value })}
            />
            {formFieldErrors.capacity && <p className="form-error">{formFieldErrors.capacity}</p>}

            <label htmlFor="shelter-facilities">{t("shelters.facilities")}</label>
            <input
              id="shelter-facilities"
              value={form.facilities}
              aria-invalid={Boolean(formFieldErrors.lists)}
              onChange={(event) => setForm({ ...form, facilities: event.target.value })}
            />
            <label htmlFor="shelter-access">{t("shelters.accessibilityFeatures")}</label>
            <input
              id="shelter-access"
              value={form.accessibilityFeatures}
              aria-invalid={Boolean(formFieldErrors.lists)}
              onChange={(event) => setForm({ ...form, accessibilityFeatures: event.target.value })}
            />
            <label htmlFor="shelter-services">{t("shelters.services")}</label>
            <input
              id="shelter-services"
              value={form.services}
              aria-invalid={Boolean(formFieldErrors.lists)}
              onChange={(event) => setForm({ ...form, services: event.target.value })}
            />
            {formFieldErrors.lists && <p className="form-error">{formFieldErrors.lists}</p>}

            {!editingId && (
              <>
                <label htmlFor="shelter-org">
                  {canListOrganisations ? t("shelters.organisationSelect") : t("shelters.organisationId")}
                </label>
                {canListOrganisations ? (
                  <select
                    id="shelter-org"
                    value={organisations.some((item) => item.id === form.orgId) ? form.orgId : ""}
                    aria-invalid={Boolean(formFieldErrors.orgId)}
                    onChange={(event) => setForm({ ...form, orgId: event.target.value })}
                  >
                    <option value="">{t("shelters.organisationSelectPlaceholder")}</option>
                    {organisations.map((organisation) => (
                      <option key={organisation.id} value={organisation.id} title={organisation.id}>
                        {organisation.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="shelter-org"
                    value={form.orgId}
                    aria-invalid={Boolean(formFieldErrors.orgId)}
                    onChange={(event) => setForm({ ...form, orgId: event.target.value })}
                  />
                )}
                {formFieldErrors.orgId && <p className="form-error">{formFieldErrors.orgId}</p>}
                {!canListOrganisations && <p className="small muted">{t("shelters.organisationManualHint")}</p>}
                {organisationError && <p className="small muted" role="status">{organisationError}</p>}
              </>
            )}
          </div>
          <MapPicker
            height={260}
            value={{ lat: Number(form.lat), lng: Number(form.lng) }}
            onChange={(point) => setForm({ ...form, lat: String(point.lat), lng: String(point.lng) })}
          />
          {formFieldErrors.coordinates && <p className="form-error">{formFieldErrors.coordinates}</p>}
          {capacityHint && <p className="muted small">{capacityHint}</p>}
          <div className="inline">
            <button type="button" onClick={() => void saveShelter()} disabled={busy}>
              {busy ? t("shelters.saving") : editingId ? t("shelters.saveChanges") : t("shelters.createShelter")}
            </button>
            {editingId && (
              <button type="button" className="secondary" onClick={resetForm} disabled={busy}>
                {t("shelters.cancelEdit")}
              </button>
            )}
          </div>
          <p className="small muted">{t("shelters.capacityHint")}</p>
        </section>
      )}

      {canMatchShelters && (
        <section className="panel" aria-labelledby="shelter-match-heading">
          <h2 id="shelter-match-heading">{t("shelters.recommendations")}</h2>
          <p className="muted small">{t("shelters.matchHint")}</p>
          <div className="inline">
            <label htmlFor="shelter-match-request">{t("shelters.requestId")}</label>
            <input id="shelter-match-request" value={matchRequestId} onChange={(event) => setMatchRequestId(event.target.value)} />
            <button type="button" onClick={() => void findShelterMatches()} disabled={busy || !matchRequestId.trim()}>
              {t("shelters.findShelters")}
            </button>
          </div>
          {matchError && <p className="error" role="alert">{matchError}</p>}
          {shelterMatches && (
            shelterMatches.length === 0 ? (
              <p className="muted">{t("shelters.noMatches")}</p>
            ) : (
              <ol className="match-list">
                {shelterMatches.map((match) => (
                  <li key={match.targetId}>
                    <strong title={match.targetId}>
                      {shelters.items.find((row) => row.id === match.targetId)?.name ?? match.targetId.slice(0, 8)}
                    </strong>{" "}
                    <span className="badge">{Math.round(match.score * 100)}%</span>{" "}
                    {match.isApproximate && <span className="badge badge-warn">{t("shelters.approximate")}</span>}
                    <p className="small">{match.rationale}</p>
                  </li>
                ))}
              </ol>
            )
          )}
        </section>
      )}

      {canRequestAssistance && (
        <section className="panel" aria-labelledby="shelter-assistance-heading" ref={assistanceRef}>
          <h2 id="shelter-assistance-heading">{t("shelters.requestResources")}</h2>
          <p className="muted small">{t("shelters.assistanceHint")}</p>
          {assistanceError && <p className="error" role="alert">{assistanceError}</p>}
          <div className="form-grid">
            <label htmlFor="assistance-shelter">{t("shelters.shelter")}</label>
            <select
              id="assistance-shelter"
              value={assistanceShelterId}
              aria-invalid={Boolean(assistanceFieldErrors.shelter)}
              onChange={(event) => setAssistanceShelterId(event.target.value)}
            >
              <option value="">{t("shelters.selectShelter")}</option>
              {shelters.items.map((shelter) => (
                <option key={shelter.id} value={shelter.id} title={shelter.id}>{shelter.name}</option>
              ))}
            </select>
            {assistanceFieldErrors.shelter && <p className="form-error">{assistanceFieldErrors.shelter}</p>}

            <label htmlFor="assistance-resource-type">{t("shelters.resourceType")}</label>
            <select
              id="assistance-resource-type"
              value={assistanceTypeId}
              aria-invalid={Boolean(assistanceFieldErrors.type)}
              onChange={(event) => setAssistanceTypeId(event.target.value)}
            >
              <option value="">{t("shelters.selectResourceType")}</option>
              {resourceTypes.map((type) => (
                <option key={type.id} value={type.id} title={type.id}>{type.name} ({type.unit})</option>
              ))}
            </select>
            {assistanceFieldErrors.type && <p className="form-error">{assistanceFieldErrors.type}</p>}

            <label htmlFor="assistance-quantity">{t("shelters.quantity")}</label>
            <input
              id="assistance-quantity"
              type="number"
              min="0.01"
              step="any"
              value={assistanceQuantity}
              aria-invalid={Boolean(assistanceFieldErrors.quantity)}
              onChange={(event) => setAssistanceQuantity(event.target.value)}
            />
            {assistanceFieldErrors.quantity && <p className="form-error">{assistanceFieldErrors.quantity}</p>}

            <label htmlFor="assistance-reason">{t("shelters.reason")}</label>
            <textarea
              id="assistance-reason"
              rows={3}
              value={assistanceReason}
              aria-invalid={Boolean(assistanceFieldErrors.reason)}
              onChange={(event) => setAssistanceReason(event.target.value)}
            />
            {assistanceFieldErrors.reason && <p className="form-error">{assistanceFieldErrors.reason}</p>}
          </div>
          <button type="button" onClick={requestAssistance} disabled={busy}>
            {t("shelters.sendRequest")}
          </button>
          <h3>{t("shelters.outgoingRequests")}</h3>
          {assistanceRequests.items.length === 0 ? (
            <p className="muted">{t("shelters.noAssistanceRequests")}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("shelters.shelter")}</th>
                    <th>{t("shelters.resourceType")}</th>
                    <th>{t("shelters.quantity")}</th>
                    <th>{t("shelters.status")}</th>
                    <th>{t("shelters.reason")}</th>
                  </tr>
                </thead>
                <tbody>
                  {assistanceRequests.items.map((request) => (
                    <tr key={request.id}>
                      <td title={request.shelterId ?? undefined}>
                        {shelters.items.find((shelter) => shelter.id === request.shelterId)?.name ?? request.shelterId?.slice(0, 8) ?? "—"}
                      </td>
                      <td title={request.resourceTypeId}>
                        {resourceTypes.find((type) => type.id === request.resourceTypeId)?.name ?? request.resourceTypeId.slice(0, 8)}
                      </td>
                      <td>{request.quantity}</td>
                      <td>{request.status}</td>
                      <td>{request.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {confirmation && confirmationCopy ? (
        <ConfirmDialog
          title={confirmationCopy.title}
          message={confirmationCopy.message}
          confirmLabel={confirmationCopy.confirmLabel}
          busy={busy}
          onConfirm={() => {
            void confirmationCopy.run().finally(() => setConfirmation(null));
          }}
          onCancel={() => setConfirmation(null)}
        />
      ) : null}

      {canAllocateShelter && allocationOpen && !confirmation && (
        <Modal title={t("shelters.allocateTitle")} onClose={() => { if (!busy) setAllocationOpen(false); }}>
          <div ref={allocationRef}>
            <p className="muted">{t("shelters.allocateHint")}</p>
            {decisionOptions.length > 0 ? (
              <>
                <label htmlFor="shelter-decision-select">{t("shelters.decisionSelect")}</label>
                <select
                  id="shelter-decision-select"
                  value={decisionOptions.some((option) => option.decisionId === allocationDecision) ? allocationDecision : ""}
                  onChange={(event) => setAllocationDecision(event.target.value)}
                >
                  <option value="">{t("shelters.decisionSelectPlaceholder")}</option>
                  {decisionOptions.map((option) => (
                    <option key={option.decisionId as string} value={option.decisionId as string} title={option.decisionId as string}>
                      {decisionLabels.get(option.decisionId as string)}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <p className="small muted">{t("shelters.decisionManualHint")}</p>
            {decisionError && <p className="small muted" role="status">{decisionError}</p>}
            <label htmlFor="shelter-decision">{t("shelters.approvedDecisionId")}</label>
            <input
              id="shelter-decision"
              value={allocationDecision}
              aria-invalid={Boolean(allocationFieldError)}
              onChange={(event) => {
                setAllocationDecision(event.target.value);
                if (allocationFieldError) setAllocationFieldError("");
              }}
              placeholder={t("shelters.decisionGuid")}
            />
            {allocationFieldError && <p className="form-error">{allocationFieldError}</p>}
            {allocationError && <p className="error" role="alert">{allocationError}</p>}
            {allocationResult && <p className="success" role="status">{allocationResult}</p>}
            <div className="actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={requestAllocation}
                disabled={busy}
              >
                {busy ? t("shelters.allocating") : t("shelters.allocatePlaces")}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setAllocationOpen(false)}
                disabled={busy}
              >
                {t("shelters.close")}
              </button>
            </div>
            <p className="small muted">{t("shelters.fullHint")}</p>
          </div>
        </Modal>
      )}
    </>
  );
}

export default function SheltersPage() {
  return (
    <AuthGuard allowedRoles={[RoleNames.ShelterAdmin, RoleNames.EmergencyCoordinator, RoleNames.SystemAdmin]}>
      <div className="dev4-operations">
        <SheltersContent />
      </div>
    </AuthGuard>
  );
}

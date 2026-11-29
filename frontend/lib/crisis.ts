/**
 * DEV2 case API seam for the active SAFEWAY frontend.
 *
 * Every request below maps to a documented DEV2 backend endpoint. Shared
 * auth/refresh/error handling stays in `lib/api.ts`; this module only adds
 * DEV2-specific payload mapping and response types.
 */
import { api, apiJson, ApiError } from "@/lib/api";
import { localizedErrorMessage } from "@/lib/i18n/errors";

export interface CrisisReportInput {
  category: string;
  description: string;
  location: string;
  urgency: string;
  lat: number;
  lng: number;
  householdSize: number;
  accessibilityNeeds?: string;
}

export interface CrisisReportReceipt {
  reference: string;
  submittedAt: string;
  status: RequestStatus;
  statusConfirmed: boolean;
  evidenceAttached?: boolean;
  evidenceFileName?: string;
  evidenceError?: string;
}

export const CASE_CATEGORIES = [
  "Food",
  "Medicine",
  "Shelter",
  "Transport",
  "Accessibility",
  "Other"
] as const;
export type CaseCategory = (typeof CASE_CATEGORIES)[number];

export const CASE_URGENCIES = ["Low", "Medium", "High", "Critical"] as const;
export type CaseUrgency = (typeof CASE_URGENCIES)[number];

export const REQUEST_STATUSES = [
  "Submitted",
  "Verified",
  "Rejected",
  "Triaged",
  "Recommended",
  "Approved",
  "Allocated",
  "Dispatched",
  "InProgress",
  "Fulfilled",
  "Closed",
  "Escalated",
  "Merged",
  "OnHold",
  "Reopened"
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const CRISIS_STATUSES = ["Active", "Closed"] as const;
export type CrisisStatus = (typeof CRISIS_STATUSES)[number];

/** Mirrors RequestStateMachine.OpenStates in the DEV2 domain layer. */
export const OPEN_REQUEST_STATUSES: readonly RequestStatus[] = [
  "Submitted",
  "Verified",
  "Triaged",
  "Recommended",
  "Approved",
  "Allocated",
  "Dispatched",
  "InProgress",
  "Fulfilled"
];

export const RESOLVED_REQUEST_STATUSES: readonly RequestStatus[] = ["Fulfilled", "Closed"];

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CaseRequestListItem {
  id: string;
  category: CaseCategory;
  urgency: CaseUrgency;
  status: RequestStatus;
  description: string;
  areaId?: string | null;
  submittedAt: string;
  slaAgeHours: number;
  isOverdue: boolean;
}

export interface RequestTimelineEntry {
  id: string;
  fromStatus: RequestStatus;
  toStatus: RequestStatus;
  actorDisplayName?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface RequestAttachmentMetadata {
  id: string;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface CaseRequestDetail extends CaseRequestListItem {
  requesterUserId: string;
  crisisId?: string | null;
  lat: number;
  lng: number;
  address?: string | null;
  householdSize: number;
  accessibilityNeeds?: string | null;
  assignedToUserId?: string | null;
  mergedIntoRequestId?: string | null;
  verifiedAt?: string | null;
  triagedAt?: string | null;
  closedAt?: string | null;
  attachments: RequestAttachmentMetadata[];
  timeline: RequestTimelineEntry[];
}

export interface CrisisRecord {
  id: string;
  name: string;
  type: string;
  description?: string | null;
  status: CrisisStatus;
  startedAt: string;
  endedAt?: string | null;
  assignedOrganisationId?: string | null;
  assignedOrganisationName?: string | null;
}

export interface CrisisSummaryRecord {
  crisisId: string;
  byStatus: Record<string, number>;
  byUrgency: Record<string, number>;
  byArea: Record<string, number>;
  openTotal: number;
  overdueTotal: number;
}

export interface AreaRecord {
  id: string;
  crisisId: string;
  name: string;
  description?: string | null;
  lat: number;
  lng: number;
  radiusKm?: number | null;
}

interface CreateCaseRequestPayload {
  category: CaseCategory;
  urgency: CaseUrgency;
  description: string;
  lat: number;
  lng: number;
  address: string;
  householdSize: number;
  accessibilityNeeds?: string;
}

export interface StaffCaseQuery {
  crisisId?: string;
  status?: RequestStatus;
  urgency?: CaseUrgency;
  category?: CaseCategory;
  q?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDescending?: boolean;
}

/**
 * The public report form uses human-facing labels. These maps translate only
 * to values that exist in the backend Category and Urgency enums.
 */
const reportCategoryToCaseCategory: Record<string, CaseCategory> = {
  Food: "Food",
  Medicine: "Medicine",
  Shelter: "Shelter",
  Transport: "Transport",
  Accessibility: "Accessibility",
  Other: "Other",
  // Backward-compatible mappings for older UI labels.
  Flooding: "Other",
  Fire: "Other",
  "Medical emergency": "Medicine",
  Displacement: "Shelter",
  "Food or water": "Food"
};

const reportSeverityToCaseUrgency: Record<string, CaseUrgency> = {
  "Needs attention": "Low",
  Urgent: "High",
  "Immediate danger": "Critical"
};

function queryString(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  });
  const value = search.toString();
  return value ? `?${value}` : "";
}

function clean(value: string): string {
  return value.trim();
}

/**
 * Submits the supported report fields to `POST /api/v1/requests`.
 *
 * The backend creates requests against the signed-in Citizen. Contact and
 * consent fields are not part of CreateRequestDto and are not collected by the
 * form. Free-text location is persisted as `address`. Coordinates are
 * required: an absent or non-finite value is rejected instead of silently
 * becoming (0, 0).
 */
export async function submitCrisisReport(
  input: CrisisReportInput
): Promise<CrisisReportReceipt> {
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng)) {
    throw new Error("Valid latitude and longitude are required.");
  }

  const accessibilityNeeds = clean(input.accessibilityNeeds ?? "");
  const payload: CreateCaseRequestPayload = {
    category: reportCategoryToCaseCategory[input.category] ?? "Other",
    urgency: reportSeverityToCaseUrgency[input.urgency] ?? "Low",
    description: clean(input.description),
    lat: input.lat,
    lng: input.lng,
    address: clean(input.location),
    householdSize: Math.min(100, Math.max(1, Math.trunc(input.householdSize) || 1)),
    ...(accessibilityNeeds ? { accessibilityNeeds } : {})
  };

  const created = await apiJson<{ id: string }>("/api/v1/requests", "POST", payload);

  // The create endpoint returns only the id. Fetch the newly created request so
  // the confirmation shows the persisted timestamp and current status instead
  // of a client-side guess. A failed detail fetch must not hide a successful
  // submission from the citizen.
  try {
    const detail = await getCaseRequestDetail(created.id);
    return {
      reference: created.id,
      submittedAt: detail.submittedAt,
      status: detail.status,
      statusConfirmed: true
    };
  } catch {
    // Never invent a submission time. The reference is real because the
    // create call succeeded, but the receipt stays explicitly unconfirmed.
    return {
      reference: created.id,
      submittedAt: "",
      status: "Submitted",
      statusConfirmed: false
    };
  }
}

/** Reads the server-side status history for a request. */
export function getCaseRequestTimeline(id: string): Promise<RequestTimelineEntry[]> {
  return api<RequestTimelineEntry[]>(`/api/v1/requests/${encodeURIComponent(id)}/timeline`);
}

/** Reads the full request DTO, including address, household and timeline. */
export function getCaseRequestDetail(id: string): Promise<CaseRequestDetail> {
  return api<CaseRequestDetail>(`/api/v1/requests/${encodeURIComponent(id)}`);
}

/**
 * Uploads evidence to the case that was just created (`reference` is the
 * request id). Uses the shared authenticated api() wrapper; FormData lets the
 * browser set the multipart boundary, so no Content-Type header is added.
 */
export async function uploadCrisisReportEvidence(
  reference: string,
  file: File
): Promise<void> {
  if (!reference.trim()) {
    throw new Error("A report reference is required before evidence can be uploaded.");
  }

  const body = new FormData();
  body.append("file", file);

  await api<void>(
    `/api/v1/requests/${encodeURIComponent(reference)}/attachments`,
    { method: "POST", body }
  );
}

export interface HouseholdProfile {
  id: string;
  size: number;
  accessibilityNeeds?: string | null;
  contactPhone?: string | null;
}

export interface SaveHouseholdProfileInput {
  size: number;
  accessibilityNeeds?: string;
  contactPhone?: string;
}

export async function getMyHousehold(): Promise<HouseholdProfile | null> {
  try {
    return await api<HouseholdProfile>("/api/v1/households/me");
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) {
      return null;
    }
    throw cause;
  }
}

export function saveMyHousehold(input: SaveHouseholdProfileInput): Promise<{ id: string }> {
  return apiJson<{ id: string }>("/api/v1/households/me", "PUT", input);
}

export function submitRequestFeedback(id: string, comment: string): Promise<{ id: string }> {
  return apiJson<{ id: string }>(`/api/v1/requests/${encodeURIComponent(id)}/feedback`, "POST", {
    comment: comment.trim()
  });
}

export function listMyCaseRequests(
  page = 1,
  pageSize = 50
): Promise<Paged<CaseRequestListItem>> {
  return api<Paged<CaseRequestListItem>>(
    `/api/v1/requests/mine${queryString({ page, pageSize, sortBy: "submittedAt" })}`
  );
}

/**
 * The list DTO intentionally stays small. Citizen cards need the address and
 * latest timeline entry, so fetch those details for the visible slice only.
 */
export async function loadCaseRequestDetails(
  items: readonly CaseRequestListItem[],
  limit = 12
): Promise<Record<string, CaseRequestDetail | null>> {
  const entries = await Promise.all(
    items.slice(0, limit).map(async (item) => {
      try {
        return [item.id, await getCaseRequestDetail(item.id)] as const;
      } catch {
        return [item.id, null] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

export interface AssignableOrganisation {
  id: string;
  name: string;
  organisationType: string;
  isActive: boolean;
}

export function listAssignableOrganisations(): Promise<AssignableOrganisation[]> {
  return api<Paged<AssignableOrganisation>>(
    "/api/v1/organisations?isActive=true&page=1&pageSize=100"
  ).then((result) => result.items);
}

export async function assignCrisisOrganisation(
  crisisId: string,
  organisationId: string
): Promise<void> {
  await apiJson<void>(
    `/api/v1/crises/${encodeURIComponent(crisisId)}/assign-organisation`,
    "POST",
    { organisationId }
  );
}
export function listCrises(): Promise<CrisisRecord[]> {
  return api<CrisisRecord[]>("/api/v1/crises");
}

export function listAreas(crisisId: string): Promise<AreaRecord[]> {
  return api<AreaRecord[]>(`/api/v1/areas${queryString({ crisisId })}`);
}

export function getCrisisSummary(crisisId: string): Promise<CrisisSummaryRecord> {
  return api<CrisisSummaryRecord>(`/api/v1/crises/${encodeURIComponent(crisisId)}/summary`);
}

export function listStaffCaseRequests(
  params: StaffCaseQuery = {}
): Promise<Paged<CaseRequestListItem>> {
  return api<Paged<CaseRequestListItem>>(
    `/api/v1/requests${queryString({
      crisisId: params.crisisId,
      status: params.status,
      urgency: params.urgency,
      category: params.category,
      q: params.q,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 50,
      sortBy: params.sortBy,
      sortDescending: params.sortDescending
    })}`
  );
}

export function listUnresolvedCaseRequests(
  pageSize = 50
): Promise<Paged<CaseRequestListItem>> {
  return api<Paged<CaseRequestListItem>>(
    `/api/v1/requests/unresolved${queryString({ page: 1, pageSize })}`
  );
}

/** User-facing message for the shared ApiError produced by `lib/api.ts`. */
export function caseRequestErrorMessage(
  cause: unknown,
  fallback: string,
  t?: (key: string) => string
): string {
  if (cause instanceof ApiError && cause.status === 401) {
    return t ? t("apiErrors.unauthorized") : "Sign in as a citizen to submit and track reports.";
  }
  return t ? localizedErrorMessage(cause, t) : fallback;
}

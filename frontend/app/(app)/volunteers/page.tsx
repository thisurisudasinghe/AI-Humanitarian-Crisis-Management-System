"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { AuthGuard } from "@/components/AuthGuard";
import { useToast } from "@/components/ToastProvider";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { SkillMultiSelect } from "@/components/safeway/SkillMultiSelect";
import { ConfirmDialog } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { focusFirstInvalid } from "@/lib/form-feedback";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import { parseValidCoordinatePair } from "@/lib/map-coordinates";
import { hasAnyRole, RoleNames } from "@/lib/roles";
import {
  languageLabel,
  normalizeLanguageValue,
  normalizeTaskStatus,
  normalizeVerificationStatus,
  parseBackendArray,
  serializeBackendArray,
  skillLabel,
  taskTone,
  verificationTone,
  VOLUNTEER_LANGUAGES,
  type Translator
} from "@/lib/volunteer";
import { api, type Paged } from "@/lib/operations-api";

// Volunteer verification, assignment and status transitions remain server-side
// rules. This workspace renders their responses and never bypasses the API.

const MapPicker = dynamic(() => import("@/components/map/MapPicker"), { ssr: false });

interface Volunteer {
  id: string;
  userId: string;
  skillsJson: string;
  languagesJson: string;
  verificationStatus: string;
  active: boolean;
  lat?: number | null;
  lng?: number | null;
}

interface VolunteerTask {
  id: string;
  requestId?: string | null;
  title: string;
  requiredSkillsJson: string;
  lat?: number | null;
  lng?: number | null;
  scheduledAt?: string | null;
  status: string;
  volunteerId?: string | null;
  completedAt?: string | null;
}

interface Match {
  targetId: string;
  score: number;
  rationale: string;
  isApproximate: boolean;
}

interface VerificationAction {
  kind: "verify" | "reject";
  volunteer: Volunteer;
}

const EMPTY_TASKS: Paged<VolunteerTask> = { items: [], total: 0, page: 1, pageSize: 50 };

function SkillChips({ value, t }: { value: string | null | undefined; t: Translator }) {
  const values = parseBackendArray(value);
  if (values.length === 0) return <span className="muted">—</span>;
  return (
    <ul className="skill-chips">
      {values.map((item) => (
        <li className="skill-chip" key={item}>{skillLabel(t, item)}</li>
      ))}
    </ul>
  );
}

function VolunteerWorkspaceContent() {
  const { user } = useAuth();
  const t = useT();
  const toast = useToast();
  const roles = user?.roles ?? [];
  const canVolunteer = roles.includes(RoleNames.Volunteer);
  const canCoordinate = hasAnyRole(roles, [
    RoleNames.VolunteerCoordinator,
    RoleNames.EmergencyCoordinator,
    RoleNames.SystemAdmin
  ]);
  const canManageVolunteers = hasAnyRole(roles, [
    RoleNames.VolunteerCoordinator,
    RoleNames.SystemAdmin
  ]);
  const canMatchVolunteers = hasAnyRole(roles, [
    RoleNames.VolunteerCoordinator,
    RoleNames.EmergencyCoordinator
  ]);

  const [tab, setTab] = useState<"volunteer" | "coordinator">(() =>
    canCoordinate && !canVolunteer ? "coordinator" : "volunteer"
  );
  const [error, setError] = useState("");
  const [validationError, setValidationError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<VerificationAction | null>(null);

  const [skills, setSkills] = useState<string[]>(["Food distribution"]);
  const [languages, setLanguages] = useState<string[]>(["en"]);
  const [lat, setLat] = useState("7.8731");
  const [lng, setLng] = useState("80.7718");
  const [active, setActive] = useState(true);
  const [availabilityStart, setAvailabilityStart] = useState("");
  const [availabilityEnd, setAvailabilityEnd] = useState("");

  const [myTasks, setMyTasks] = useState<Paged<VolunteerTask>>(EMPTY_TASKS);
  const [volunteers, setVolunteers] = useState<Volunteer[]>([]);
  const [allTasks, setAllTasks] = useState<Paged<VolunteerTask>>(EMPTY_TASKS);
  const [matchRequestId, setMatchRequestId] = useState("");
  const [volunteerMatches, setVolunteerMatches] = useState<Match[] | null>(null);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskTitleTouched, setTaskTitleTouched] = useState(false);
  const [taskSkills, setTaskSkills] = useState<string[]>([]);
  const [taskRequest, setTaskRequest] = useState("");
  const [assignTask, setAssignTask] = useState("");
  const [assignVolunteer, setAssignVolunteer] = useState("");
  const [verifyReason, setVerifyReason] = useState("");
  const [verifyReasonTouched, setVerifyReasonTouched] = useState(false);

  const profileFormRef = useRef<HTMLFormElement>(null);
  const availabilityFormRef = useRef<HTMLFormElement>(null);
  const taskFormRef = useRef<HTMLFormElement>(null);

  const loadMyTasks = useCallback(async () => {
    setMyTasks(await api<Paged<VolunteerTask>>("/volunteer-tasks/mine"));
  }, []);

  const loadCoordinator = useCallback(async () => {
    const [people, tasks] = await Promise.all([
      api<Volunteer[]>("/volunteers"),
      api<Paged<VolunteerTask>>("/volunteer-tasks")
    ]);
    setVolunteers(people);
    setAllTasks(tasks);
  }, []);

  useEffect(() => {
    setError("");
    setValidationError("");
    const load = tab === "volunteer" ? loadMyTasks : loadCoordinator;
    void load().catch((loadError) => setError(localizedErrorMessage(loadError, t)));
  }, [tab, loadMyTasks, loadCoordinator, t]);

  async function run(
    action: () => Promise<void>,
    successKey?: string,
    form?: HTMLFormElement | null
  ) {
    if (busy) return;
    setError("");
    setValidationError("");
    if (form && focusFirstInvalid(form)) return;
    setBusy(true);
    try {
      await action();
      if (successKey) toast.success(t(successKey));
      await (tab === "volunteer" ? loadMyTasks() : loadCoordinator());
    } catch (actionError) {
      const message = localizedErrorMessage(actionError, t);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function validateCoordinates(): string {
    if (Boolean(lat.trim()) !== Boolean(lng.trim())) {
      setValidationError(t("volunteers.coordinatesPair"));
      return t("volunteers.coordinatesPair");
    }
    return "";
  }

  async function saveProfile() {
    const coordinateError = validateCoordinates();
    if (coordinateError) {
      focusFirstInvalid(profileFormRef.current);
      return;
    }
    await run(
      async () => {
        await api("/volunteers/profile", {
          method: "POST",
          body: JSON.stringify({
            skillsJson: serializeBackendArray(skills),
            languagesJson: serializeBackendArray(languages.map(normalizeLanguageValue)),
            lat: lat.trim() ? Number(lat) : null,
            lng: lng.trim() ? Number(lng) : null,
            active
          })
        });
      },
      "common.saved",
      profileFormRef.current
    );
  }

  async function addAvailability() {
    if (!availabilityStart || !availabilityEnd) return;
    if (new Date(availabilityEnd) <= new Date(availabilityStart)) {
      setValidationError(t("volunteerX.availability.validationEndAfterStart"));
      focusFirstInvalid(availabilityFormRef.current);
      return;
    }
    await run(
      async () => {
        await api("/volunteers/availability", {
          method: "POST",
          body: JSON.stringify({ startsAt: availabilityStart, endsAt: availabilityEnd })
        });
        setAvailabilityStart("");
        setAvailabilityEnd("");
      },
      "volunteerX.availability.success",
      availabilityFormRef.current
    );
  }

  function respond(taskId: string, accept: boolean) {
    void run(async () => {
      await api(`/volunteer-tasks/${taskId}/respond`, {
        method: "POST",
        body: JSON.stringify({ accept })
      });
    }, "common.updated");
  }

  function complete(taskId: string) {
    void run(async () => {
      await api(`/volunteer-tasks/${taskId}/complete`, { method: "POST" });
    }, "common.updated");
  }

  function createTask() {
    void run(
      async () => {
        await api("/volunteer-tasks", {
          method: "POST",
          body: JSON.stringify({
            requestId: taskRequest.trim() || null,
            title: taskTitle.trim(),
            requiredSkillsJson: serializeBackendArray(taskSkills),
            lat: lat.trim() ? Number(lat) : null,
            lng: lng.trim() ? Number(lng) : null,
            scheduledAt: null
          })
        });
        setTaskTitle("");
        setTaskTitleTouched(false);
        setTaskRequest("");
        setTaskSkills([]);
      },
      "common.created",
      taskFormRef.current
    );
  }

  function assign() {
    if (!assignTask || !assignVolunteer) return;
    void run(async () => {
      await api(`/volunteer-tasks/${assignTask}/assign?volunteerId=${encodeURIComponent(assignVolunteer)}`, {
        method: "POST"
      });
    }, "common.updated");
  }

  function findVolunteerMatches() {
    if (!matchRequestId.trim()) return;
    void run(async () => {
      setVolunteerMatches(
        await api<Match[]>(`/recommendations/match/volunteers/${matchRequestId.trim()}`)
      );
    });
  }

  function applyVerification(action: VerificationAction) {
    void run(async () => {
      await api(`/volunteers/${action.volunteer.id}/verify`, {
        method: "POST",
        body: JSON.stringify({
          approved: action.kind === "verify",
          reason: verifyReason.trim()
        })
      });
      setConfirmAction(null);
    }, "common.updated");
  }

  const pendingCount = volunteers.filter(
    (volunteer) => normalizeVerificationStatus(volunteer.verificationStatus) === "Pending"
  ).length;
  const load = tab === "volunteer" ? loadMyTasks : loadCoordinator;

  function verificationLabel(status: string): string {
    const normalized = normalizeVerificationStatus(status);
    if (normalized === "None") return t("volunteerX.profile.statusLabel");
    return t(`volunteerX.shared.status.${normalized}`);
  }

  function taskStatusLabel(status: string): string {
    return t(`volunteerX.shared.status.${normalizeTaskStatus(status)}`);
  }

  return (
    <>
      <header className="page__header">
        <h1>{t("volunteers.title")}</h1>
        <div className="page-header-actions">
          <RefreshButton onRefresh={load} label={t("common.refresh")} />
        </div>
      </header>
      <div className="tabs" role="tablist" aria-label={t("volunteers.workspaceAriaLabel")}>
        {canVolunteer ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "volunteer"}
            onClick={() => setTab("volunteer")}
          >
            {t("volunteers.myWorkspace")}
          </button>
        ) : null}
        {canCoordinate ? (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "coordinator"}
            onClick={() => setTab("coordinator")}
          >
            {t("volunteers.coordinator")}
          </button>
        ) : null}
      </div>

      {error ? <p className="form-error" role="alert">{error}</p> : null}
      {validationError ? <p className="form-error" role="alert">{validationError}</p> : null}

      {tab === "volunteer" ? (
        <>
          <section className="panel">
            <h2>{t("volunteers.myProfile")}</h2>
            <form className="form-grid" ref={profileFormRef} onSubmit={(event) => { event.preventDefault(); void saveProfile(); }} noValidate>
              <label id="vol-skills-label" className="field-label">{t("volunteers.skills")}</label>
              <SkillMultiSelect
                id="vol-skills"
                label={t("volunteers.skills")}
                values={skills}
                onChange={setSkills}
                t={t}
                disabled={busy}
              />
              <p className="small muted">{t("volunteers.skillsHelp")}</p>

              <label id="vol-languages-label" className="field-label">{t("volunteers.languages")}</label>
              <div className="multi-select" role="group" aria-label={t("volunteers.languages")}>
                {VOLUNTEER_LANGUAGES.map((item) => {
                  const checked = languages.some(
                    (value) => normalizeLanguageValue(value) === item.value
                  );
                  return (
                    <label className="multi-select__option" key={item.value}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busy}
                        onChange={() =>
                          setLanguages((current) =>
                            checked
                              ? current.filter((value) => normalizeLanguageValue(value) !== item.value)
                              : [...current.filter((value) => normalizeLanguageValue(value) !== item.value), item.value]
                          )
                        }
                      />
                      <span>{languageLabel(t, item.value)}</span>
                    </label>
                  );
                })}
              </div>
              <p className="small muted">{t("volunteers.languagesHelp")}</p>

              <label htmlFor="vol-lat">{t("volunteers.latitude")}</label>
              <input id="vol-lat" type="number" step="any" value={lat} onChange={(event) => setLat(event.target.value)} />
              <label htmlFor="vol-lng">{t("volunteers.longitude")}</label>
              <input id="vol-lng" type="number" step="any" value={lng} onChange={(event) => setLng(event.target.value)} />
              <label htmlFor="vol-active">{t("volunteers.availableForTasks")}</label>
              <input id="vol-active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
              <MapPicker
                height={230}
                value={parseValidCoordinatePair(lat, lng) ?? undefined}
                onChange={(point) => {
                  setLat(String(point.lat));
                  setLng(String(point.lng));
                }}
              />
              <button className="btn btn-primary" type="submit" disabled={busy} aria-busy={busy}>
                {t("volunteers.saveProfile")}
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>{t("volunteers.addAvailability")}</h2>
            <form className="inline" ref={availabilityFormRef} onSubmit={(event) => { event.preventDefault(); void addAvailability(); }} noValidate>
              <label htmlFor="avail-start">{t("volunteers.startsAt")}</label>
              <input
                id="avail-start"
                type="datetime-local"
                value={availabilityStart}
                aria-invalid={Boolean(validationError)}
                onChange={(event) => setAvailabilityStart(event.target.value)}
              />
              <label htmlFor="avail-end">{t("volunteers.endsAt")}</label>
              <input
                id="avail-end"
                type="datetime-local"
                value={availabilityEnd}
                aria-invalid={Boolean(validationError)}
                onChange={(event) => setAvailabilityEnd(event.target.value)}
              />
              <button className="btn btn-outline" type="submit" disabled={busy || !availabilityStart || !availabilityEnd} aria-busy={busy}>
                {t("volunteers.addWindow")}
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>{t("volunteers.myTasks")}</h2>
            {myTasks.items.length === 0 ? (
              <p className="muted">{t("volunteers.noTasks")}</p>
            ) : (
              <ul className="task-list">
                {myTasks.items.map((task) => {
                  const status = normalizeTaskStatus(task.status);
                  return (
                    <li key={task.id}>
                      <div className="task-list__heading">
                        <strong>{task.title}</strong>
                        <span className={`status-chip status-chip--${taskTone(status)}`}>
                          {taskStatusLabel(task.status)}
                        </span>
                      </div>
                      <p className="small muted">
                        {t("volunteers.skillsLabel")}{" "}
                        {parseBackendArray(task.requiredSkillsJson).map((skill) => skillLabel(t, skill)).join(", ") || "—"}
                      </p>
                      <div className="inline">
                        {status === "Assigned" ? (
                          <>
                            <button className="btn btn-primary" type="button" onClick={() => respond(task.id, true)} disabled={busy}>
                              {t("volunteers.accept")}
                            </button>
                            <button className="btn btn-outline" type="button" onClick={() => respond(task.id, false)} disabled={busy}>
                              {t("volunteers.decline")}
                            </button>
                          </>
                        ) : null}
                        {status === "Accepted" ? (
                          <button className="btn btn-primary" type="button" onClick={() => complete(task.id)} disabled={busy}>
                            {t("volunteers.complete")}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : (
        <>
          <section className="panel">
            <h2>
              {t("volunteers.verificationQueue")}
              {pendingCount > 0 ? (
                <span className="badge badge-warn" style={{ marginLeft: 10 }}>{pendingCount}</span>
              ) : null}
            </h2>
            <p className="small muted">{t("volunteers.identityNote")}</p>
            {canManageVolunteers ? (
              <div className="inline">
                <label htmlFor="verify-reason">{t("volunteers.reason")}</label>
                <input
                  id="verify-reason"
                  value={verifyReason}
                  aria-invalid={verifyReasonTouched && !verifyReason.trim()}
                  onChange={(event) => setVerifyReason(event.target.value)}
                  onBlur={() => setVerifyReasonTouched(true)}
                />
              </div>
            ) : null}
            {volunteers.length === 0 ? (
              <p className="muted">{t("volunteers.noProfiles")}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t("volunteers.volunteer")}</th>
                      <th>{t("volunteers.skillsHeader")}</th>
                      <th>{t("volunteers.status")}</th>
                      <th>{t("volunteers.action")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {volunteers.map((volunteer) => {
                      const status = normalizeVerificationStatus(volunteer.verificationStatus);
                      const canAct = canManageVolunteers && (status === "Pending" || status === "Unknown");
                      return (
                        <tr key={volunteer.id}>
                          <td title={volunteer.userId}>{t("volunteers.volunteer")} · {volunteer.userId}</td>
                          <td><SkillChips value={volunteer.skillsJson} t={t} /></td>
                          <td>
                            <span className={`status-chip status-chip--${verificationTone(status)}`}>
                              {verificationLabel(volunteer.verificationStatus)}
                            </span>
                          </td>
                          <td>
                            {status === "Verified" ? (
                              <span className="muted small">{t("volunteers.alreadyVerified")}</span>
                            ) : status === "Rejected" ? (
                              <span className="muted small">{t("volunteers.rejectedNoAction")}</span>
                            ) : canAct ? (
                              <div className="inline">
                                <button
                                  className="btn btn-primary"
                                  type="button"
                                  disabled={busy || !verifyReason.trim()}
                                  onClick={() => setConfirmAction({ kind: "verify", volunteer })}
                                >
                                  {t("volunteers.verify")}
                                </button>
                                <button
                                  className="btn btn-outline"
                                  type="button"
                                  disabled={busy || !verifyReason.trim()}
                                  onClick={() => setConfirmAction({ kind: "reject", volunteer })}
                                >
                                  {t("volunteers.reject")}
                                </button>
                              </div>
                            ) : (
                              <span className="muted small">{t("volunteers.viewOnly")}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {canMatchVolunteers ? (
            <section className="panel">
              <h2>{t("volunteers.matching")}</h2>
              <p className="muted small">{t("volunteers.matchHint")}</p>
              <div className="inline">
                <label htmlFor="vol-match-request">{t("volunteers.requestId")}</label>
                <input
                  id="vol-match-request"
                  value={matchRequestId}
                  onChange={(event) => setMatchRequestId(event.target.value)}
                />
                <button
                  className="btn btn-outline"
                  type="button"
                  onClick={findVolunteerMatches}
                  disabled={busy || !matchRequestId.trim()}
                >
                  {t("volunteers.findVolunteers")}
                </button>
              </div>
              <p className="small muted">{t("volunteers.requestIdHint")}</p>
              {volunteerMatches === null ? null : volunteerMatches.length === 0 ? (
                <p className="muted">{t("volunteers.noEligibleVolunteers")}</p>
              ) : (
                <ol className="match-list">
                  {volunteerMatches.map((match) => (
                    <li key={match.targetId}>
                      <div className="task-list__heading">
                        <strong title={match.targetId}>{match.targetId}</strong>
                        <span className="badge">{Math.round(match.score * 100)}%</span>
                        {match.isApproximate ? (
                          <span className="badge badge-warn">{t("volunteers.approximate")}</span>
                        ) : null}
                      </div>
                      <p className="small">{match.rationale}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ) : null}

          {canManageVolunteers ? (
            <section className="panel">
              <h2>{t("volunteers.createTaskTitle")}</h2>
              <form className="form-grid volunteer-form-grid volunteer-task-form" ref={taskFormRef} onSubmit={(event) => { event.preventDefault(); createTask(); }} noValidate>
                <label className="field-label" htmlFor="task-title">{t("volunteers.titleLabel")}</label>
                <input
                  className="input"
                  id="task-title"
                  value={taskTitle}
                  aria-invalid={taskTitleTouched && !taskTitle.trim()}
                  onChange={(event) => setTaskTitle(event.target.value)}
                  onBlur={() => setTaskTitleTouched(true)}
                />
                <label className="field-label" id="task-skills-label">{t("volunteers.requiredSkills")}</label>
                <div className="volunteer-form-grid__control">
                  <SkillMultiSelect
                    id="task-skills"
                    label={t("volunteers.requiredSkills")}
                    labelledBy="task-skills-label"
                    values={taskSkills}
                    onChange={setTaskSkills}
                    t={t}
                    disabled={busy}
                  />
                </div>
                <p className="small muted volunteer-form-grid__help">{t("volunteers.requiredSkillsHelp")}</p>
                <label className="field-label" htmlFor="task-request">{t("volunteers.requestIdOptional")}</label>
                <input
                  className="input"
                  id="task-request"
                  value={taskRequest}
                  onChange={(event) => setTaskRequest(event.target.value)}
                />
                <p className="small muted volunteer-form-grid__help">{t("volunteers.requestIdHint")}</p>
                <button className="btn btn-primary volunteer-form-grid__submit" type="submit" disabled={busy || !taskTitle.trim()} aria-busy={busy}>
                  {t("volunteers.createTask")}
                </button>
              </form>
            </section>
          ) : null}

          {canManageVolunteers ? (
            <section className="panel">
              <h2>{t("volunteers.taskAssignment")}</h2>
              <div className="inline">
                <label htmlFor="assign-task">{t("volunteers.task")}</label>
                <select id="assign-task" value={assignTask} onChange={(event) => setAssignTask(event.target.value)}>
                  <option value="">{t("volunteers.selectTask")}</option>
                  {allTasks.items
                    .filter((task) => normalizeTaskStatus(task.status) === "Open")
                    .map((task) => (
                      <option key={task.id} value={task.id}>{task.title}</option>
                    ))}
                </select>
                <label htmlFor="assign-volunteer">{t("volunteers.verifiedVolunteer")}</label>
                <select id="assign-volunteer" value={assignVolunteer} onChange={(event) => setAssignVolunteer(event.target.value)}>
                  <option value="">{t("volunteers.selectVolunteer")}</option>
                  {volunteers
                    .filter((volunteer) => normalizeVerificationStatus(volunteer.verificationStatus) === "Verified" && volunteer.active)
                    .map((volunteer) => (
                      <option key={volunteer.id} value={volunteer.id} title={volunteer.userId}>
                        {t("volunteers.volunteer")} · {volunteer.userId}
                      </option>
                    ))}
                </select>
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={assign}
                  disabled={busy || !assignTask || !assignVolunteer}
                >
                  {t("volunteers.assign")}
                </button>
              </div>
              <p className="small muted">{t("volunteers.unverifiedHint")}</p>
              <ul className="task-list">
                {allTasks.items.map((task) => (
                  <li key={task.id}>
                    <div className="task-list__heading">
                      <strong>{task.title}</strong>
                      <span className={`status-chip status-chip--${taskTone(normalizeTaskStatus(task.status))}`}>
                        {taskStatusLabel(task.status)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {confirmAction ? (
        <ConfirmDialog
          title={t(confirmAction.kind === "verify" ? "volunteers.confirmVerifyTitle" : "volunteers.confirmRejectTitle")}
          message={t(
            confirmAction.kind === "verify" ? "volunteers.confirmVerifyMessage" : "volunteers.confirmRejectMessage",
            { id: confirmAction.volunteer.userId }
          )}
          confirmLabel={t(confirmAction.kind === "verify" ? "volunteers.verify" : "volunteers.reject")}
          tone={confirmAction.kind === "verify" ? "primary" : "danger"}
          onConfirm={() => applyVerification(confirmAction)}
          onCancel={() => setConfirmAction(null)}
        />
      ) : null}
    </>
  );
}

export default function VolunteersPage() {
  return (
    <AuthGuard allowedRoles={[RoleNames.Volunteer, RoleNames.VolunteerCoordinator, RoleNames.EmergencyCoordinator, RoleNames.SystemAdmin]}>
      <div className="dev4-operations">
        <VolunteerWorkspaceContent />
      </div>
    </AuthGuard>
  );
}

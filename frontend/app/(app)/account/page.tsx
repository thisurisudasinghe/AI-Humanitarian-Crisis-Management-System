"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "@/components/safeway/Icon";
import { Field, Input } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import {
  caseRequestErrorMessage,
  getMyHousehold,
  saveMyHousehold,
  type HouseholdProfile
} from "@/lib/crisis";
import { humanizeRole } from "@/lib/format";
import { isStaff, RoleNames } from "@/lib/roles";

type WorkspaceLink = { labelKey: string; href: string; icon: string };

function initialsOf(name?: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";
  return `${first}${last}`.toUpperCase();
}

export default function AccountPage() {
  const router = useRouter();
  const t = useT();
  const { user, logout } = useAuth();
  const roles = user?.roles ?? [];
  const isCitizen = roles.includes(RoleNames.Citizen);

  const [household, setHousehold] = useState<HouseholdProfile | null>(null);
  const [size, setSize] = useState("1");
  const [accessibilityNeeds, setAccessibilityNeeds] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [householdBusy, setHouseholdBusy] = useState(false);
  const [householdLoaded, setHouseholdLoaded] = useState(!isCitizen);
  const [householdError, setHouseholdError] = useState<string | null>(null);
  const [householdSaved, setHouseholdSaved] = useState(false);

  useEffect(() => {
    if (!isCitizen) {
      setHouseholdLoaded(true);
      return;
    }
    let cancelled = false;
    setHouseholdLoaded(false);
    getMyHousehold()
      .then((profile) => {
        if (cancelled) return;
        setHousehold(profile);
        setSize(String(profile?.size ?? 1));
        setAccessibilityNeeds(profile?.accessibilityNeeds ?? "");
        setContactPhone(profile?.contactPhone ?? "");
        setHouseholdError(null);
      })
      .catch((cause) => {
        if (cancelled) return;
        setHouseholdError(caseRequestErrorMessage(cause, t("account.householdLoadError"), t));
      })
      .finally(() => {
        if (!cancelled) setHouseholdLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isCitizen, t]);

  async function onLogout() {
    await logout();
    router.replace("/login");
  }

  async function onSaveHousehold(event: FormEvent) {
    event.preventDefault();
    setHouseholdBusy(true);
    setHouseholdError(null);
    setHouseholdSaved(false);
    try {
      const parsedSize = Number(size);
      if (!Number.isInteger(parsedSize) || parsedSize < 1 || parsedSize > 100) {
        throw new Error(t("account.householdSizeError"));
      }
      const saved = await saveMyHousehold({
        size: parsedSize,
        accessibilityNeeds: accessibilityNeeds.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined
      });
      setHousehold({
        id: saved.id,
        size: parsedSize,
        accessibilityNeeds: accessibilityNeeds.trim() || null,
        contactPhone: contactPhone.trim() || null
      });
      setHouseholdSaved(true);
    } catch (cause) {
      setHouseholdError(caseRequestErrorMessage(cause, t("account.householdSaveError"), t));
    } finally {
      setHouseholdBusy(false);
    }
  }

  const workspaces: WorkspaceLink[] = [
    roles.includes(RoleNames.Citizen)
      ? { labelKey: "dashboard.citizenPortal", href: "/portal/citizen", icon: "heartHandshake" }
      : null,
    roles.includes(RoleNames.Volunteer)
      ? { labelKey: "dashboard.volunteerPortal", href: "/portal/volunteer", icon: "users" }
      : null,
    roles.includes(RoleNames.Donor)
      ? { labelKey: "dashboard.donorPortal", href: "/portal/donor", icon: "handHeart" }
      : null,
    isStaff(roles)
      ? { labelKey: "dashboard.overview", href: "/operations", icon: "grid" }
      : null
  ].filter((item): item is WorkspaceLink => Boolean(item));

  return (
    <div className="account-page">
      <header className="account-hero">
        <span className="account-hero__avatar" aria-hidden="true">
          {initialsOf(user?.fullName)}
        </span>
        <div className="account-hero__identity">
          <p>{t("account.eyebrow")}</p>
          <h1>{t("account.title")}</h1>
          <b>{user?.fullName ?? t("common.loading")}</b>
          <span>{user?.email ?? t("account.noEmail")}</span>
        </div>
        <Link className="btn btn-outline account-hero__support" href="/contact">
          <Icon name="shield" /> {t("account.getSupport")}
        </Link>
      </header>

      <div className="account-card-grid">
        <section className="account-card" aria-labelledby="account-personal-heading">
          <div className="account-card__head">
            <Icon name="user" size={18} />
            <h2 id="account-personal-heading">{t("account.personalTitle")}</h2>
          </div>
          <dl className="account-facts">
            <div>
              <dt>{t("account.fullName")}</dt>
              <dd>{user?.fullName ?? "—"}</dd>
            </div>
            <div>
              <dt>{t("account.email")}</dt>
              <dd>{user?.email ?? t("account.noEmail")}</dd>
            </div>
          </dl>
        </section>

        <section className="account-card" aria-labelledby="account-roles-heading">
          <div className="account-card__head">
            <Icon name="shield" size={18} />
            <h2 id="account-roles-heading">{t("account.roleDetailsTitle")}</h2>
          </div>
          <p className="account-card__copy">{t("account.roleDetailsBody")}</p>
          <div className="role-chips">
            {roles.map((role) => (
              <span className="badge blue" key={role}>
                {humanizeRole(role, t)}
              </span>
            ))}
          </div>
          {workspaces.length > 0 ? (
            <ul className="account-role-list">
              {workspaces.map((workspace) => (
                <li key={workspace.href}>
                  <Link href={workspace.href}>
                    <Icon name={workspace.icon} size={15} />
                    {t(workspace.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted account-card__copy">{t("account.noRoleDetails")}</p>
          )}
        </section>
      </div>

      {isCitizen ? (
        <section className="account-card account-card--wide" aria-labelledby="account-household-heading">
          <div className="account-card__head">
            <Icon name="users" size={18} />
            <h2 id="account-household-heading">{t("account.householdTitle")}</h2>
          </div>
          <p className="account-card__copy">{t("account.householdIntro")}</p>
          {!householdLoaded ? <p className="muted">{t("account.householdLoading")}</p> : null}
          {householdError ? <p className="form-error" role="alert">{householdError}</p> : null}
          {householdSaved ? <p className="account-card__saved" role="status">{t("account.householdSaved")}</p> : null}
          <form className="account-household-form" onSubmit={onSaveHousehold}>
            <Input
              id="account-household-size"
              label={t("account.householdSize")}
              type="number"
              min={1}
              max={100}
              value={size}
              onChange={(event) => setSize(event.target.value)}
              required
            />
            <Field label={t("account.accessibility")}>
              <textarea
                id="account-accessibility"
                className="input"
                value={accessibilityNeeds}
                onChange={(event) => setAccessibilityNeeds(event.target.value)}
                placeholder={t("account.accessibilityPh")}
                rows={3}
              />
            </Field>
            <Input
              id="account-contact-phone"
              label={t("account.contactPhone")}
              value={contactPhone}
              onChange={(event) => setContactPhone(event.target.value)}
              placeholder={t("account.phonePh")}
            />
            <div className="account-household-form__actions">
              <button className="btn btn-primary" type="submit" disabled={householdBusy || !householdLoaded}>
                {householdBusy ? t("account.saving") : household ? t("account.updateHousehold") : t("account.createHousehold")}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="account-card account-card--wide" aria-labelledby="account-security-heading">
        <div className="account-card__head">
          <Icon name="shield" size={18} />
          <h2 id="account-security-heading">{t("account.sessionTitle")}</h2>
        </div>
        <p className="account-card__copy">{t("account.sessionIntro")}</p>
        <ul className="account-security-list">
          <li>
            <span>
              <b>{t("account.accessToken")}</b>
              <i>{t("account.accessTokenDesc")}</i>
            </span>
            <Icon name="shield" size={16} />
          </li>
          <li>
            <span>
              <b>{t("account.refreshToken")}</b>
              <i>{t("account.refreshTokenDesc")}</i>
            </span>
            <Icon name="clipboard" size={16} />
          </li>
          <li className="account-security-list__signout">
            <span>
              <b>{t("account.signOutTitle")}</b>
              <i>{t("account.signOutDesc")}</i>
            </span>
            <Icon name="logout" size={16} />
          </li>
        </ul>
        <div className="account-actions">
          <button className="btn btn-logout" type="button" onClick={() => void onLogout()}>
            <Icon name="logout" /> {t("account.signOut")}
          </button>
          {isCitizen ? (
            <Link className="btn btn-primary" href="/report">
              <Icon name="alert" /> {t("account.reportCrisis")}
            </Link>
          ) : null}
        </div>
      </section>

      <details className="account-advanced">
        <summary>{t("account.advancedDetails")}</summary>
        <dl className="account-facts">
          <div>
            <dt>{t("account.userId")}</dt>
            <dd><code>{user?.userId ?? "—"}</code></dd>
          </div>
        </dl>
      </details>
    </div>
  );
}

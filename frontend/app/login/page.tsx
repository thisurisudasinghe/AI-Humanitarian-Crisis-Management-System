"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Brand } from "@/components/safeway/Brand";
import { Icon } from "@/components/safeway/Icon";

import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { canOpenPath, homePathForRoles, safeNextPath } from "@/lib/roles";
import { localizedErrorMessage } from "@/lib/i18n/errors";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, ready, login } = useAuth();
  const t = useT();
  const [role, setRole] = useState<"public" | "officer">("public");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});

  const next = safeNextPath(searchParams.get("next"));

  function destinationFor(roles: readonly string[]): string {
    // A crafted `next` value must still pass the same role checks as the page.
    return next && canOpenPath(roles, next) ? next : homePathForRoles(roles);
  }

  useEffect(() => {
    if (ready && user) {
      router.replace(destinationFor(user.roles));
    }
    // `next` is validated as an internal path and checked against user roles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user, router, next]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const nextErrors: { email?: string; password?: string } = {};
    if (!email.trim()) nextErrors.email = t("validation.emailRequired");
    if (!password) nextErrors.password = t("validation.passwordRequired");
    setFieldErrors(nextErrors);
    if (nextErrors.email || nextErrors.password) {
      document.getElementById(nextErrors.email ? "login-email" : "login-password")?.focus();
      return;
    }
    setBusy(true);

    try {
      const current = await login(email.trim(), password);
      router.replace(destinationFor(current.roles));
    } catch (caught) {
      setError(localizedErrorMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-brand-panel">
        <Brand light />
        <div>
          <div className="eyebrow">
            <span /> {t("auth.secureAccess")}
          </div>
          <h1>{t("auth.loginHeroTitle")}</h1>
          <p>{t("auth.loginHeroCopy")}</p>
        </div>
        <blockquote>{t("auth.quote")}</blockquote>
      </div>

      <div className="login-form-panel">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Link className="back-link" href="/">{t("common.backToHome")}</Link>
        </div>
        <div className="login-form">
          <span className="mobile-brand"><Brand /></span>
          <h2>{t("auth.loginTitle")}</h2>
          <p>{t("auth.loginSubtitle")}</p>

          <div className="role-toggle" role="group" aria-label={t("auth.loginSubtitle")}>
            <button type="button" className={role === "public" ? "active" : ""} aria-pressed={role === "public"} onClick={() => setRole("public")}>
              {t("auth.publicAccess")}
            </button>
            <button type="button" className={role === "officer" ? "active" : ""} aria-pressed={role === "officer"} onClick={() => setRole("officer")}>
              {t("auth.authorizedOfficer")}
            </button>
          </div>
          <p className="metric__label" style={{ marginTop: 10 }}>{t("auth.roleHelp")}</p>

          <form onSubmit={onSubmit} noValidate>
            <label>
              <span className="field-label">{t("auth.email")}</span>
              <input id="login-email" type="email" placeholder={t("auth.emailPlaceholder")} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-invalid={fieldErrors.email ? "true" : undefined} aria-describedby={fieldErrors.email ? "login-email-error" : undefined} required />
              {fieldErrors.email ? <span id="login-email-error" className="field-error" role="alert">{fieldErrors.email}</span> : null}
            </label>

            <label>
              <span className="field-label">
                {t("auth.password")} <Link href="/forgot-password">{t("auth.forgotPassword")}</Link>
              </span>
              <span className="password-field">
                <input id="login-password" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={fieldErrors.password ? "true" : undefined} aria-describedby={fieldErrors.password ? "login-password-error" : undefined} required />
                <button type="button" className="password-toggle" onClick={() => setShow((value) => !value)} aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")} aria-pressed={show}>
                  <Icon name={show ? "eyeOff" : "eye"} size={18} />
                </button>
              </span>
              {fieldErrors.password ? <span id="login-password-error" className="field-error" role="alert">{fieldErrors.password}</span> : null}
            </label>

            <p className="login-session-note">
              <Icon name="shield" size={16} />
              <span>{t("auth.sessionOnly")}</span>
            </p>

            {error ? <div className="form-error" role="alert">{error}</div> : null}

            <button className="btn btn-primary login-submit" type="submit" disabled={busy} aria-busy={busy}>
              {busy ? t("auth.signingIn") : t("auth.signInSecurely")} <Icon name="arrow" />
            </button>
          </form>

          <p className="register">{t("auth.newToSafeway")} <Link href="/register">{t("auth.createAccount")}</Link></p>
          <div className="secure-line"><Icon name="shield" size={16} /> {t("auth.encrypted")}</div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const t = useT();
  return (
    <Suspense
      fallback={
        <div className="login-page">
          <div className="login-brand-panel">
            <Brand light />
          </div>
          <div className="login-form-panel">
            <div className="login-form">
              <p>{t("feedback.loading")}</p>
            </div>
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

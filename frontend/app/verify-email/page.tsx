"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { Brand } from "@/components/safeway/Brand";
import { Icon } from "@/components/safeway/Icon";
import { apiJson } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { localizedErrorMessage } from "@/lib/i18n/errors";

interface VerifyEmailResponse {
  verified: boolean;
  message: string;
}

interface ResendVerificationResponse {
  emailDeliveryConfigured: boolean;
  message: string;
}

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = (searchParams.get("token") ?? "").trim();
  const t = useT();

  const [verifying, setVerifying] = useState(Boolean(token));
  const [verified, setVerified] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setVerifying(false);
      return;
    }

    let active = true;
    setVerifying(true);
    setVerifyError(null);

    apiJson<VerifyEmailResponse>("/api/v1/auth/verify-email", "POST", { token })
      .then((result) => {
        if (!active) return;
        setVerified(Boolean(result.verified));
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setVerified(false);
        setVerifyError(localizedErrorMessage(caught, t));
      })
      .finally(() => {
        if (active) setVerifying(false);
      });

    return () => {
      active = false;
    };
  }, [token, t]);

  async function onResend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResendMessage(null);
    setResendError(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setResendError(t("validation.emailRequired"));
      return;
    }

    setResending(true);
    try {
      const response = await apiJson<ResendVerificationResponse>(
        "/api/v1/auth/resend-verification",
        "POST",
        { email: trimmed }
      );
      setResendMessage(
        response.emailDeliveryConfigured
          ? t("auth.verifyResendSent")
          : t("auth.verifyResendNotConfigured")
      );
    } catch (caught) {
      setResendError(localizedErrorMessage(caught, t));
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-brand-panel">
        <Brand light />
        <div>
          <div className="eyebrow"><span /> {t("auth.verifyEyebrow")}</div>
          <h1>{t("auth.verifyHeroTitle")}</h1>
          <p>{t("auth.verifyHeroCopy")}</p>
        </div>
        <blockquote>{t("auth.quote")}</blockquote>
      </div>

      <div className="login-form-panel">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Link className="back-link" href="/login">{t("auth.backToLoginLink")}</Link>
        </div>
        <div className="login-form">
          <span className="mobile-brand"><Brand /></span>
          <h2>{t("auth.verifyTitle")}</h2>

          {verifying ? (
            <p role="status">{t("auth.verifyChecking")}</p>
          ) : verified ? (
            <div className="register-success-panel" role="status">
              <div className="register-success-icon"><Icon name="check" size={28} /></div>
              <p>{t("auth.verifySuccess")}</p>
              <Link className="btn btn-primary login-submit" href="/login">
                {t("auth.continueToLogin")} <Icon name="arrow" />
              </Link>
            </div>
          ) : (
            <>
              {token ? (
                <div className="form-error" role="alert">
                  {verifyError ?? t("auth.verifyInvalid")}
                </div>
              ) : (
                <p>{t("auth.verifyResendSubtitle")}</p>
              )}

              <form onSubmit={onResend} noValidate>
                <label>
                  <span className="field-label">{t("auth.email")}</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder={t("auth.emailPlaceholder")}
                    required
                    disabled={resending}
                  />
                </label>

                {resendError ? <div className="form-error" role="alert">{resendError}</div> : null}
                {resendMessage ? <div className="form-success" role="status">{resendMessage}</div> : null}

                <button className="btn btn-primary login-submit" type="submit" disabled={resending}>
                  {resending ? t("auth.verifyResending") : t("auth.verifyResendButton")} <Icon name="arrow" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="login-page" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}

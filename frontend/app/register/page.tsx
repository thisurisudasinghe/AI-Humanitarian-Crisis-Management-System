"use client";

import Link from "next/link";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useRef, useState, type FormEvent } from "react";
import { Brand } from "@/components/safeway/Brand";
import { Icon } from "@/components/safeway/Icon";

import { useAuth } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { type PublicPurpose } from "@/lib/roles";

type FieldErrors = Partial<
  Record<
    "firstName" | "lastName" | "email" | "phoneNumber" | "password" | "confirmPassword" | "purpose" | "consent",
    string
  >
>;

function normalizePhoneNumber(value: string): string | null {
  const trimmed = value.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (/[^0-9\s\-()+]/.test(trimmed)) return null;
  if (digits.length === 10 && digits.startsWith("07")) return `+94${digits.slice(1)}`;
  if (digits.length === 11 && digits.startsWith("947")) return `+94${digits.slice(2)}`;
  return null;
}

function isValidEmail(value: string): boolean {
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return false;
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@") || at === email.length - 1) return false;
  return email.indexOf(".", at + 1) >= 0;
}

export default function RegisterPage() {
  const { register } = useAuth();
  const t = useT();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [purpose, setPurpose] = useState<PublicPurpose>("citizen");
  const [consent, setConsent] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);

  const purposes: { value: PublicPurpose; icon: string; title: string; copy: string }[] = [
    { value: "citizen", icon: "file", title: t("auth.purposeCitizen"), copy: t("auth.purposeCitizenCopy") },
    { value: "volunteer", icon: "users", title: t("auth.purposeVolunteer"), copy: t("auth.purposeVolunteerCopy") },
    { value: "donor", icon: "heart", title: t("auth.purposeDonor"), copy: t("auth.purposeDonorCopy") }
  ];

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    const fn = firstName.trim();
    const ln = lastName.trim();
    const em = email.trim();
    const ph = phoneNumber.trim();
    if (!fn) next.firstName = t("validation.firstNameRequired");
    else if (fn.length > 100) next.firstName = t("validation.nameTooLong", { max: 100 });
    if (!ln) next.lastName = t("validation.lastNameRequired");
    else if (ln.length > 100) next.lastName = t("validation.nameTooLong", { max: 100 });
    if (!em) next.email = t("validation.emailRequired");
    else if (!isValidEmail(em)) next.email = t("validation.emailInvalid");
    if (!ph) next.phoneNumber = t("validation.phoneRequired");
    else if (!normalizePhoneNumber(ph)) next.phoneNumber = t("validation.phoneInvalid");
    if (!password) next.password = t("validation.passwordRequired");
    else if (password.length < 8) next.password = t("validation.passwordMin");
    if (!confirmPassword) next.confirmPassword = t("validation.confirmPasswordRequired");
    else if (password !== confirmPassword) next.confirmPassword = t("validation.passwordsNoMatch");
    if (!purpose) next.purpose = t("validation.purposeRequired");
    if (!consent) next.consent = t("validation.consentRequired");
    return next;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const nextErrors = validate();
    setFieldErrors(nextErrors);
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      const fieldIds: Record<string, string> = {
        firstName: "register-firstName",
        lastName: "register-lastName",
        email: "register-email",
        phoneNumber: "register-phoneNumber",
        purpose: "register-purpose-citizen",
        password: "register-password",
        confirmPassword: "register-confirmPassword",
        consent: "register-consent"
      };
      (document.getElementById(fieldIds[firstError]) ?? formRef.current)?.focus();
      return;
    }
    setBusy(true);
    try {
      await register({
        fullName: `${firstName.trim()} ${lastName.trim()}`.trim(),
        email: email.trim(),
        phoneNumber: phoneNumber.trim(),
        password,
        accountPurpose: purpose
      });
      setComplete(true);
    } catch (caught) {
      setError(localizedErrorMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page register-page">
      <div className="login-brand-panel">
        <Brand light />
        <div>
          <div className="eyebrow"><span /> {t("auth.publicAccount")}</div>
          <h1>{t("auth.registerIntroTitle")}</h1>
          <p>{t("auth.registerIntroCopy")}</p>
          <div className="register-benefits-compact">
            <div><Icon name="file" size={16} /><span>{t("auth.benefitTrack")}</span></div>
            <div><Icon name="bell" size={16} /><span>{t("auth.benefitNotifications")}</span></div>
            <div><Icon name="shield" size={16} /><span>{t("auth.benefitSecure")}</span></div>
          </div>
        </div>
        <blockquote>{t("auth.quote")}</blockquote>
      </div>

      <div className="login-form-panel">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Link className="back-link" href="/">{t("common.backToHome")}</Link>
        </div>
        <div className="login-form register-form">
          <span className="mobile-brand"><Brand /></span>

          {complete ? (
            <div className="register-success-panel">
              <div className="register-success-icon"><Icon name="check" size={28} /></div>
              <h2>{t("auth.accountCreated")}</h2>
              <p>{t("auth.accountCreatedCopy")}</p>
              <p className="muted small">{t("auth.verifyEmailCheckInbox")}</p>
              <Link className="btn btn-primary login-submit" href="/verify-email">
                {t("auth.verifyResendLink")} <Icon name="arrow" />
              </Link>
              <p className="register">
                <Link href="/verify-email">{t("auth.verifyResendLink")}</Link>
              </p>
            </div>
          ) : (
            <>
              <h2>{t("auth.registerTitle")}</h2>
              <p>{t("auth.registerSubtitle")}</p>

              <form ref={formRef} onSubmit={onSubmit} noValidate>
                <div className="two-fields">
                  <label>
                    <span className="field-label">{t("auth.firstName")}</span>
                    <input id="register-firstName" value={firstName} onChange={(event) => setFirstName(event.target.value)} autoComplete="given-name" aria-invalid={fieldErrors.firstName ? "true" : undefined} aria-describedby={fieldErrors.firstName ? "register-firstName-error" : undefined} required />
                    {fieldErrors.firstName ? <span id="register-firstName-error" className="field-error" role="alert">{fieldErrors.firstName}</span> : null}
                  </label>
                  <label>
                    <span className="field-label">{t("auth.lastName")}</span>
                    <input id="register-lastName" value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" aria-invalid={fieldErrors.lastName ? "true" : undefined} aria-describedby={fieldErrors.lastName ? "register-lastName-error" : undefined} required />
                    {fieldErrors.lastName ? <span id="register-lastName-error" className="field-error" role="alert">{fieldErrors.lastName}</span> : null}
                  </label>
                </div>

                <label>
                  <span className="field-label">{t("auth.email")}</span>
                  <input id="register-email" type="email" placeholder={t("auth.emailPlaceholder")} value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" aria-invalid={fieldErrors.email ? "true" : undefined} aria-describedby={fieldErrors.email ? "register-email-error" : undefined} required />
                  {fieldErrors.email ? <span id="register-email-error" className="field-error" role="alert">{fieldErrors.email}</span> : null}
                </label>

                <label>
                  <span className="field-label">{t("auth.phoneNumber")}</span>
                  <input id="register-phoneNumber" type="tel" placeholder={t("auth.phonePlaceholder")} value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} autoComplete="tel" aria-invalid={fieldErrors.phoneNumber ? "true" : undefined} aria-describedby={fieldErrors.phoneNumber ? "register-phoneNumber-error" : undefined} required />
                  {fieldErrors.phoneNumber ? <span id="register-phoneNumber-error" className="field-error" role="alert">{fieldErrors.phoneNumber}</span> : null}
                </label>

                <fieldset className="portal-purpose register-purpose">
                  <legend><span className="field-label">{t("auth.purpose")}</span></legend>
                  <div className="portal-purpose-grid">
                    {purposes.map((option) => (
                      <label key={option.value} className={purpose === option.value ? "active" : ""}>
                        <input id={`register-purpose-${option.value}`} type="radio" name="accountPurpose" value={option.value} checked={purpose === option.value} onChange={() => setPurpose(option.value)} aria-invalid={fieldErrors.purpose ? "true" : undefined} aria-describedby={fieldErrors.purpose ? "register-purpose-error" : undefined} />
                        <i><Icon name={option.icon} size={18} /></i>
                        <span><b>{option.title}</b><small>{option.copy}</small></span>
                      </label>
                    ))}
                  </div>
                  {fieldErrors.purpose ? <span id="register-purpose-error" className="field-error" role="alert">{fieldErrors.purpose}</span> : null}
                </fieldset>

                <label>
                  <span className="field-label">{t("auth.createPassword")}</span>
                  <span className="password-field">
                    <input id="register-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} aria-invalid={fieldErrors.password ? "true" : undefined} aria-describedby={fieldErrors.password ? "register-password-error" : undefined} required />
                    <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? t("auth.hideNewPassword") : t("auth.showNewPassword")} aria-pressed={showPassword}>
                      <Icon name={showPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </span>
                  {fieldErrors.password ? <span id="register-password-error" className="field-error" role="alert">{fieldErrors.password}</span> : null}
                </label>

                <label>
                  <span className="field-label">{t("auth.confirmPassword")}</span>
                  <span className="password-field">
                    <input id="register-confirmPassword" type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} aria-invalid={fieldErrors.confirmPassword ? "true" : undefined} aria-describedby={fieldErrors.confirmPassword ? "register-confirmPassword-error" : undefined} required />
                    <button type="button" className="password-toggle" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? t("auth.hideConfirmPassword") : t("auth.showConfirmPassword")} aria-pressed={showConfirmPassword}>
                      <Icon name={showConfirmPassword ? "eyeOff" : "eye"} size={18} />
                    </button>
                  </span>
                  {fieldErrors.confirmPassword ? <span id="register-confirmPassword-error" className="field-error" role="alert">{fieldErrors.confirmPassword}</span> : null}
                </label>

                <label className="consent">
                  <input id="register-consent" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} aria-invalid={fieldErrors.consent ? "true" : undefined} aria-describedby={fieldErrors.consent ? "register-consent-error" : undefined} />
                  <span>{t("auth.consent")}</span>
                </label>
                {fieldErrors.consent ? <span id="register-consent-error" className="field-error" role="alert">{fieldErrors.consent}</span> : null}

                {error ? <div className="form-error" role="alert">{error}</div> : null}

                <button className="btn btn-primary login-submit" type="submit" disabled={busy} aria-busy={busy}>
                  {busy ? t("auth.creatingAccount") : t("common.register")} <Icon name="arrow" />
                </button>
              </form>

              <p className="register">{t("auth.alreadyHaveAccount")} <Link href="/login">{t("auth.signInLink")}</Link></p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}


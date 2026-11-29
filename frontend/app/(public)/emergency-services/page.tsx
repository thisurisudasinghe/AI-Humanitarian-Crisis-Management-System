"use client";

import Link from "next/link";
import { Icon } from "@/components/safeway/Icon";
import { useT } from "@/lib/i18n";
import { emergencyContacts, emergencySourcesFor } from "@/lib/publicEmergency";

const SAFETY_STEPS = [
  { icon: "phone", labelKey: "pw.emergency.stepCall" },
  { icon: "shield", labelKey: "pw.emergency.stepSafe" },
  { icon: "pin", labelKey: "pw.emergency.stepDetails" },
  { icon: "info", labelKey: "pw.emergency.stepFollow" }
];

export default function EmergencyServicesPage() {
  const t = useT();

  return (
    <main className="public-info pw-page pw-emergency">
      <header className="pw-compact-heading">
        <div className="eyebrow">
          <span /> {t("pw.emergency.eyebrow")}
        </div>
        <h1>{t("pw.emergency.title")}</h1>
        <p>{t("pw.emergency.intro")}</p>
      </header>

      <div className="page-body">
        <section className="pw-section" aria-labelledby="pw-emergency-contacts">
          <div className="pw-section__head">
            <h2 id="pw-emergency-contacts">{t("pw.emergency.contactsTitle")}</h2>
            <p>{t("pw.emergency.contactsBody")}</p>
          </div>

          <div className="pw-grid pw-grid--contacts">
            {emergencyContacts.map((contact) => {
              const sources = emergencySourcesFor(contact);
              return (
                <article className="pw-card pw-card--coral pw-contact-card" key={contact.id}>
                  <span className="pw-card__icon" aria-hidden="true">
                    <Icon name={contact.icon} size={22} />
                  </span>
                  <h3>{t(contact.labelKey)}</h3>
                  <p>{t(contact.descriptionKey)}</p>
                  <a className="pw-contact-card__number" href={contact.primary.href}>
                    <Icon name="phone" size={18} />
                    <strong>{contact.primary.display}</strong>
                    <span className="pw-contact-card__call">{t("pw.emergency.call")}</span>
                  </a>
                  {contact.fallbacks.length > 0 ? (
                    <details className="pw-contact-card__fallbacks">
                      <summary>{t("pw.emergency.fallbackTitle")}</summary>
                      <div className="pw-contact-card__fallback-list">
                        {contact.fallbacks.map((fallback) => (
                          <a href={fallback.href} key={fallback.href}>
                            <Icon name="phone" size={14} /> {fallback.display}
                          </a>
                        ))}
                      </div>
                      <small>{t("pw.emergency.fallbackNote")}</small>
                    </details>
                  ) : null}
                  {sources.length > 0 ? (
                    <div className="pw-contact-card__sources">
                      {sources.map((source) => (
                        <a
                          href={source.url}
                          key={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${t("pw.emergency.sourceLinkAria")}: ${source.name}`}
                        >
                          {source.name} <Icon name="arrow" size={13} />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          <p className="pw-muted pw-emergency__sources-note">
            <b>{t("pw.emergency.sourcesTitle")}</b> {t("pw.emergency.sourcesBody")}
          </p>
        </section>

        <section className="pw-section" aria-labelledby="pw-emergency-safety">
          <div className="pw-section__head">
            <h2 id="pw-emergency-safety">{t("pw.emergency.safetyTitle")}</h2>
            <p>{t("pw.emergency.safetyBody")}</p>
          </div>
          <div className="pw-grid pw-grid--steps">
            {SAFETY_STEPS.map((step) => (
              <article className="pw-card pw-card--blue pw-step-card" key={step.labelKey}>
                <span className="pw-card__icon" aria-hidden="true">
                  <Icon name={step.icon} size={20} />
                </span>
                <p>{t(step.labelKey)}</p>
              </article>
            ))}
          </div>
        </section>

        <aside className="pw-callout pw-callout--coral" role="note">
          <span className="pw-callout__icon" aria-hidden="true">
            <Icon name="alert" size={22} />
          </span>
          <div>
            <b>{t("pw.emergency.limitationTitle")}</b>
            <p>{t("pw.emergency.limitation")}</p>
          </div>
        </aside>

        <section className="pw-card pw-card--green pw-callout-panel" aria-labelledby="pw-emergency-request">
          <div>
            <h2 id="pw-emergency-request">{t("pw.emergency.nextTitle")}</h2>
            <p>{t("pw.emergency.nextBody")}</p>
          </div>
          <div className="pw-card__links pw-card__links--row">
            <Link className="btn btn-primary" href="/guest-report">
              {t("pw.emergency.guestReportLink")} <Icon name="arrow" size={16} />
            </Link>
            <Link className="btn btn-outline" href="/track-report">
              {t("pw.emergency.trackLink")} <Icon name="arrow" size={16} />
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { DonorPage } from "@/components/safeway/DonorPage";
import { Icon } from "@/components/safeway/Icon";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { PortalSection, PortalState } from "@/components/safeway/PortalPrimitives";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useI18n } from "@/lib/i18n";
import {
  campaignIcon,
  donationIcon,
  donationStatusLabel,
  donationStatusTone,
  donationSummary,
  formatDonationDate
} from "@/lib/donor";
import { formatMoney, formatProgressPercent } from "@/lib/donations";
import {
  getDonorCampaigns,
  getDonorDonations,
  getDonorProfile,
  type CampaignDto,
  type DonationDto,
  type DonorDto
} from "@/lib/portal";

const ACTION_CARDS = [
  {
    href: "/donor/donate",
    icon: "handHeart",
    className: "navy",
    titleKey: "donorX.landing.cardDonateTitle",
    copyKey: "donorX.landing.cardDonateCopy",
    ctaKey: "donorX.landing.cardDonateCta"
  },
  {
    href: "/donor/needs",
    icon: "box",
    className: "sky",
    titleKey: "donorX.landing.cardNeedsTitle",
    copyKey: "donorX.landing.cardNeedsCopy",
    ctaKey: "donorX.landing.cardNeedsCta"
  },
  {
    href: "/donor/donations",
    icon: "clipboard",
    className: "blue",
    titleKey: "donorX.landing.cardHistoryTitle",
    copyKey: "donorX.landing.cardHistoryCopy",
    ctaKey: "donorX.landing.cardHistoryCta"
  },
  {
    href: "/donor/impact",
    icon: "chart",
    className: "green",
    titleKey: "donorX.landing.cardImpactTitle",
    copyKey: "donorX.landing.cardImpactCopy",
    ctaKey: "donorX.landing.cardImpactCta"
  }
] as const;

type ProfileState = "loading" | "ready" | "missing" | "error";
type ListState = "loading" | "ready" | "error";

export default function DonorPortalPage() {
  const { t, locale } = useI18n();
  const { enroll } = useAuth();
  const [profile, setProfile] = useState<DonorDto | null>(null);
  const [profileState, setProfileState] = useState<ProfileState>("loading");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [donations, setDonations] = useState<DonationDto[]>([]);
  const [donationState, setDonationState] = useState<ListState>("loading");
  const [donationError, setDonationError] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignDto[]>([]);
  const [campaignState, setCampaignState] = useState<ListState>("loading");
  const [campaignError, setCampaignError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  const loadProfile = useCallback(() => {
    setProfileState("loading");
    getDonorProfile()
      .then((result) => {
        setProfile(result);
        setProfileState("ready");
        setProfileError(null);
      })
      .catch((cause) => {
        setProfile(null);
        setProfileState(
          cause instanceof ApiError && cause.code === "DONOR_PROFILE_NOT_FOUND" ? "missing" : "error"
        );
        setProfileError(localizedErrorMessage(cause, t));
      });
  }, [t]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile, refresh]);

  useEffect(() => {
    let active = true;
    setDonationState("loading");
    getDonorDonations(1, 3)
      .then((result) => {
        if (!active) return;
        setDonations(result.items);
        setDonationState("ready");
        setDonationError(null);
      })
      .catch((cause) => {
        if (!active) return;
        setDonationState("error");
        setDonationError(localizedErrorMessage(cause, t));
      });
    return () => {
      active = false;
    };
  }, [t, refresh]);

  useEffect(() => {
    let active = true;
    setCampaignState("loading");
    getDonorCampaigns(1, 3)
      .then((result) => {
        if (!active) return;
        setCampaigns(result.items);
        setCampaignState("ready");
        setCampaignError(null);
      })
      .catch((cause) => {
        if (!active) return;
        setCampaignState("error");
        setCampaignError(localizedErrorMessage(cause, t));
      });
    return () => {
      active = false;
    };
  }, [t, refresh]);

  async function completeProfile() {
    setActivating(true);
    setProfileError(null);
    try {
      await enroll("donor");
      setRefresh((value) => value + 1);
    } catch (cause) {
      setProfileError(localizedErrorMessage(cause, t));
    } finally {
      setActivating(false);
    }
  }

  const profileTone =
    profileState === "ready"
      ? "green"
      : profileState === "error"
        ? "coral"
        : "muted";
  const profileIcon =
    profileState === "ready" ? "shield" : profileState === "error" ? "info" : "user";
  const showProfileActions = profileState === "missing" || profileState === "error";

  return (
    <DonorPage
      eyebrowKey="donorX.landing.eyebrow"
      titleKey="donorX.landing.title"
      descriptionKey="donorX.landing.support"
      action={
        <RefreshButton
          onRefresh={async () => {
            setRefresh((value) => value + 1);
          }}
          label={t("donorX.shared.refresh")}
          disabled={
            profileState === "loading" ||
            donationState === "loading" ||
            campaignState === "loading"
          }
        />
      }
      showBack={false}
    >
      <div className="donor-dashboard">
        <section
          className={`volunteer-readiness ${profileTone ? `volunteer-readiness--${profileTone}` : ""}`.trim()}
          aria-labelledby="donor-profile-heading"
        >
          <span className="volunteer-readiness__icon" aria-hidden="true">
            <Icon name={profileIcon} size={26} />
          </span>
          <div className="volunteer-readiness__body">
            {profileState === "loading" ? (
              <>
                <h2 id="donor-profile-heading">{t("donorX.profile.title")}</h2>
                <p>{t("authGuard.checking")}</p>
              </>
            ) : profileState === "ready" && profile ? (
              <>
                <h2 id="donor-profile-heading">{t("donorX.landing.profileReady")}</h2>
                <p>{t("donorX.profile.description")}</p>
              </>
            ) : profileState === "missing" ? (
              <>
                <h2 id="donor-profile-heading">{t("donorX.landing.profileMissingTitle")}</h2>
                <p>{t("donorX.landing.profileMissingBody")}</p>
              </>
            ) : (
              <>
                <h2 id="donor-profile-heading">{t("donorX.landing.profileErrorTitle")}</h2>
                <p>{profileError || t("donorX.landing.profileErrorBody")}</p>
              </>
            )}
          </div>
          {!showProfileActions ? null : (
            <div className="volunteer-readiness__actions">
              {profileState === "missing" ? (
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={() => void completeProfile()}
                  disabled={activating}
                  aria-busy={activating}
                >
                  {activating ? t("donorX.profile.completing") : t("donorX.landing.profileComplete")}
                  <Icon name="arrow" size={16} />
                </button>
              ) : (
                <button
                  className="btn btn-outline"
                  type="button"
                  onClick={() => setRefresh((value) => value + 1)}
                >
                  <Icon name="arrow" size={15} /> {t("donorX.shared.retry")}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="volunteer-actions" aria-label={t("donorX.landing.actionsAria")}>
          {ACTION_CARDS.map((card) => (
            <Link className={`volunteer-action volunteer-action--${card.className}`} href={card.href} key={card.href}>
              <span className="volunteer-action__icon" aria-hidden="true">
                <Icon name={card.icon} size={26} />
              </span>
              <span className="volunteer-action__content">
                <b>{t(card.titleKey)}</b>
                <span>{t(card.copyKey)}</span>
              </span>
              <span className="volunteer-action__cta">
                {t(card.ctaKey)} <Icon name="arrow" size={17} />
              </span>
            </Link>
          ))}
        </section>

        <PortalSection
          className="volunteer-upcoming-section"
          title={t("donorX.landing.recentTitle")}
          description={t("donorX.landing.recentDescription")}
          action={
            <Link className="portal-text-link" href="/donor/donations">
              {t("donorX.landing.recentViewAll")}
            </Link>
          }
        >
          {donationState === "loading" ? (
            <PortalState kind="loading" title={t("donorX.landing.recentLoadingTitle")}>
              {t("donorX.landing.recentLoadingBody")}
            </PortalState>
          ) : donationState === "error" ? (
            <PortalState kind="error" title={t("donorX.landing.recentErrorTitle")}>
              {donationError}
            </PortalState>
          ) : donations.length === 0 ? (
            <PortalState
              kind="empty"
              title={t("donorX.landing.recentEmptyTitle")}
              href="/donor/donate"
              linkLabel={t("donorX.landing.cardDonateCta")}
            >
              {t("donorX.landing.recentEmptyBody")}
            </PortalState>
          ) : (
            <div className="volunteer-upcoming-list">
              {donations.map((donation) => (
                <article className="volunteer-upcoming-row" key={donation.id}>
                  <span className="volunteer-upcoming-row__icon" aria-hidden="true">
                    <Icon name={donationIcon(donation)} size={18} />
                  </span>
                  <div className="volunteer-upcoming-row__main">
                    <b>{donation.reference}</b>
                    <small>
                      {formatDonationDate(donation.createdAt || donation.receivedAt, locale)} ·{" "}
                      {donationSummary(t, donation)}
                    </small>
                  </div>
                  <span className={`badge ${donationStatusTone(donation.status)}`}>
                    <i aria-hidden="true" /> {donationStatusLabel(t, donation.status)}
                  </span>
                  <Link href={`/donor/donations/${encodeURIComponent(donation.id)}`}>
                    {t("donorX.donations.viewDetails")} <Icon name="arrow" size={14} />
                  </Link>
                </article>
              ))}
            </div>
          )}
        </PortalSection>

        <PortalSection
          className="volunteer-upcoming-section"
          title={t("donorX.landing.needsPreviewTitle")}
          description={t("donorX.landing.needsPreviewDescription")}
          action={
            <Link className="portal-text-link" href="/donor/needs">
              {t("donorX.landing.needsPreviewCta")}
            </Link>
          }
        >
          {campaignState === "loading" ? (
            <PortalState kind="loading" title={t("donorX.needs.loadingTitle")}>
              {t("donorX.needs.loadingBody")}
            </PortalState>
          ) : campaignState === "error" ? (
            <PortalState kind="error" title={t("donorX.needs.errorTitle")}>
              {campaignError}
            </PortalState>
          ) : campaigns.length === 0 ? (
            <PortalState kind="empty" title={t("donorX.landing.needsPreviewEmpty")}>
              {t("donorX.needs.emptyBody")}
            </PortalState>
          ) : (
            <div className="volunteer-upcoming-list">
              {campaigns.map((campaign) => {
                const progress = formatProgressPercent(campaign.progressPercent);
                return (
                  <article className="volunteer-upcoming-row" key={campaign.id}>
                    <span className="volunteer-upcoming-row__icon" aria-hidden="true">
                      <Icon name={campaignIcon(campaign)} size={18} />
                    </span>
                    <div className="volunteer-upcoming-row__main">
                      <b>{campaign.name}</b>
                      <small>
                        {campaign.endsAt
                          ? t("donorX.needs.ends", { date: formatDonationDate(campaign.endsAt, locale) })
                          : `${t("donorX.needs.raised")}: ${formatMoney(campaign.raisedAmount, campaign.currency)}`}
                      </small>
                    </div>
                    <span className={`badge ${progress === 100 ? "green" : "blue"}`}>
                      <i aria-hidden="true" />
                      {progress === null
                        ? t("donorX.needs.noTarget")
                        : t("donorX.needs.percent", { percent: progress })}
                    </span>
                    <Link href="/donor/needs">
                      {t("donorX.landing.needsPreviewCta")} <Icon name="arrow" size={14} />
                    </Link>
                  </article>
                );
              })}
            </div>
          )}
        </PortalSection>

        <p className="volunteer-landing__note">
          <Icon name="bell" size={16} /> {t("donorX.landing.note")}
        </p>
      </div>
    </DonorPage>
  );
}

"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";
import { publicContact } from "@/lib/publicContact";
import { Icon } from "./Icon";
import { PublicBrand } from "./PublicBrand";

export function PublicFooter() {
  const t = useT();
  return (
    <footer className="public-footer">
      <div className="public-footer__main">
        <div className="public-footer__brand">
          <PublicBrand light />
          <p>{t("nav.footerTagline")}</p>
        </div>

        <nav className="public-footer__column" aria-label={t("nav.footerExploreAria")}>
          <h2>{t("nav.explore")}</h2>
          <Link href="/">{t("nav.home")}</Link>
          <Link href="/about">{t("nav.aboutSafeway")}</Link>
          <Link href="/services">{t("nav.services")}</Link>
          <Link href="/how-it-works">{t("nav.howItWorksLink")}</Link>
          <Link href="/live-map">{t("nav.liveMap")}</Link>
        </nav>

        <nav className="public-footer__column" aria-label={t("nav.footerHelpAria")}>
          <h2>{t("nav.getHelp")}</h2>
          <Link href="/find-assistance">{t("nav.findAssistance")}</Link>
          <Link href="/support">{t("nav.getSupport")}</Link>
          <Link href="/emergency-services">{t("nav.emergencyServices")}</Link>
          <Link href="/guest-report">{t("pw.emergency.guestReportLink")}</Link>
          <Link href="/track-report">{t("pw.emergency.trackLink")}</Link>
          <Link href="/contact">{t("nav.contact")}</Link>
        </nav>

        <div className="public-footer__column">
          <h2>{t("nav.contact")}</h2>
          <address className="public-footer__contact">
            {publicContact.channels.map((channel) => (
              <a key={channel.id} href={channel.href}>
                <Icon name={channel.icon} size={15} />
                <span>{channel.displayValue}</span>
              </a>
            ))}
          </address>
          <Link href="/account">{t("dashboard.profile")}</Link>
          <Link href="/login">{t("nav.login")}</Link>
        </div>
      </div>

      <div className="public-footer__bottom">
        <span>{t("nav.footerCopyright")}</span>
      </div>
    </footer>
  );
}

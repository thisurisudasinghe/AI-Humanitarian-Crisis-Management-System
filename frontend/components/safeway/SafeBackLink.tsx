"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { Icon } from "./Icon";

export function SafeBackLink({ fallbackHref }: { fallbackHref: string }) {
  const t = useT();
  const [href, setHref] = useState(fallbackHref);

  useEffect(() => {
    if (!document.referrer) return;

    try {
      const current = new URL(window.location.href);
      const from = new URL(document.referrer, current.origin);

      if (
        from.origin === current.origin &&
        `${from.pathname}${from.search}` !== `${current.pathname}${current.search}`
      ) {
        setHref(`${from.pathname}${from.search}${from.hash}`);
      }
    } catch {
      // Keep the supplied internal fallback.
    }
  }, []);

  return (
    <Link className="public-back-link" href={href}>
      <Icon name="arrowLeft" size={15} />
      {t("common.back")}
    </Link>
  );
}

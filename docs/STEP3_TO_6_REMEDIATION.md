# Findings 3–6 remediation and verification

## Finding 3: SMTP notification delivery

Existing implementation: `SmtpNotificationSender`, `EmailNotificationChannel`, `EmailNotificationHandler`, and transactional outbox. This patch changes STARTTLS from opportunistic (`StartTlsWhenAvailable`) to **required** (`StartTls`) whenever `Smtp:UseStartTls=true`, preventing silent plaintext fallback. No external email was sent in this environment.

Configure secrets outside source control (e.g. .NET user secrets or environment variables): `Smtp__Host`, `Smtp__Port`, `Smtp__Username`, `Smtp__Password`, `Smtp__FromAddress`, `Smtp__UseStartTls=true`. Use an SMTP sandbox with STARTTLS and capture a delivered message, notification status, and outbox result. Ensure no real affected-person data is used in testing. If `Smtp:Host` is absent, the application uses `LogNotificationSender`, which is **not real delivery**.

## Finding 4: Geocoding / mapping failure

Existing `GeoService` already returns null and briefly caches geocoding failures; route failures fall back to approximate Haversine distance with null travel minutes. This patch adds an explicit HTTP 403 regression test. This does not remove the provider's HTTP 403 restriction or make address geocoding available offline. User-facing screens should offer manual coordinates when geocoding fails, and label approximate distances.

## Finding 5: AI classification documentation

The existing rule-based AI is deterministic decision support, **not a trained ML model**. Document the keyword-based methodology, limitations (especially multilingual and unusual descriptions), confidence rationale, authorised approval/override, and audit history. Avoid claiming model training or validated accuracy without evaluation data.

## Finding 6: UAT / usability evidence

`docs/UAT_CORE_LOOP.md` and `docs/USABILITY_TEST.md` are test plans, not proof that participant tests occurred. Execute the full citizen → recommendation → human approval → allocation → notification → close → audit scenario, record tester, date, expected vs actual, screenshots, defects and retest outcomes. Do not fill results with invented evidence.

## Validation commands

From `backend`: `dotnet restore Cms.sln && dotnet build Cms.sln && dotnet test Cms.sln`. Then execute the existing Postman collections and manual UAT with SQL Server and an SMTP sandbox running.

## Current status

Source-level SMTP transport hardening and HTTP 403 regression test **added, not executed**. Actual SMTP delivery, provider availability, participant UAT and usability testing **still require external/local execution**.

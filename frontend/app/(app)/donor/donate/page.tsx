"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/ToastProvider";
import { DonationLocationPicker, type DonorLocationValue } from "@/components/safeway/DonationLocationPicker";
import { DonorPage } from "@/components/safeway/DonorPage";
import { Icon } from "@/components/safeway/Icon";
import { PortalNotice, PortalState } from "@/components/safeway/PortalPrimitives";
import { RefreshButton } from "@/components/safeway/RefreshButton";
import { ConfirmDialog } from "@/components/ui";
import { focusFirstInvalid, revealSection } from "@/lib/form-feedback";
import { prefersReducedMotion } from "@/lib/motion";
import {
  DONOR_CATEGORIES,
  DONOR_UNITS,
  DELIVERY_METHODS,
  SUGGESTED_AMOUNTS,
  SUPPORTED_CURRENCIES,
  categoryIcon,
  categoryLabel,
  deliveryLabel,
  donationStatusLabel,
  donationStatusTone,
  donationSummary,
  hasValidPoint,
  localizeDonationError,
  newIdempotencyKey,
  unitLabel,
  utcDateInputValue
} from "@/lib/donor";
import { formatMoney, type DonationDto } from "@/lib/donations";
import { localizedErrorMessage } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import {
  getDonorCampaigns,
  recordDonation,
  type CampaignDto,
  type DonationItemInput,
  type RecordDonationInput
} from "@/lib/portal";

type Choice = "Monetary" | "Material";
type Currency = (typeof SUPPORTED_CURRENCIES)[number];

type FieldKey =
  | "type"
  | "amount"
  | "notes"
  | "estimatedValue"
  | "campaign"
  | "items"
  | "location"
  | "itemName"
  | "itemCategory"
  | "itemCustomCategory"
  | "itemQuantity"
  | "itemUnit"
  | "itemCustomUnit"
  | "itemCondition"
  | "itemPackaging"
  | "itemNotes"
  | "itemExpiry";

type FieldErrors = Partial<Record<FieldKey, string>>;

type Confirmation =
  | { kind: "submit" }
  | { kind: "removeItem"; index: number }
  | { kind: "startAgain" }
  | null;

interface ItemDraft {
  key: string;
  name: string;
  category: string;
  customCategory: string;
  quantity: string;
  unit: string;
  customUnit: string;
  condition: string;
  notes: string;
  expiryDate: string;
  packaging: string;
}

interface Draft {
  step: number;
  type: Choice | "";
  currency: Currency;
  amount: string;
  campaignId: string;
  notes: string;
  estimatedValue: string;
  items: ItemDraft[];
  lat: number | null;
  lng: number | null;
  locationLabel: string;
  locationAddress: string;
  deliveryMethod: string;
  idempotencyKey: string;
}

const STEP_KEYS = [
  "donorX.donate.stepType",
  "donorX.donate.stepDetails",
  "donorX.donate.stepLocation",
  "donorX.donate.stepReview"
] as const;

const CATEGORY_VALUES = DONOR_CATEGORIES.map((option) => option.value);
const UNIT_VALUES = DONOR_UNITS.map((option) => option.value);

function blankItem(): ItemDraft {
  return {
    key: newIdempotencyKey().replace("donor-", "item-"),
    name: "",
    category: "",
    customCategory: "",
    quantity: "1",
    unit: "",
    customUnit: "",
    condition: "",
    notes: "",
    expiryDate: "",
    packaging: ""
  };
}

function blankDraft(): Draft {
  return {
    step: 0,
    type: "",
    currency: "LKR",
    amount: "",
    campaignId: "",
    notes: "",
    estimatedValue: "",
    items: [],
    lat: null,
    lng: null,
    locationLabel: "",
    locationAddress: "",
    deliveryMethod: "",
    idempotencyKey: newIdempotencyKey()
  };
}

function readDraft(key: string): Draft {
  const base = blankDraft();
  if (typeof window === "undefined") return base;
  try {
    const saved = window.sessionStorage.getItem(key);
    if (!saved) return base;
    const parsed = JSON.parse(saved) as Partial<Draft>;
    return {
      ...base,
      ...parsed,
      step: typeof parsed.step === "number" && parsed.step >= 0 && parsed.step <= 3 ? parsed.step : 0,
      type: parsed.type === "Monetary" || parsed.type === "Material" ? parsed.type : "",
      currency: parsed.currency === "USD" ? "USD" : "LKR",
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item) => ({ ...blankItem(), ...item }))
        : [],
      lat: typeof parsed.lat === "number" ? parsed.lat : null,
      lng: typeof parsed.lng === "number" ? parsed.lng : null,
      idempotencyKey: parsed.idempotencyKey || base.idempotencyKey
    };
  } catch {
    return base;
  }
}

function isSupportedCurrency(value: string | null): value is Currency {
  return value === "LKR" || value === "USD";
}

function decimalValue(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidQuantity(value: string): boolean {
  return /^\d+$/.test(value.trim()) && Number(value.trim()) > 0 && Number(value.trim()) <= 2_147_483_647;
}

export default function DonorDonatePage() {
  const t = useT();
  const toast = useToast();
  const { user } = useAuth();
  const draftKey = `safeway.donor.donationDraft.${user?.userId ?? "anonymous"}`;
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [ready, setReady] = useState(false);
  const [campaigns, setCampaigns] = useState<CampaignDto[]>([]);
  const [campaignState, setCampaignState] = useState<"loading" | "ready" | "error">("loading");
  const [campaignError, setCampaignError] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState<ItemDraft>(blankItem);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [itemErrors, setItemErrors] = useState<FieldErrors>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState<DonationDto | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const currencyPrefillRef = useRef<string | null>(null);
  const wizardRef = useRef<HTMLElement | null>(null);
  const itemBuilderRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const loaded = readDraft(draftKey);
    const params = new URLSearchParams(window.location.search);
    const campaignParam = params.get("campaign");
    const currencyParam = params.get("currency");

    if (campaignParam) loaded.campaignId = campaignParam;
    if (isSupportedCurrency(currencyParam)) loaded.currency = currencyParam;
    else if (campaignParam) currencyPrefillRef.current = campaignParam;

    setDraft(loaded);
    setReady(true);
  }, [draftKey]);

  useEffect(() => {
    if (!ready || saved) return;
    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // Draft persistence is a convenience; recording still works without it.
    }
  }, [draft, draftKey, ready, saved]);

  const loadCampaigns = useCallback(
    async (isActive?: () => boolean) => {
      setCampaignState("loading");
      setCampaignError(null);
      try {
        const result = await getDonorCampaigns(1, 50);
        if (isActive && !isActive()) return;
        setCampaigns(result.items);
        const prefillId = currencyPrefillRef.current;
        if (prefillId) {
          const prefilled = result.items.find((campaign) => campaign.id === prefillId);
          if (prefilled && isSupportedCurrency(prefilled.currency.toUpperCase())) {
            setDraft((current) =>
              current.campaignId === prefillId
                ? { ...current, currency: prefilled.currency.toUpperCase() as Currency }
                : current
            );
          } else {
            setDraft((current) =>
              current.campaignId === prefillId ? { ...current, campaignId: "" } : current
            );
          }
          currencyPrefillRef.current = null;
        } else {
          setDraft((current) => {
            const campaign = result.items.find((candidate) => candidate.id === current.campaignId);
            if (current.campaignId && (!campaign || campaign.currency.toUpperCase() !== current.currency)) {
              return { ...current, campaignId: "" };
            }
            return current;
          });
        }
        setCampaignState("ready");
      } catch (cause) {
        if (isActive && !isActive()) return;
        const message = localizedErrorMessage(cause, t);
        setCampaignState("error");
        setCampaignError(message);
        toast.error(message);
      }
    },
    [t, toast]
  );

  useEffect(() => {
    let active = true;
    void loadCampaigns(() => active);
    return () => {
      active = false;
    };
  }, [loadCampaigns]);

  const visibleCampaigns = useMemo(
    () => campaigns.filter((campaign) => campaign.currency.toUpperCase() === draft.currency),
    [campaigns, draft.currency]
  );

  const selectedCampaign = campaigns.find((campaign) => campaign.id === draft.campaignId) ?? null;

  function clearFieldError(key: FieldKey) {
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
  }

  function updateDraft<K extends keyof Draft>(
    field: K,
    value: Draft[K],
    errorKey?: FieldKey
  ) {
    setDraft((current) => ({
      ...current,
      [field]: value,
      idempotencyKey: newIdempotencyKey()
    }));
    clearFieldError(errorKey ?? (field as FieldKey));
  }

  function applyErrors(errors: FieldErrors): boolean {
    setFieldErrors(errors);
    const hasErrors = Object.keys(errors).length > 0;
    setFormError(hasErrors ? t("donorX.donate.fixFields") : null);
    if (hasErrors) {
      window.requestAnimationFrame(() => {
        revealSection("donor-wizard-card");
        focusFirstInvalid(wizardRef.current);
      });
    }
    return !hasErrors;
  }

  function applyItemErrors(errors: FieldErrors): boolean {
    setItemErrors(errors);
    const hasErrors = Object.keys(errors).length > 0;
    if (hasErrors) {
      window.requestAnimationFrame(() => {
        revealSection("donor-item-builder");
        focusFirstInvalid(itemBuilderRef.current);
      });
    }
    return !hasErrors;
  }

  function changeStep(step: number) {
    setDraft((current) => ({ ...current, step: Math.max(0, Math.min(3, step)) }));
    setFieldErrors({});
    setFormError(null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
  }

  function changeCurrency(next: Currency) {
    setDraft((current) => {
      const campaign = campaigns.find((candidate) => candidate.id === current.campaignId);
      const keepCampaign = campaign && campaign.currency.toUpperCase() === next;
      return {
        ...current,
        currency: next,
        campaignId: keepCampaign ? current.campaignId : "",
        idempotencyKey: newIdempotencyKey()
      };
    });
    setFormError(null);
  }

  function changeCampaign(id: string) {
    const campaign = campaigns.find((candidate) => candidate.id === id);
    setDraft((current) => ({
      ...current,
      campaignId: id,
      currency:
        campaign && isSupportedCurrency(campaign.currency.toUpperCase())
          ? (campaign.currency.toUpperCase() as Currency)
          : current.currency,
      idempotencyKey: newIdempotencyKey()
    }));
    setFormError(null);
  }

  function changeLocation(value: DonorLocationValue | null) {
    setDraft((current) => ({
      ...current,
      lat: value?.lat ?? null,
      lng: value?.lng ?? null,
      locationLabel: value?.label ?? "",
      locationAddress: value?.address ?? "",
      idempotencyKey: newIdempotencyKey()
    }));
    clearFieldError("location");
  }

  function changeItemField<K extends keyof ItemDraft>(field: K, value: ItemDraft[K]) {
    setItemForm((current) => ({ ...current, [field]: value }));
    const key: Partial<Record<keyof ItemDraft, FieldKey>> = {
      name: "itemName",
      category: "itemCategory",
      customCategory: "itemCustomCategory",
      quantity: "itemQuantity",
      unit: "itemUnit",
      customUnit: "itemCustomUnit",
      condition: "itemCondition",
      packaging: "itemPackaging",
      notes: "itemNotes",
      expiryDate: "itemExpiry"
    };
    const errorKey = key[field];
    if (errorKey) {
      setItemErrors((current) => {
        if (!current[errorKey]) return current;
        const next = { ...current };
        delete next[errorKey];
        return next;
      });
    }
  }

  function validateItem(item: ItemDraft): FieldErrors {
    const errors: FieldErrors = {};
    const name = item.name.trim();
    if (!name) errors.itemName = t("donorX.validation.itemName");
    else if (name.length > 200) errors.itemName = t("donorX.validation.textTooLong");
    if (!isValidQuantity(item.quantity)) errors.itemQuantity = t("donorX.validation.quantity");
    if (!CATEGORY_VALUES.includes(item.category as (typeof CATEGORY_VALUES)[number])) {
      errors.itemCategory = t("donorX.validation.categoryRequired");
    }
    if (item.category === "Other") {
      if (!item.customCategory.trim()) errors.itemCustomCategory = t("donorX.validation.customCategory");
      else if (item.customCategory.length > 80) {
        errors.itemCustomCategory = t("donorX.validation.textTooLong");
      }
    }
    if (!UNIT_VALUES.includes(item.unit as (typeof UNIT_VALUES)[number])) {
      errors.itemUnit = t("donorX.validation.unitRequired");
    }
    if (item.unit === "Other") {
      if (!item.customUnit.trim()) errors.itemCustomUnit = t("donorX.validation.customUnit");
      else if (item.customUnit.length > 80) errors.itemCustomUnit = t("donorX.validation.textTooLong");
    }
    if (item.condition.length > 100) errors.itemCondition = t("donorX.validation.textTooLong");
    if (item.packaging.length > 200) errors.itemPackaging = t("donorX.validation.textTooLong");
    if (item.notes.length > 500) errors.itemNotes = t("donorX.validation.textTooLong");
    if (item.expiryDate && item.expiryDate < utcDateInputValue()) {
      errors.itemExpiry = t("donorX.validation.expiryPast");
    }
    return errors;
  }

  function commitItem() {
    if (!applyItemErrors(validateItem(itemForm))) return;
    const nextItems = [...draft.items];
    if (editingIndex === null) nextItems.push(itemForm);
    else nextItems[editingIndex] = itemForm;
    updateDraft("items", nextItems, "items");
    setItemForm(blankItem());
    setEditingIndex(null);
    setItemErrors({});
  }

  function editItem(index: number) {
    setItemForm({ ...draft.items[index] });
    setEditingIndex(index);
    setItemErrors({});
    window.requestAnimationFrame(() => revealSection("donor-item-builder"));
  }

  function performRemoveItem(index: number) {
    updateDraft(
      "items",
      draft.items.filter((_, itemIndex) => itemIndex !== index),
      "items"
    );
    if (editingIndex === index) {
      setItemForm(blankItem());
      setEditingIndex(null);
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
    setItemErrors({});
  }

  function validateStep(step: number): FieldErrors {
    const errors: FieldErrors = {};
    if (step === 0) {
      if (!draft.type) errors.type = t("donorX.validation.selectDonationType");
      return errors;
    }

    if (step === 1) {
      if (!isSupportedCurrency(draft.currency)) errors.campaign = t("donorX.validation.currencyCode");
      if (draft.type === "Monetary") {
        const amount = decimalValue(draft.amount);
        if (amount === null) errors.amount = t("donorX.validation.invalidAmount");
        else if (amount <= 0) errors.amount = t("donorX.validation.positiveAmount");
        if (draft.notes.length > 1000) errors.notes = t("donorX.validation.textTooLong");
      } else {
        if (draft.items.length === 0) errors.items = t("donorX.validation.atLeastOneItem");
        const estimateText = draft.estimatedValue.trim();
        if (estimateText) {
          const estimate = Number(estimateText);
          if (!Number.isFinite(estimate) || estimate < 0) {
            errors.estimatedValue = t("donorX.validation.invalidEstimatedValue");
          }
        }
      }
      return errors;
    }

    if (step === 2 && (
      (draft.lat === null) !== (draft.lng === null) ||
      ((draft.lat !== null || draft.lng !== null) && !hasValidPoint(draft.lat, draft.lng))
    )) {
      errors.location = t("donorX.validation.locationInvalid");
    }
    return errors;
  }

  function validateThrough(step: number): { step: number; errors: FieldErrors } | null {
    for (let index = 0; index <= step; index += 1) {
      const errors = validateStep(index);
      if (Object.keys(errors).length > 0) return { step: index, errors };
    }
    return null;
  }

  function buildInput(): RecordDonationInput {
    const input: RecordDonationInput = {
      donationType: draft.type as Choice,
      currency: draft.currency,
      idempotencyKey: draft.idempotencyKey,
      notes: draft.notes || undefined
    };

    if (selectedCampaign && selectedCampaign.currency.toUpperCase() === draft.currency) {
      input.campaignId = selectedCampaign.id;
    }

    if (draft.type === "Monetary") {
      input.amount = Number(draft.amount);
    } else {
      const items: DonationItemInput[] = draft.items.map((item) => ({
        name: item.name,
        category: item.category === "Other" ? item.customCategory : item.category,
        quantity: Number(item.quantity),
        unit: item.unit === "Other" ? item.customUnit : item.unit,
        condition: item.condition || undefined,
        notes: item.notes || undefined,
        expiryDate: item.expiryDate || undefined,
        packaging: item.packaging || undefined
      }));
      input.items = items;
      input.itemDescription = items.map((item) => item.name).join("; ").slice(0, 500);
      input.quantity = items.reduce((total, item) => total + item.quantity, 0);
      input.category = items.length === 1 ? items[0].category : undefined;
      input.unit = items.length === 1 ? items[0].unit : undefined;
      if (draft.estimatedValue.trim()) input.estimatedValue = Number(draft.estimatedValue);
    }

    if (hasValidPoint(draft.lat, draft.lng)) {
      input.latitude = draft.lat as number;
      input.longitude = draft.lng as number;
      input.locationText = (draft.locationAddress || draft.locationLabel || t("donorX.shared.locationOnMap")).slice(0, 300);
    }
    if (draft.deliveryMethod && draft.type === "Material") {
      input.deliveryMethod = draft.deliveryMethod;
    }
    return input;
  }

  function goNext() {
    const invalid = validateThrough(draft.step);
    if (invalid) {
      changeStep(invalid.step);
      applyErrors(invalid.errors);
      return;
    }
    changeStep(draft.step + 1);
  }

  function requestSubmit() {
    const invalid = validateThrough(2);
    if (invalid) {
      changeStep(invalid.step);
      applyErrors(invalid.errors);
      return;
    }
    setConfirmation({ kind: "submit" });
  }

  async function submitDonation() {
    if (submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const result = await recordDonation(buildInput());
      setSaved(result);
      toast.success(t("donorX.donate.successTitle"));
      try {
        window.sessionStorage.removeItem(draftKey);
      } catch {
        // Ignore storage failures after a successful recording.
      }
    } catch (cause) {
      const message = localizeDonationError(cause, t);
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
      setConfirmation(null);
    }
  }

  function performStartAgain() {
    setDraft(blankDraft());
    setSaved(null);
    setItemForm(blankItem());
    setEditingIndex(null);
    setFieldErrors({});
    setItemErrors({});
    setFormError(null);
    try {
      window.sessionStorage.removeItem(draftKey);
    } catch {
      // Ignore storage failures.
    }
  }

  function applyConfirmation() {
    if (!confirmation) return;
    if (confirmation.kind === "submit") {
      void submitDonation();
      return;
    }
    if (confirmation.kind === "removeItem") {
      performRemoveItem(confirmation.index);
    } else {
      performStartAgain();
    }
    setConfirmation(null);
  }

  const confirmationCopy = useMemo(() => {
    if (!confirmation) return null;
    if (confirmation.kind === "submit") {
      return {
        title: t("donorX.donate.confirmSubmitTitle"),
        message: t("donorX.donate.confirmSubmitBody"),
        confirmLabel: t("donorX.shared.submit")
      };
    }
    if (confirmation.kind === "removeItem") {
      return {
        title: t("donorX.donate.removeItemTitle"),
        message: t("donorX.donate.removeItemBody", {
          name: draft.items[confirmation.index]?.name ?? t("donorX.shared.notProvided")
        }),
        confirmLabel: t("donorX.shared.remove")
      };
    }
    return {
      title: t("donorX.donate.startAnotherTitle"),
      message: t("donorX.donate.startAnotherBody"),
      confirmLabel: t("donorX.donate.startAnother")
    };
  }, [confirmation, draft.items, t]);

  return (
    <DonorPage
      eyebrowKey="donorX.donate.eyebrow"
      titleKey="donorX.donate.title"
      descriptionKey="donorX.donate.description"
    >
      {saved ? (
        <section className="donor-success" aria-labelledby="donor-success-heading" role="status">
          <span className="donor-success__icon" aria-hidden="true">
            <Icon name="check" size={28} />
          </span>
          <h2 id="donor-success-heading">{t("donorX.donate.successTitle")}</h2>
          <p>{t("donorX.donate.successBody")}</p>
          <dl className="donor-detail-list">
            <div>
              <dt>{t("donorX.donate.successReference")}</dt>
              <dd>{saved.reference}</dd>
            </div>
            <div>
              <dt>{t("donorX.donate.successStatus")}</dt>
              <dd>
                <span className={`donor-badge donor-badge--${donationStatusTone(saved.status)}`}>
                  {donationStatusLabel(t, saved.status)}
                </span>
              </dd>
            </div>
            <div>
              <dt>{t("donorX.donate.successSummary")}</dt>
              <dd>{donationSummary(t, saved)}</dd>
            </div>
          </dl>
          <PortalNotice tone="success">{t("donorX.shared.staffOnly")}</PortalNotice>
          <h3>{t("donorX.donate.successNext")}</h3>
          <p>{t("donorX.donate.successNextBody")}</p>
          <div className="donor-success__actions">
            <Link className="btn btn-primary" href={`/donor/donations/${encodeURIComponent(saved.id)}`}>
              {t("donorX.donate.trackDonation")} <Icon name="arrow" size={16} />
            </Link>
            <Link className="btn btn-outline" href="/portal/donor">
              {t("donorX.donate.backPortal")} <Icon name="arrow" size={16} />
            </Link>
            <button
              className="btn btn-outline"
              type="button"
              onClick={() => setConfirmation({ kind: "startAgain" })}
            >
              {t("donorX.donate.startAnother")}
            </button>
          </div>
        </section>
      ) : !ready ? (
        <PortalState kind="loading" title={t("donorX.donate.loadingTitle")}>
          {t("donorX.donate.loadingBody")}
        </PortalState>
      ) : (
        <>
          <nav className="donor-stepper-nav" aria-label={t("donorX.donate.title")}>
            <ol className="donor-stepper">
              {STEP_KEYS.map((key, index) => {
                const state = index < draft.step ? "done" : index === draft.step ? "current" : "upcoming";
                return (
                  <li className={`donor-stepper__item is-${state}`} key={key}>
                    <button
                      type="button"
                      className="donor-stepper__button"
                      disabled={index > draft.step || submitting}
                      aria-current={index === draft.step ? "step" : undefined}
                      onClick={() => changeStep(index)}
                    >
                      <span className="donor-stepper__marker" aria-hidden="true">
                        {state === "done" ? <Icon name="check" size={15} /> : index + 1}
                      </span>
                      <span className="donor-stepper__label">{t(key)}</span>
                    </button>
                    {index < STEP_KEYS.length - 1 ? (
                      <span className="donor-stepper__connector" aria-hidden="true" />
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </nav>

          {formError ? <PortalNotice tone="error">{formError}</PortalNotice> : null}

          <section
            id="donor-wizard-card"
            ref={wizardRef}
            className="donor-wizard-card"
            aria-labelledby="donor-step-heading"
          >
            {draft.step === 0 ? (
              <>
                <header className="donor-step-head">
                  <h2 id="donor-step-heading">{t("donorX.donate.typeTitle")}</h2>
                  <p>{t("donorX.donate.typeDescription")}</p>
                </header>
                <div
                  id="donor-type-group"
                  className="donor-choice-grid"
                  tabIndex={-1}
                  aria-invalid={Boolean(fieldErrors.type)}
                  data-invalid={Boolean(fieldErrors.type) || undefined}
                  aria-describedby={fieldErrors.type ? "donor-type-error" : undefined}
                >
                  <button
                    type="button"
                    className={`donor-choice${draft.type === "Monetary" ? " is-selected" : ""}`}
                    aria-pressed={draft.type === "Monetary"}
                    onClick={() => updateDraft("type", "Monetary", "type")}
                  >
                    <span className="donor-choice__icon donor-choice__icon--green" aria-hidden="true">
                      <Icon name="heart" size={24} />
                    </span>
                    <span className="donor-choice__body">
                      <b>{t("donorX.donate.financialTitle")}</b>
                      <span>{t("donorX.donate.financialCopy")}</span>
                    </span>
                    {draft.type === "Monetary" ? (
                      <span className="donor-choice__selected">
                        <Icon name="check" size={15} /> {t("donorX.donate.selected")}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className={`donor-choice${draft.type === "Material" ? " is-selected" : ""}`}
                    aria-pressed={draft.type === "Material"}
                    onClick={() => updateDraft("type", "Material", "type")}
                  >
                    <span className="donor-choice__icon donor-choice__icon--blue" aria-hidden="true">
                      <Icon name="box" size={24} />
                    </span>
                    <span className="donor-choice__body">
                      <b>{t("donorX.donate.suppliesTitle")}</b>
                      <span>{t("donorX.donate.suppliesCopy")}</span>
                    </span>
                    {draft.type === "Material" ? (
                      <span className="donor-choice__selected">
                        <Icon name="check" size={15} /> {t("donorX.donate.selected")}
                      </span>
                    ) : null}
                  </button>
                  {fieldErrors.type ? (
                    <span className="donor-field__error donor-choice-grid__error" id="donor-type-error" role="alert">
                      {fieldErrors.type}
                    </span>
                  ) : null}
                </div>
              </>
            ) : null}

            {draft.step === 1 ? (
              <>
                <header className="donor-step-head">
                  <h2 id="donor-step-heading">{t("donorX.donate.detailsTitle")}</h2>
                </header>

                {draft.type === "Monetary" ? (
                  <div className="donor-form-grid">
                    <div className="donor-field">
                      <label htmlFor="donor-currency">{t("donorX.donate.currencyLabel")}</label>
                      <select
                        id="donor-currency"
                        value={draft.currency}
                        onChange={(event) => changeCurrency(event.target.value as Currency)}
                      >
                        {SUPPORTED_CURRENCIES.map((currency) => (
                          <option value={currency} key={currency}>{currency}</option>
                        ))}
                      </select>
                    </div>

                    <div className="donor-field donor-field--wide">
                      <span className="donor-field__label" id="donor-suggestions-label">
                        {t("donorX.donate.suggestedAmounts")}
                      </span>
                      <div className="donor-amount-options" aria-labelledby="donor-suggestions-label">
                        {SUGGESTED_AMOUNTS[draft.currency].map((amount) => (
                          <button
                            type="button"
                            key={amount}
                            className={`donor-amount-chip${draft.amount === String(amount) ? " is-selected" : ""}`}
                            aria-pressed={draft.amount === String(amount)}
                            onClick={() => updateDraft("amount", String(amount))}
                          >
                            {formatMoney(amount, draft.currency)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="donor-field donor-field--wide">
                      <label htmlFor="donor-amount">
                        {t("donorX.donate.amountLabel", { currency: draft.currency })}
                      </label>
                      <span className="donor-field__hint">{t("donorX.donate.customAmount")}</span>
                      <input
                        id="donor-amount"
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        value={draft.amount}
                        placeholder={t("donorX.donate.amountPlaceholder")}
                        aria-invalid={Boolean(fieldErrors.amount)}
                        aria-describedby={fieldErrors.amount ? "donor-amount-error" : undefined}
                        onChange={(event) => updateDraft("amount", event.target.value, "amount")}
                      />
                      {fieldErrors.amount ? (
                        <span className="donor-field__error" id="donor-amount-error" role="alert">
                          {fieldErrors.amount}
                        </span>
                      ) : null}
                    </div>

                    <div className="donor-field donor-field--wide">
                      <label htmlFor="donor-campaign">{t("donorX.donate.campaignLabel")}</label>
                      <select
                        id="donor-campaign"
                        value={draft.campaignId}
                        onChange={(event) => changeCampaign(event.target.value)}
                        disabled={campaignState === "loading"}
                      >
                        <option value="">{t("donorX.donate.campaignNone")}</option>
                        {visibleCampaigns.map((campaign) => (
                          <option value={campaign.id} key={campaign.id}>
                            {campaign.name} · {campaign.currency}
                          </option>
                        ))}
                      </select>
                      {campaignState === "loading" ? (
                        <span className="donor-field__hint">{t("donorX.needs.loadingBody")}</span>
                      ) : null}
                      {campaignState === "error" ? (
                        <span className="donor-field__error" role="alert">{campaignError}</span>
                      ) : null}
                      {selectedCampaign && selectedCampaign.currency.toUpperCase() !== draft.currency ? (
                        <span className="donor-field__error" role="alert">{t("donorX.donate.campaignCurrencyMismatch")}</span>
                      ) : null}
                    </div>

                    <div className="donor-field donor-field--wide">
                      <label htmlFor="donor-notes">{t("donorX.donate.notesLabel")}</label>
                      <textarea
                        id="donor-notes"
                        rows={3}
                        maxLength={1000}
                        value={draft.notes}
                        placeholder={t("donorX.donate.notesPlaceholder")}
                        aria-invalid={Boolean(fieldErrors.notes)}
                        aria-describedby={fieldErrors.notes ? "donor-notes-error" : undefined}
                        onChange={(event) => updateDraft("notes", event.target.value, "notes")}
                      />
                      {fieldErrors.notes ? (
                        <span className="donor-field__error" id="donor-notes-error" role="alert">
                          {fieldErrors.notes}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="donor-form-grid">
                      <div className="donor-field">
                        <label htmlFor="donor-material-currency">{t("donorX.donate.currencyLabel")}</label>
                        <select
                          id="donor-material-currency"
                          value={draft.currency}
                          onChange={(event) => changeCurrency(event.target.value as Currency)}
                        >
                          {SUPPORTED_CURRENCIES.map((currency) => (
                            <option value={currency} key={currency}>{currency}</option>
                          ))}
                        </select>
                      </div>
                      <div className="donor-field">
                        <label htmlFor="donor-estimated">
                          {t("donorX.donate.estimatedLabel", { currency: draft.currency })}
                        </label>
                        <input
                          id="donor-estimated"
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={draft.estimatedValue}
                          placeholder={t("donorX.donate.estimatedPlaceholder")}
                          aria-invalid={Boolean(fieldErrors.estimatedValue)}
                          aria-describedby={fieldErrors.estimatedValue
                            ? "donor-estimated-error donor-estimated-hint"
                            : "donor-estimated-hint"}
                          onChange={(event) => updateDraft("estimatedValue", event.target.value, "estimatedValue")}
                        />
                        <span className="donor-field__hint" id="donor-estimated-hint">
                          {t("donorX.donate.estimatedNotPayment")}
                        </span>
                        {fieldErrors.estimatedValue ? (
                          <span className="donor-field__error" id="donor-estimated-error" role="alert">
                            {fieldErrors.estimatedValue}
                          </span>
                        ) : null}
                      </div>
                      <div className="donor-field donor-field--wide">
                        <label htmlFor="donor-material-campaign">{t("donorX.donate.campaignLabel")}</label>
                        <select
                          id="donor-material-campaign"
                          value={draft.campaignId}
                          onChange={(event) => changeCampaign(event.target.value)}
                          disabled={campaignState === "loading"}
                          aria-invalid={Boolean(fieldErrors.campaign)}
                          aria-describedby={fieldErrors.campaign ? "donor-campaign-error" : undefined}
                        >
                          <option value="">{t("donorX.donate.campaignNone")}</option>
                          {visibleCampaigns.map((campaign) => (
                            <option value={campaign.id} key={campaign.id}>
                              {campaign.name} · {campaign.currency}
                            </option>
                          ))}
                        </select>
                        {campaignState === "loading" ? (
                          <span className="donor-field__hint">{t("donorX.needs.loadingBody")}</span>
                        ) : null}
                        {campaignState === "error" ? (
                          <span className="donor-field__error" role="alert">
                            {t("donorX.donate.campaignUnavailable")} {campaignError}
                          </span>
                        ) : null}
                        {selectedCampaign && selectedCampaign.currency.toUpperCase() !== draft.currency ? (
                          <span className="donor-field__error" role="alert">{t("donorX.donate.campaignCurrencyMismatch")}</span>
                        ) : null}
                        {fieldErrors.campaign ? (
                          <span className="donor-field__error" id="donor-campaign-error" role="alert">
                            {fieldErrors.campaign}
                          </span>
                        ) : null}
                        <RefreshButton
                          className="donor-field__refresh"
                          onRefresh={() => loadCampaigns()}
                          label={t("donorX.shared.refresh")}
                          refreshingLabel={t("common.refreshing")}
                        />
                      </div>
                    </div>

                    <section
                      id="donor-item-builder"
                      ref={itemBuilderRef}
                      className="donor-item-builder"
                      aria-labelledby="donor-item-builder-heading"
                    >
                      <h3 id="donor-item-builder-heading">{t("donorX.donate.itemsTitle")}</h3>
                      <p>{t("donorX.donate.itemsDescription")}</p>
                      {Object.keys(itemErrors).length > 0 ? (
                        <PortalNotice tone="error">{t("donorX.donate.fixFields")}</PortalNotice>
                      ) : null}
                      <div className="donor-form-grid">
                        <div className="donor-field donor-field--wide">
                          <label htmlFor="donor-item-name">{t("donorX.donate.itemNameLabel")}</label>
                          <input
                            id="donor-item-name"
                            maxLength={200}
                            value={itemForm.name}
                            placeholder={t("donorX.donate.itemNamePlaceholder")}
                            aria-invalid={Boolean(itemErrors.itemName)}
                            aria-describedby={itemErrors.itemName ? "donor-item-name-error" : undefined}
                            onChange={(event) => changeItemField("name", event.target.value)}
                          />
                          {itemErrors.itemName ? (
                            <span className="donor-field__error" id="donor-item-name-error" role="alert">
                              {itemErrors.itemName}
                            </span>
                          ) : null}
                        </div>
                        <div className="donor-field">
                          <label htmlFor="donor-item-category">{t("donorX.donate.categoryLabel")}</label>
                          <select
                            id="donor-item-category"
                            value={itemForm.category}
                            aria-invalid={Boolean(itemErrors.itemCategory)}
                            aria-describedby={itemErrors.itemCategory ? "donor-item-category-error" : undefined}
                            onChange={(event) => changeItemField("category", event.target.value)}
                          >
                            <option value="">—</option>
                            {DONOR_CATEGORIES.map((option) => (
                              <option value={option.value} key={option.value}>{t(option.labelKey)}</option>
                            ))}
                          </select>
                          {itemErrors.itemCategory ? (
                            <span className="donor-field__error" id="donor-item-category-error" role="alert">
                              {itemErrors.itemCategory}
                            </span>
                          ) : null}
                        </div>
                        {itemForm.category === "Other" ? (
                          <div className="donor-field">
                            <label htmlFor="donor-item-custom-category">
                              {t("donorX.donate.customCategoryLabel")}
                            </label>
                            <input
                              id="donor-item-custom-category"
                              maxLength={80}
                              value={itemForm.customCategory}
                              placeholder={t("donorX.donate.customCategoryPlaceholder")}
                              aria-invalid={Boolean(itemErrors.itemCustomCategory)}
                              aria-describedby={itemErrors.itemCustomCategory ? "donor-item-custom-category-error" : undefined}
                              onChange={(event) => changeItemField("customCategory", event.target.value)}
                            />
                            {itemErrors.itemCustomCategory ? (
                              <span className="donor-field__error" id="donor-item-custom-category-error" role="alert">
                                {itemErrors.itemCustomCategory}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="donor-field">
                          <label htmlFor="donor-item-quantity">{t("donorX.donate.quantityLabel")}</label>
                          <input
                            id="donor-item-quantity"
                            type="number"
                            min="1"
                            step="1"
                            inputMode="numeric"
                            value={itemForm.quantity}
                            aria-invalid={Boolean(itemErrors.itemQuantity)}
                            aria-describedby={itemErrors.itemQuantity ? "donor-item-quantity-error" : undefined}
                            onChange={(event) => changeItemField("quantity", event.target.value)}
                          />
                          {itemErrors.itemQuantity ? (
                            <span className="donor-field__error" id="donor-item-quantity-error" role="alert">
                              {itemErrors.itemQuantity}
                            </span>
                          ) : null}
                        </div>
                        <div className="donor-field">
                          <label htmlFor="donor-item-unit">{t("donorX.donate.unitLabel")}</label>
                          <select
                            id="donor-item-unit"
                            value={itemForm.unit}
                            aria-invalid={Boolean(itemErrors.itemUnit)}
                            aria-describedby={itemErrors.itemUnit ? "donor-item-unit-error" : undefined}
                            onChange={(event) => changeItemField("unit", event.target.value)}
                          >
                            <option value="">—</option>
                            {DONOR_UNITS.map((option) => (
                              <option value={option.value} key={option.value}>{t(option.labelKey)}</option>
                            ))}
                          </select>
                          {itemErrors.itemUnit ? (
                            <span className="donor-field__error" id="donor-item-unit-error" role="alert">
                              {itemErrors.itemUnit}
                            </span>
                          ) : null}
                        </div>
                        {itemForm.unit === "Other" ? (
                          <div className="donor-field">
                            <label htmlFor="donor-item-custom-unit">{t("donorX.donate.customUnitLabel")}</label>
                            <input
                              id="donor-item-custom-unit"
                              maxLength={80}
                              value={itemForm.customUnit}
                              placeholder={t("donorX.donate.customUnitPlaceholder")}
                              aria-invalid={Boolean(itemErrors.itemCustomUnit)}
                              aria-describedby={itemErrors.itemCustomUnit ? "donor-item-custom-unit-error" : undefined}
                              onChange={(event) => changeItemField("customUnit", event.target.value)}
                            />
                            {itemErrors.itemCustomUnit ? (
                              <span className="donor-field__error" id="donor-item-custom-unit-error" role="alert">
                                {itemErrors.itemCustomUnit}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="donor-field donor-field--wide">
                          <label htmlFor="donor-item-condition">{t("donorX.donate.conditionLabel")}</label>
                          <input
                            id="donor-item-condition"
                            maxLength={100}
                            value={itemForm.condition}
                            placeholder={t("donorX.donate.conditionPlaceholder")}
                            aria-invalid={Boolean(itemErrors.itemCondition)}
                            aria-describedby={itemErrors.itemCondition ? "donor-item-condition-error" : undefined}
                            onChange={(event) => changeItemField("condition", event.target.value)}
                          />
                          {itemErrors.itemCondition ? (
                            <span className="donor-field__error" id="donor-item-condition-error" role="alert">
                              {itemErrors.itemCondition}
                            </span>
                          ) : null}
                        </div>
                        <div className="donor-field">
                          <label htmlFor="donor-item-expiry">{t("donorX.donate.expiryLabel")}</label>
                          <input
                            id="donor-item-expiry"
                            type="date"
                            min={utcDateInputValue()}
                            value={itemForm.expiryDate}
                            aria-invalid={Boolean(itemErrors.itemExpiry)}
                            aria-describedby={itemErrors.itemExpiry ? "donor-item-expiry-error" : undefined}
                            onChange={(event) => changeItemField("expiryDate", event.target.value)}
                          />
                          {itemErrors.itemExpiry ? (
                            <span className="donor-field__error" id="donor-item-expiry-error" role="alert">
                              {itemErrors.itemExpiry}
                            </span>
                          ) : null}
                        </div>
                        <div className="donor-field">
                          <label htmlFor="donor-item-packaging">{t("donorX.donate.packagingLabel")}</label>
                          <input
                            id="donor-item-packaging"
                            maxLength={200}
                            value={itemForm.packaging}
                            placeholder={t("donorX.donate.packagingPlaceholder")}
                            aria-invalid={Boolean(itemErrors.itemPackaging)}
                            aria-describedby={itemErrors.itemPackaging ? "donor-item-packaging-error" : undefined}
                            onChange={(event) => changeItemField("packaging", event.target.value)}
                          />
                          {itemErrors.itemPackaging ? (
                            <span className="donor-field__error" id="donor-item-packaging-error" role="alert">
                              {itemErrors.itemPackaging}
                            </span>
                          ) : null}
                        </div>
                        <div className="donor-field donor-field--wide">
                          <label htmlFor="donor-item-notes">{t("donorX.donate.itemNotesLabel")}</label>
                          <textarea
                            id="donor-item-notes"
                            rows={2}
                            maxLength={500}
                            value={itemForm.notes}
                            placeholder={t("donorX.donate.itemNotesPlaceholder")}
                            aria-invalid={Boolean(itemErrors.itemNotes)}
                            aria-describedby={itemErrors.itemNotes ? "donor-item-notes-error" : undefined}
                            onChange={(event) => changeItemField("notes", event.target.value)}
                          />
                          {itemErrors.itemNotes ? (
                            <span className="donor-field__error" id="donor-item-notes-error" role="alert">
                              {itemErrors.itemNotes}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="donor-item-builder__actions">
                        <button className="btn btn-primary" type="button" onClick={commitItem}>
                          <Icon name={editingIndex === null ? "plus" : "check"} size={16} />
                          {editingIndex === null
                            ? t("donorX.donate.addItem")
                            : t("donorX.donate.saveItem")}
                        </button>
                        {editingIndex !== null ? (
                          <button
                            className="btn btn-outline"
                            type="button"
                            onClick={() => {
                              setItemForm(blankItem());
                              setEditingIndex(null);
                              setItemErrors({});
                            }}
                          >
                            {t("donorX.donate.cancelEdit")}
                          </button>
                        ) : null}
                      </div>

                      <h4 id="donor-item-summary-heading">{t("donorX.donate.itemSummary")}</h4>
                      {fieldErrors.items ? (
                        <span className="donor-field__error" id="donor-items-error" role="alert">
                          {fieldErrors.items}
                        </span>
                      ) : null}
                      {draft.items.length === 0 ? (
                        <p className="donor-muted">{t("donorX.donate.noItems")}</p>
                      ) : (
                        <ul className="donor-item-summary">
                          {draft.items.map((item, index) => {
                            const itemCategory =
                              item.category === "Other" ? item.customCategory : item.category;
                            const itemUnit = item.unit === "Other" ? item.customUnit : item.unit;
                            return (
                              <li key={item.key}>
                                <span className="donor-item-summary__icon" aria-hidden="true">
                                  <Icon name={categoryIcon(item.category)} size={18} />
                                </span>
                                <span className="donor-item-summary__body">
                                  <b>{item.name}</b>
                                  <small>
                                    {item.quantity} {unitLabel(t, itemUnit)} · {categoryLabel(t, itemCategory)}
                                  </small>
                                </span>
                                <button
                                  className="donor-icon-button"
                                  type="button"
                                  aria-label={`${t("donorX.donate.editItem")}: ${item.name}`}
                                  onClick={() => editItem(index)}
                                >
                                  <Icon name="file" size={16} />
                                </button>
                                <button
                                  className="donor-icon-button donor-icon-button--danger"
                                  type="button"
                                  aria-label={`${t("donorX.donate.removeItem")}: ${item.name}`}
                                  onClick={() => setConfirmation({ kind: "removeItem", index })}
                                >
                                  <Icon name="close" size={16} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <aside className="donor-guidance" aria-labelledby="donor-guidance-heading">
                        <h4 id="donor-guidance-heading">{t("donorX.donate.guidanceTitle")}</h4>
                        <ul>
                          <li>{t("donorX.donate.guidanceOne")}</li>
                          <li>{t("donorX.donate.guidanceTwo")}</li>
                          <li>{t("donorX.donate.guidanceThree")}</li>
                        </ul>
                      </aside>
                    </section>
                  </>
                )}
                <PortalNotice tone="info">{t("donorX.shared.noPayment")}</PortalNotice>
              </>
            ) : null}

            {draft.step === 2 ? (
              <>
                <header className="donor-step-head">
                  <h2 id="donor-step-heading">{t("donorX.donate.locationTitle")}</h2>
                  <p>{t("donorX.donate.locationDescription")}</p>
                </header>
                {draft.type === "Monetary" ? (
                  <PortalNotice tone="info">{t("donorX.donate.locationOptional")}</PortalNotice>
                ) : (
                  <PortalNotice tone="info">{t("donorX.donate.materialLocationOptional")}</PortalNotice>
                )}
                <div
                  id="donor-location-group"
                  tabIndex={-1}
                  aria-invalid={Boolean(fieldErrors.location)}
                  data-invalid={Boolean(fieldErrors.location) || undefined}
                  aria-describedby={fieldErrors.location ? "donor-location-error" : undefined}
                >
                  <DonationLocationPicker
                    lat={draft.lat}
                    lng={draft.lng}
                    label={draft.locationLabel}
                    address={draft.locationAddress}
                    onChange={changeLocation}
                  />
                </div>
                {fieldErrors.location ? (
                  <span className="donor-field__error" id="donor-location-error" role="alert">
                    {fieldErrors.location}
                  </span>
                ) : null}
                {draft.type === "Material" ? (
                  <div className="donor-delivery">
                    <div className="donor-field donor-field--wide">
                      <label htmlFor="donor-delivery">{t("donorX.donate.deliveryLabel")}</label>
                      <select
                        id="donor-delivery"
                        value={draft.deliveryMethod}
                        onChange={(event) => updateDraft("deliveryMethod", event.target.value)}
                      >
                        <option value="">—</option>
                        {DELIVERY_METHODS.map((method) => (
                          <option value={method} key={method}>{deliveryLabel(t, method)}</option>
                        ))}
                      </select>
                    </div>
                    {draft.deliveryMethod === "Request collection" ? (
                      <PortalNotice tone="info">{t("donorX.donate.pickupNote")}</PortalNotice>
                    ) : null}
                    <aside className="donor-guidance" aria-labelledby="donor-centres-heading">
                      <h4 id="donor-centres-heading">{t("donorX.donate.centresTitle")}</h4>
                      <p>{t("donorX.donate.centresUnavailable")}</p>
                    </aside>
                  </div>
                ) : null}
              </>
            ) : null}

            {draft.step === 3 ? (
              <>
                <header className="donor-step-head">
                  <h2 id="donor-step-heading">{t("donorX.donate.reviewTitle")}</h2>
                  <p>{t("donorX.donate.reviewDescription")}</p>
                </header>
                <dl className="donor-review-list">
                  <div>
                    <dt>{t("donorX.donate.reviewType")}</dt>
                    <dd>
                      {draft.type === "Monetary"
                        ? t("donorX.donate.reviewFinancial")
                        : t("donorX.donate.reviewSupplies")}
                    </dd>
                    <button type="button" onClick={() => changeStep(0)}>
                      {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                    </button>
                  </div>
                  {draft.type === "Monetary" ? (
                    <div>
                      <dt>{t("donorX.donate.reviewAmount")}</dt>
                      <dd>{formatMoney(Number(draft.amount), draft.currency)}</dd>
                      <button type="button" onClick={() => changeStep(1)}>
                        {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  ) : (
                    <div>
                      <dt>{t("donorX.donate.reviewItems")}</dt>
                      <dd>
                        <ul className="donor-review-items">
                          {draft.items.map((item) => (
                            <li key={item.key}>
                              {item.quantity}{" "}
                              {unitLabel(t, item.unit === "Other" ? item.customUnit : item.unit)}{" "}
                              {item.name} ·{" "}
                              {categoryLabel(t, item.category === "Other" ? item.customCategory : item.category)}
                            </li>
                          ))}
                        </ul>
                      </dd>
                      <button type="button" onClick={() => changeStep(1)}>
                        {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  )}
                  {draft.type === "Material" && draft.estimatedValue.trim() ? (
                    <div>
                      <dt>{t("donorX.donate.reviewEstimated")}</dt>
                      <dd>{formatMoney(Number(draft.estimatedValue), draft.currency)}</dd>
                      <button type="button" onClick={() => changeStep(1)}>
                        {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                      </button>
                    </div>
                  ) : null}
                  <div>
                    <dt>{t("donorX.donate.reviewCampaign")}</dt>
                    <dd>
                      {selectedCampaign?.name ?? t("donorX.detail.noCampaign")}
                    </dd>
                    <button type="button" onClick={() => changeStep(1)}>
                      {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                    </button>
                  </div>
                  <div>
                    <dt>{t("donorX.donate.reviewLocation")}</dt>
                    <dd>
                      {hasValidPoint(draft.lat, draft.lng)
                        ? draft.locationLabel || t("donorX.shared.locationOnMap")
                        : t("donorX.shared.locationNotSpecified")}
                    </dd>
                    <button type="button" onClick={() => changeStep(2)}>
                      {t("donorX.donate.editStep")} <Icon name="arrow" size={14} />
                    </button>
                  </div>
                  {draft.type === "Material" ? (
                    <div>
                      <dt>{t("donorX.donate.reviewDelivery")}</dt>
                      <dd>{deliveryLabel(t, draft.deliveryMethod)}</dd>
                    </div>
                  ) : null}
                  {draft.notes ? (
                    <div>
                      <dt>{t("donorX.donate.reviewNotes")}</dt>
                      <dd>{draft.notes}</dd>
                    </div>
                  ) : null}
                </dl>
                <aside className="donor-guidance" aria-labelledby="donor-meaning-heading">
                  <h4 id="donor-meaning-heading">{t("donorX.donate.meaningTitle")}</h4>
                  <p>{t("donorX.donate.meaningBody")}</p>
                </aside>
              </>
            ) : null}
          </section>

          <div className="donor-wizard-actions">
            {draft.step > 0 ? (
              <button
                className="btn btn-outline"
                type="button"
                onClick={() => changeStep(draft.step - 1)}
                disabled={submitting}
              >
                <Icon name="arrowLeft" size={16} /> {t("donorX.shared.back")}
              </button>
            ) : (
              <Link className="btn btn-outline" href="/portal/donor">
                <Icon name="arrowLeft" size={16} /> {t("donorX.shared.backPortal")}
              </Link>
            )}
            {draft.step < 3 ? (
              <button
                className="btn btn-primary"
                type="button"
                onClick={goNext}
              >
                {t("donorX.shared.continue")} <Icon name="arrow" size={16} />
              </button>
            ) : (
              <button
                className="btn btn-primary"
                type="button"
                onClick={requestSubmit}
                disabled={submitting}
                aria-busy={submitting}
              >
                {submitting ? t("donorX.shared.submitting") : t("donorX.shared.submit")}
                {!submitting ? <Icon name="check" size={16} /> : null}
              </button>
            )}
          </div>
        </>
      )}

      {confirmation && confirmationCopy ? (
        <ConfirmDialog
          title={confirmationCopy.title}
          message={confirmationCopy.message}
          confirmLabel={confirmationCopy.confirmLabel}
          tone={confirmation.kind === "removeItem" ? "danger" : "primary"}
          busy={confirmation.kind === "submit" && submitting}
          onConfirm={applyConfirmation}
          onCancel={() => {
            if (!submitting) setConfirmation(null);
          }}
        />
      ) : null}
    </DonorPage>
  );
}

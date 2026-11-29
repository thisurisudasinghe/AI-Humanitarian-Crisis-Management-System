"use client";

/**
 * Accessible multi-select for the JSON-array skill values used by the
 * volunteer API. Values remain the exact strings the server stores; only the
 * visible labels are localized.
 */
import { skillLabel, VOLUNTEER_SKILLS, type Translator } from "@/lib/volunteer";
import { Icon } from "./Icon";

export function SkillMultiSelect({
  id,
  label,
  labelledBy,
  values,
  onChange,
  t,
  disabled = false
}: {
  id: string;
  label: string;
  labelledBy?: string;
  values: readonly string[];
  onChange: (next: string[]) => void;
  t: Translator;
  disabled?: boolean;
}) {
  const standardValues = VOLUNTEER_SKILLS.map((item) => item.value);
  const options = [
    ...VOLUNTEER_SKILLS.map((item) => ({
      value: item.value,
      icon: item.icon
    })),
    ...values
      .filter((value) => !standardValues.some((standard) => standard.toLowerCase() === value.toLowerCase()))
      .map((value) => ({ value, icon: "checkCircle" }))
  ];

  function toggle(value: string) {
    onChange(
      values.includes(value)
        ? values.filter((item) => item !== value)
        : [...values, value]
    );
  }

  return (
    <div
      className="multi-select multi-select--cards"
      id={id}
      role="group"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : label}
    >
      {options.map((option) => {
        const checked = values.includes(option.value);
        return (
          <label className="multi-select__option" key={option.value}>
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() => toggle(option.value)}
            />
            <Icon name={option.icon} size={14} />
            <span>{skillLabel(t, option.value)}</span>
          </label>
        );
      })}
    </div>
  );
}

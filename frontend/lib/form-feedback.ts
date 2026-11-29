/**
 * Shared form feedback helpers for client components.
 *
 * Validation state is rendered inline by the caller; these helpers only make
 * sure the user can see and focus the first problem without hunting for it.
 */

/** Scrolls an expanded panel/action into view below the sticky application bar. */
export function revealSection(id: string): void {
  if (typeof document === "undefined") return;
  const element = document.getElementById(id);
  if (!element) return;
  element.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
    block: "start"
  });
}

/**
 * Finds the first field explicitly marked invalid and focuses it. Native
 * `:invalid` is only used as a fallback for fields without inline messages.
 * Returns false when the form is valid so callers may continue submission.
 */
export function focusFirstInvalid(container: HTMLElement | null): boolean {
  if (!container || typeof document === "undefined") return false;
  const target = container.querySelector<HTMLElement>(
    '[aria-invalid="true"], [data-invalid="true"], :invalid'
  );
  if (!target) return false;

  target.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
    block: "center"
  });
  if (typeof target.focus === "function") {
    target.focus({ preventScroll: true });
  }
  return true;
}


export function sidebarOverlayHost(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>("[data-theme='console']") ?? document.body;
}

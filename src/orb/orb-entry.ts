import { mountOrb } from "./components/ui/orb-renderer";

const host = document.querySelector<HTMLElement>(".rim");
const root = document.querySelector<HTMLElement>(".bubble");
if (host && root) {
  const hues: Record<string, number> = { user: 50, thinking: -34, speaking: -103, error: -130 };
  try {
    const destroy = mountOrb(host, {
      level: () => Number(root.style.getPropertyValue("--level")),
      hue: () => hues[root.dataset.state || ""] ?? 0,
      maxRotationSpeed: 1.2, maxHoverIntensity: .8,
    });
    window.addEventListener("pagehide", destroy, { once: true });
  } catch {
    // The CSS rim stays visible on machines without WebGL.
    host.remove();
  }
}

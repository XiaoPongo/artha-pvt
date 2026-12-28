/** How the app tells that it is running as an installed PWA rather than in a browser tab. */

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

/** True on iPhones and iPads, where installation is "Add to Home Screen" in Share. */
export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function installMethod(): "chrome" | "ios" | "other" {
  if (isIos()) return "ios";
  if (typeof navigator !== "undefined" && /Chrome|Edg/.test(navigator.userAgent)) return "chrome";
  return "other";
}

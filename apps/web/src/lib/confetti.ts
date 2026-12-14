import confetti from "canvas-confetti";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Our own canvas with the worker turned off: the default instance starts a
// Web Worker from a blob: URL, which our Content-Security-Policy forbids.
let fire: confetti.CreateTypes | null = null;
function cannon() {
  if (!fire) {
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60";
    document.body.appendChild(canvas);
    fire = confetti.create(canvas, { resize: true, useWorker: false });
  }
  return fire;
}

/** A short celebration from a point on screen (in pixels). */
export function celebrate(x = innerWidth / 2, y = innerHeight / 2) {
  if (reduced()) return;
  const origin = { x: x / innerWidth, y: y / innerHeight };
  for (const angle of [60, 120]) {
    void cannon()({
      particleCount: 45,
      angle,
      spread: 60,
      startVelocity: 38,
      origin,
      scalar: 0.9,
      ticks: 160,
      colors: ["#6366f1", "#ec4899", "#f59e0b", "#10b981", "#06b6d4"],
    });
  }
}

// A live field of short dashes, drawn on a <canvas data-glyph-field>.
// Most dashes stand upright in a soft peach. A slow wave drifts across the field and turns
// some of them into slanted navy strokes, and they lean towards the pointer as it passes,
// like a crowd turning to look. Decoration only: the canvas is aria-hidden.
// With prefers-reduced-motion the field is drawn once and stays still.
// Plain JS, no dependencies.

const CELL_X = 11;
const CELL_Y = 20;
const LEN = 11;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)");

/** One canvas and its animation. */
class GlyphField {
  /**
   * :param canvas: The <canvas> to draw on. Its parent sets the size.
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.pointer = null;
    this.visible = false;
    this.seed = Math.random() * 1000;
    // data-glyph-field="sparse" leaves more gaps, for the margins beside a section.
    this.density = canvas.dataset.glyphField === "sparse" ? 0.55 : 0.85;
    const css = getComputedStyle(document.documentElement);
    this.calm = css.getPropertyValue("--glyph-calm").trim() || "#e6b99a";
    this.live = css.getPropertyValue("--glyph-live").trim() || "#2d4f8f";
    this.resize();
    new ResizeObserver(() => { this.resize(); this.draw(performance.now()); }).observe(canvas.parentElement);
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.loop();
    }).observe(canvas);
    // The pointer is tracked on the whole window, so the field reacts even under the text.
    addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    }, { passive: true });
    document.addEventListener("pointerleave", () => { this.pointer = null; });
    this.draw(performance.now());
  }

  /** Match the canvas to its box, sharp on high-density screens. */
  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = Math.max(1, Math.round(box.width));
    this.h = Math.max(1, Math.round(box.height));
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** A cheap smooth noise from a few sine waves: 0 to 1. */
  wave(x, y, t) {
    const s = this.seed;
    const v = Math.sin(x * 0.006 + t * 0.00035 + s)
      + Math.sin(y * 0.009 - t * 0.00025 + s * 1.7)
      + Math.sin((x + y) * 0.004 + t * 0.0002);
    return (v + 3) / 6;
  }

  /** Whether a cell has a dash at all: a fixed pattern of gaps. */
  present(i, j) {
    const h = Math.sin(i * 12.9898 + j * 78.233 + this.seed) * 43758.5453;
    return h - Math.floor(h) < this.density;
  }

  /**
   * Draw one frame.
   *
   * :param t: The time in milliseconds.
   */
  draw(t) {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    const p = this.pointer;
    const cols = Math.ceil(w / CELL_X);
    const rows = Math.ceil(h / CELL_Y);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        if (!this.present(i, j)) continue;
        const x = i * CELL_X + CELL_X / 2;
        const y = j * CELL_Y + CELL_Y / 2;
        const n = this.wave(x, y, t);
        // Upright by default; inside the wave the dash slants and turns navy.
        let angle = 0;
        let live = 0;
        if (n > 0.62) {
          live = Math.min(1, (n - 0.62) / 0.12);
          angle = (n - 0.62) * 9;
        }
        if (p) {
          const dx = p.x - x;
          const dy = p.y - y;
          const d = Math.hypot(dx, dy);
          if (d < 160) {
            const pull = 1 - d / 160;
            angle = angle * (1 - pull) + (Math.atan2(dy, dx) + Math.PI / 2) * pull;
            live = Math.max(live, pull);
          }
        }
        ctx.strokeStyle = live > 0.5 ? this.live : this.calm;
        ctx.globalAlpha = live > 0.5 ? 0.55 + live * 0.35 : 0.75;
        const dx = Math.sin(angle) * LEN / 2;
        const dy = Math.cos(angle) * LEN / 2;
        ctx.beginPath();
        ctx.moveTo(x - dx, y - dy);
        ctx.lineTo(x + dx, y + dy);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Animate while on screen, unless the visitor asked for less motion. */
  loop() {
    if (REDUCED.matches || this.running) return;
    this.running = true;
    const step = (t) => {
      if (!this.visible || REDUCED.matches) { this.running = false; return; }
      this.draw(t);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

for (const canvas of document.querySelectorAll("canvas[data-glyph-field]")) {
  canvas.setAttribute("aria-hidden", "true");
  new GlyphField(canvas);
}

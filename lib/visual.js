// The two drawn animations: the globe of light, and the sound wave. Both stop when they can't be seen.
const still = matchMedia('(prefers-reduced-motion:reduce)');
const color = (c, name) => getComputedStyle(c).getPropertyValue(name).trim();

class Drawn {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.t = 0; this.seen = false;
    new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.kick(); }).observe(canvas);
    new ResizeObserver(() => { this.size(); this.once(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.kick());
    matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => this.paint());
    Drawn.all.add(this); this.paint();
  }
  paint() { this.a = color(this.c, '--blue'); this.b = color(this.c, '--neon'); this.once(); }
  size() { const r = this.c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); this.w = r.width; this.h = r.height; if (this.w) { this.c.width = r.width * d; this.c.height = r.height * d; this.g.setTransform(d, 0, 0, d, 0, 0); } }
  kick() { if (!this.on && this.seen && !document.hidden && !still.matches) { this.on = true; this.last = 0; requestAnimationFrame((n) => this.frame(n)); } else if (still.matches) this.once(); }
  once() { if (this.w && !this.on) this.draw(0); }
  frame(now) {
    if (!this.seen || document.hidden || still.matches) { this.on = false; return; }
    if (now - this.last > 30) { const dt = Math.min(0.06, (now - this.last) / 1000 || 0.03); this.last = now; this.t += dt; if (this.w) this.draw(dt); }
    requestAnimationFrame((n) => this.frame(n));
  }
}
Drawn.all = new Set();
export const repaint = () => requestAnimationFrame(() => { for (const d of Drawn.all) d.paint(); });

/** A turning globe of points with two light trails. energy 0..1 makes it faster and wider. */
export class Orb extends Drawn {
  constructor(canvas, points = 240) {
    super(canvas); this.energy = 0; this.e = 0;
    this.p = Array.from({ length: points }, (_, i) => { const y = 1 - (i / (points - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
    this.size(); this.once();
  }
  draw(dt) {
    if (!this.p) return;
    const { g, w, h } = this, R = Math.min(w, h) * 0.36, cx = w / 2, cy = h / 2;
    this.e += (this.energy - this.e) * 0.12; this.turn = (this.turn || 0.6) + dt * (0.35 + this.e * 1.5);
    g.clearRect(0, 0, w, h);
    const s = Math.sin(this.turn), c = Math.cos(this.turn), breathe = 1 + Math.sin(this.t * 1.4) * 0.025 + this.e * 0.06, unit = Math.max(0.55, R / 62);
    for (const [x, y, z] of this.p) {
      const wob = 1 + Math.sin(this.t * 2.2 + y * 5 + x * 3) * 0.05 * (0.4 + this.e * 2);
      const X = (x * c - z * s) * wob, Z = (x * s + z * c) * wob, Y = y * wob, near = (Z + 1.2) / 2.2;
      g.globalAlpha = 0.14 + near * near * 0.86; g.fillStyle = Y * 0.8 + X * 0.6 < 0 ? this.b : this.a;
      g.beginPath(); g.arc(cx + X * R * breathe, cy + (Y * 0.96 - Z * 0.22) * R * breathe, unit * (0.55 + near * 0.95), 0, 7); g.fill();
    }
    g.lineCap = 'round';
    for (const [tilt, speed, col] of [[-0.45, 1.1, this.b], [0.6, -0.8, this.a]]) {
      const at = this.t * speed * (1 + this.e);
      for (let i = 0; i < 16; i++) {
        g.globalAlpha = ((i + 1) / 16) ** 2 * 0.9; g.strokeStyle = col; g.lineWidth = unit * (0.5 + i / 11);
        const a = at + (speed > 0 ? i : -i) * 0.075; g.beginPath(); g.ellipse(cx, cy, R * 1.28, R * 0.42, tilt, a, a + 0.08); g.stroke();
      }
    }
    g.globalAlpha = 1;
  }
}

/** Layered waves that follow the voice. */
export class Wave extends Drawn {
  constructor(canvas) { super(canvas); this.level = 0; this.v = 0; this.size(); this.once(); }
  draw() {
    const { g, w, h } = this; this.v += (this.level - this.v) * (this.level > this.v ? 0.45 : 0.1);
    g.clearRect(0, 0, w, h); const amp = h * (0.05 + Math.min(1, this.v || 0) * 0.42);
    const paint = g.createLinearGradient(0, 0, w, 0); paint.addColorStop(0, this.a); paint.addColorStop(0.5, this.b); paint.addColorStop(1, this.a); g.strokeStyle = paint;
    for (const [k, f, sp, al, lw] of [[0.55, 1.7, 2.1, 0.3, 1.5], [0.75, 2.4, -2.8, 0.5, 1.5], [1, 2, 3.6, 1, 2.4]]) {
      g.globalAlpha = al; g.lineWidth = lw; g.beginPath();
      for (let x = 0; x <= w; x += 3) { const u = x / w, env = Math.sin(Math.PI * u) ** 2; const y = h / 2 + Math.sin(u * Math.PI * 2 * f + this.t * sp) * Math.cos(u * 9 - this.t * sp * 0.6) * env * amp * k; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}

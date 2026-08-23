import { clamp, debounce, normalizeAngle, toRadians } from "../utils/math.js";
import { spectralColor } from "./stars.js";

const CARDINALS = [
  { label: "N", azimuth: 0 },
  { label: "E", azimuth: 90 },
  { label: "S", azimuth: 180 },
  { label: "O", azimuth: 270 },
];

export class SkyRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.state = { stars: [], constellations: [], planets: [], layers: { stars: true, constellations: true, labels: true, planets: true } };
    this.yaw = 0;
    this.zoom = 1;
    this.drag = null;
    this.frame = null;
    this.resizeObserver = new ResizeObserver(debounce(() => this.resize(), 80));
    this.resizeObserver.observe(canvas.parentElement);
    this.bindInteractions();
    this.resize();
  }

  bindInteractions() {
    this.canvas.addEventListener("pointerdown", (event) => {
      this.drag = { x: event.clientX, yaw: this.yaw };
      this.canvas.setPointerCapture(event.pointerId);
    });
    this.canvas.addEventListener("pointermove", (event) => {
      if (!this.drag) return;
      this.yaw = normalizeAngle(this.drag.yaw - (event.clientX - this.drag.x) * .34);
      this.requestRender();
    });
    const endDrag = () => { this.drag = null; };
    this.canvas.addEventListener("pointerup", endDrag);
    this.canvas.addEventListener("pointercancel", endDrag);
    this.canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.zoom = clamp(this.zoom + (event.deltaY < 0 ? .08 : -.08), .82, 1.28);
      this.requestRender();
    }, { passive: false });
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.width = rect.width;
    this.height = rect.height;
    this.requestRender();
  }

  update(nextState) {
    this.state = { ...this.state, ...nextState, layers: { ...this.state.layers, ...(nextState.layers || {}) } };
    this.requestRender();
  }

  requestRender() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.render();
    });
  }

  projection(altitude, azimuth) {
    const radius = Math.min(this.width, this.height) * .405;
    const centerX = this.width / 2;
    const centerY = this.height / 2 + this.height * .015;
    const zenith = toRadians(90 - altitude);
    const radial = radius * Math.tan(zenith / 2) * this.zoom;
    const angle = toRadians(normalizeAngle(azimuth - this.yaw));
    return { x: centerX + radial * Math.sin(angle), y: centerY - radial * Math.cos(angle), radial, radius, centerX, centerY };
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.context;
    ctx.clearRect(0, 0, this.width, this.height);
    this.drawBackdrop(ctx);
    this.drawGrid(ctx);
    const starsById = new Map(this.state.stars.map((star) => [String(star.id), star]));
    if (this.state.layers.constellations) this.drawConstellations(ctx, starsById);
    if (this.state.layers.stars) this.drawStars(ctx);
    if (this.state.layers.planets) this.drawPlanets(ctx);
    this.drawHorizon(ctx);
  }

  drawBackdrop(ctx) {
    const { radius, centerX, centerY } = this.projection(90, 0);
    const glow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius * 1.25);
    glow.addColorStop(0, "rgba(30, 43, 72, .48)");
    glow.addColorStop(.62, "rgba(9, 14, 27, .38)");
    glow.addColorStop(1, "rgba(2, 4, 9, .2)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius * 1.08, 0, Math.PI * 2);
    ctx.fill();
  }

  drawGrid(ctx) {
    const base = this.projection(0, 0);
    ctx.save();
    ctx.strokeStyle = "rgba(196, 211, 255, .075)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 7]);
    [30, 60].forEach((altitude) => {
      const point = this.projection(altitude, 0);
      ctx.beginPath();
      ctx.arc(base.centerX, base.centerY, point.radial, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.setLineDash([]);
    CARDINALS.forEach(({ azimuth }) => {
      const edge = this.projection(0, azimuth);
      ctx.beginPath();
      ctx.moveTo(base.centerX, base.centerY);
      ctx.lineTo(edge.x, edge.y);
      ctx.stroke();
    });
    ctx.restore();
  }

  drawConstellations(ctx, starsById) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(137, 169, 231, .24)";
    this.state.constellations.forEach((constellation) => {
      constellation.lines.forEach(([fromId, toId]) => {
        const from = starsById.get(String(fromId));
        const to = starsById.get(String(toId));
        if (!from || !to || from.altitude < 0 || to.altitude < 0) return;
        const a = this.projection(from.altitude, from.azimuth);
        const b = this.projection(to.altitude, to.azimuth);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });
      if (this.state.layers.labels) this.drawConstellationLabel(ctx, constellation, starsById);
    });
    ctx.restore();
  }

  drawConstellationLabel(ctx, constellation, starsById) {
    const members = [...new Set(constellation.lines.flat())].map((id) => starsById.get(String(id))).filter((star) => star?.altitude > 4);
    if (!members.length) return;
    const points = members.map((star) => this.projection(star.altitude, star.azimuth));
    const x = points.reduce((sum, point) => sum + point.x, 0) / points.length;
    const y = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    ctx.fillStyle = "rgba(185, 202, 235, .48)";
    ctx.font = "500 8px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(constellation.name || constellation.id).toUpperCase(), x, y - 10);
  }

  drawStars(ctx) {
    const visible = this.state.stars.filter((star) => star.altitude > 0);
    visible.forEach((star) => {
      const point = this.projection(star.altitude, star.azimuth);
      const size = clamp(3.9 - (star.mag + 1.5) * .55, .65, 4.2);
      const alpha = clamp(1.08 - (star.mag + 1) * .095, .28, 1);
      if (size > 2.2) {
        const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, size * 4.2);
        glow.addColorStop(0, `rgba(214, 225, 255, ${alpha * .42})`);
        glow.addColorStop(1, "rgba(160, 185, 255, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(point.x, point.y, size * 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
      ctx.fillStyle = spectralColor(star.spectral);
      ctx.beginPath();
      ctx.arc(point.x, point.y, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (this.state.layers.labels && star.name && star.mag <= 1.15) {
        ctx.fillStyle = "rgba(235, 239, 249, .7)";
        ctx.font = "500 9px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(star.name, point.x + size + 5, point.y + 3);
      }
    });
  }

  drawPlanets(ctx) {
    this.state.planets.filter((planet) => planet.altitude > -1).forEach((planet) => {
      const point = this.projection(Math.max(planet.altitude, 0), planet.azimuth);
      const radius = planet.body === "Sun" ? 8 : planet.body === "Moon" ? 7 : 4.5;
      const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius * 4);
      glow.addColorStop(0, `${planet.color}aa`);
      glow.addColorStop(1, `${planet.color}00`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius * 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = planet.color;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      if (this.state.layers.labels) {
        ctx.fillStyle = "rgba(248, 246, 240, .9)";
        ctx.font = "600 9px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(planet.name, point.x, point.y - radius - 7);
      }
    });
  }

  drawHorizon(ctx) {
    const base = this.projection(0, 0);
    ctx.save();
    ctx.strokeStyle = "rgba(220, 229, 255, .28)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(base.centerX, base.centerY, base.radial, 0, Math.PI * 2);
    ctx.stroke();
    CARDINALS.forEach(({ label, azimuth }) => {
      const point = this.projection(0, azimuth);
      ctx.fillStyle = label === "N" ? "rgba(220, 230, 255, .95)" : "rgba(190, 196, 211, .65)";
      ctx.font = `${label === "N" ? 700 : 500} 10px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const dx = point.x - base.centerX;
      const dy = point.y - base.centerY;
      const length = Math.hypot(dx, dy) || 1;
      ctx.fillText(label, point.x + (dx / length) * 15, point.y + (dy / length) * 15);
    });
    ctx.restore();
  }

  destroy() {
    this.resizeObserver.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}

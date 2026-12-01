// Visible path vertices from assets/logo.svg (the viewBox also includes right padding).
type Point = readonly [number, number];
const contours: readonly (readonly Point[])[] = [
  [
    [0, 140.16],
    [140.16, 0],
    [235.547, 0],
    [235.547, 62.2933],
    [103.173, 194.667],
    [0, 194.667],
  ],
  [
    [180.613, 116.8],
    [297.413, 0],
    [392.8, 0],
    [392.8, 62.2933],
    [260.427, 194.667],
    [180.613, 194.667],
  ],
  [
    [337.813, 116.8],
    [454.613, 0],
    [550, 0],
    [550, 62.2933],
    [417.627, 194.667],
    [337.813, 194.667],
  ],
];
const width = 1000;
const assemblyMs = 3000;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const mix = (a: number, b: number, ratio: number) => a + (b - a) * ratio;
const mod = (value: number, period: number) =>
  ((value % period) + period) % period;
function hash(a: number, b: number) {
  const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function reflect(value: number, max: number) {
  if (max <= 0) return 0;
  const position = mod(value, max * 2);
  return position <= max ? position : max * 2 - position;
}
function reversalStrength(
  target: number,
  lead: number,
  position: number,
  responseMs: number,
) {
  const speed = (lead - position) / responseMs;
  if ((target - lead) * speed >= 0) return 0;
  // Logical units per millisecond: slow steering keeps the normal response.
  return clamp((Math.abs(speed) - 0.18) / 0.75);
}
function intersections(points: readonly Point[], y: number) {
  const crossings: { x: number; slanted: boolean }[] = [];
  let previous = points.at(-1);
  for (const point of points) {
    if (previous && previous[1] > y !== point[1] > y) {
      crossings.push({
        x:
          previous[0] +
          ((y - previous[1]) / (point[1] - previous[1])) *
            (point[0] - previous[0]),
        slanted: previous[0] !== point[0],
      });
    }
    previous = point;
  }
  return crossings.sort((a, b) => a.x - b.x);
}

function makeField(height: number, scale: number, subtitleTop: number) {
  const background = [];
  const rows = Math.min(95, Math.max(32, Math.round(height / 9.5)));
  const pitch = height / rows;
  for (let r = 0; r < rows; r++) {
    const count = 13 + Math.floor(hash(r, 17) * 13),
      period = width / count,
      direction = r % 7 === 0 ? -1 : 1;
    for (let j = 0; j < count; j++) {
      const q = hash(r, j),
        n2 = hash(j, r + 99),
        n3 = hash(r + 71, j + 12),
        alpha = 0.1 + q * 0.15 + n3 * 0.03;
      background.push({
        x: (j + hash(r, 21)) * period,
        y: r * pitch,
        w: period * (0.19 + q * 1.06),
        h: pitch * (n3 > 0.78 ? 0.72 : n3 > 0.43 ? 0.43 : 0.22),
        speed: direction * (14 + hash(r, 7) * 75) * (1 + n2 * 0.32),
        phase: q * Math.PI * 2,
        color:
          n2 > 0.91
            ? `rgba(30,214,59,${alpha * 0.68})`
            : `rgba(140,140,140,${alpha})`,
      });
    }
  }
  const fragments = [];
  const logoBottom = height - 85 / scale;
  const logoWidth = Math.min(
      width * 0.82,
      height * 1.43,
      (Math.max(0, logoBottom - subtitleTop - 1) * 550) / 194.667,
    ),
    logoScale = logoWidth / 550,
    logoHeight = 194.667 * logoScale;
  const left = (width - logoWidth) / 2,
    top = Math.max(
      subtitleTop + 1,
      Math.min(height * 0.7 - logoHeight / 2, logoBottom - logoHeight),
    );
  const stripeRows = 29,
    stripePitch = logoHeight / stripeRows;
  for (const [segment, points] of contours.entries()) {
    for (let row = 0; row < stripeRows; row++) {
      const [start, stop] = intersections(
        points,
        ((row + 0.5) * 194.667) / stripeRows,
      );
      if (start === undefined || stop === undefined) continue;
      const startX = left + start.x * logoScale;
      const end = left + stop.x * logoScale;
      let x = startX;
      while (x < end - 0.2) {
        const i: number = fragments.length,
          q = hash(i, 37);
        let span = Math.min(end - x, 12 + q * 40);
        if (end - x - span < 5) span = end - x;
        const edgeDistance = Math.min(
          start.slanted ? x - startX : Infinity,
          stop.slanted ? end - (x + span) : Infinity,
        );
        const edgeWeight = 1 - clamp(edgeDistance / (3 * stripePitch));
        const alpha = 0.16 + hash(i, 81) * 0.14;
        fragments.push({
          x,
          y: top + row * stripePitch,
          w: Math.max(0.5, span - Math.min(1.4, span * 0.12)),
          h: stripePitch * 0.72,
          row,
          q,
          delay: hash(i, 52) * 0.16,
          arrival: 1 - (135 / assemblyMs) * edgeWeight,
          responseMs: 75 + hash(i, 97) * (170 - 35 * edgeWeight),
          turnWeight: clamp((q - 0.35) / 0.65),
          leadX: 0,
          leadY: 0,
          offsetX: 0,
          offsetY: 0,
          ax: hash(i + 17, 41),
          ay: hash(i + 17, 63),
          phase: hash(i, 23) * Math.PI * 2,
          frequency: 0.35 + hash(i, 77) * 1.3,
          amp: 60 + hash(i, 89) * 160,
          color:
            segment === 0
              ? `rgba(30,214,59,${alpha + 0.025})`
              : `rgba(224,224,224,${alpha})`,
        });
        x += span;
      }
    }
  }
  return {
    background,
    fragments,
    logoCenterY: top + logoHeight / 2,
  };
}

export function mountPacketLoom(
  hero: HTMLElement,
  canvas: HTMLCanvasElement,
  subtitle: HTMLElement,
  status: HTMLElement,
  rotatePhrase: () => void,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  let scale = 1,
    height = 0,
    field: ReturnType<typeof makeField>;
  let time = 2.1,
    ambientTime = time,
    progress = 0,
    hovering = false,
    manual = false;
  let assemblyPoint: Point | null = null;
  let raf = 0,
    last = 0,
    wordClock = 0,
    visible = false,
    paused = true;
  function paint(dt = 0, snap = false) {
    if (!ctx || !field) return;
    ctx.clearRect(0, 0, width, height);
    for (const b of field.background) {
      const x = mod(b.x + time * b.speed + b.w, width + b.w * 2) - b.w;
      ctx.fillStyle = b.color;
      ctx.fillRect(x, b.y + Math.sin(time * 0.65 + b.phase) * 1.25, b.w, b.h);
    }
    const offsetX = assemblyPoint ? (assemblyPoint[0] - 0.5) * width : 0;
    const offsetY = assemblyPoint
      ? assemblyPoint[1] * height - field.logoCenterY
      : 0;
    const driftX = Math.sin(time * 0.67) * 1.2;
    const driftY = Math.sin(time * 0.48) * 0.8;
    const assembling = hovering || manual;
    let settled = progress === 1;
    for (const p of field.fragments) {
      if (snap) {
        p.leadX = p.offsetX = offsetX;
        p.leadY = p.offsetY = offsetY;
      } else if (assembling && dt > 0) {
        // Two eased stages let a packet bend its path instead of snapping its heading.
        const distance = Math.hypot(offsetX - p.offsetX, offsetY - p.offsetY);
        const responseScale = 0.85 + 1.1 / (1 + distance / 160);
        const gain = -Math.expm1(-dt / (p.responseMs * responseScale));
        const brakeX =
          p.turnWeight *
          reversalStrength(offsetX, p.leadX, p.offsetX, p.responseMs);
        const brakeY =
          p.turnWeight *
          reversalStrength(offsetY, p.leadY, p.offsetY, p.responseMs);
        p.leadX = mix(p.leadX, offsetX, gain * (1 - 0.85 * brakeX));
        p.leadY = mix(p.leadY, offsetY, gain * (1 - 0.3 * brakeY));
        p.offsetX = mix(p.offsetX, p.leadX, gain);
        p.offsetY = mix(p.offsetY, p.leadY, gain);
      }
      if (
        Math.abs(p.offsetX - offsetX) > 0.5 ||
        Math.abs(p.offsetY - offsetY) > 0.5
      )
        settled = false;
      const fraction = clamp((progress - p.delay) / (p.arrival - p.delay));
      const blend = (fraction * (3 - fraction * fraction)) / 2;
      const freeWidth = p.w * (0.76 + p.q * 0.57);
      const x = reflect(
        p.ax * width +
          Math.sin(ambientTime * p.frequency * 0.72 + p.phase) * p.amp +
          Math.sin(ambientTime * 0.39 + p.phase * 1.8) * 45,
        width - freeWidth,
      );
      const travel = height - p.h;
      const y = reflect(
        p.ay * travel +
          Math.cos(ambientTime * p.frequency * 0.55 + p.phase) * 24 +
          Math.sin(ambientTime * 0.38 + p.phase * 2) * 16,
        travel,
      );
      const vibrationPhase = p.phase + time * (2.5 + 2 * p.frequency);
      const microX =
        Math.sin(vibrationPhase) * Math.min(6.5, p.w * 0.28) +
        Math.sin(time * 0.72 + p.row * 0.22) * 1.1;
      const microY = Math.cos(vibrationPhase) * Math.min(1.8, p.h * 0.19);
      ctx.fillStyle = p.color;
      ctx.fillRect(
        mix(x, p.x + p.offsetX + driftX + microX, blend),
        mix(y, p.y + p.offsetY + driftY + microY, blend),
        mix(freeWidth, p.w, blend),
        p.h,
      );
    }
    const label = assembling
      ? settled
        ? "ASSEMBLED"
        : "WEAVING"
      : progress > 0.001
        ? "DECONSTRUCTING"
        : "AMBIENT";
    if (status.dataset.state !== label) {
      status.dataset.state = label;
      status.textContent = `[ ${label} ]`;
    }
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h || !ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.8);
    scale = w / width;
    height = h / scale;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    const subtitleTop =
      (subtitle.getBoundingClientRect().top -
        canvas.getBoundingClientRect().top) /
      scale;
    field = makeField(height, scale, subtitleTop);
    paint(0, true);
  }
  function draw(now: number) {
    const dt = last ? Math.min(45, Math.max(0, now - last)) : 0;
    last = now;
    time += dt / 1000;
    const assembling = hovering || manual;
    // Gather from stable departure points; the independent background keeps flowing.
    if (!assembling) ambientTime += dt / 1000;
    progress = clamp(progress + (assembling ? dt / assemblyMs : -dt / 2300));
    wordClock += dt;
    if (wordClock >= 2900) {
      wordClock -= 2900;
      rotatePhrase();
    }
    paint(dt);
    raf = requestAnimationFrame(draw);
  }
  function schedule() {
    cancelAnimationFrame(raf);
    last = 0;
    if (!paused && visible && !document.hidden)
      raf = requestAnimationFrame(draw);
  }
  function pointer(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    if (hovering && paused && preference.matches) return;
    hovering = true;
    const bounds = hero.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    assemblyPoint = [clamp(x / bounds.width), clamp(y / bounds.height)];
    if (paused && preference.matches) {
      progress = 1;
      paint(0, true);
    }
  }
  function leave() {
    hovering = false;
    if (paused && preference.matches) {
      progress = manual ? 1 : 0;
      paint();
    }
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(hero);
  const heading = hero.querySelector("h1");
  if (heading) resizeObserver.observe(heading);
  resizeObserver.observe(subtitle);
  const observer = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    schedule();
  });
  observer.observe(hero);
  hero.addEventListener("pointerenter", pointer);
  hero.addEventListener("pointermove", pointer);
  hero.addEventListener("pointerleave", leave);
  document.addEventListener("visibilitychange", schedule);
  resize();
  return {
    setPaused(value: boolean) {
      paused = value;
      schedule();
    },
    setManual(value: boolean) {
      manual = value;
      if (!hovering && progress === 0) assemblyPoint = null;
      if (paused) {
        progress = manual ? 1 : 0;
        paint(0, true);
      }
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      resizeObserver.disconnect();
      hero.removeEventListener("pointerenter", pointer);
      hero.removeEventListener("pointermove", pointer);
      hero.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", schedule);
    },
  };
}

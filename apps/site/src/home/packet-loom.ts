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
function intersections(points: readonly Point[], y: number) {
  const xs: number[] = [];
  let previous = points.at(-1);
  for (const point of points) {
    if (previous && previous[1] > y !== point[1] > y) {
      xs.push(
        previous[0] +
          ((y - previous[1]) / (point[1] - previous[1])) *
            (point[0] - previous[0]),
      );
    }
    previous = point;
  }
  return xs.sort((a, b) => a - b);
}

function makeField(height: number, scale: number, fragmentTop: number) {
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
      (Math.max(0, logoBottom - fragmentTop - 1) * 550) / 194.667,
    ),
    logoScale = logoWidth / 550,
    logoHeight = 194.667 * logoScale;
  const left = (width - logoWidth) / 2,
    top = Math.max(
      fragmentTop + 1,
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
      let x = left + start * logoScale;
      const end = left + stop * logoScale;
      while (x < end - 0.2) {
        const i: number = fragments.length,
          q = hash(i, 37);
        let span = Math.min(end - x, 12 + q * 40);
        if (end - x - span < 5) span = end - x;
        const alpha = 0.22 + hash(i, 81) * 0.19;
        fragments.push({
          x,
          y: top + row * stripePitch,
          w: Math.max(0.5, span - Math.min(1.4, span * 0.12)),
          h: stripePitch * 0.72,
          segment,
          row,
          q,
          delay: hash(i, 52) * 0.16,
          ax: hash(i + 17, 41),
          ay: hash(i + 17, 63),
          phase: hash(i, 23) * Math.PI * 2,
          frequency: 0.35 + hash(i, 77) * 1.3,
          amp: 60 + hash(i, 89) * 160,
          color:
            segment === 0
              ? `rgba(30,214,59,${alpha + 0.035})`
              : `rgba(224,224,224,${alpha})`,
        });
        x += span;
      }
    }
  }
  return { background, fragments, fragmentTop };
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
    progress = 0,
    hover = false,
    manual = false,
    followX = 0,
    targetX = 0;
  let raf = 0,
    last = 0,
    wordClock = 0,
    visible = false,
    paused = true;
  function paint() {
    if (!ctx || !field) return;
    ctx.clearRect(0, 0, width, height);
    for (const b of field.background) {
      const x = mod(b.x + time * b.speed + b.w, width + b.w * 2) - b.w;
      ctx.fillStyle = b.color;
      ctx.fillRect(x, b.y + Math.sin(time * 0.65 + b.phase) * 1.25, b.w, b.h);
    }
    for (const p of field.fragments) {
      const fraction = clamp((progress - p.delay) / (1 - p.delay)),
        blend = fraction * fraction * (3 - 2 * fraction);
      const freeWidth = p.w * (0.76 + p.q * 0.57);
      const x = reflect(
        p.ax * width +
          Math.sin(time * p.frequency * 0.72 + p.phase) * p.amp +
          Math.sin(time * 0.39 + p.phase * 1.8) * 45,
        width - freeWidth,
      );
      const travel = height - field.fragmentTop - p.h;
      const y =
        field.fragmentTop +
        reflect(
          p.ay * travel +
            Math.cos(time * p.frequency * 0.55 + p.phase) * 24 +
            Math.sin(time * 0.38 + p.phase * 2) * 16,
          travel,
        );
      const microX =
        Math.sin(time * 0.72 + p.row * 0.22 + p.segment * 0.33) * 2.4 +
        Math.sin(time * 0.38 + p.row * 0.12) * 1.1;
      ctx.fillStyle = p.color;
      ctx.fillRect(
        mix(x, p.x + followX + microX, blend),
        mix(y, p.y + Math.sin(time * 0.63 + p.row * 0.16) * 0.45, blend),
        mix(freeWidth, p.w, blend),
        p.h,
      );
    }
    const label =
      hover || manual
        ? progress >= 0.999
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
    const fragmentTop =
      (subtitle.getBoundingClientRect().top -
        canvas.getBoundingClientRect().top) /
      scale;
    field = makeField(height, scale, fragmentTop);
    paint();
  }
  function draw(now: number) {
    const dt = last ? Math.min(45, Math.max(0, now - last)) : 0;
    last = now;
    time += dt / 1000;
    progress = clamp(progress + (hover || manual ? dt / 3100 : -dt / 2300));
    followX += (targetX - followX) * Math.min(1, dt * 0.0045);
    wordClock += dt;
    if (wordClock >= 2900) {
      wordClock -= 2900;
      rotatePhrase();
    }
    paint();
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
    hover = true;
    const bounds = hero.getBoundingClientRect();
    targetX = (clamp((event.clientX - bounds.left) / bounds.width) - 0.5) * 62;
    if (paused && preference.matches && progress !== 1) {
      progress = 1;
      followX = 0;
      paint();
    }
  }
  function leave() {
    hover = false;
    targetX = 0;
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
      if (paused) {
        progress = manual ? 1 : 0;
        followX = 0;
        paint();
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

import { useCallback, useEffect, useRef } from 'react';
import { ICON_PATH } from '../ui/Logo';

/*
 * The footer bird's flight. It takes off from the FREETOOL name, flaps to the pointer, becomes the
 * cursor, and flies back to land on the name when the mouse leaves. Over links and fields it does not
 * fly back: it fades out where it is and fades in on the name.
 *
 * The logo path itself is bent on every frame, so the wings flex and there is no second drawing;
 * with no flap it is exactly the logo, which makes take-off and landing seamless.
 * Everything is written straight to the DOM: a frame never re-renders React.
 *
 * data-bird on the footer: "home" (sitting), "flying" (in the air, normal cursor), "cursor" (at the pointer),
 * "swap" (sitting again, after fading out over a link or field).
 */

const CURSOR_W = 72; // bird width at the pointer, px
const RATIO = 58.03 / 220.61; // LogoIcon viewBox height / width

/* Path numbers as x,y pairs. H and V are written out as lines so every number has a partner. */
type Segment = { cmd: string; pts: number[] };
const parse = (path: string): Segment[] => {
  let x = 0;
  let y = 0;
  return (path.match(/[MLHVCZ][^MLHVCZ]*/g) ?? []).map((part) => {
    const nums = part.slice(1).match(/-?[\d.]+/g)?.map(Number) ?? [];
    const cmd = part[0];
    const pts = cmd === 'H' ? [nums[0], y] : cmd === 'V' ? [x, nums[0]] : nums;
    if (pts.length) [x, y] = pts.slice(-2);
    return { cmd: cmd === 'H' || cmd === 'V' ? 'L' : cmd, pts };
  });
};

/** The logo with its wings part way through a beat. The body (x 135 to 175) stays still. */
const flapped = (segments: Segment[], phase: number, amount: number) =>
  segments
    .map(({ cmd, pts }) => {
      let out = cmd;
      for (let i = 0; i < pts.length; i += 2) {
        const side = pts[i] < 155 ? -1 : 1;
        const along = Math.max(0, Math.abs(pts[i] - 155) - 20) / (side < 0 ? 81 : 95); // 0 shoulder, 1 tip
        const beat = Math.sin(phase - along * 0.9) * amount; // tips trail the shoulders
        const x = pts[i] - side * Math.abs(beat) * along * along * 16;
        const y = pts[i + 1] - beat * along ** 1.4 * 44;
        out += `${x.toFixed(2)} ${y.toFixed(2)} `;
      }
      return out;
    })
    .join('');

/** Critically damped spring: smooth start and stop, no overshoot. Returns [position, velocity]. */
const spring = (from: number, to: number, v: number, time: number, dt: number): [number, number] => {
  const w = 2 / time;
  const e = Math.exp(-w * dt);
  const d = from - to;
  const t = (v + w * d) * dt;
  return [to + (d + t) * e, (v - w * t) * e];
};

export const useFooterBird = () => {
  const footerRef = useRef<HTMLElement>(null);
  const skyRef = useRef<HTMLDivElement>(null); // the area the bird flies in
  const birdRef = useRef<SVGSVGElement>(null);
  const perchRef = useRef<HTMLSpanElement>(null); // the bird on the name
  const pointer = useRef<{ x: number; y: number } | null>(null); // null: go home
  const frame = useRef(0);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const takeOff = useCallback(() => {
    const footer = footerRef.current;
    const sky = skyRef.current;
    const bird = birdRef.current;
    const wings = bird?.firstElementChild;
    const perch = perchRef.current;
    if (!footer || !sky || !bird || !wings || !perch) return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const segments = parse(ICON_PATH);
    // centre of the perched bird, and its width, inside the sky
    const home = () => {
      const s = sky.getBoundingClientRect();
      const p = perch.getBoundingClientRect();
      return { left: s.left, top: s.top, x: p.left - s.left + p.width / 2, y: p.top - s.top + p.height / 2, w: p.width };
    };

    let { x, y, w } = home();
    let [vx, vy, vw] = [0, 0, 0];
    let time = 0.34; // spring time: slow for a flight, quick once the bird is the cursor
    let phase = 0;
    let amount = 0;
    let tilt = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - last) / 1000, 0), 0.04);
      last = now;
      const h = home();
      const p = pointer.current;
      const to = p ? { x: p.x - h.left, y: p.y - h.top, w: CURSOR_W } : h;

      if (still) {
        [x, y, w] = [to.x, to.y, to.w];
      } else {
        [x, vx] = spring(x, to.x, vx, time, dt);
        [y, vy] = spring(y, to.y, vy, time, dt);
        [w, vw] = spring(w, to.w, vw, 0.34, dt);
      }
      const away = Math.hypot(to.x - x, to.y - y);

      if (!p && away < 0.5 && Math.abs(to.w - w) < 0.5) {
        footer.dataset.bird = 'home';
        frame.current = 0;
        return;
      }
      // the normal cursor stays until the bird has reached it
      const caught = !!p && (footer.dataset.bird === 'cursor' || away < 20);
      footer.dataset.bird = caught ? 'cursor' : 'flying';
      time += ((caught ? 0.05 : 0.34) - time) * (1 - Math.exp(-dt * 8));

      if (!still) {
        const speed = Math.min(Math.hypot(vx, vy) / 900, 1);
        // hovering: slow, soft beats. Fast: strong ones. Landing: the wings settle into the logo.
        const strength = p ? 0.4 + speed * 0.6 : Math.min(away / 140, 1) * 0.9;
        amount += (strength - amount) * (1 - Math.exp(-dt * 9));
        phase += dt * Math.PI * 2 * (1.5 + speed * 2.5);
        const lean = Math.max(-16, Math.min(16, vx * 0.02)) * (p ? 1 : Math.min(away / 140, 1));
        tilt += (lean - tilt) * (1 - Math.exp(-dt * 10));
        wings.setAttribute('d', flapped(segments, phase, amount));
      }
      // drawn at perch size and scaled down, so it stays sharp; the body dips as the wings rise
      const bob = Math.sin(phase) * amount * w * 0.025;
      bird.style.width = `${h.w}px`;
      bird.style.transform = `translate(${x - h.w / 2}px, ${y + bob - (h.w * RATIO) / 2}px) rotate(${tilt}deg) scale(${w / h.w})`;
      frame.current = requestAnimationFrame(tick);
    };
    tick(last);
  }, []);

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    // links, buttons and fields keep their normal cursor: stop the flight and swap the bird back to the name
    const native = !!(e.target as HTMLElement).closest('a, button, input, textarea, select, label');
    pointer.current = native ? null : { x: e.clientX, y: e.clientY };
    const footer = footerRef.current;
    if (native && footer && frame.current) {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      footer.dataset.bird = 'swap';
    }
    if (!native && !frame.current) takeOff();
  };
  const onPointerLeave = () => {
    pointer.current = null;
  };

  return { footerRef, skyRef, birdRef, perchRef, onPointerMove, onPointerLeave };
};

import { useEffect, useRef } from 'react';

/** 滑到哪一顆按鈕，交接單就移向那個人 */
export type Side = 'family' | 'caregiver' | null;

const ink = '#23262d';
const outline = { stroke: ink, strokeWidth: 3.4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
const upperArm = 66;
const foreArm = 77;
const familyShoulder: Point = [262, 292];
const caregiverShoulder: Point = [538, 292];
/** 領口旁的點，袖子的上緣從這裡接出去 */
const familyCollar: Point = [232, 246];
const caregiverCollar: Point = [568, 246];
/** 沒有拿交接單時，手搭在椅背上 */
const familyRest: Point = [334, 408];
const caregiverRest: Point = [466, 408];
/** 交接單上的字：起點 y 與長度，第 3 條會畫上螢光筆 */
const lines = [
  [-26, 78],
  [-9, 78],
  [10, 58],
  [29, 78],
  [45, 50],
] as const;

type Point = [number, number];
interface Pose {
  /** 交接單的位置：-1 在家屬手上，1 在居服員手上 */
  at: number;
  /** 手是否拿著交接單，0 到 1 */
  family: number;
  caregiver: number;
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const ease = (n: number) => 1 - (1 - clamp(n)) ** 3;
const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const p = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** 由肩膀和手的位置算出手肘，手肘一律朝下 */
function armPaths(shoulder: Point, collar: Point, hand: Point, bend: 1 | -1) {
  const dx = hand[0] - shoulder[0];
  const dy = hand[1] - shoulder[1];
  const reach = Math.min(Math.hypot(dx, dy), upperArm + foreArm - 1);
  const turn = Math.acos((upperArm ** 2 + reach ** 2 - foreArm ** 2) / (2 * upperArm * reach));
  const angle = Math.atan2(dy, dx) + bend * turn;
  const along = (d: number, side = 0): Point => [
    shoulder[0] + Math.cos(angle) * d - Math.sin(angle) * side,
    shoulder[1] + Math.sin(angle) * d + Math.cos(angle) * side,
  ];
  const elbow = along(upperArm);
  const cuff = 50;
  const wrist = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  const back = (d: number): Point => [hand[0] - Math.cos(wrist) * d, hand[1] - Math.sin(wrist) * d];
  return {
    arm: `M${p(along(30))}L${p(elbow)}L${p(hand)}`,
    // 肩膀到袖口是一條連續的線，收在腋下
    sleeve: `M${p(collar)}Q${p(along(2, -25 * bend))} ${p(along(cuff, -21 * bend))}L${p(along(cuff, 21 * bend))}L${p(along(17, 21 * bend))}`,
    palm: `M${p(back(34))}L${p(hand)}`,
    palmFill: `M${p(back(44))}L${p(hand)}`,
  };
}

const Eyes = ({ x, y, gap, delay }: { x: number; y: number; gap: number; delay: string }) => (
  <g className="blink" style={{ animationDelay: delay }} fill={ink}>
    <circle cx={x - gap} cy={y} r="3.6" />
    <circle cx={x + gap} cy={y} r="3.6" />
  </g>
);

const Arm = ({ name, sleeve }: { name: string; sleeve: string }) => (
  <g fill="none" strokeLinejoin="round">
    <path data-part={`${name}-arm`} stroke={ink} strokeWidth="29" />
    <path data-part={`${name}-arm`} stroke="#fff" strokeWidth="22.5" />
    <path data-part={`${name}-sleeve`} fill={sleeve} {...outline} />
  </g>
);

/** 畫在交接單上面的手掌與拇指 */
const Hand = ({ name }: { name: string }) => (
  <g fill="none" strokeLinecap="round">
    <path data-part={`${name}-palm`} stroke={ink} strokeWidth="29" />
    <path data-part={`${name}-thumb`} stroke={ink} strokeWidth="17" />
    <path data-part={`${name}-palmFill`} stroke="#fff" strokeWidth="22.5" />
    <path data-part={`${name}-thumb`} stroke="#fff" strokeWidth="10.5" />
  </g>
);

/** 外側的手，一直扶著椅子 */
const SteadyArm = ({ path }: { path: string }) => (
  <g {...outline}>
    <path d={path} fill="none" strokeWidth="29" />
    <path d={path} fill="none" stroke="#fff" strokeWidth="22.5" />
  </g>
);

/** 封面插圖：家屬寫好交接單、標出重點，再交給居服員。只播一次，之後跟著按鈕移動 */
export function HandoverScene({ side }: { side: Side }) {
  const root = useRef<SVGSVGElement>(null);
  const sideRef = useRef(side);
  const wake = useRef<(() => void) | null>(null);

  useEffect(() => {
    const svg = root.current!;
    const part = (name: string) => [...svg.querySelectorAll<SVGElement>(`[data-part="${name}"]`)];
    const parts = Object.fromEntries(
      [...svg.querySelectorAll<SVGElement>('[data-part]')].map((el) => [el.dataset.part!, part(el.dataset.part!)]),
    );
    const set = (name: string, attribute: string, value: string) =>
      parts[name]!.forEach((el) => el.setAttribute(attribute, value));

    function draw(pose: Pose, seconds: number) {
      const x = 400 + pose.at * 52;
      const y = 188 - (1 - pose.at ** 2) * 6;
      const tilt = pose.at * 5 - 1;
      set('sheet', 'transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${tilt.toFixed(2)})`);
      lines.forEach(([, width], i) =>
        set(`line-${i}`, 'x2', String(-39 + width * clamp((seconds - 0.5 - i * 0.28) / 0.3))),
      );
      set('marker', 'width', (68 * ease((seconds - 2.1) / 0.45)).toFixed(1));
      // 兩個人都拿著的那一刻才有火花
      const spark = clamp((Math.min(pose.family, pose.caregiver) - 0.7) / 0.3);
      set('spark', 'opacity', spark.toFixed(2));
      set(
        'spark',
        'transform',
        `translate(${x.toFixed(1)} ${(y - 105).toFixed(1)}) scale(${(0.4 + 0.6 * spark).toFixed(3)})`,
      );
      set('elder-eyes', 'transform', `translate(${(pose.at * 3).toFixed(1)} -1)`);

      const familyHand = mix(familyRest, [x - 55, y + 30 - pose.at * 4], pose.family);
      const caregiverHand = mix(caregiverRest, [x + 55, y + 30 + pose.at * 4], pose.caregiver);
      for (const [name, arm, hand, inward, grip] of [
        ['family', armPaths(familyShoulder, familyCollar, familyHand, 1), familyHand, 1, pose.family],
        [
          'caregiver',
          armPaths(caregiverShoulder, caregiverCollar, caregiverHand, -1),
          caregiverHand,
          -1,
          pose.caregiver,
        ],
      ] as const) {
        for (const key of ['arm', 'sleeve', 'palm', 'palmFill'] as const) set(`${name}-${key}`, 'd', arm[key]);
        // 拿紙的時候拇指壓在紙上，放手就收起來
        const thumb: Point = [hand[0] + inward * 17 * clamp(grip), hand[1] - 5 * clamp(grip)];
        set(`${name}-thumb`, 'd', `M${p(hand)}L${p(thumb)}`);
      }
    }

    const done = 4;
    const target = (seconds: number): Pose => {
      if (sideRef.current === 'family') return { at: -1, family: 1, caregiver: 0 };
      if (sideRef.current === 'caregiver') return { at: 1, family: 0, caregiver: 1 };
      return seconds < 2.7 ? { at: -1, family: 1, caregiver: 0 } : { at: 0, family: 1, caregiver: 1 };
    };

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      wake.current = () => draw(target(done), done);
      wake.current();
      return;
    }

    const pose: Pose = target(0);
    const speed: Pose = { at: 0, family: 0, caregiver: 0 };
    let seconds = 0;
    let last = 0;
    let frame = 0;
    function tick(now: number) {
      const dt = Math.min((now - (last || now)) / 1000, 0.05);
      last = now;
      seconds += dt;
      const goal = target(seconds);
      let isMoving = seconds < done;
      for (const key of ['at', 'family', 'caregiver'] as const) {
        speed[key] += ((goal[key] - pose[key]) * 70 - speed[key] * 16.5) * dt;
        pose[key] += speed[key] * dt;
        if (Math.abs(goal[key] - pose[key]) + Math.abs(speed[key]) > 0.002) isMoving = true;
      }
      draw(pose, seconds);
      frame = isMoving ? requestAnimationFrame(tick) : 0;
      if (!isMoving) last = 0;
    }
    wake.current = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    draw(pose, 0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    sideRef.current = side;
    wake.current?.();
  }, [side]);

  return (
    <svg
      ref={root}
      viewBox="90 62 620 544"
      className="block w-full overflow-visible"
      role="img"
      aria-label="家屬把寫好的交接單交給居服員，長輩坐在中間"
    >
      {/* 背景與地面一路延伸到畫面右邊 */}
      <path
        d="M96 604C110 452 214 372 330 372C420 372 436 236 596 212C760 190 860 300 1010 300H2400V604Z"
        fill="#fdf4d6"
      />
      <path d="M96 604H2400" {...outline} />

      {/* 椅子 */}
      <path d="M306 604V452Q306 396 362 396H438Q494 396 494 452V604Z" fill="#d3d2cd" {...outline} />

      {/* 長輩 */}
      <circle cx="412" cy="276" r="17" fill="#c9c8c3" {...outline} />
      <path
        d="M336 604C330 520 326 456 344 428C356 408 376 402 400 402C424 402 444 408 456 428C474 456 470 520 464 604Z"
        fill="#fff"
        {...outline}
      />
      <path d="M384 384V404Q400 422 416 404V384Z" fill="#fff" {...outline} />
      <path d="M380 402Q400 432 420 402" fill="none" {...outline} />
      <g fill={ink}>
        <circle cx="400" cy="446" r="3.4" />
        <circle cx="400" cy="472" r="3.4" />
        <circle cx="400" cy="498" r="3.4" />
      </g>
      <circle cx="359" cy="344" r="9" fill="#fff" {...outline} />
      <circle cx="441" cy="344" r="9" fill="#fff" {...outline} />
      <path
        d="M360 332C360 312 374 298 400 298C426 298 440 312 440 332C440 372 424 390 400 390C376 390 360 372 360 332Z"
        fill="#fff"
        {...outline}
      />
      <path
        d="M356 340C348 300 372 282 400 282C428 282 452 300 444 340C440 326 428 312 404 306C388 316 366 322 356 340Z"
        fill="#c9c8c3"
        {...outline}
      />
      <g fill="none" {...outline} strokeWidth="2.8">
        <circle cx="383" cy="345" r="12.5" fill="#fff" />
        <circle cx="417" cy="345" r="12.5" fill="#fff" />
        <path d="M395.5 344H404.5M370.5 342L362 340M429.5 342L438 340" />
        <path d="M390 368Q400 377 410 368" />
      </g>
      <g data-part="elder-eyes">
        <Eyes x={400} y={346} gap={17} delay="-1.6s" />
      </g>
      <path d="M356 470C346 520 352 548 384 560M444 470C454 520 448 548 416 560" fill="none" {...outline} />
      <path
        d="M376 562C376 548 390 544 400 544C412 544 424 548 424 562C424 576 412 580 400 580C388 580 376 576 376 562Z"
        fill="#fff"
        {...outline}
      />
      <path d="M388 564Q400 556 410 564" fill="none" {...outline} strokeWidth="2.6" />
      <path
        d="M290 604V534Q290 516 308 516T326 534V604ZM474 604V534Q474 516 492 516T510 534V604Z"
        fill="#a9a8a3"
        {...outline}
      />

      {/* 家屬 */}
      <path d="M156 498L150 604H270L264 498Z" fill="#ecebe6" {...outline} />
      <path
        d="M176 142C140 126 122 152 130 186C136 212 124 226 106 226C126 250 166 238 174 204C178 186 178 166 184 152Z"
        fill={ink}
        {...outline}
      />
      <path d="M192 246C160 252 144 270 138 300L136 506Q206 524 280 506L282 312L264 288L232 246Z" fill="#fff" />
      <path d="M138 381L136 506Q206 524 280 506L282 311" fill="none" {...outline} />
      <path d="M212 280V514" fill="none" {...outline} strokeWidth="2.6" />
      <Arm name="family" sleeve="#fff" />
      {/* 外側的手扶著椅子 */}
      <SteadyArm path="M160 370C164 440 220 440 308 472" />
      <path
        d="M192 246C160 252 144 270 138 300C135 326 134 350 134 380L184 386C186 360 188 340 186 318"
        fill="#fff"
        {...outline}
      />
      <path d="M197 212V250Q213 268 229 250V212Z" fill="#fff" {...outline} />
      <path d="M190 246Q212 284 234 246" fill="none" {...outline} />
      <circle cx="177" cy="178" r="9.5" fill="#fff" {...outline} />
      <path
        d="M178 160C178 128 192 116 216 116C242 116 256 132 256 162C256 204 242 224 217 224C192 224 178 202 178 160Z"
        fill="#fff"
        {...outline}
      />
      <path
        d="M174 170C162 122 188 98 218 98C252 98 268 126 258 170L255 160C252 150 244 142 234 130C224 148 202 158 187 158C186 164 182 168 174 170Z"
        fill={ink}
        {...outline}
      />
      <Eyes x={225} y={174} gap={13} delay="-0.4s" />
      <path d="M216 195Q224 204 234 196" fill="none" {...outline} strokeWidth="3" />

      {/* 居服員 */}
      <path d="M536 498L530 604H650L644 498Z" fill={ink} {...outline} />
      <path d="M592 520L590 604" stroke="#6b6d74" strokeWidth="2.4" />
      <path d="M608 246C640 252 656 270 662 300L664 506Q594 524 520 506L518 312L536 288L568 246Z" fill="#e6e5e0" />
      <path d="M662 381L664 506Q594 524 520 506L518 311" fill="none" {...outline} />
      <Arm name="caregiver" sleeve="#e6e5e0" />
      {/* 外側的手扶著椅子 */}
      <SteadyArm path="M640 370C636 440 580 440 492 472" />
      <path
        d="M608 246C640 252 656 270 662 300C665 326 666 350 666 380L616 386C614 360 612 340 614 318"
        fill="#e6e5e0"
        {...outline}
      />
      <path d="M571 212V250Q587 268 603 250V212Z" fill="#fff" {...outline} />
      <path d="M568 242L556 258L574 282L587 262L600 282L618 258L606 242Q587 272 568 242Z" fill="#f3f2ee" {...outline} />
      <path d="M566 272L584 360L610 272" fill="none" {...outline} strokeWidth="4" />
      <path d="M566 360H602V404H566Z" fill="#fff" {...outline} />
      <path d="M575 372H593V393H575Z" fill="#f4d463" />
      <circle cx="624" cy="178" r="9.5" fill="#fff" {...outline} />
      <path
        d="M622 160C622 128 608 116 584 116C558 116 544 132 544 162C544 204 558 224 583 224C608 224 622 202 622 160Z"
        fill="#fff"
        {...outline}
      />
      <path
        d="M541 156C530 134 540 112 560 110C570 92 602 90 614 102C636 102 648 124 640 144C642 158 636 169 622 169C623 160 620 152 612 148C594 150 578 142 570 130C564 144 554 152 541 156Z"
        fill={ink}
        {...outline}
      />
      <Eyes x={575} y={174} gap={13} delay="-2.7s" />
      <path d="M566 196Q576 204 584 195" fill="none" {...outline} strokeWidth="3" />

      {/* 交接單 */}
      <g data-part="spark" stroke="#f0c93f" strokeWidth="7" strokeLinecap="round">
        <path d="M-32 8L-22 22M0-4V14M32 8L22 22" />
      </g>
      <g data-part="sheet">
        <path d="M-56-62H56V62H-56Z" fill="#fff" {...outline} />
        <path d="M-39-43H4" {...outline} strokeWidth="5" />
        <rect data-part="marker" x="-44" y="2" width="68" height="16" fill="#f4d463" />
        {lines.map(([y, width], i) => (
          <line
            key={y}
            data-part={`line-${i}`}
            x1="-39"
            x2={-39 + width}
            y1={y}
            y2={y}
            stroke={i === 2 ? ink : '#96958e'}
            strokeWidth="3.4"
          />
        ))}
      </g>
      <Hand name="family" />
      <Hand name="caregiver" />
    </svg>
  );
}

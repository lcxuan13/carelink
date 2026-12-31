import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { momentLabel, toDate } from '../lib/date';
import { statusLabels } from '../lib/labels';
import type { HealthRange, HealthStatus } from '../types';

export interface Point {
  id: string;
  at: string;
  value: number;
  status: HealthStatus;
}

const HEIGHT = 240;
const PAD = { top: 16, right: 20, bottom: 34, left: 48 };

/** 手機上兩端的日期才不會相碰 */
const shortDay = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

/** 讓刻度落在 1、2、5 的倍數 */
function niceTicks(min: number, max: number) {
  const rough = (max - min) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 10 * power;
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(2)));
}

/** 單一數值的趨勢圖。超出參考範圍的點以紅色菱形標示，不只靠顏色區分 */
export function TrendChart({
  title,
  unit,
  points,
  range,
}: {
  title: string;
  unit: string;
  points: Point[];
  range?: HealthRange;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setActive(null), [points]);

  const values = [...points.map((p) => p.value), ...(range ? [range.min] : []), ...(range?.max ? [range.max] : [])];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const margin = (high - low) * 0.1 || 2;
  const ticks = niceTicks(low - margin, high + margin);
  const yMin = ticks[0]!;
  const yMax = ticks.at(-1)!;

  const times = points.map((p) => new Date(p.at).getTime());
  const start = times[0]!;
  const span = times.at(-1)! - start;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (span ? ((times[i]! - start) / span) * plotWidth : plotWidth / 2);
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotHeight;

  const nearest = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setActive(points.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setActive(Math.min(points.length - 1, Math.max(0, (active ?? points.length) + step)));
  };

  const limits = [
    ...(range ? [{ value: range.min, name: '下限' }] : []),
    ...(range?.max ? [{ value: range.max, name: '上限' }] : []),
  ];
  const flagged = points.filter((p) => p.status).length;
  const shown = active === null ? undefined : points[active];
  const firstDay = toDate(points[0]!.at);
  const lastDay = toDate(points.at(-1)!.at);

  return (
    <figure>
      <figcaption className="font-semibold">
        {title}
        <span className="ml-1 text-sm font-normal text-soft">{unit}</span>
      </figcaption>
      <div ref={box} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          tabIndex={0}
          aria-label={`${title}趨勢圖，共 ${points.length} 筆，${flagged} 筆超出參考範圍。可用左右鍵查看每一筆。`}
          className="block touch-pan-y"
          onPointerMove={nearest}
          onPointerDown={nearest}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-line" />
              <text
                x={PAD.left - 8}
                y={y(t)}
                dy="0.35em"
                textAnchor="end"
                className="fill-soft text-[16px] tabular-nums"
              >
                {t}
              </text>
            </g>
          ))}
          {limits.map((l) => (
            <g key={l.name}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(l.value)}
                y2={y(l.value)}
                strokeWidth={1.5}
                strokeDasharray="6 4"
                className="stroke-soft"
              />
              <text
                x={width - PAD.right}
                y={y(l.value) + (l.name === '上限' ? -6 : 17)}
                textAnchor="end"
                strokeWidth={4}
                paintOrder="stroke"
                className="fill-soft stroke-white text-[16px]"
              >
                {l.name} {l.value}
              </text>
            </g>
          ))}
          <polyline
            points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
            fill="none"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            className="stroke-chart"
          />
          {shown && (
            <line x1={x(active!)} x2={x(active!)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-soft" />
          )}
          {points.map((p, i) => {
            const size = i === active ? 7 : 5;
            return p.status ? (
              <path
                key={p.id}
                d={`M0,${-size - 2} L${size + 2},0 L0,${size + 2} L${-size - 2},0 Z`}
                transform={`translate(${x(i)},${y(p.value)})`}
                strokeWidth={2}
                className="fill-danger stroke-white"
              />
            ) : (
              <circle
                key={p.id}
                cx={x(i)}
                cy={y(p.value)}
                r={size}
                strokeWidth={2}
                className="fill-chart stroke-white"
              />
            );
          })}
          <text x={PAD.left} y={HEIGHT - 8} className="fill-soft text-[16px]">
            {shortDay(firstDay)}
          </text>
          {lastDay !== firstDay && (
            <text x={width - PAD.right} y={HEIGHT - 8} textAnchor="end" className="fill-soft text-[16px]">
              {shortDay(lastDay)}
            </text>
          )}
        </svg>
        {shown && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 w-max max-w-52 bg-ink px-3 py-2 text-sm text-white"
            style={x(active!) > width / 2 ? { right: width - x(active!) + 12 } : { left: x(active!) + 12 }}
          >
            <strong className="text-base">
              {shown.value} {unit}
            </strong>
            {shown.status && <span className="ml-2">{statusLabels[shown.status]}</span>}
            <span className="block">{momentLabel(shown.at)}</span>
          </div>
        )}
      </div>
    </figure>
  );
}

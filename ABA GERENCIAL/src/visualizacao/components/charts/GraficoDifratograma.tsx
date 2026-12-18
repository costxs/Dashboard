// Difratograma (DRX): curva 2θ × contagens, marcas dos picos por fase, fichas de referência sobrepostas e zoom por arraste.
import { useMemo, useRef, useState } from "react";
import {
  CartesianGrid, ComposedChart, Legend, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis,
} from "recharts";

/** Cores das fases (a curva é vermelha: nenhuma fase usa vermelho). */
export const CORES_FASES = ["#1f4e9c", "#eb6834", "#2a9d8f", "#8e44ad", "#c99a06", "#5d6d7e", "#16a085", "#a0522d", "#2a78d6", "#7f8c2d"];
export const COR_DIFRATOGRAMA = "#c8102e";

export interface PicoGrafico { pos_2theta: number; altura_cts: number | null; fase: string | null }
export interface FichaSobreposta { mineral: string; cor: string; picos: { dois_theta: number; i_rel: number }[] }

/** Fase do pico ("Matched by" do HighScore: nome em inglês, código da ficha ou vários separados por ;) -> mineral da fase. */
export function resolvedorDeFase(fases: { mineral: string; nome_original?: string | null; ref_code?: string | null }[]) {
  const m = new Map<string, string>();
  const k = (t: string) => t.trim().toLowerCase();
  for (const f of fases) for (const a of [f.mineral, f.nome_original, f.ref_code]) if (a) m.set(k(a), f.mineral);
  return (texto: string | null): string | null => {
    if (!texto) return null;
    for (const parte of texto.split(/[;,/]/)) {
      const v = m.get(k(parte));
      if (v) return v;
    }
    return null;
  };
}

/** Reduz para ~alvo pontos guardando o mínimo e o máximo de cada faixa (os picos não somem). */
export function reduzirMinMax(x: number[], y: number[], alvo = 2000): { x: number; y: number }[] {
  const n = x.length;
  if (n <= alvo) return x.map((v, i) => ({ x: v, y: y[i] }));
  const faixa = Math.ceil(n / (alvo / 2));
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i += faixa) {
    let iMin = i, iMax = i;
    for (let k = i; k < Math.min(n, i + faixa); k++) {
      if (y[k] < y[iMin]) iMin = k;
      if (y[k] > y[iMax]) iMax = k;
    }
    for (const k of iMin <= iMax ? [iMin, iMax] : [iMax, iMin]) if (out.at(-1)?.x !== x[k]) out.push({ x: x[k], y: y[k] });
  }
  return out;
}

/** 2θ (graus) de uma distância interplanar d (Å) para o comprimento de onda λ (Å). Null se d < λ/2. */
export function doisThetaDeD(d: number, lambda: number): number | null {
  const s = lambda / (2 * d);
  return s > 0 && s <= 1 ? (360 / Math.PI) * Math.asin(s) : null;
}

const num = (v: number, casas = 2) => v.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const triangulo = (cor: string) => (p: { cx?: number; cy?: number }) =>
  p.cx == null || p.cy == null ? <g /> : <path d={`M${p.cx},${p.cy - 4} l-4,-7 h8 z`} fill={cor} stroke="#fff" strokeWidth={0.5} />;

export function GraficoDifratograma(p: {
  curva: { x: number[]; y: number[] } | null;
  picos: PicoGrafico[];
  /** mineral -> cor; picos sem fase ficam cinza */
  coresFases: Map<string, string>;
  fichas?: FichaSobreposta[];
  /** traduz a fase do pico para o mineral (ver resolvedorDeFase); sem ele, compara o texto direto */
  resolverFase?: (fase: string | null) => string | null;
  altura?: number;
}) {
  const pontos = useMemo(() => (p.curva ? reduzirMinMax(p.curva.x, p.curva.y) : []), [p.curva]);
  const xs = pontos.length ? pontos.map((q) => q.x) : p.picos.map((q) => q.pos_2theta);
  const [dominio, setDominio] = useState<[number, number] | null>(null);
  const [arraste, setArraste] = useState<{ de: number; ate: number } | null>(null);
  const xMin = xs.length ? Math.min(...xs) : 0, xMax = xs.length ? Math.max(...xs) : 90;
  const [d0, d1] = dominio ?? [xMin, xMax];
  const visiveis = pontos.filter((q) => q.x >= d0 && q.x <= d1);
  const yMaxCurva = Math.max(1, ...visiveis.map((q) => q.y), ...p.picos.map((q) => q.altura_cts ?? 0));
  const maiorPico = Math.max(1, ...p.picos.map((q) => q.altura_cts ?? 0), ...pontos.map((q) => q.y));

  // picos medidos agrupados por fase (uma série por fase, para a legenda)
  const { picos, coresFases, resolverFase } = p;
  const grupos = useMemo(() => {
    const m = new Map<string, { x: number; y: number }[]>();
    for (const pk of picos) {
      const mineral = resolverFase ? resolverFase(pk.fase) : pk.fase;
      const chave = mineral && coresFases.has(mineral) ? mineral : "sem fase";
      const yCurva = pk.altura_cts ?? 0;
      (m.get(chave) ?? m.set(chave, []).get(chave)!).push({ x: pk.pos_2theta, y: yCurva });
    }
    return [...m.entries()];
  }, [picos, coresFases, resolverFase]);

  // 2θ sob o mouse: a área do gráfico começa depois da margem esquerda + eixo Y e termina antes da margem direita
  const MARGEM_ESQ = 8 + 64, MARGEM_DIR = 16;
  const caixa = useRef<HTMLDivElement>(null);
  const xDoMouse = (clientX: number) => {
    const r = caixa.current?.getBoundingClientRect();
    if (!r) return null;
    const t = (clientX - r.left - MARGEM_ESQ) / (r.width - MARGEM_ESQ - MARGEM_DIR);
    return t < 0 || t > 1 ? null : d0 + t * (d1 - d0);
  };
  const fimArraste = () => {
    if (arraste && Math.abs(arraste.ate - arraste.de) > 0.2) setDominio([Math.min(arraste.de, arraste.ate), Math.max(arraste.de, arraste.ate)]);
    setArraste(null);
  };

  if (!pontos.length && !p.picos.length) return null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--color-neutral-600)]">
        <span>Arraste sobre o gráfico para ampliar um trecho de 2θ.</span>
        {dominio && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDominio(null)}>Ver tudo</button>}
      </div>
      <div ref={caixa} style={{ userSelect: "none", cursor: "crosshair" }}
        onMouseDown={(e) => { const v = xDoMouse(e.clientX); if (v != null) setArraste({ de: v, ate: v }); }}
        onMouseMove={(e) => { const v = xDoMouse(e.clientX); if (arraste && v != null) setArraste({ ...arraste, ate: v }); }}
        onMouseUp={fimArraste} onMouseLeave={() => setArraste(null)}>
        <ResponsiveContainer width="100%" height={p.altura ?? 360}>
          <ComposedChart margin={{ top: 16, right: MARGEM_DIR, left: 8, bottom: 16 }}>
            <CartesianGrid stroke="var(--grafico-grade)" vertical={false} />
            <XAxis dataKey="x" type="number" domain={[d0, d1]} allowDataOverflow tickFormatter={(v: number) => num(v, 1)}
              tick={{ fontSize: 11, fill: "var(--grafico-texto)" }} tickLine={false} axisLine={{ stroke: "var(--color-neutral-300)" }}
              label={{ value: "2θ (°)", position: "insideBottom", offset: -8, fontSize: 11, fill: "var(--grafico-texto)", fontWeight: 600 }} />
            <YAxis type="number" domain={[0, Math.ceil(yMaxCurva * 1.08)]} allowDataOverflow width={64} tickFormatter={(v: number) => num(v, 0)}
              tick={{ fontSize: 11, fill: "var(--grafico-texto)" }} tickLine={false} axisLine={{ stroke: "var(--color-neutral-300)" }}
              label={{ value: "Intensidade (contagens)", angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--grafico-texto)", fontWeight: 600, style: { textAnchor: "middle" } }} />
            <Tooltip formatter={(v) => num(Number(v), 0)} labelFormatter={(x) => `2θ = ${num(Number(x), 3)}°`}
              contentStyle={{ borderRadius: 10, border: "1px solid var(--color-neutral-300)", fontSize: 12, backgroundColor: "#fff" }} />
            <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 12 }} />
            {pontos.length > 0 && (
              <Line data={visiveis} dataKey="y" name="Difratograma" type="linear" stroke={COR_DIFRATOGRAMA} strokeWidth={1.2} dot={false}
                isAnimationActive={false} activeDot={false} />
            )}
            {(p.fichas ?? []).flatMap((f) => f.picos.filter((r) => r.dois_theta >= d0 && r.dois_theta <= d1).map((r, i) => (
              <ReferenceLine key={`${f.mineral}-${i}`} segment={[{ x: r.dois_theta, y: 0 }, { x: r.dois_theta, y: (maiorPico * r.i_rel) / 100 }]}
                stroke={f.cor} strokeWidth={2} strokeOpacity={0.55} ifOverflow="hidden" />
            )))}
            {grupos.map(([fase, pts]) => (
              <Scatter key={fase} data={pts.filter((q) => q.x >= d0 && q.x <= d1)} dataKey="y" name={fase === "sem fase" ? "pico sem fase" : `picos: ${fase}`}
                fill={p.coresFases.get(fase) ?? "#8a8f98"} shape={triangulo(p.coresFases.get(fase) ?? "#8a8f98")} isAnimationActive={false} />
            ))}
            {arraste && <ReferenceArea x1={arraste.de} x2={arraste.ate} fill="var(--color-blue)" fillOpacity={0.12} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

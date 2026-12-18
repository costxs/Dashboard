// Ficha da amostra › DRX (só leitura): difratograma com picos por fase, fichas de referência e composição antes × depois.
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useConsulta } from "../../hooks/useConsulta";
import { detalheDrx, listarDrx, type AnaliseDrxV, type FiltroAnalise } from "../../servicos/drxmev";
import { fmt, fmtData } from "../../utils/formatacao";
import { Aviso, Carregando, Valor } from "../ui/base";
import { CORES_FASES, doisThetaDeD, GraficoDifratograma, resolvedorDeFase, type FichaSobreposta } from "../charts/GraficoDifratograma";

const COR_ANTES = "#2a78d6", COR_DEPOIS = "#eb6834";
const rotuloAnalise = (a: AnaliseDrxV) => `${fmtData(a.data_ensaio)} · ${a.momento ?? "momento não informado"}${a.metodo ? ` · ${a.metodo}` : ""}`;

/** DRX de uma amostra do banco (amostraId) ou de uma análise só (analiseId: análise sem vínculo). */
export function DrxDaAmostra(p: { amostraId: string } | { analiseId: number }) {
  const filtro: FiltroAnalise = "amostraId" in p ? { amostraId: p.amostraId } : { analiseId: p.analiseId };
  const chave = "amostraId" in p ? p.amostraId : p.analiseId;
  const lista = useConsulta(() => listarDrx(filtro), [chave]);
  const [selId, setSelId] = useState<number | null>(null);
  const analises = useMemo(() => lista.dados ?? [], [lista.dados]);
  const sel = analises.find((a) => a.id === selId) ?? analises[0] ?? null;
  const detalhe = useConsulta(() => (sel ? detalheDrx(sel) : Promise.resolve(null)), [sel?.id]);
  const resolverFase = useMemo(() => resolvedorDeFase(sel?.fases ?? []), [sel]);
  const [sobrepor, setSobrepor] = useState<Set<number>>(new Set());
  useEffect(() => setSobrepor(new Set()), [sel?.id]);

  const coresFases = useMemo(() => {
    const m = new Map<string, string>();
    const nomes = [...new Set(analises.flatMap((a) => a.fases.map((f) => f.mineral)))];
    nomes.forEach((n, i) => m.set(n, CORES_FASES[i % CORES_FASES.length]));
    return m;
  }, [analises]);

  if (lista.carregando && !lista.dados) return <Carregando texto="Carregando DRX…" />;
  if (lista.erro) return <Aviso tipo="erro">{lista.erro}</Aviso>;
  if (!sel) return null;

  const lambda = sel.kalpha1_angstrom ?? 1.789;
  const fichasComPicos = (detalhe.dados?.fichas ?? []).filter((f) => f.picos_referencia?.length);
  const sobrepostas: FichaSobreposta[] = fichasComPicos.filter((f) => sobrepor.has(f.id)).map((f) => ({
    mineral: f.mineral,
    cor: coresFases.get(sel.fases.find((x) => x.id_ficha === f.id)?.mineral ?? f.mineral) ?? "#5d6d7e",
    picos: (f.picos_referencia ?? []).map((r) => ({
      dois_theta: r.dois_theta ?? (r.d ? doisThetaDeD(r.d, lambda) : null) ?? NaN,
      i_rel: r.i_rel ?? 0,
    })).filter((r) => Number.isFinite(r.dois_theta) && r.i_rel > 0),
  }));

  // composição: a análise escolhida; se houver "antes" e "depois", barras agrupadas (as mais recentes de cada momento)
  const antes = analises.find((a) => a.momento === "antes"), depois = analises.find((a) => a.momento === "depois");
  const comparar = !!(antes && depois && antes.fases.some((f) => f.pct != null) && depois.fases.some((f) => f.pct != null));
  const minerais = comparar
    ? [...new Set([...antes!.fases, ...depois!.fases].filter((f) => f.pct != null).map((f) => f.mineral))]
    : sel.fases.filter((f) => f.pct != null).map((f) => f.mineral);
  const pctDe = (a: AnaliseDrxV | undefined, m: string) => a?.fases.filter((f) => f.mineral === m).reduce((s, f) => s + (f.pct ?? 0), 0) ?? 0;
  const barras = minerais.map((m) => ({ mineral: m, antes: pctDe(comparar ? antes : sel, m), depois: comparar ? pctDe(depois, m) : undefined }))
    .sort((a, b) => b.antes - a.antes);
  const soma = sel.fases.reduce((s, f) => s + (f.pct ?? 0), 0);

  return (
    <div className="cartao">
      <div className="cartao-topo">
        <div><h2>Difração de raios X</h2><p>{analises.length} análise{analises.length > 1 ? "s" : ""} de DRX</p></div>
        {analises.length > 1 && (
          <select className="input max-w-[320px]" value={sel.id} onChange={(e) => setSelId(Number(e.target.value))} aria-label="Análise de DRX">
            {analises.map((a) => <option key={a.id} value={a.id}>{rotuloAnalise(a)}</option>)}
          </select>
        )}
      </div>
      <div className="flex flex-col gap-6 p-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          <Valor rotulo="Ânodo / λ">{sel.anodo ?? "—"}{sel.kalpha1_angstrom != null ? ` · ${fmt(sel.kalpha1_angstrom, 4)} Å` : ""}</Valor>
          <Valor rotulo="Faixa de 2θ">{sel.inicio_2theta != null ? `${fmt(sel.inicio_2theta, 1)}–${fmt(sel.fim_2theta, 1)}°` : "—"}</Valor>
          <Valor rotulo="Passo">{sel.passo_2theta != null ? `${fmt(sel.passo_2theta, 4)}°` : "—"}{sel.tempo_passo_s != null ? ` · ${fmt(sel.tempo_passo_s, 2)} s` : ""}</Valor>
          <Valor rotulo="Método">{sel.metodo ?? "—"}</Valor>
          <Valor rotulo="Banco de referência">{sel.banco_referencia ?? "—"}</Valor>
        </div>

        {detalhe.carregando && !detalhe.dados ? <Carregando texto="Carregando difratograma…" />
          : detalhe.erro ? <Aviso tipo="erro">{detalhe.erro}</Aviso>
          : detalhe.dados && (detalhe.dados.curva || detalhe.dados.picos.length > 0) ? (
            <div>
              <GraficoDifratograma curva={detalhe.dados.curva} picos={detalhe.dados.picos} coresFases={coresFases} fichas={sobrepostas} resolverFase={resolverFase} />
              {fichasComPicos.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
                  <span className="rotulo">Sobrepor fichas</span>
                  {fichasComPicos.map((f) => (
                    <label key={f.id} className="flex cursor-pointer items-center gap-1.5">
                      <input type="checkbox" checked={sobrepor.has(f.id)}
                        onChange={(e) => setSobrepor((s) => { const n = new Set(s); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })} />
                      <span className="inline-block h-[10px] w-[10px] rounded-sm" style={{ background: coresFases.get(f.mineral) ?? "#5d6d7e" }} />
                      {f.mineral} <span className="text-[var(--color-neutral-500)]">({f.ref_code})</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Esta análise não tem difratograma nem lista de picos.</p>}

        {sel.fases.length > 0 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">
                Composição{comparar ? " · antes × depois" : ""}
              </h3>
              {barras.length ? (
                <ResponsiveContainer width="100%" height={Math.max(140, 34 * barras.length + 50)}>
                  <BarChart data={barras} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }}>
                    <CartesianGrid stroke="var(--grafico-grade)" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tickFormatter={(v: number) => `${fmt(v, 0)}%`} tick={{ fontSize: 11, fill: "var(--grafico-texto)" }} />
                    <YAxis type="category" dataKey="mineral" width={110} tick={{ fontSize: 12, fill: "var(--grafico-texto)" }} />
                    <Tooltip formatter={(v) => `${fmt(Number(v), 1)}%`} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                    {comparar && <Legend wrapperStyle={{ fontSize: 12 }} />}
                    <Bar dataKey="antes" name={comparar ? "antes" : "teor"} fill={comparar ? COR_ANTES : "#1f4e9c"} isAnimationActive={false} />
                    {comparar && <Bar dataKey="depois" name="depois" fill={COR_DEPOIS} isAnimationActive={false} />}
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Análise qualitativa: fases identificadas, sem teor.</p>}
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Mineral</th><th>Ficha</th><th>Banco</th><th className="text-right">Score</th><th className="text-right">%</th></tr></thead>
                <tbody>
                  {sel.fases.map((f, i) => (
                    <tr key={i}>
                      <td><span className="mr-2 inline-block h-[10px] w-[10px] rounded-sm" style={{ background: coresFases.get(f.mineral) }} />{f.mineral}
                        {f.formula && <span className="ml-1 text-[12px] text-[var(--color-neutral-500)]">{f.formula}</span>}</td>
                      <td className="font-mono text-[12px]">{f.ref_code ?? "—"}</td>
                      <td>{bancoDoCodigo(f.ref_code)}</td>
                      <td className="text-right tabular-nums">{fmt(f.score, 0)}</td>
                      <td className="text-right tabular-nums">{fmt(f.pct, 1)}</td>
                    </tr>
                  ))}
                  {soma > 0 && <tr><td colSpan={4} className="font-semibold">Soma</td><td className="text-right font-semibold tabular-nums">{fmt(soma, 1)}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {(sel.equipamento || sel.software || sel.arquivo_origem || sel.observacoes) && (
          <p className="m-0 text-[12px] text-[var(--color-neutral-600)]">
            {[sel.equipamento, sel.software, sel.arquivo_origem && `arquivo: ${sel.arquivo_origem}`, sel.responsavel && `responsável: ${sel.responsavel}`]
              .filter(Boolean).join(" · ")}
            {sel.observacoes && <><br />{sel.observacoes}</>}
          </p>
        )}
      </div>
    </div>
  );
}

/** Banco da ficha pelo prefixo do código (96- COD, 98- ICSD, 00-/01-… ICDD). */
export function bancoDoCodigo(ref: string | null): string {
  if (!ref) return "—";
  if (/^96-/.test(ref)) return "COD";
  if (/^98-/.test(ref)) return "ICSD";
  if (/^0\d-/.test(ref)) return "ICDD";
  return "—";
}

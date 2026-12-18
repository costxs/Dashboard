// Ficha da amostra › MEV (só leitura): galeria das micrografias, EDS por ponto e conferência com o DRX.
// Na foto ampliada, os pontos de EDS marcados (migração 034) viram bolinhas: passar o mouse mostra a composição.
// Com aoSalvarPontos (gerencial), aparece "Marcar pontos na foto".
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MapPin, X } from "lucide-react";
import { useConsulta } from "../../hooks/useConsulta";
import { listarDrx, listarMev, type AnaliseMevV, type FiltroAnalise, type ImagemMevV } from "../../servicos/drxmev";
import { conferirDrxEds, razaoMgCaMg, sugestaoMineral } from "../../utils/eds";
import { fmt, fmtData } from "../../utils/formatacao";
import { Aviso, Carregando, Valor } from "../ui/base";
import { MicrografiaComPontos, type EspectroDoPonto } from "../mev/MicrografiaComPontos";
import { TabelaPontosEds } from "../mev/TabelaPontosEds";
import type { PontoNaImagem } from "../mev/eds";

const COR_EDS = "#1f4e9c";
const rotuloAnalise = (a: AnaliseMevV) => `${fmtData(a.data_ensaio)} · ${a.momento ?? "momento não informado"}${a.aumento ? ` · ${a.aumento}` : ""}`;
const condicoes = (im: { aumento: string | null; detector: string | null; tensao_kv: number | null; distancia_trabalho_mm: number | null; escala: string | null }) =>
  [im.aumento, im.detector, im.tensao_kv != null && `${fmt(im.tensao_kv, 1)} kV`, im.distancia_trabalho_mm != null && `WD ${fmt(im.distancia_trabalho_mm, 1)} mm`,
    im.escala && `escala ${im.escala}`].filter(Boolean).join(" · ");

const TIPO_IMAGEM: Record<NonNullable<ImagemMevV["tipo"]>, { rotulo: string; classe: string }> = {
  micrografia: { rotulo: "micrografia", classe: "tag-blue" },
  mapa_eds: { rotulo: "mapa de EDS", classe: "" },
  grafico_eds: { rotulo: "gráfico do espectro", classe: "tag-neutral" },
};
const SeloTipo = ({ tipo }: { tipo: ImagemMevV["tipo"] }) => {
  const t = tipo ? TIPO_IMAGEM[tipo] : null;
  return t ? <span className={`tag ${t.classe}`} style={tipo === "mapa_eds" ? { background: "#efe7fb", color: "#5b2a9e" } : undefined}>{t.rotulo}</span> : null;
};

/** MEV de uma amostra do banco (amostraId) ou de uma análise só (analiseId: análise sem vínculo, sem DRX para conferir). */
export function MevDaAmostra(p: ({ amostraId: string } | { analiseId: number }) & {
  /** grava as posições dos pontos de uma imagem (só no gerencial); sem isso, a foto é só leitura */
  aoSalvarPontos?: (imagemId: number, pontos: PontoNaImagem[]) => Promise<void>;
}) {
  const filtro: FiltroAnalise = "amostraId" in p ? { amostraId: p.amostraId } : { analiseId: p.analiseId };
  const chave = "amostraId" in p ? p.amostraId : p.analiseId;
  const amostraId = "amostraId" in p ? p.amostraId : null;
  const lista = useConsulta(() => listarMev(filtro), [chave]);
  const drx = useConsulta(() => (amostraId ? listarDrx({ amostraId }) : Promise.resolve([])), [amostraId]);
  const [selId, setSelId] = useState<number | null>(null);
  const [ponto, setPonto] = useState<string | null>(null);
  const [ampliada, setAmpliada] = useState<ImagemMevV | null>(null);
  const [edicao, setEdicao] = useState<PontoNaImagem[] | null>(null);
  const [ativo, setAtivo] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erroPontos, setErroPontos] = useState<string | null>(null);
  const abrir = (im: ImagemMevV | null) => { setAmpliada(im); setEdicao(null); setAtivo(null); setErroPontos(null); };
  const analises = useMemo(() => lista.dados ?? [], [lista.dados]);
  const sel = analises.find((a) => a.id === selId) ?? analises[0] ?? null;
  useEffect(() => setPonto(null), [sel?.id]);

  if (lista.carregando && !lista.dados) return <Carregando texto="Carregando MEV…" />;
  if (lista.erro) return <Aviso tipo="erro">{lista.erro}</Aviso>;
  if (!sel) return null;

  const pontos = [...new Set(sel.eds.map((e) => e.ponto))];
  const pontoSel = ponto && pontos.includes(ponto) ? ponto : pontos[0] ?? null;
  const elementos = sel.eds.filter((e) => e.ponto === pontoSel);
  const dicas = sugestaoMineral(elementos);
  const razao = razaoMgCaMg(elementos);
  const drxAntes = (drx.dados ?? []).find((a) => (a.momento ?? "antes") === "antes");
  const avisos = drxAntes ? conferirDrxEds(drxAntes.fases, pontos.map((pt) => ({ elementos: sel.eds.filter((e) => e.ponto === pt) }))) : [];
  const barras = elementos.filter((e) => e.pct_atomico != null).map((e) => ({ elemento: e.elemento, pct: e.pct_atomico }));
  const espectros: EspectroDoPonto[] = pontos.map((pt) => ({ rotulo: pt, elementos: sel.eds.filter((e) => e.ponto === pt) }));
  const podeMarcar = (im: ImagemMevV) => !!p.aoSalvarPontos && espectros.length > 0 && im.tipo !== "grafico_eds" && !!im.url;
  const salvarPontos = async () => {
    if (!ampliada || !edicao || !p.aoSalvarPontos) return;
    setSalvando(true); setErroPontos(null);
    try {
      await p.aoSalvarPontos(ampliada.id, edicao);
      setAmpliada({ ...ampliada, pontos: edicao }); setEdicao(null); lista.recarregar();
    } catch (e) { setErroPontos(e instanceof Error ? e.message : String(e)); } finally { setSalvando(false); }
  };
  const pontosDaFoto = ampliada ? edicao ?? ampliada.pontos : [];

  return (
    <div className="cartao">
      <div className="cartao-topo">
        <div><h2>Microscopia eletrônica (MEV/EDS)</h2><p>{analises.length} análise{analises.length > 1 ? "s" : ""} de MEV</p></div>
        {analises.length > 1 && (
          <select className="input max-w-[320px]" value={sel.id} onChange={(e) => setSelId(Number(e.target.value))} aria-label="Análise de MEV">
            {analises.map((a) => <option key={a.id} value={a.id}>{rotuloAnalise(a)}</option>)}
          </select>
        )}
      </div>
      <div className="flex flex-col gap-6 p-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Valor rotulo="Equipamento">{sel.equipamento ?? "—"}</Valor>
          <Valor rotulo="Detector">{sel.detector ?? "—"}</Valor>
          <Valor rotulo="Tensão / WD">{sel.tensao_kv != null ? `${fmt(sel.tensao_kv, 1)} kV` : "—"}{sel.distancia_trabalho_mm != null ? ` · ${fmt(sel.distancia_trabalho_mm, 1)} mm` : ""}</Valor>
          <Valor rotulo="Aumento">{sel.aumento ?? "—"}</Valor>
        </div>
        {sel.descricao && <p className="m-0 text-[13px]">{sel.descricao}</p>}

        {sel.imagens.length > 0 && (
          <div>
            <h3 className="m-0 mb-2 text-[14px] font-bold text-[var(--color-blue-800)]">Imagens</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {sel.imagens.map((im) => (
                <button key={im.id} type="button" onClick={() => abrir(im)}
                  className="cursor-pointer overflow-hidden rounded-[10px] border border-[var(--color-neutral-300)] bg-white p-0 text-left hover:border-[var(--color-blue)]">
                  {im.url ? <img src={im.url} alt={im.legenda ?? "micrografia"} className="block aspect-[4/3] w-full bg-black object-contain" loading="lazy" />
                    : <div className="flex aspect-[4/3] items-center justify-center text-[12px] text-[var(--color-neutral-500)]">sem acesso ao arquivo</div>}
                  <div className="px-2 py-1.5 text-[12px]">
                    <div className="flex items-center gap-1.5"><span className="truncate font-medium">{im.legenda ?? "Micrografia"}</span><span className="ml-auto flex shrink-0 gap-1">{im.pontos.length > 0 && <span className="tag tag-accent">{im.pontos.length} ponto{im.pontos.length > 1 ? "s" : ""}</span>}<SeloTipo tipo={im.tipo} /></span></div>
                    <div className="truncate text-[var(--color-neutral-600)]">{condicoes(im) || "—"}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {pontos.length > 0 && (
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h3 className="m-0 text-[14px] font-bold text-[var(--color-blue-800)]">EDS</h3>
              {pontos.length > 1 && (
                <select className="input max-w-[240px]" value={pontoSel ?? ""} onChange={(e) => setPonto(e.target.value)} aria-label="Ponto do EDS">
                  {pontos.map((pt) => <option key={pt} value={pt}>{pt}</option>)}
                </select>
              )}
              {dicas.map((d) => <span key={d} className="tag tag-blue">{d}</span>)}
              {razao != null && <span className="text-[13px] text-[var(--color-neutral-700)]">Mg/(Ca+Mg) = <strong>{fmt(razao, 2)}</strong></span>}
            </div>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {barras.length > 0 ? (
                <ResponsiveContainer width="100%" height={Math.max(160, 28 * barras.length + 50)}>
                  <BarChart data={barras} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }}>
                    <CartesianGrid stroke="var(--grafico-grade)" horizontal={false} />
                    <XAxis type="number" tickFormatter={(v: number) => `${fmt(v, 0)}%`} tick={{ fontSize: 11, fill: "var(--grafico-texto)" }}
                      label={{ value: "% atômico", position: "insideBottomRight", offset: -2, fontSize: 11, fill: "var(--grafico-texto)" }} />
                    <YAxis type="category" dataKey="elemento" width={40} tick={{ fontSize: 12, fill: "var(--grafico-texto)" }} />
                    <Tooltip formatter={(v) => `${fmt(Number(v), 2)}%`} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                    <Bar dataKey="pct" name="% atômico" fill={COR_EDS} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="m-0 text-[13px] text-[var(--color-neutral-600)]">Sem % atômico neste ponto.</p>}
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>Elemento</th><th>Linha</th><th className="text-right">% massa</th><th className="text-right">± σ</th><th className="text-right">% atômico</th></tr></thead>
                  <tbody>
                    {elementos.map((e, i) => (
                      <tr key={i}>
                        <td className="font-medium">{e.elemento}</td><td>{e.linha ?? "—"}</td>
                        <td className="text-right tabular-nums">{fmt(e.pct_massa, 2)}</td>
                        <td className="text-right tabular-nums">{fmt(e.sigma_pct_massa, 2)}</td>
                        <td className="text-right tabular-nums">{fmt(e.pct_atomico, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {avisos.map((a) => (
          <div key={a} className="aviso aviso-info">
            <strong>DRX × EDS:</strong> {a}
          </div>
        ))}
      </div>

      {ampliada && (
        <div className="modal-fundo animate-fade-in" onClick={() => { if (!edicao) abrir(null); }} role="dialog" aria-label="Micrografia ampliada">
          <div className={`cartao relative w-full overflow-hidden ${pontosDaFoto.length || edicao ? "max-w-7xl" : "max-w-5xl"}`} onClick={(e) => e.stopPropagation()}>
            <div className="cartao-topo">
              <div><h2>{ampliada.legenda ?? "Micrografia"} <SeloTipo tipo={ampliada.tipo} /></h2><p>{condicoes(ampliada) || "condições não informadas"}
                {ampliada.url_original && <> · <a href={ampliada.url_original} target="_blank" rel="noreferrer" download>baixar TIFF original</a></>}</p></div>
              <div className="flex shrink-0 items-center gap-2">
                {podeMarcar(ampliada) && !edicao && (
                  <button type="button" className="btn btn-secondary" onClick={() => { setEdicao(ampliada.pontos); setAtivo(null); }}>
                    <MapPin size={14} /> {ampliada.pontos.length ? "Ajustar pontos na foto" : "Marcar pontos na foto"}
                  </button>
                )}
                {edicao && (
                  <>
                    <span className="text-[12px] text-[var(--color-neutral-600)]">{edicao.filter((q) => pontos.includes(q.ponto)).length} de {pontos.length} pontos marcados</span>
                    <button type="button" className="btn btn-secondary" disabled={salvando} onClick={() => { setEdicao(null); setErroPontos(null); }}>Cancelar</button>
                    <button type="button" className="btn btn-primary" disabled={salvando} onClick={() => void salvarPontos()}>{salvando ? "Salvando…" : "Salvar posições"}</button>
                  </>
                )}
                <button type="button" className="btn-icone" title="Fechar" onClick={() => abrir(null)} disabled={salvando}><X size={16} /></button>
              </div>
            </div>
            {erroPontos && <div className="px-6 pt-3"><Aviso tipo="erro">{erroPontos}</Aviso></div>}
            {ampliada.url && (pontosDaFoto.length > 0 || edicao) ? (
              <div className="grid max-h-[82vh] grid-cols-1 items-start gap-5 overflow-y-auto p-5 lg:grid-cols-[minmax(0,1fr)_330px]">
                <MicrografiaComPontos src={ampliada.url} alt={ampliada.legenda ?? "micrografia"} pontos={pontosDaFoto} espectros={espectros}
                  editavel={!!edicao} onChange={setEdicao} ativo={ativo} onAtivo={setAtivo} />
                <TabelaPontosEds espectros={espectros} ativo={ativo} onAtivo={setAtivo} marcados={new Set(pontosDaFoto.map((q) => q.ponto))} />
              </div>
            ) : ampliada.url && <img src={ampliada.url} alt={ampliada.legenda ?? "micrografia"} className="block max-h-[78vh] w-full bg-black object-contain" />}
          </div>
        </div>
      )}
    </div>
  );
}

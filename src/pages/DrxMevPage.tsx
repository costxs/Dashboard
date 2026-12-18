// DRX / MEV (só leitura): todas as análises de DRX e MEV, vinculadas ou não a uma amostra do banco (view v_analises_drx_mev).
// Abrir uma linha mostra a mesma visualização da aba DRX ou MEV da ficha da amostra; análise fora do banco abre pelo id.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Atom, ExternalLink, Microscope } from "lucide-react";
import { Aviso, CabecalhoPagina, Carregando, Cartao } from "../components/ui/base";
import { DrxDaAmostra } from "../components/analises/DrxDaAmostra";
import { MevDaAmostra } from "../components/analises/MevDaAmostra";
import { useConsulta } from "../hooks/useConsulta";
import { listarAnalisesDrxMev, type AnaliseDrxMevV } from "../servicos/drxmev";
import { useContexto } from "../store/useContexto";
import { fmtData } from "../utils/formatacao";

type Ensaio = "todos" | "drx" | "mev";
type Vinculo = "todas" | "vinculadas" | "sem";

const SeloForaDoBanco = () => (
  <span className="tag tag-neutral ml-1.5 align-middle" title="Análise sem amostra do banco: só o nome como veio no relatório">fora do banco</span>
);

export function DrxMevPage() {
  const empresaSigla = useContexto((s) => s.empresaSigla);
  const projetoId = useContexto((s) => s.projetoId);
  const noLcpetro = (empresaSigla ?? "").trim().toUpperCase() === "LCPETRO";
  const filtroProjeto = noLcpetro ? null : projetoId;
  const lista = useConsulta(() => listarAnalisesDrxMev(filtroProjeto), [filtroProjeto]);
  const [ensaio, setEnsaio] = useState<Ensaio>("todos");
  const [vinculo, setVinculo] = useState<Vinculo>("todas");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<AnaliseDrxMevV | null>(null);

  const linhas = useMemo(() => (lista.dados ?? []).filter((l) =>
    (ensaio === "todos" || l.ensaio === ensaio)
    && (vinculo === "todas" || (vinculo === "vinculadas") === l.vinculada)
    && (!busca.trim() || `${l.amostra ?? ""} ${l.resumo ?? ""}`.toLowerCase().includes(busca.trim().toLowerCase()))), [lista.dados, ensaio, vinculo, busca]);
  const mesma = (a: AnaliseDrxMevV, b: AnaliseDrxMevV | null) => !!b && a.ensaio === b.ensaio && a.id === b.id;

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <CabecalhoPagina selo="LC PETRO" titulo="DRX / MEV"
        subtitulo="Mineralogia por difração de raios X e microscopia eletrônica com EDS: todas as análises, inclusive as de amostras que não estão no banco." />

      <Cartao titulo="Análises" subtitulo={lista.dados ? `${linhas.length} de ${lista.dados.length} análise(s) · clique numa linha para ver` : undefined}
        acoes={
          <div className="flex flex-wrap gap-2">
            <select className="input !w-[130px] !py-1.5" value={ensaio} onChange={(e) => setEnsaio(e.target.value as Ensaio)} aria-label="Ensaio">
              <option value="todos">DRX e MEV</option><option value="drx">só DRX</option><option value="mev">só MEV</option>
            </select>
            <select className="input !w-[150px] !py-1.5" value={vinculo} onChange={(e) => setVinculo(e.target.value as Vinculo)} aria-label="Vínculo com o banco de amostras">
              <option value="todas">todas</option><option value="vinculadas">vinculadas</option><option value="sem">sem vínculo</option>
            </select>
            <input className="input !w-[220px] !py-1.5" placeholder="Filtrar por amostra ou mineral" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Filtrar" />
          </div>
        }>
        {lista.carregando && !lista.dados ? <Carregando texto="Carregando análises…" />
          : lista.erro ? <Aviso tipo="erro">{lista.erro}</Aviso>
          : !linhas.length ? <p className="m-0 py-6 text-center text-[13px] text-[var(--color-neutral-500)]">
              {lista.dados?.length ? "Nenhuma análise com esse filtro." : "Nenhuma análise de DRX ou MEV ainda."}</p>
          : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Ensaio</th><th>Amostra</th><th>Data</th><th>Momento</th><th>Resumo</th><th /></tr></thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={`${l.ensaio}-${l.id}`} className={`cursor-pointer ${mesma(l, aberta) ? "bg-[var(--color-blue-50)]" : ""}`}
                      onClick={() => setAberta((x) => (mesma(l, x) ? null : l))}>
                      <td>{l.ensaio === "drx"
                        ? <span className="inline-flex items-center gap-1.5"><Atom size={14} className="text-[var(--color-blue)]" /> DRX</span>
                        : <span className="inline-flex items-center gap-1.5"><Microscope size={14} className="text-[var(--color-blue)]" /> MEV</span>}</td>
                      <td className="font-semibold">{l.amostra ?? "—"}{!l.vinculada && <SeloForaDoBanco />}</td>
                      <td>{fmtData(l.data_ensaio)}</td>
                      <td>{l.momento ?? "—"}</td>
                      <td className="text-[13px]">{l.resumo || "—"}</td>
                      <td className="text-right" onClick={(e) => e.stopPropagation()}>
                        {l.vinculada && l.amostra_id && (
                          <Link to={`/amostras/${l.amostra_id}?aba=${l.ensaio}`} className="btn-icone" title="Abrir a ficha da amostra"><ExternalLink size={14} /></Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Cartao>

      {aberta && (
        <div>
          <h3 className="m-0 mb-3 text-[15px] font-bold text-[var(--color-blue-800)]">{aberta.amostra ?? "—"}{!aberta.vinculada && <SeloForaDoBanco />}</h3>
          {aberta.ensaio === "drx"
            ? <DrxDaAmostra key={`drx-${aberta.id}`} analiseId={aberta.id} />
            : <MevDaAmostra key={`mev-${aberta.id}`} analiseId={aberta.id} />}
        </div>
      )}
    </div>
  );
}

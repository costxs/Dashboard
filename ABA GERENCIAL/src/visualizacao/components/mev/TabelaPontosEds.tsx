// Tabela compacta do EDS (% atômico por ponto) que acompanha a MicrografiaComPontos: passar o mouse numa linha
// destaca a bolinha na foto, e vice-versa (mesmo ativo/onAtivo).
import type { EspectroDoPonto } from "./MicrografiaComPontos";

const fmt = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2).replace(".", ","));

export function TabelaPontosEds({ espectros, ativo, onAtivo, marcados, maxElementos = 6 }: {
  espectros: EspectroDoPonto[];
  ativo: string | null;
  onAtivo: (ponto: string | null) => void;
  /** pontos que já têm posição na foto (os outros aparecem em cinza) */
  marcados?: Set<string>;
  maxElementos?: number;
}) {
  // elementos com maior % atômico em algum ponto primeiro
  const maior = new Map<string, number>();
  for (const e of espectros) for (const x of e.elementos) maior.set(x.elemento, Math.max(maior.get(x.elemento) ?? 0, x.pct_atomico ?? 0));
  const colunas = [...maior.entries()].sort((a, b) => b[1] - a[1]).slice(0, maxElementos).map(([el]) => el);

  return (
    <div className="overflow-x-auto">
      <table className="table" style={{ fontVariantNumeric: "tabular-nums" }}>
        <thead>
          <tr><th>% atômico</th>{colunas.map((c) => <th key={c} className="text-right">{c}</th>)}</tr>
        </thead>
        <tbody>
          {espectros.map((e) => {
            const semPosicao = marcados && !marcados.has(e.rotulo);
            return (
              <tr key={e.rotulo} onMouseEnter={() => onAtivo(e.rotulo)} onMouseLeave={() => onAtivo(null)}
                style={{ background: ativo === e.rotulo ? "#fde8eb" : undefined, color: semPosicao ? "#7a8494" : undefined, cursor: "default" }}
                title={semPosicao ? "ainda sem posição na foto" : undefined}>
                <td className="font-semibold whitespace-nowrap">{e.rotulo}</td>
                {colunas.map((c) => <td key={c} className="text-right">{fmt(e.elementos.find((x) => x.elemento === c)?.pct_atomico)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

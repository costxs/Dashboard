// =============================================================================
// Micrografia com os pontos de EDS: passar o mouse (ou tocar) numa bolinha mostra a composição daquele ponto.
//
// • Modo leitura (dashboard): desenha as bolinhas nas posições gravadas (v_mev_pontos) e o cartão no hover.
// • Modo edição (gerencial, na importação): o relatório do AZtec traz os pontos só DESENHADOS na foto, sem a posição
//   como dado. Então a pessoa clica uma vez em cima de cada número da foto; o componente vai pedindo "Espectro 1",
//   "Espectro 2"… na ordem. Dá para arrastar uma bolinha para ajustar e tirar com o ×.
//
// As posições são relativas (0 a 1), então valem em qualquer tamanho de tela.
// Sem dependência além do React; estilos inline, para funcionar no gerencial e no dashboard.
// =============================================================================
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PE } from "react";
import { razaoMgCaMg, sugestaoMineral, type ElementoEds, type PontoNaImagem } from "./eds";

export interface EspectroDoPonto { rotulo: string; elementos: ElementoEds[] }

export interface MicrografiaComPontosProps {
  src: string;
  alt?: string;
  pontos: PontoNaImagem[];
  /** composição de cada ponto (rótulo igual ao de `pontos`) */
  espectros: EspectroDoPonto[];
  editavel?: boolean;
  onChange?: (pontos: PontoNaImagem[]) => void;
  /** ponto destacado de fora (ex.: linha da tabela de EDS com o mouse em cima) */
  ativo?: string | null;
  onAtivo?: (ponto: string | null) => void;
  /** cor das bolinhas (padrão: vermelho do LC PETRO) */
  cor?: string;
}

const numeroDoRotulo = (r: string) => /(\d+)(?:\s*\(\d+\))?\s*$/.exec(r)?.[1] ?? r.slice(0, 2);
const fmt = (v: number | null | undefined, casas = 1) => (v == null ? "—" : v.toFixed(casas).replace(".", ","));
const limitar = (v: number) => Math.min(1, Math.max(0, v));

export function MicrografiaComPontos({ src, alt, pontos, espectros, editavel = false, onChange, ativo, onAtivo, cor = "#c8102e" }: MicrografiaComPontosProps) {
  const caixa = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const porRotulo = useMemo(() => new Map(espectros.map((e) => [e.rotulo, e])), [espectros]);
  const faltam = espectros.map((e) => e.rotulo).filter((r) => !pontos.some((p) => p.ponto === r));
  const [marcando, setMarcando] = useState<string | null>(faltam[0] ?? null);
  useEffect(() => { if (!marcando || !faltam.includes(marcando)) setMarcando(faltam[0] ?? null); }, [faltam.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const destaque = ativo ?? hover;

  const posicao = (ev: { clientX: number; clientY: number }) => {
    const r = caixa.current!.getBoundingClientRect();
    return { x: limitar((ev.clientX - r.left) / r.width), y: limitar((ev.clientY - r.top) / r.height) };
  };
  const marcarAqui = (ev: PE<HTMLDivElement>) => {
    if (!editavel || !marcando || arrastando) return;
    const { x, y } = posicao(ev);
    onChange?.([...pontos, { ponto: marcando, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 }]);
  };
  const mover = (ev: PE<HTMLDivElement>) => {
    if (!arrastando) return;
    const { x, y } = posicao(ev);
    onChange?.(pontos.map((p) => (p.ponto === arrastando ? { ...p, x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 } : p)));
  };
  const entrar = (r: string | null) => { setHover(r); onAtivo?.(r); };

  return (
    <div style={{ display: "grid", gap: 8 }}>
      {editavel && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 13 }}>
          {faltam.length ? <span>Clique na foto em cima do número de cada ponto. Marcando agora:</span>
                         : <span>Todos os pontos marcados. Arraste uma bolinha para ajustar.</span>}
          {espectros.map((e) => {
            const feito = pontos.some((p) => p.ponto === e.rotulo);
            return (
              <button key={e.rotulo} type="button" disabled={feito} onClick={() => setMarcando(e.rotulo)}
                style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, cursor: feito ? "default" : "pointer",
                  border: `1px solid ${marcando === e.rotulo ? cor : "#c5cad3"}`, background: marcando === e.rotulo ? cor : feito ? "#eef1f5" : "#fff",
                  color: marcando === e.rotulo ? "#fff" : feito ? "#7a8494" : "#1d2433" }}>
                {feito ? "✓ " : ""}{e.rotulo}
              </button>
            );
          })}
          {pontos.length > 0 && (
            <button type="button" onClick={() => onChange?.([])} style={{ marginLeft: "auto", fontSize: 12, background: "none", border: "none", color: "#7a8494", cursor: "pointer", textDecoration: "underline" }}>
              limpar marcações
            </button>
          )}
        </div>
      )}

      <div ref={caixa} onPointerDown={marcarAqui} onPointerMove={mover} onPointerUp={() => setArrastando(null)} onPointerLeave={() => setArrastando(null)}
        style={{ position: "relative", width: "100%", lineHeight: 0, touchAction: arrastando ? "none" : "auto",
          cursor: editavel && marcando ? "crosshair" : "default", userSelect: "none" }}>
        <img src={src} alt={alt ?? "micrografia"} draggable={false} style={{ width: "100%", height: "auto", display: "block" }} />

        {pontos.map((p) => {
          const e = porRotulo.get(p.ponto);
          const on = destaque === p.ponto;
          const ehArea = p.largura != null && p.altura != null;
          const base: CSSProperties = ehArea
            ? { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.largura! * 100}%`, height: `${p.altura! * 100}%`, border: `2px solid ${cor}`, borderRadius: 2, background: on ? `${cor}33` : "transparent" }
            : { left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: on ? 26 : 22, height: on ? 26 : 22, transform: "translate(-50%, -50%)", borderRadius: "50%",
                background: cor, border: "2px solid #fff", boxShadow: "0 0 0 1px rgba(0,0,0,.45)", color: "#fff", fontSize: 11, fontWeight: 700,
                display: "grid", placeItems: "center", lineHeight: 1 };
          return (
            <div key={p.ponto} role="button" tabIndex={0}
              aria-label={`${p.ponto}: ${e ? resumo(e.elementos) : "sem composição"}`}
              onPointerEnter={() => entrar(p.ponto)} onPointerLeave={() => entrar(null)} onFocus={() => entrar(p.ponto)} onBlur={() => entrar(null)}
              onPointerDown={(ev) => { ev.stopPropagation(); if (editavel) { setArrastando(p.ponto); (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId); } else entrar(p.ponto); }}
              style={{ position: "absolute", zIndex: on ? 3 : 2, cursor: editavel ? "grab" : "pointer", transition: "width .1s, height .1s", ...base }}>
              {!ehArea && numeroDoRotulo(p.ponto)}
              {editavel && on && (
                <span onPointerDown={(ev) => { ev.stopPropagation(); onChange?.(pontos.filter((q) => q.ponto !== p.ponto)); }} title="tirar este ponto"
                  style={{ position: "absolute", top: -10, right: -10, width: 16, height: 16, borderRadius: "50%", background: "#1d2433", color: "#fff",
                    fontSize: 11, lineHeight: "16px", textAlign: "center", cursor: "pointer" }}>×</span>
              )}
            </div>
          );
        })}

        {destaque && !arrastando && (() => {
          const p = pontos.find((q) => q.ponto === destaque);
          const e = porRotulo.get(destaque);
          return p ? <Cartao p={p} e={e} cor={cor} /> : null;
        })()}
      </div>
    </div>
  );
}

function resumo(el: ElementoEds[]) {
  return [...el].sort((a, b) => (b.pct_atomico ?? 0) - (a.pct_atomico ?? 0)).slice(0, 4).map((x) => `${x.elemento} ${fmt(x.pct_atomico)}%`).join(", ");
}

function Cartao({ p, e, cor }: { p: PontoNaImagem; e?: EspectroDoPonto; cor: string }) {
  const direita = p.x < 0.6;          // abre para o lado com mais espaço
  const baixo = p.y < 0.5;
  const els = e ? [...e.elementos].sort((a, b) => (b.pct_atomico ?? 0) - (a.pct_atomico ?? 0)) : [];
  const r = e ? razaoMgCaMg(e.elementos) : null;
  const dicas = e ? sugestaoMineral(e.elementos) : [];
  return (
    <div role="tooltip" style={{
      position: "absolute", zIndex: 5, pointerEvents: "none", lineHeight: 1.35,
      left: direita ? `calc(${p.x * 100}% + 18px)` : undefined, right: direita ? undefined : `calc(${(1 - p.x) * 100}% + 18px)`,
      top: baixo ? `calc(${p.y * 100}% - 12px)` : undefined, bottom: baixo ? undefined : `calc(${(1 - p.y) * 100}% - 12px)`,
      minWidth: 210, maxWidth: 260, background: "#fff", color: "#1d2433", borderRadius: 8, padding: "10px 12px",
      boxShadow: "0 6px 24px rgba(15,23,42,.25)", border: `1px solid ${cor}`, fontSize: 12,
    }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, color: cor }}>{p.ponto}</div>
      {!e ? <div style={{ color: "#7a8494" }}>Este ponto não tem tabela de EDS.</div> : (
        <>
          <table style={{ width: "100%", borderCollapse: "collapse", fontVariantNumeric: "tabular-nums" }}>
            <thead><tr style={{ color: "#7a8494", fontSize: 11 }}>
              <th style={{ textAlign: "left", fontWeight: 600 }}>Elemento</th>
              <th style={{ textAlign: "right", fontWeight: 600 }}>% atômico</th>
              <th style={{ textAlign: "right", fontWeight: 600 }}>% massa</th>
            </tr></thead>
            <tbody>{els.map((x) => (
              <tr key={x.elemento}>
                <td>{x.elemento}</td>
                <td style={{ textAlign: "right" }}>{fmt(x.pct_atomico, 2)}</td>
                <td style={{ textAlign: "right" }}>{fmt(x.pct_massa, 2)}{x.sigma_pct_massa != null ? <span style={{ color: "#7a8494" }}> ±{fmt(x.sigma_pct_massa, 2)}</span> : null}</td>
              </tr>
            ))}</tbody>
          </table>
          {r != null && <div style={{ marginTop: 6 }}>Mg/(Ca+Mg) = <b>{fmt(r, 2)}</b></div>}
          {dicas.map((d) => <div key={d} style={{ marginTop: 4, padding: "2px 6px", background: "#eef3fb", borderRadius: 4 }}>{d}</div>)}
        </>
      )}
    </div>
  );
}

export default MicrografiaComPontos;

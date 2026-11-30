"""Acidificação (equipamento JBV): a mesma pasta de trabalho e os mesmos gráficos que o laboratório monta no Origin.

Planilha gerada (mesmos nomes de aba do laboratório; colunas no formato do Origin, com as linhas
"long name / units / comments / fx" e os dados a partir da linha 5):
  0- Initial Data                  amostra, sistema ácido, vazão, D, L, φ, volume morto e as FÓRMULAS de
                                   volume poroso, área e velocidade intersticial
  1 - Water Injection - Before ac  Time × DP de cada fase antes do ácido (ex.: KCl 2% 2.0 ml/min)
  2 - Acidizing                    Time · Volume injetado Total · Injected Volume · Pore Volume (PV) · DP (com fórmulas)
  3 - Experiment general View      Time · Flow rate · Back pressure · Confining pressure
  4 - Temperature                  Time · Temperature (estufa)
  5 - Water Injection - After aci  Time × DP de cada fase depois do ácido (ex.: UW 2.0 ml/min (after))
  Gráficos                         os 3 gráficos abaixo

Gráficos (padrão Origin):
  geral  Graph 0 — ΔP × tempo, cada fase numa cor, e a vazão tracejada no eixo da direita
  pv     Graph 3 — ΔP × PV do ácido; PV = (Q·(t − t₀)/60 − volume morto)/VP, linha tracejada em PV = 0 ("Dead Volume")
  apos   Graph 4 — ΔP × tempo das fases depois do ácido (escala ajustada)

As fases normalmente vêm do gerencial (o mesmo tratamento que a pessoa conferiu na tela). Se não vierem,
são detectadas aqui pela garrafa cujo "Volume atual" está caindo + a vazão.
"""
from __future__ import annotations

import hashlib
import io
import math
from typing import Literal, Optional

import matplotlib.pyplot as plt
from openpyxl import Workbook
from openpyxl.drawing.image import Image as XlImage
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pydantic import BaseModel, Field, field_validator

from .estilo import acabamento, estilo_origin
from .planilha_etapas import AZUL, chave, ler_tabela_leituras

CORES_PRE = ["#0000FF", "#000080", "#008080"]
COR_ACIDO = "#FF0000"
CORES_POS = ["#000000", "#00FF00", "#FF00FF", "#1F77B4", "#808000", "#800080"]   # como no Origin do laboratório
COR_VAZAO = "#FF8000"


class FaseAcid(BaseModel):
    ordem: int
    papel: Literal["pre_fluxo", "acido", "pos_fluxo", "outro"]
    q: float
    t_inicio: float
    t_fim: float
    fluido: Optional[str] = None
    legenda: Optional[str] = None        # padrão: "KCl 2% 2.0 ml/min", "BLEND @2 ml/min", "AUP 2.0 ml/min (after)"
    cor: Optional[str] = None
    garrafa: Optional[int] = None        # garrafa (JBV) ou acumulador (DCI) da fase; vazio = o serviço descobre


class ConfigAcid(BaseModel):
    formato: Literal["png", "svg", "pdf"] = "png"
    dpi: int = Field(300, ge=72, le=1200)
    fonte: str = "Arial"
    tamanho_fonte: float = Field(12, ge=6, le=40)
    espessura_linha: float = Field(2.0, gt=0, le=8)
    mostrar_pvbt: bool = True
    mostrar_vazao: Optional[bool] = None          # Graph 0: vazão no eixo da direita (padrão: sim no JBV, não no DCI — como o laboratório)
    titulo: Optional[str] = None                  # padrão no DCI: "<amostra> - Acidizing"
    largura_cm: Optional[float] = None
    altura_cm: Optional[float] = None
    dp_max: Optional[float] = Field(None, gt=0)   # limite superior do ΔP (psi); vazio = ajusta aos dados
    dp_min: float = 0.0                           # limite inferior do ΔP (psi)
    cor_vazao: Optional[str] = None               # Graph 0: cor da vazão tracejada (padrão laranja)
    mostrar_legenda: bool = True
    # posição da caixa da legenda arrastada na tela, por gráfico: canto de CIMA À ESQUERDA, em fração dos eixos
    # (0,0 = canto de baixo à esquerda da área dos dados; 1,1 = de cima à direita). Vazio = posição automática.
    legenda_pos: dict[Literal["geral", "pv", "apos"], tuple[float, float]] = {}

    @field_validator("legenda_pos", mode="before")
    @classmethod
    def _legenda_pos_valida(cls, v):
        # posições fora da figura (arraste errado) voltam ao automático em vez de recusar o pedido
        if not isinstance(v, dict):
            return {}
        return {k: xy for k, xy in v.items() if k in ("geral", "pv", "apos") and isinstance(xy, (list, tuple)) and len(xy) == 2
                and all(isinstance(n, (int, float)) and -1 <= n <= 2 for n in xy)}


class PedidoAcid(BaseModel):
    amostra: Optional[str] = None
    sistema_acido: Optional[str] = None
    comprimento_cm: float = Field(gt=0)
    diametro_cm: float = Field(gt=0)
    porosidade_pct: float = Field(gt=0, lt=100)
    volume_morto_cm3: float = Field(0, ge=0)
    temperatura_rotulo: Optional[str] = None   # ex.: "T40" (vai na legenda do ácido, como no laboratório)
    aba: Optional[str] = None                   # aba que o gerencial leu (a mesma da tela)
    volume_poroso_cm3: Optional[float] = Field(None, gt=0)   # VP já calculado (gráficos do que foi gravado); senão, das dimensões
    fonte_volume: Optional[str] = None          # 'vazao' (Q·Δt, padrão JBV) | 'garrafa' (queda do acumulador, padrão DCI)
    houve_breakthrough: Optional[bool] = None   # o gerencial manda o que a pessoa confirmou; vazio = o serviço confere
    # PV do breakthrough pelo critério escolhido no tratamento; vazio = fim do ácido (padrão do laboratório)
    pvbt: Optional[float] = None
    dp_dci: Literal["auto", "total", "dp1_dp2", "pp_diff"] = "auto"   # só DCI: auto (DPB Diff. se um transdutor saturar) | total | dp1_dp2 | pp_diff
    equipamento: Optional[Literal["JBV", "DCI"]] = None
    leituras: Optional[list[tuple[float, float, Optional[float]]]] = None   # (tempo_s, q, dp) já lidos no navegador
    fases: list[FaseAcid] = []
    config: ConfigAcid = ConfigAcid()

    @field_validator("volume_morto_cm3", mode="before")
    @classmethod
    def _morto_vazio_e_zero(cls, v):
        # campo em branco no gerencial chega como null: sem volume morto = 0
        return 0 if v is None or v == "" else v


# --------------------------------------------------------------------------- leitura
class Dados:
    # o arquivo do DCI é convertido para o formato do JBV (graficos/leitor.py); estes dois campos dizem de onde veio
    equipamento = "JBV"
    nome_garrafa = "garrafa"       # no DCI, "acumulador"
    # o tempo do DCI nasce em horas: o serviço calcula em segundos, mas mostra (gráficos e planilhas) na unidade do equipamento
    div_t = 1.0                    # segundos por unidade mostrada (DCI: 3600)
    rot_t = "s"

    def __init__(self, conteudo: bytes, aba: str | None = None, dp_dci: str = "auto"):
        self.aba, self.meta, cab, linhas = ler_tabela_leituras(conteudo, aba, dp_dci)
        if self.meta.get("Equipamento") == "DCI":
            self.equipamento, self.nome_garrafa = "DCI", "acumulador"
            self.div_t, self.rot_t = 3600.0, "h"
        self.ks = [chave(v) for v in cab]
        i_t = self.ks.index("tempo s")
        self.linhas = [l for l in linhas if l and isinstance(l[i_t], (int, float))]
        sel = self._col(lambda k: k.startswith("selecao do holder"))
        h2 = sel >= 0 and sum("2" in str(l[sel] or "") for l in self.linhas) > sum("1" in str(l[sel] or "") for l in self.linhas)
        h = "h2" if h2 else "h1"
        self.c = {
            "t": i_t, "q": self._col(lambda k: k.startswith("q cm")), "dp": self._col(lambda k: k == f"dp{h} psi"),
            "pb": self._col(lambda k: k == f"pb{h} psi"), "pc": self._col(lambda k: k == "pc psi"),
            "temp": self._col(lambda k: k.startswith("t estufa")),
        }
        if self.c["dp"] < 0 or self.c["q"] < 0:
            raise ValueError(f"colunas dP{h.upper()} (psi) e Q (cm³/min) não encontradas")
        self.garrafas = {}
        for j, k in enumerate(self.ks):
            if k.startswith("volume atual g"):
                n = int("".join(ch for ch in k.split("volume atual g")[1] if ch.isdigit())[:1])
                nome = self._col(lambda x, n=n: x == f"nome g{n}")
                self.garrafas[n] = (j, nome)

    @classmethod
    def de_leituras(cls, leituras: list[tuple[float, float, Optional[float]]], equipamento: Optional[str] = None) -> "Dados":
        """Monta Dados diretamente das leituras (t_s, q, dp) já extraídas no navegador, sem reabrir o .xlsx."""
        obj = cls.__new__(cls)
        obj.aba, obj.meta, obj.ks, obj.garrafas = "dados da tela", {}, [], {}
        if equipamento == "DCI":
            obj.equipamento, obj.nome_garrafa = "DCI", "acumulador"
            obj.div_t, obj.rot_t = 3600.0, "h"
        else:
            obj.equipamento, obj.nome_garrafa = "JBV", "garrafa"
            obj.div_t, obj.rot_t = 1.0, "s"
        obj.c = {"t": 0, "q": 1, "dp": 2, "pb": -1, "pc": -1, "temp": -1}
        obj.linhas = [(float(t), float(q), float(dp) if dp is not None else None) for t, q, dp in leituras]
        return obj

    def _col(self, f) -> int:
        return next((j for j, k in enumerate(self.ks) if f(k)), -1)

    def tx(self, l) -> float:
        """Tempo na unidade do equipamento (DCI: horas; JBV: segundos), como o Origin do laboratório."""
        return l[self.c["t"]] / self.div_t

    def volume_garrafa(self, l, g) -> Optional[float]:
        j = self.garrafas.get(g, (-1, -1))[0]
        x = l[j] if j is not None and j >= 0 else None
        return x if isinstance(x, (int, float)) else None

    def garrafa_da_fase(self, f: "FaseAcid") -> Optional[int]:
        """Garrafa/acumulador da fase: o informado ou o que mais caiu de volume dentro dela."""
        if f.garrafa:
            return f.garrafa
        jan = self.janela(f)
        melhor, dv = None, 0.0
        for g in self.garrafas:
            a, b = (self.volume_garrafa(jan[0], g), self.volume_garrafa(jan[-1], g)) if jan else (None, None)
            if a is not None and b is not None and a - b > dv:
                melhor, dv = g, a - b
        return melhor

    def v(self, l, nome):
        j = self.c[nome]
        x = l[j] if j >= 0 else None
        return x if isinstance(x, (int, float)) else None

    def janela(self, f: FaseAcid):
        # folga de 1 ms: os tempos vêm do mesmo arquivo, mas passam por JSON no caminho
        return [l for l in self.linhas if f.t_inicio - 1e-3 <= l[self.c["t"]] <= f.t_fim + 1e-3]

    def exigir_pontos(self, f: FaseAcid):
        """Erro claro quando a fase pedida não tem leituras no arquivo lido aqui (aba ou tempos diferentes da tela)."""
        if self.janela(f):
            return
        ts = [l[self.c["t"]] for l in self.linhas]
        lido = f"{ts[0]:g} a {ts[-1]:g} s, {len(ts)} leituras" if ts else "nenhuma leitura com tempo numérico"
        raise ValueError(f"a fase de ácido ({f.t_inicio:g} a {f.t_fim:g} s) não tem leituras no arquivo lido pelo serviço "
                         f"(aba '{self.aba}': {lido}). Confira se a aba e o arquivo são os mesmos da tela")


def detectar_fases(d: Dados, lim: float = 0.005, tol: Optional[float] = None, min_pontos: Optional[int] = None) -> list[FaseAcid]:
    """Garrafa (JBV) ou acumulador (DCI) cujo 'Volume atual' caiu + vazão. Papel: o ácido é a fase de maior queda de ΔP.
    No DCI a vazão tem ruído (usa a mediana móvel) e, em vazão baixa, o volume muda pouco entre duas leituras
    (olha algumas leituras para trás); as fases precisam de mais leituras."""
    dci = d.equipamento == "DCI"
    tol = tol if tol is not None else (0.10 if dci else 0.02)
    min_pontos = min_pontos if min_pontos is not None else (30 if dci else 3)
    ls, blocos = d.linhas, []
    qraw = [d.v(l, "q") or 0 for l in ls]
    h = 7 if dci else 0
    qs = [sorted(qraw[max(0, i - h):i + h + 1])[len(qraw[max(0, i - h):i + h + 1]) // 2] for i in range(len(ls))]
    zero = 0.02 if dci else 0
    voltas = (1, 5, 20, 60) if dci else (1,)
    for i in range(1, len(ls)):
        q = qs[i]
        if q <= zero:
            continue
        g_at = None
        for volta in voltas:
            a_l, dv = ls[max(0, i - volta)], lim
            for g, (j, _) in d.garrafas.items():
                a, b = a_l[j], ls[i][j]
                if isinstance(a, (int, float)) and isinstance(b, (int, float)) and a - b > dv:
                    g_at, dv = g, a - b
            if g_at is not None:
                break
        if g_at is None and blocos and blocos[-1]["i1"] == i - 1:
            g_at = blocos[-1]["g"]
        if g_at is None:
            continue
        u = blocos[-1] if blocos else None
        if u and u["g"] == g_at and u["i1"] == i - 1 and abs(q - u["q"]) <= tol * u["q"]:
            u["i1"] = i
        else:
            blocos.append({"g": g_at, "q": q, "i0": i, "i1": i})
    blocos = [b for b in blocos if b["i1"] - b["i0"] + 1 >= min_pontos]
    for b in blocos:                            # vazão nominal = mediana da fase
        v = sorted(qs[b["i0"]:b["i1"] + 1])
        b["q"] = round(v[len(v) // 2], 3 if v[len(v) // 2] < 1 else 2)   # sem o ruído do medidor (0,500319 -> 0,5)
    fases = []
    for k, b in enumerate(blocos):
        j_nome = d.garrafas[b["g"]][1]
        nome = next((ls[i][j_nome] for i in range(b["i0"], b["i1"] + 1) if j_nome >= 0 and ls[i][j_nome]), None) or f"{d.nome_garrafa.capitalize()} {b['g']}"
        dps = [d.v(ls[i], "dp") for i in range(b["i0"], b["i1"] + 1)]
        dps = [x for x in dps if x is not None]
        n = max(1, min(5, len(dps) // 3))
        queda = (sorted(dps[:n])[n // 2] / max(sorted(dps[-n:])[n // 2], 1e-9)) if dps else 1
        fases.append((queda, FaseAcid(ordem=k + 1, papel="outro", q=b["q"], fluido=str(nome),
                                      t_inicio=ls[b["i0"]][d.c["t"]], t_fim=ls[b["i1"]][d.c["t"]])))
    acido = max(fases, key=lambda x: x[0]) if fases else None
    if acido and acido[0] > 1.5:
        for _, f in fases:
            f.papel = "pre_fluxo" if f.ordem < acido[1].ordem else ("acido" if f.ordem == acido[1].ordem else "pos_fluxo")
    return [f for _, f in fases]


def _q_txt(q: float) -> str:
    return f"{q:.1f}" if q >= 0.95 else f"{q:.3g}"     # 2.0 · 3.0 · 0.081


def _legenda(f: FaseAcid, temp: Optional[str]) -> str:
    if f.legenda:
        return f.legenda
    nome = f.fluido or "?"
    if f.papel == "acido":
        return f"{nome} @{f.q:g} ml/min" + (f" {temp}" if temp else "")
    return f"{nome} {_q_txt(f.q)} ml/min" + (" (after)" if f.papel == "pos_fluxo" else "")


def avaliar_breakthrough(d: "Dados", fases: list[FaseAcid]) -> tuple[Optional[bool], Optional[float]]:
    """Compara o ΔP com o fluido de antes e de depois do ácido, na MESMA vazão (a mesma regra do gerencial).
    depois/antes < 0,5 → abriu caminho (breakthrough); ≥ 0,8 → não abriu; entre os dois → incerto (None)."""
    fa = next((f for f in fases if f.papel == "acido"), None)
    if not fa:
        return None, None
    mesma = lambda f: abs(f.q - fa.q) <= 0.1 * fa.q  # noqa: E731
    antes = next((f for f in sorted(fases, key=lambda x: -x.ordem) if f.ordem < fa.ordem and mesma(f)), None)
    depois = next((f for f in sorted(fases, key=lambda x: x.ordem) if f.ordem > fa.ordem and mesma(f)), None)
    if not antes or not depois:
        return None, None
    va = [x for x in (d.v(l, "dp") for l in d.janela(antes)) if x is not None]
    vd = sorted(x for x in (d.v(l, "dp") for l in d.janela(depois)) if x is not None)
    if not va or not vd:
        return None, None
    fim = sorted(va[int(len(va) * 0.8):])
    a, b = fim[len(fim) // 2], vd[len(vd) // 2]
    if a <= 0:
        return None, None
    r = b / a
    return (True if r < 0.5 else False if r >= 0.8 else None), r


def _cores(fases: list[FaseAcid]) -> dict[int, str]:
    c, ip, io_ = {}, 0, 0
    for f in sorted(fases, key=lambda x: x.ordem):
        if f.cor:
            c[f.ordem] = f.cor
        elif f.papel == "acido":
            c[f.ordem] = COR_ACIDO
        elif f.papel == "pos_fluxo":
            c[f.ordem] = CORES_POS[io_ % len(CORES_POS)]; io_ += 1
        else:
            c[f.ordem] = CORES_PRE[ip % len(CORES_PRE)]; ip += 1
    return c


# --------------------------------------------------------------------------- cálculos
def geometria(p: PedidoAcid, d: Optional["Dados"] = None) -> dict:
    """VP: o informado pelo gerencial > (DCI) o do cabeçalho do equipamento > π·D²/4·L·φ.
    A porosidade devolvida é a que reproduz esse VP, para as fórmulas da planilha darem o mesmo número."""
    a = math.pi * p.diametro_cm ** 2 / 4
    vp = p.volume_poroso_cm3
    if not vp and d is not None and d.equipamento == "DCI":
        try:
            vp = float(d.meta.get("Volume poroso (ml)") or 0) or None
        except ValueError:
            vp = None
    if not vp:
        vp = a * p.comprimento_cm * p.porosidade_pct / 100
    return {"area": a, "phi": vp / (a * p.comprimento_cm), "vp": vp}


def _por_garrafa(d: "Dados", p: PedidoAcid) -> bool:
    return (p.fonte_volume or ("garrafa" if d.equipamento == "DCI" else "vazao")) == "garrafa"


def serie_acido(d: Dados, f: FaseAcid, p: PedidoAcid) -> list[tuple[float, float, float, float, float]]:
    """(tempo, volume total, volume injetado, PV, ΔP) — igual à aba '2 - Acidizing' do Origin.
    JBV: volume = Q·(t − t₀).  DCI: volume = volume do acumulador no início − volume agora (como o laboratório)."""
    g = geometria(p, d)
    jan = d.janela(f)
    if not jan:
        return []
    t0 = jan[0][d.c["t"]]
    gar = d.garrafa_da_fase(f) if _por_garrafa(d, p) else None
    v0 = d.volume_garrafa(jan[0], gar) if gar else None
    morto = p.volume_morto_cm3 or 0.0
    vp = g["vp"] if g["vp"] > 0 else 1.0
    out = []
    for l in jan:
        t = l[d.c["t"]]
        va = d.volume_garrafa(l, gar) if gar else None
        vt = (v0 - va) if (v0 is not None and va is not None) else f.q * (t - t0) / 60
        vi = vt - morto
        out.append((t, vt, vi, vi / vp, d.v(l, "dp")))
    return out


def indice_pvbt(s: list, alvo: Optional[float]) -> int:
    """Linha da série do ácido no breakthrough: a 1ª com PV >= alvo; sem alvo, a última (fim do ácido)."""
    if alvo is None or not s:
        return len(s) - 1
    for i, x in enumerate(s):
        if x[3] >= alvo - 1e-9:
            return i
    return len(s) - 1


def pvbt_antes_do_fim(s: list, alvo: Optional[float]) -> bool:
    """O critério escolhido deu um PVbt antes do fim do ácido (o gráfico precisa marcar onde ele fica)."""
    return alvo is not None and bool(s) and alvo < s[-1][3] - 1e-6


# --------------------------------------------------------------------------- gráficos
def limites_dp(dps: list[float], vazao: bool, dp_min: float = 0.0, dp_max: Optional[float] = None) -> tuple[float, float]:
    """Eixo do ΔP do gráfico geral. Inclui o zero e os valores NEGATIVOS (depois do breakthrough o ΔP pode ficar
    abaixo de zero pelo zero do transdutor, ~−18 psi no DCI): antes o eixo começava em 0 e escondia as fases de depois."""
    lo_dados, hi_dados = min(min(dps, default=0), 0), max(dps, default=1.0)
    span = (hi_dados - lo_dados) or 1.0
    lo = dp_min if dp_min else (lo_dados - 0.07 * span if lo_dados < 0 else 0.0)
    hi = dp_max or ((hi_dados * 1.9) if vazao and hi_dados > 0 else hi_dados + 0.08 * span)
    return lo, (hi if hi > lo else lo + 1.0)


def _fmt(v, casas=2):
    return f"{v:.{casas}f}".replace(".", ",")


def _eixos_virgula(ax, casas_x=2, casas_y=2):
    ax.xaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: _fmt(v, casas_x)))
    ax.yaxis.set_major_formatter(plt.FuncFormatter(lambda v, _: _fmt(v, casas_y)))


def _eixo_x_tempo(ax, marcas=6):
    """Eixo do tempo legível: no máximo ~`marcas` marcas e só as casas que o passo pede
    (2000, 2200… em vez de 2000,00, 2200,00…, que se sobrepunham)."""
    from matplotlib.ticker import MaxNLocator
    loc = MaxNLocator(nbins=marcas, steps=[1, 2, 2.5, 5, 10])
    ax.xaxis.set_major_locator(loc)

    def rotulo(v, _):
        tk = ax.get_xticks()
        passo = abs(tk[1] - tk[0]) if len(tk) > 1 else 1.0
        casas = next((c for c in range(4) if abs(round(passo, c) - passo) <= 1e-9 * max(1.0, passo)), 3)
        return _fmt(v, casas)
    ax.xaxis.set_major_formatter(plt.FuncFormatter(rotulo))


_CACHE_DADOS: dict[tuple[str, str, str], Dados] = {}


def _obter_dados(conteudo: bytes, aba: str | None = None, dp_dci: str = "auto") -> Dados:
    chave_cache = (hashlib.sha1(conteudo).hexdigest(), aba or "", dp_dci)
    if chave_cache in _CACHE_DADOS:
        return _CACHE_DADOS[chave_cache]
    d = Dados(conteudo, aba, dp_dci)
    if len(_CACHE_DADOS) >= 8:
        _CACHE_DADOS.pop(next(iter(_CACHE_DADOS)))
    _CACHE_DADOS[chave_cache] = d
    return d


def grafico(conteudo: bytes, p: PedidoAcid, qual: Literal["geral", "pv", "apos"]) -> tuple[bytes, str]:
    img, tipo, _ = grafico_com_layout(conteudo, p, qual)
    return img, tipo


def grafico_com_layout(conteudo: bytes, p: PedidoAcid, qual: Literal["geral", "pv", "apos"]) -> tuple[bytes, str, dict]:
    """O gráfico e onde ficaram os eixos e a legenda na imagem (para a tela arrastar a legenda por cima)."""
    d = Dados.de_leituras(p.leituras, p.equipamento) if p.leituras else _obter_dados(conteudo, p.aba, p.dp_dci)
    fases = sorted(p.fases or detectar_fases(d), key=lambda x: x.ordem)
    layout: dict = {}
    img, tipo = _grafico(d, fases, p, qual, p.config.formato, p.config.dpi, layout)
    return img, tipo, layout


def config_salva(cfg: Optional[dict], fases: list[FaseAcid], formato: str = "png", dpi: int = 150) -> tuple[ConfigAcid, list[FaseAcid]]:
    """config_graficos gravada pelo gerencial (analise_coreflooding) -> ConfigAcid e as fases com a cor e a legenda escolhidas.
    Sem configuração gravada, o padrão do Origin. Campos estranhos ou inválidos são ignorados (o gráfico sai do mesmo jeito)."""
    c = cfg if isinstance(cfg, dict) and cfg.get("versao") == 1 else {}
    campos = {k: c[k] for k in ("fonte", "tamanho_fonte", "espessura_linha", "mostrar_vazao", "cor_vazao", "dp_max",
                                "mostrar_legenda", "legenda_pos") if c.get(k) is not None}
    if isinstance(c.get("dp_min"), (int, float)):
        campos["dp_min"] = c["dp_min"]
    try:
        conf = ConfigAcid(formato=formato, dpi=dpi, mostrar_pvbt=False, **campos)
    except ValueError:
        conf = ConfigAcid(formato=formato, dpi=dpi, mostrar_pvbt=False)
    por_fase = c.get("fases") if isinstance(c.get("fases"), dict) else {}
    novas = []
    for f in fases:
        e = por_fase.get(str(f.ordem)) or {}
        cor = e.get("cor") if isinstance(e.get("cor"), str) and e["cor"].startswith("#") else None
        leg = e.get("legenda").strip() if isinstance(e.get("legenda"), str) and e["legenda"].strip() else None
        novas.append(f.model_copy(update={"cor": cor or f.cor, "legenda": leg or f.legenda}))
    return conf, novas


def _legenda_em(ax, cfg: ConfigAcid, qual: str, *args, loc: str = "best", **kw):
    """Legenda com moldura preta (Origin); na posição arrastada na tela, se houver."""
    if not cfg.mostrar_legenda:
        return None
    pos = cfg.legenda_pos.get(qual)  # type: ignore[call-overload]
    if pos:
        kw.update(loc="upper left", bbox_to_anchor=tuple(pos), bbox_transform=ax.transAxes, borderaxespad=0)
    else:
        kw["loc"] = loc
    return ax.legend(*args, frameon=True, edgecolor="black", fancybox=False, **kw)


def _grafico(d: Dados, fases: list[FaseAcid], p: PedidoAcid, qual: str, formato: str, dpi: int,
             layout: Optional[dict] = None) -> tuple[bytes, str]:
    cfg = p.config
    cores = _cores(fases)
    lw = cfg.espessura_linha
    leg = None
    with estilo_origin(cfg.fonte, cfg.tamanho_fonte, 1.5, True):
        if qual == "geral":
            dci = d.equipamento == "DCI"
            vazao = cfg.mostrar_vazao if cfg.mostrar_vazao is not None else not dci
            larg = cfg.largura_cm or (16 if dci else 30)
            alt = cfg.altura_cm or (12.5 if dci else 10)
            fig, ax = plt.subplots(figsize=(larg / 2.54, alt / 2.54))
            dps = []
            for f in fases:
                jan = d.janela(f)
                ys = [d.v(l, "dp") for l in jan]
                dps += [y for y in ys if y is not None]
                ax.plot([d.tx(l) for l in jan], ys, color=cores[f.ordem], lw=lw * (0.6 if dci else 1),
                        label=_legenda(f, p.temperatura_rotulo))
            xs = [d.tx(l) for f in fases for l in d.janela(f)]
            ax.set_xlim(0, max(xs) if xs else 1.0)
            ax.set_ylim(*limites_dp(dps, vazao, cfg.dp_min, cfg.dp_max))
            ax.set_xlabel(f"Time ({d.rot_t})", fontweight=None if dci else "bold")
            ax.set_ylabel("DP (psi)", fontweight=None if dci else "bold")
            titulo = cfg.titulo or (f"{p.amostra or d.meta.get('Descrição da amostra') or ''} - Acidizing".strip(" -") if dci else None)
            if titulo:
                ax.set_title(titulo, fontfamily="serif", fontsize=cfg.tamanho_fonte * 1.25)
            acabamento(ax)
            h2, l2 = [], []
            if vazao:
                ax2 = ax.twinx()
                ax2.plot([d.tx(l) for l in d.linhas], [d.v(l, "q") for l in d.linhas], color=cfg.cor_vazao or COR_VAZAO, ls="--",
                         lw=lw * 0.75, label="Flow rate")
                ax2.set_ylabel("Flow rate (ml/min)", fontweight="bold")
                qmax = max(((d.v(l, "q") or 0) for l in d.linhas), default=0) or 1.0
                ax2.set_ylim(0, qmax * 1.15)
                ax.tick_params(right=False)
                ax2.tick_params(direction="in", which="both")
                _eixos_virgula(ax2)
                h2, l2 = ax2.get_legend_handles_labels()
            _eixos_virgula(ax)
            _eixo_x_tempo(ax, 10 if larg >= 24 else 6)
            h1, l1 = ax.get_legend_handles_labels()
            # com a vazão a legenda fica no alto (o ΔP deixa espaço); sem ela, onde não cobrir a curva
            # com a vazão, a legenda fica no eixo da direita (desenhado por último): assim a curva tracejada não passa por cima
            leg = _legenda_em(ax2 if vazao else ax, cfg, qual, h1 + h2, l1 + l2, loc="upper center" if (vazao and not dci) else "best",
                              fontsize=cfg.tamanho_fonte * (0.85 if dci else 1))
        elif qual == "pv":
            fa = next((f for f in fases if f.papel == "acido"), None)
            if not fa:
                raise ValueError("nenhuma fase marcada como ácido")
            d.exigir_pontos(fa)
            s = serie_acido(d, fa, p)
            fig, ax = plt.subplots(figsize=(16 / 2.54, 13 / 2.54))
            ax.plot([x[3] for x in s], [x[4] for x in s], color=cores[fa.ordem], lw=lw, label=_legenda(fa, p.temperatura_rotulo))
            ax.axvline(0, color="black", ls="--", lw=1.2)
            x0, x1 = min(x[3] for x in s), max(x[3] for x in s)
            ax.set_xlim(x0, x1 + 0.04 * (x1 - x0) if x1 > x0 else x0 + 1)
            dp_validos = [x[4] for x in s if x[4] is not None]
            dp_max = max(dp_validos) if dp_validos else 1.0
            dp_lo = min(dp_validos, default=0)
            ax.set_ylim(dp_lo - 0.05 * (dp_max - dp_lo) if dp_lo < 0 else 0, (dp_max * 1.2) if dp_max > 0 else 1.0)
            if (p.volume_morto_cm3 or 0) > 0:
                largo = -x0 > 0.3 * (x1 - x0) if x1 > x0 else False
                ax.annotate("Dead Volume" if largo else "← Dead Volume", (x0 / 2 if largo else 0, ax.get_ylim()[1] * 0.38),
                            textcoords="offset points", xytext=(0, 0) if largo else (6, 0),
                            ha="center" if largo else "left", fontweight="bold", fontfamily="serif")
            # PVbt antes do fim do ácido (critério de queda, limite ou manual): marca sempre, senão o número
            # gravado não bate com o fim da curva. No fim do ácido (padrão do laboratório), só se pedido.
            antes_do_fim = pvbt_antes_do_fim(s, p.pvbt)
            ibt = indice_pvbt(s, p.pvbt)
            if (cfg.mostrar_pvbt or antes_do_fim) and s[ibt][4] is not None:
                pvbt, dp_bt = (p.pvbt if antes_do_fim else s[ibt][3]), s[ibt][4]
                if antes_do_fim and ibt > 0 and s[ibt - 1][4] is not None and s[ibt][3] > s[ibt - 1][3]:
                    # ΔP interpolado exatamente no PVbt (entre as duas leituras em volta)
                    fr = (pvbt - s[ibt - 1][3]) / (s[ibt][3] - s[ibt - 1][3])
                    dp_bt = s[ibt - 1][4] + fr * (s[ibt][4] - s[ibt - 1][4])
                houve = p.houve_breakthrough if p.houve_breakthrough is not None else avaliar_breakthrough(d, fases)[0]
                texto_pvbt = f"PVbt = {_fmt(pvbt, 3)}" if houve is not False else f"Sem breakthrough\nPV injetado = {_fmt(pvbt, 3)}"
                if antes_do_fim:
                    ax.axvline(pvbt, color="black", ls=":", lw=1.1)
                ax.plot([pvbt], [dp_bt], marker="o", color="black", ms=6, ls="none")
                ax.annotate(texto_pvbt, (pvbt, dp_bt), textcoords="axes fraction", xytext=(0.97, 0.62),
                            ha="right", fontweight="bold", arrowprops={"arrowstyle": "->", "lw": 1, "color": "black"})
            ax.set_xlabel("Pore Volume (PV)", fontweight="bold"); ax.set_ylabel("DP (psi)", fontweight="bold")
            acabamento(ax); _eixos_virgula(ax)
            leg = _legenda_em(ax, cfg, qual, loc="upper left")
        else:  # apos
            pos = [f for f in fases if f.papel == "pos_fluxo"]
            if not pos:
                raise ValueError("nenhuma fase depois do ácido")
            fig, ax = plt.subplots(figsize=(15 / 2.54, 11 / 2.54))
            for f in pos:
                jan = d.janela(f)
                ax.plot([d.tx(l) for l in jan], [d.v(l, "dp") for l in jan], color=cores[f.ordem], lw=lw * 0.6,
                        label=_legenda(f, p.temperatura_rotulo))
            xs = [d.tx(l) for f in pos for l in d.janela(f)]
            if xs and max(xs) > min(xs):
                ax.set_xlim(min(xs), max(xs))
            ax.set_xlabel(f"Time ({d.rot_t})"); ax.set_ylabel("DP (psi)")
            if cfg.dp_max:
                ax.set_ylim(cfg.dp_min, cfg.dp_max)
            elif cfg.dp_min:
                ax.set_ylim(bottom=cfg.dp_min)
            acabamento(ax); _eixos_virgula(ax); _eixo_x_tempo(ax)
            leg = _legenda_em(ax, cfg, qual, loc="upper right")
        fig.tight_layout()
        # recorte "tight" calculado aqui (o mesmo que o savefig faria) para dizer à tela onde ficaram os eixos e a legenda
        fig.canvas.draw()
        rend = fig.canvas.get_renderer()
        caixa = fig.get_tightbbox(rend).padded(plt.rcParams["savefig.pad_inches"])
        if layout is not None:
            def fracao(bb):  # pixels da figura -> fração da imagem salva, a partir do canto de cima à esquerda
                b = bb.transformed(fig.dpi_scale_trans.inverted())
                return [round((b.x0 - caixa.x0) / caixa.width, 5), round((caixa.y1 - b.y1) / caixa.height, 5),
                        round(b.width / caixa.width, 5), round(b.height / caixa.height, 5)]
            layout["eixos"] = fracao(ax.get_window_extent(rend))
            layout["legenda"] = fracao(leg.get_window_extent(rend)) if leg is not None else None
        buf = io.BytesIO()
        fig.savefig(buf, format=formato, dpi=dpi if formato == "png" else None, bbox_inches=caixa)
        plt.close(fig)
    return buf.getvalue(), {"png": "image/png", "svg": "image/svg+xml", "pdf": "application/pdf"}[formato]


# --------------------------------------------------------------------------- planilha
CAB_ORIGIN = ["long name", "units", "comments", "fx"]


def _bloco(ws, col: int, nome: str, unid: str, coment: str = "", fx: str = ""):
    for r, v in enumerate([nome, unid, coment, fx], start=1):
        c = ws.cell(row=r, column=col, value=v or None)
        c.font = Font(bold=r == 1, italic=r == 4, color="FFFFFF" if r == 1 else "1F2937")
        if r == 1:
            c.fill = PatternFill("solid", fgColor=AZUL)
        elif r <= 3:
            c.fill = PatternFill("solid", fgColor="FFF7D6")
        c.alignment = Alignment(horizontal="center", wrap_text=True)
    ws.column_dimensions[get_column_letter(col)].width = 14


def _aba_origin(wb, titulo: str):
    ws = wb.create_sheet(titulo[:31])
    for r, t in enumerate(CAB_ORIGIN, start=1):
        ws.cell(row=r, column=1, value=t).font = Font(bold=True, color="475569")
    ws.column_dimensions["A"].width = 11
    ws.freeze_panes = "B5"
    return ws


def gerar_planilha(conteudo: bytes, p: PedidoAcid) -> bytes:
    d = _obter_dados(conteudo, p.aba, p.dp_dci)
    fases = sorted(p.fases or detectar_fases(d), key=lambda x: x.ordem)
    acido = next((f for f in fases if f.papel == "acido"), None)
    if not acido:
        raise ValueError("nenhuma fase marcada como ácido")
    d.exigir_pontos(acido)
    g = geometria(p, d)
    wb = Workbook()

    # 0- Initial Data (com fórmulas, como no Origin)
    ws = wb.active; ws.title = "0- Initial Data"
    pos = [f for f in fases if f.papel == "pos_fluxo"]
    linhas = [("Sample", p.amostra or d.meta.get("Descrição da amostra")), ("Acid System", p.sistema_acido or d.meta.get("Fluido de tratamento") or acido.fluido),
              ("Acid Flow Rate (cc/min)", acido.q), ("Diameter (cm)", p.diametro_cm), ("Length (cm)", p.comprimento_cm),
              ("Porosity", g["phi"]), ("Dead volume (ml)", p.volume_morto_cm3),
              ("Pore Volume (cm³)", "=PI()*((B4^2)/4)*B5*B6"), ("Transversal Area (cm²)", "=(PI()*(B4^2))/4"),
              ("Interstitial Velocity (cm/min)", "=B3/(B9*B6)")]
    linhas += [(f"UW Flow rate {i}", f.q) for i, f in enumerate(pos, start=1)]
    houve, razao = (p.houve_breakthrough, None) if p.houve_breakthrough is not None else avaliar_breakthrough(d, fases)
    ref_pv = f"='2 - Acidizing'!E{4 + len(d.janela(acido))}"
    # PVbt pelo critério do tratamento: a linha da aba "2 - Acidizing" em que o PV chega ao breakthrough
    s_acido = serie_acido(d, acido, p)
    antes_do_fim = pvbt_antes_do_fim(s_acido, p.pvbt)
    ref_bt = f"='2 - Acidizing'!E{5 + indice_pvbt(s_acido, p.pvbt)}" if antes_do_fim else ref_pv
    linhas += [("PV de ácido injetado", ref_pv),
               ("PVbt (critério do tratamento)" if antes_do_fim else "PVbt (fim do ácido)",
                ref_bt if houve is not False else "sem breakthrough"),
               ("Equipamento", d.equipamento)]
    if razao is not None:
        linhas.append(("ΔP depois ÷ ΔP antes (mesma vazão)", round(razao, 3)))
    for r, (k, v) in enumerate(linhas, start=1):
        ws.cell(row=r, column=1, value=k).font = Font(bold=True, color="475569")
        c = ws.cell(row=r, column=2, value=v)
        if r in (8, 9, 10) or k.startswith("PV"):
            c.font = Font(bold=True, color="C8102E"); c.number_format = "0.00000"
    ws.column_dimensions["A"].width = 30; ws.column_dimensions["B"].width = 14

    # 1 - antes do ácido: Time × DP por fase
    ws = _aba_origin(wb, "1 - Water Injection - Before ac")
    _pares(ws, d, [f for f in fases if f.papel == "pre_fluxo"], p)

    # 2 - Acidizing (com fórmulas)
    ws = _aba_origin(wb, "2 - Acidizing")
    gar = _por_garrafa(d, p) and d.garrafa_da_fase(acido) is not None
    fx_tot = "volume do acumulador do ácido (queda = volume injetado)" if gar else (
        "Q·(t − t₀)·60" if d.div_t > 1 else "Q·(t − t₀)/60")
    fx_inj = "−(C − C₁) − Dead volume" if gar else "Total − Dead volume"
    for col, (n, u, c, fx) in enumerate([("Time", d.rot_t, "", ""), ("Injected Volume Tot" if gar else "Volume injetado Total", "ml", "", fx_tot),
                                         ("Injected Volume", "ml", "", fx_inj), ("Pore Volume (PV)", "", "", "Injected ÷ Pore Volume"),
                                         ("DP", "psi", _legenda(acido, p.temperatura_rotulo), "")], start=2):
        _bloco(ws, col, n, u, c, fx)
    ini = "'0- Initial Data'"
    jan = d.janela(acido)
    g_ac = d.garrafa_da_fase(acido) if gar else None
    # tempo em horas (DCI): horas × 60 = minutos; em segundos (JBV): ÷ 60
    fator = "*60" if d.div_t > 1 else "/60"
    for i, (t, _vt, _vi, _pv, dp) in enumerate(serie_acido(d, acido, p)):
        r = 5 + i
        ws.cell(row=r, column=2, value=t / d.div_t)
        va = d.volume_garrafa(jan[i], g_ac) if g_ac else None
        if g_ac and va is not None:           # como o Origin: coluna com o volume do acumulador e a queda desde a 1ª linha
            ws.cell(row=r, column=3, value=va).number_format = "0.0000"
            ws.cell(row=r, column=4, value=f"=-(C{r}-$C$5)-{ini}!$B$7").number_format = "0.00000"
        else:
            ws.cell(row=r, column=3, value=f"={ini}!$B$3*(B{r}-$B$5){fator}").number_format = "0.00000"
            ws.cell(row=r, column=4, value=f"=C{r}-{ini}!$B$7").number_format = "0.00000"
        ws.cell(row=r, column=5, value=f"=D{r}/{ini}!$B$8").number_format = "0.00000"
        ws.cell(row=r, column=6, value=dp)

    # 3 - visão geral
    ws = _aba_origin(wb, "3 - Experiment general View")
    for col, (n, u, c) in enumerate([("Time", d.rot_t, ""), ("Flow rate", "ml/min", ""), ("Pressure", "psi", "Back pressure"),
                                     ("Pressure", "psi", "Confining pressure")], start=2):
        _bloco(ws, col, n, u, c)
    for i, l in enumerate(d.linhas):
        for col, k in enumerate(["t", "q", "pb", "pc"], start=2):
            ws.cell(row=5 + i, column=col, value=d.v(l, k) if k != "t" else l[d.c["t"]] / d.div_t)

    # 4 - temperatura
    ws = _aba_origin(wb, "4 - Temperature")
    _bloco(ws, 2, "Time", d.rot_t); _bloco(ws, 3, "Temperature", "ºC", "Stove")
    for i, l in enumerate(d.linhas):
        ws.cell(row=5 + i, column=2, value=l[d.c["t"]] / d.div_t); ws.cell(row=5 + i, column=3, value=d.v(l, "temp"))

    # 5 - depois do ácido
    ws = _aba_origin(wb, "5 - Water Injection - After aci")
    _pares(ws, d, pos, p)

    # Gráficos
    ws = wb.create_sheet("Gráficos")
    lin = 1
    for titulo, qual in [("Graph 0 - General View", "geral"), ("Graph 3 - Acidizing vs PV", "pv"), ("Graph 4 - Injection after", "apos")]:
        if qual == "apos" and not pos:
            continue
        ws.cell(row=lin, column=1, value=titulo).font = Font(bold=True, size=12, color=AZUL)
        png, _ = _grafico(d, fases, p, qual, "png", 110)
        img = XlImage(io.BytesIO(png))
        ws.add_image(img, f"A{lin + 1}")
        lin += int(img.height / 20) + 4

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _pares(ws, d: Dados, fases: list[FaseAcid], p: PedidoAcid):
    for k, f in enumerate(fases):
        c0 = 2 + 2 * k
        _bloco(ws, c0, "Time", d.rot_t); _bloco(ws, c0 + 1, "DP", "psi", _legenda(f, p.temperatura_rotulo))
        for i, l in enumerate(d.janela(f)):
            ws.cell(row=5 + i, column=c0, value=l[d.c["t"]] / d.div_t)
            ws.cell(row=5 + i, column=c0 + 1, value=d.v(l, "dp"))

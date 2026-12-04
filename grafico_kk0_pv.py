"""Gráfico de Evolução da Permeabilidade (k/k₀ × PV) em alta resolução (300 dpi) com Matplotlib.

Gera duas versões prontas para uso:
  - Claro (padrão artigo científico / relatório / Origin)
  - Escuro (padrão apresentação / dashboard dark)

Uso:
  python grafico_kk0_pv.py
"""
from __future__ import annotations

import os
import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker as ticker

# Dados extraídos da curva original (PV injetado, k/k0)
DADOS_PV_KK0 = np.array([
    [0.000, 1.000],
    [0.348, 1.043],
    [0.697, 1.066],
    [1.045, 1.102],
    [1.412, 1.153],
    [1.760, 1.229],
    [2.109, 1.309],
    [2.457, 1.398],
    [2.824, 1.522],
    [3.172, 1.699],
    [3.521, 1.860],
    [3.869, 2.118],
    [4.236, 2.510],
    [4.584, 2.986],
    [4.933, 3.580],
    [5.300, 4.979],
    [5.373, 5.378],
    [5.465, 5.984],
    [5.538, 6.533],
    [5.630, 7.295],
    [5.703, 8.023],
    [5.795, 9.204],
    [5.868, 10.430],
    [5.960, 13.252],
    [6.033, 18.478],
    [6.125, 40.696],
    [6.216, 100.000],
])


def _curva_suavizada(dados: np.ndarray, n_pontos: int = 400):
    """Interpolação PCHIP (monótona, sem overshoot) no espaço log10(k/k0)."""
    x = dados[:, 0]
    log_y = np.log10(dados[:, 1])

    # PCHIP manual em NumPy puro (dispensa SciPy)
    h = np.diff(x)
    delta = np.diff(log_y) / h
    d = np.zeros_like(x)
    for k in range(1, len(x) - 1):
        if delta[k - 1] * delta[k] > 0:
            w1 = 2 * h[k] + h[k - 1]
            w2 = h[k] + 2 * h[k - 1]
            d[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k])
    d[0] = delta[0]
    d[-1] = delta[-1]

    xs = np.linspace(x[0], x[-1], n_pontos)
    ys_log = np.empty_like(xs)
    idx = np.clip(np.searchsorted(x, xs, side="right") - 1, 0, len(x) - 2)
    t = (xs - x[idx]) / h[idx]
    h00 = 2 * t**3 - 3 * t**2 + 1
    h10 = t**3 - 2 * t**2 + t
    h01 = -2 * t**3 + 3 * t**2
    h11 = t**3 - t**2
    ys_log = h00 * log_y[idx] + h10 * h[idx] * d[idx] + h01 * log_y[idx + 1] + h11 * h[idx] * d[idx + 1]
    return xs, 10.0 ** np.clip(ys_log, 0.0, np.log10(100.0))


def _preenchimento_gradiente_log(ax, x, y, cor_hex: str, alpha_topo: float = 0.28, n_faixas: int = 45, zorder: int = 2):
    """Gradiente vertical suave em escala logarítmica sob a curva."""
    niveis = np.geomspace(1.0, float(y.max()), n_faixas + 1)
    for i in range(n_faixas):
        y_inf = niveis[i]
        y_sup = niveis[i + 1]
        y_topo_faixa = np.minimum(y, y_sup)
        y_base_faixa = np.minimum(y, y_inf)
        frac = (i + 0.5) / n_faixas
        alpha = alpha_topo * (frac ** 1.35)
        ax.fill_between(
            x,
            y_base_faixa,
            y_topo_faixa,
            where=y > y_inf,
            color=cor_hex,
            alpha=alpha,
            linewidth=0,
            interpolate=True,
            zorder=zorder,
        )


def _configurar_eixos(ax, dark: bool):
    fg = "#E6E8EF" if dark else "#1B2432"
    muted = "#9BA3B4" if dark else "#4A5568"
    spine_c = "#3A4154" if dark else "#2D3748"
    grid_maj = "#2A3040" if dark else "#CBD5E1"
    grid_min = "#1E2330" if dark else "#E2E8F0"

    ax.set_yscale("log")
    ax.set_xlim(0, 7.5)
    ax.set_ylim(1, 200)

    ax.set_xticks([0, 1.25, 2.5, 3.75, 5.0, 6.25, 7.5])
    ax.set_xticklabels(["0", "1,25", "2,5", "3,75", "5,0", "6,25", "7,5"])
    ax.xaxis.set_minor_locator(ticker.MultipleLocator(0.625))

    y_ticks = [1, 2, 5, 10, 20, 50, 100, 200]
    ax.set_yticks(y_ticks)
    ax.set_yticklabels([str(t) for t in y_ticks])
    ax.yaxis.set_minor_locator(ticker.LogLocator(base=10.0, subs=np.arange(2, 10) * 0.1, numticks=24))
    ax.yaxis.set_minor_formatter(ticker.NullFormatter())

    ax.grid(True, which="major", linestyle="--", linewidth=0.75, color=grid_maj, alpha=0.85, zorder=0)
    ax.grid(True, which="minor", axis="y", linestyle=":", linewidth=0.5, color=grid_min, alpha=0.75, zorder=0)

    for side, spine in ax.spines.items():
        spine.set_color(spine_c)
        spine.set_linewidth(1.15 if side in ("bottom", "left") else 0.9)

    ax.tick_params(
        axis="both", which="major", direction="in", top=True, right=True,
        length=5.5, width=1.0, colors=muted, labelcolor=fg, labelsize=10.5, pad=6,
    )
    ax.tick_params(
        axis="both", which="minor", direction="in", top=True, right=True,
        length=3.0, width=0.7, colors=muted,
    )

    ax.set_xlabel("Volume Poroso Injetado (PV)", fontsize=11.8, fontweight="bold", color=fg, labelpad=10)
    ax.set_ylabel(r"Razão de Permeabilidade ($k / k_0$)", fontsize=11.8, fontweight="bold", color=fg, labelpad=10)


def gerar_grafico_kk0(caminho_saida: str, tema: str = "light", dados: np.ndarray = DADOS_PV_KK0):
    dark = tema == "dark"
    pv, kk0 = _curva_suavizada(dados)
    pv_bt = float(pv[-1])
    pv_bt_br = f"{pv_bt:.2f}".replace(".", "{,}")

    plt.rcParams.update({"font.family": "DejaVu Sans", "mathtext.fontset": "dejavusans"})
    fig, ax = plt.subplots(figsize=(8.6, 5.4), dpi=300)
    fig.patch.set_facecolor("#11131A" if dark else "#FFFFFF")
    ax.set_facecolor("#161923" if dark else "#FAFBFD")

    _configurar_eixos(ax, dark)

    cor_curva = "#F48466" if dark else "#C84B31"
    cor_ref = "#7DD3FC" if dark else "#1E4E79"

    # Preenchimento gradiente em escala logarítmica
    _preenchimento_gradiente_log(ax, pv, kk0, cor_curva, alpha_topo=0.26 if dark else 0.20, zorder=2)

    # Linhas de referência do breakthrough
    ax.axhline(100, color=cor_ref, linestyle="--", linewidth=1.0, alpha=0.50 if dark else 0.55, zorder=2)
    ax.vlines(pv_bt, 1, 100, colors=cor_ref, linestyles="--", linewidth=1.0, alpha=0.50 if dark else 0.55, zorder=2)

    # Curva principal
    if dark:
        ax.plot(pv, kk0, color=cor_curva, linewidth=7.5, alpha=0.10, solid_capstyle="round", zorder=3)
        ax.plot(pv, kk0, color=cor_curva, linewidth=4.2, alpha=0.22, solid_capstyle="round", zorder=3)
        ax.plot(pv, kk0, color=cor_curva, linewidth=2.6, solid_capstyle="round", zorder=4)
        ax.scatter([pv_bt], [100], s=260, color=cor_curva, alpha=0.18, linewidths=0, zorder=5)
        ax.scatter([pv_bt], [100], s=110, color=cor_curva, alpha=0.35, linewidths=0, zorder=5)
        ax.scatter([pv_bt], [100], s=58, facecolor="#FFF1EC", edgecolor=cor_curva, linewidths=2.2, zorder=6)
    else:
        ax.plot(pv, kk0, color="#FFFFFF", linewidth=4.6, solid_capstyle="round", zorder=3)
        ax.plot(pv, kk0, color=cor_curva, linewidth=2.8, solid_capstyle="round", zorder=4)
        ax.scatter([pv_bt], [100], s=200, color=cor_curva, alpha=0.18, linewidths=0, zorder=5)
        ax.scatter([pv_bt], [100], s=68, facecolor=cor_curva, edgecolor="#FFFFFF", linewidths=2.0, zorder=6)

    # Caixa de destaque do breakthrough (sem espaço extra após vírgula)
    ax.annotate(
        f"Breakthrough\n$k/k_0 = 100$×\n$PV_{{bt}} = {pv_bt_br}$",
        xy=(pv_bt, 100),
        xytext=(pv_bt - 2.15, 68),
        fontsize=9.8,
        fontweight="bold",
        color="#F1F5F9" if dark else "#1B2432",
        ha="left",
        va="center",
        bbox=dict(
            boxstyle="round,pad=0.55,rounding_size=0.35",
            facecolor="#1E2230" if dark else "#FFFFFF",
            edgecolor=cor_curva if dark else cor_ref,
            linewidth=1.05,
            alpha=0.97,
        ),
        arrowprops=dict(
            arrowstyle="-|>,head_length=0.55,head_width=0.32",
            color=cor_curva if dark else cor_ref,
            lw=1.3,
            connectionstyle="arc3,rad=-0.16",
            shrinkA=4,
            shrinkB=8,
        ),
        zorder=7,
    )

    ax.text(
        pv_bt + 0.11,
        1.14,
        f"$PV_{{bt}} = {pv_bt_br}$",
        fontsize=9.2,
        fontweight="bold",
        color=cor_ref,
        va="bottom",
        ha="left",
        zorder=7,
    )

    # Título alinhado exatamente com o eixo esquerdo (left = 0.105)
    fig.suptitle(
        r"Ganho de Permeabilidade durante Acidificação ($k/k_0 \times PV$)" if not dark else r"Evolução da Permeabilidade · $k/k_0 \times PV$",
        x=0.105,
        y=0.955,
        ha="left",
        fontsize=13.4,
        fontweight="bold",
        color="#F8FAFC" if dark else "#111827",
    )
    ax.set_title(
        "Propagação de wormhole até critério de breakthrough em 100×"
        if not dark
        else "Escala logarítmica até breakthrough em 100× a permeabilidade inicial",
        loc="left",
        fontsize=9.8,
        color="#94A3B8" if dark else "#64748B",
        pad=10,
    )

    if dark:
        fig.text(
            0.96,
            0.935,
            "100×  BREAKTHROUGH",
            ha="right",
            va="center",
            fontsize=8.5,
            fontweight="bold",
            color="#FCD5C9",
            bbox=dict(
                boxstyle="round,pad=0.42,rounding_size=0.45",
                facecolor="#2A1E20",
                edgecolor="#F48466",
                linewidth=0.9,
            ),
        )

    plt.subplots_adjust(left=0.105, right=0.96, top=0.84, bottom=0.135)
    os.makedirs(os.path.dirname(os.path.abspath(caminho_saida)), exist_ok=True)
    fig.savefig(caminho_saida, dpi=300, facecolor=fig.get_facecolor())
    plt.close(fig)


if __name__ == "__main__":
    artifact_dir = r"C:/Users/dougl_nclse20/.gemini/antigravity/brain/2431aa8e-8c25-4a43-b2d4-c1434e8c3f6d"
    gerar_grafico_kk0(f"{artifact_dir}/grafico_kk0_pv_claro.png", tema="light")
    gerar_grafico_kk0(f"{artifact_dir}/grafico_kk0_pv_escuro.png", tema="dark")
    gerar_grafico_kk0(r"e:/LC PETRO/DASHBOARD/grafico_kk0_pv_claro.png", tema="light")
    gerar_grafico_kk0(r"e:/LC PETRO/DASHBOARD/grafico_kk0_pv_escuro.png", tema="dark")
    print("Gráficos gerados com sucesso (300 dpi)!")

// =============================================================================
// HLB e HLD de tensoativos — as contas que o laboratório usa para escolher o tensoativo de uma formulação
// (água / óleo / tensoativo-cotensoativo, o mesmo mundo dos diagramas ternários).
//
// HLB (Balanço Hidrofílico-Lipofílico): um número de 0 a 20 que diz o quanto o tensoativo "puxa" para a água
//   (alto) ou para o óleo (baixo). Serve para casar o tensoativo com o óleo (cada óleo tem um "HLB requerido").
//   - Griffin: a partir da fração de massa da parte hidrofílica (ou do % de óxido de etileno).
//   - Davies: somando contribuições de cada grupo químico da molécula.
//   - Mistura (Eq. 1 do artigo de nanoemulsão): o HLB de um blend é a média dos HLB pesada pelas proporções.
//
// HLD (Desvio Hidrofílico-Lipofílico, modelo de Salager / Abbott): em vez de olhar só o tensoativo, junta
//   tensoativo + óleo + salinidade + temperatura num único número que diz de que lado a formulação está:
//     HLD < 0  -> Winsor I   (óleo em água, O/A)
//     HLD = 0  -> Winsor III  (bicontínuo, tensão interfacial mínima — o ponto ótimo)
//     HLD > 0  -> Winsor II  (água em óleo, A/O)
//   Fórmula geral:  HLD = f(S) − k·EACN − α·(T − 25) + Cc
//     f(S): iônico  -> ln(S + Ssurf);  não-iônico (etoxilado) -> 0,13·S;  outro -> 0
//     k ≈ 0,16 (0,15–0,17; tensoativo estendido ≈ 0,06)
//     α: iônico +0,01 (HLD cai com T);  etoxilado −0,06 (HLD sobe com T);  APG ≈ 0
//     EACN: "número de carbonos equivalente" do óleo (mede a oleosidade)
//     Cc: curvatura característica do tensoativo (quanto mais positivo, mais lipofílico)
//     S: salinidade em g/100 mL;  T: temperatura em °C
//
// Só funções puras — nenhuma dependência. As telas e a gravação ficam em outro arquivo.
// =============================================================================

export type Severidade = "ERRO" | "AVISO";
export interface Aviso { severidade: Severidade; campo: string; mensagem: string }

// ---------------------------------------------------------------------------
// HLB
// ---------------------------------------------------------------------------

/** Griffin pela fração de massa: HLB = 20 · (massa hidrofílica / massa total). */
export function hlbGriffinMassa(massaHidrofilica: number, massaTotal: number): number | null {
  if (!(massaTotal > 0) || massaHidrofilica < 0 || massaHidrofilica > massaTotal) return null;
  return 20 * (massaHidrofilica / massaTotal);
}

/** Griffin para etoxilados: HLB = (%EO + %poliol) / 5 (a parte hidrofílica é só o óxido de etileno e o poliol). */
export function hlbGriffinEtoxilado(pctOxidoEtileno: number, pctPoliol = 0): number | null {
  const t = pctOxidoEtileno + pctPoliol;
  if (t < 0 || t > 100) return null;
  return t / 5;
}

/** Griffin para ésteres de poliálcool: HLB = 20 · (1 − S/A), S = índice de saponificação, A = índice de acidez. */
export function hlbGriffinEster(indiceSaponificacao: number, indiceAcidez: number): number | null {
  if (!(indiceAcidez > 0)) return null;
  return 20 * (1 - indiceSaponificacao / indiceAcidez);
}

/** Números de grupo de Davies (sinal já embutido: hidrofílico positivo, lipofílico negativo). Editável. */
export const GRUPOS_DAVIES: Record<string, number> = {
  "-SO4- Na+": 38.7,
  "-COO- K+": 21.1,
  "-COO- Na+": 19.1,
  "-SO3- Na+": 11.0,
  "N (amina terciária)": 9.4,
  "éster (anel sorbitano)": 6.8,
  "éster (livre)": 2.4,
  "-COOH": 2.1,
  "-OH (livre)": 1.9,
  "-O-": 1.3,
  "-OH (anel sorbitano)": 0.5,
  "-(CH2-CH2-O)- (óxido de etileno)": 0.33,
  "-CH-": -0.475,
  "-CH2-": -0.475,
  "-CH3": -0.475,
  "=CH-": -0.475,
  "-(CH2-CH2-CH2-O)- (óxido de propileno)": -0.15,
  "-CF2-": -0.870,
  "-CF3": -0.870,
};

export interface GrupoContado { grupo: string; n: number; valor?: number }

/** Davies: HLB = 7 + Σ (n · número do grupo). Grupos fora da tabela precisam de `valor`. */
export function hlbDavies(grupos: GrupoContado[], tabela: Record<string, number> = GRUPOS_DAVIES): { hlb: number | null; problemas: Aviso[] } {
  const problemas: Aviso[] = [];
  let soma = 0;
  for (const g of grupos) {
    const v = g.valor ?? tabela[g.grupo];
    if (v == null) { problemas.push({ severidade: "ERRO", campo: g.grupo, mensagem: `grupo "${g.grupo}" não está na tabela de Davies: informe o número` }); continue; }
    if (!Number.isFinite(g.n) || g.n < 0) { problemas.push({ severidade: "ERRO", campo: g.grupo, mensagem: `quantidade inválida para "${g.grupo}"` }); continue; }
    soma += g.n * v;
  }
  const hlb = problemas.some((p) => p.severidade === "ERRO") ? null : 7 + soma;
  if (hlb != null && (hlb < 0 || hlb > 60)) problemas.push({ severidade: "AVISO", campo: "hlb", mensagem: `HLB de Davies = ${hlb.toFixed(1)} fora do usual (0–20 para a maioria): confira os grupos` });
  return { hlb, problemas };
}

export interface ItemMistura { hlb: number; fracao: number; nome?: string }

/** HLB de uma mistura (Eq. 1 do artigo): média dos HLB pesada pelas proporções. `fracao` pode ser % ou fração. */
export function hlbMistura(itens: ItemMistura[]): number | null {
  const soma = itens.reduce((s, i) => s + i.fracao, 0);
  if (!(soma > 0)) return null;
  return itens.reduce((s, i) => s + i.hlb * i.fracao, 0) / soma;
}

/**
 * Proporção de dois tensoativos (A lipofílico, B hidrofílico) para atingir um HLB alvo (HLBr).
 * HLBr = HLB_A·(1−x) + HLB_B·x  ->  x = (HLBr − HLB_A)/(HLB_B − HLB_A), x = fração de B.
 */
export function proporcaoParaHlb(hlbA: number, hlbB: number, alvo: number): { fracaoA: number; fracaoB: number; problemas: Aviso[] } | null {
  if (hlbA === hlbB) return null;
  const x = (alvo - hlbA) / (hlbB - hlbA);
  const problemas: Aviso[] = [];
  if (x < 0 || x > 1) problemas.push({ severidade: "AVISO", campo: "alvo", mensagem: `o HLB alvo ${alvo} está fora da faixa dos dois tensoativos (${Math.min(hlbA, hlbB)}–${Math.max(hlbA, hlbB)}): a proporção sairia negativa` });
  return { fracaoA: 1 - x, fracaoB: x, problemas };
}

// ---------------------------------------------------------------------------
// HLD
// ---------------------------------------------------------------------------

export type TipoTensoativo = "ionico" | "nao_ionico" | "outro";
export const NACL_G_MOL = 58.44;
/** 1 mol/L de NaCl = 5,844 g/100 mL. */
export const salinidadeDeMolaridade = (molaridade: number) => molaridade * NACL_G_MOL / 10;
/** Regra de bolso do Abbott: um tensoativo iônico contribui ~30% do seu equivalente molar como NaCl. */
export const salinidadeTensoativoIonico = (molaridade: number) => 0.3 * salinidadeDeMolaridade(molaridade);

export interface ParametrosHld {
  tipo: TipoTensoativo;
  cc: number;                       // curvatura característica do tensoativo
  eacn: number;                     // número de carbonos equivalente do óleo
  salinidade_g_100ml: number;       // S (g/100 mL)
  temperatura_c: number;            // T (°C)
  k?: number;                       // coeficiente do EACN (padrão 0,16)
  alpha?: number;                   // coeficiente de temperatura (padrão: iônico 0,01; etoxilado −0,06; outro 0)
  salinidade_tensoativo_g_100ml?: number;  // Ssurf (só iônico; padrão 0)
  b_etoxilado?: number;             // coeficiente da salinidade do etoxilado (padrão 0,13)
}
export type Winsor = "I" | "II" | "III";
export interface ResultadoHld {
  hld: number;
  winsor: Winsor;
  descricao: string;
  termos: { fS: number; kEacn: number; temperatura: number; cc: number };
  k: number; alpha: number;
}

export const kPadrao = () => 0.16;
export function alphaPadrao(tipo: TipoTensoativo): number {
  return tipo === "ionico" ? 0.01 : tipo === "nao_ionico" ? -0.06 : 0;
}

/** f(S) por tipo de tensoativo. */
export function fSalinidade(p: Pick<ParametrosHld, "tipo" | "salinidade_g_100ml" | "salinidade_tensoativo_g_100ml" | "b_etoxilado">): number {
  if (p.tipo === "ionico") return Math.log(Math.max(p.salinidade_g_100ml + (p.salinidade_tensoativo_g_100ml ?? 0), 1e-12));
  if (p.tipo === "nao_ionico") return (p.b_etoxilado ?? 0.13) * p.salinidade_g_100ml;
  return 0;
}

export function classificarWinsor(hld: number, tolerancia = 1e-9): Winsor {
  if (hld < -tolerancia) return "I";
  if (hld > tolerancia) return "II";
  return "III";
}
const DESCRICAO: Record<Winsor, string> = {
  I: "Winsor I (Tipo I): óleo em água (O/A) — tensoativo mais hidrofílico",
  II: "Winsor II (Tipo II): água em óleo (A/O) — tensoativo mais lipofílico",
  III: "Winsor III (Tipo III): bicontínuo — tensão interfacial mínima, ponto ótimo",
};

/** HLD = f(S) − k·EACN − α·(T−25) + Cc. `winsorTolerancia` em HLD define a faixa do Tipo III. */
export function hld(p: ParametrosHld, winsorTolerancia = 0): ResultadoHld {
  const k = p.k ?? kPadrao();
  const alpha = p.alpha ?? alphaPadrao(p.tipo);
  const fS = fSalinidade(p);
  const kEacn = k * p.eacn;
  const temperatura = alpha * (p.temperatura_c - 25);
  const valor = fS - kEacn - temperatura + p.cc;
  const winsor = classificarWinsor(valor, winsorTolerancia || 1e-9);
  return { hld: valor, winsor, descricao: DESCRICAO[winsor], termos: { fS, kEacn, temperatura, cc: p.cc }, k, alpha };
}

/** Salinidade (g/100 mL) que zera o HLD (formulação ótima, Winsor III). */
export function salinidadeOtima(p: ParametrosHld): number | null {
  const k = p.k ?? kPadrao(), alpha = p.alpha ?? alphaPadrao(p.tipo);
  const alvo = k * p.eacn + alpha * (p.temperatura_c - 25) - p.cc;   // f(S) precisa valer isto
  if (p.tipo === "ionico") { const s = Math.exp(alvo) - (p.salinidade_tensoativo_g_100ml ?? 0); return s >= 0 ? s : null; }
  if (p.tipo === "nao_ionico") { const s = alvo / (p.b_etoxilado ?? 0.13); return s >= 0 ? s : null; }
  return null;   // "outro" não depende de salinidade
}

/** EACN do óleo que zera o HLD (qual oleosidade dá o ponto ótimo nessas condições). */
export function eacnOtimo(p: ParametrosHld): number {
  const k = p.k ?? kPadrao(), alpha = p.alpha ?? alphaPadrao(p.tipo);
  return (fSalinidade(p) - alpha * (p.temperatura_c - 25) + p.cc) / k;
}

/** Temperatura (°C) que zera o HLD. Null quando α = 0 (não depende de T). */
export function temperaturaOtima(p: ParametrosHld): number | null {
  const k = p.k ?? kPadrao(), alpha = p.alpha ?? alphaPadrao(p.tipo);
  if (alpha === 0) return null;
  return 25 + (fSalinidade(p) + p.cc - k * p.eacn) / alpha;
}

export type VariavelVarredura = "salinidade_g_100ml" | "temperatura_c" | "eacn" | "cc";
export interface PontoVarredura { x: number; hld: number; winsor: Winsor }
export interface Varredura { pontos: PontoVarredura[]; cruzamento: number | null; variavel: VariavelVarredura }

/** Varre uma variável e devolve o HLD e o Winsor em cada passo, mais o valor de x onde HLD cruza 0 (ótimo). */
export function varreduraHld(p: ParametrosHld, variavel: VariavelVarredura, de: number, ate: number, passos = 50): Varredura {
  const pontos: PontoVarredura[] = [];
  const n = Math.max(1, Math.floor(passos));
  let cruzamento: number | null = null;
  let anterior: { x: number; hld: number } | null = null;
  for (let i = 0; i <= n; i++) {
    const x = de + ((ate - de) * i) / n;
    const h = hld({ ...p, [variavel]: x }).hld;
    pontos.push({ x, hld: h, winsor: classificarWinsor(h) });
    if (anterior && cruzamento == null && anterior.hld === 0) cruzamento = anterior.x;
    if (anterior && cruzamento == null && anterior.hld * h < 0)
      cruzamento = anterior.x + ((0 - anterior.hld) * (x - anterior.x)) / (h - anterior.hld);  // interpolação linear
    anterior = { x, hld: h };
  }
  if (cruzamento == null && anterior && anterior.hld === 0) cruzamento = anterior.x;
  // quando dá para resolver exato, usa o valor fechado (mais preciso que a interpolação)
  const exato = variavel === "salinidade_g_100ml" ? salinidadeOtima(p)
    : variavel === "temperatura_c" ? temperaturaOtima(p)
    : variavel === "eacn" ? eacnOtimo(p)
    : variavel === "cc" ? -hld({ ...p, cc: 0 }).hld : null;
  if (exato != null && Number.isFinite(exato) && exato >= Math.min(de, ate) && exato <= Math.max(de, ate)) cruzamento = exato;
  return { pontos, cruzamento, variavel };
}

/** Validações da entrada do HLD (para a tela avisar antes de calcular). */
export function validarHld(p: ParametrosHld): Aviso[] {
  const a: Aviso[] = [];
  if (p.tipo === "ionico" && p.salinidade_g_100ml + (p.salinidade_tensoativo_g_100ml ?? 0) <= 0)
    a.push({ severidade: "ERRO", campo: "salinidade_g_100ml", mensagem: "tensoativo iônico usa ln(S): a salinidade total precisa ser maior que zero" });
  if (p.salinidade_g_100ml < 0) a.push({ severidade: "ERRO", campo: "salinidade_g_100ml", mensagem: "salinidade negativa" });
  if (p.eacn < 0 || p.eacn > 40) a.push({ severidade: "AVISO", campo: "eacn", mensagem: `EACN = ${p.eacn} fora do usual (0–30): confira o óleo` });
  if (Math.abs(p.cc) > 6) a.push({ severidade: "AVISO", campo: "cc", mensagem: `Cc = ${p.cc} fora do usual (−5 a +3): confira` });
  if (p.temperatura_c < 0 || p.temperatura_c > 120) a.push({ severidade: "AVISO", campo: "temperatura_c", mensagem: `temperatura ${p.temperatura_c} °C fora do usual` });
  return a;
}

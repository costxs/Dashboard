// REATIVIDADE › HLB / HLD › Sobre: as equações que a sub-aba usa (as mesmas de src/hlbhld/calculoHlbHld.ts),
// o significado de cada termo, os valores padrão e as referências.
import React from 'react'
import { BookOpen, Calculator, Droplets, Library } from 'lucide-react'
import { Card } from '../../UI'
import { COR_WINSOR } from './comum'

/** Bloco de equação: fórmula centralizada em fonte serifada, com número e legenda opcional */
const Eq: React.FC<{ n: string; children: React.ReactNode; nota?: React.ReactNode }> = ({ n, children, nota }) => (
  <div className="my-3 rounded-[10px] border border-[var(--color-neutral-300)] bg-[var(--color-neutral-50,#f7f8fa)] px-5 py-3">
    <div className="flex items-center gap-4">
      <div className="flex-1 text-center font-serif text-[17px] text-[var(--color-blue-900,#10233f)]">{children}</div>
      <span className="font-mono text-[12px] text-[var(--color-neutral-500)]">({n})</span>
    </div>
    {nota && <div className="mt-2 text-[12px] text-[var(--color-neutral-600)]">{nota}</div>}
  </div>
)

/** fração em linha: numerador sobre denominador */
const Fr: React.FC<{ n: React.ReactNode; d: React.ReactNode }> = ({ n, d }) => (
  <span className="mx-1 inline-flex flex-col items-center align-middle leading-tight">
    <span className="border-b border-current px-1">{n}</span>
    <span className="px-1">{d}</span>
  </span>
)

const P: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="m-0 mb-2 text-[13px] leading-relaxed text-[var(--color-neutral-700)]">{children}</p>
)

const Termos: React.FC<{ linhas: [React.ReactNode, React.ReactNode, React.ReactNode?][] }> = ({ linhas }) => (
  <div className="overflow-x-auto">
    <table className="table text-[13px]">
      <thead><tr><th>Símbolo</th><th>Significado</th><th>Unidade / valor usado</th></tr></thead>
      <tbody>
        {linhas.map(([s, sig, u], i) => (
          <tr key={i}><td className="font-serif text-[14px]">{s}</td><td>{sig}</td><td>{u ?? '—'}</td></tr>
        ))}
      </tbody>
    </table>
  </div>
)

export const SobreHlbHld: React.FC = () => (
  <div className="space-y-6">
    <Card titulo="Sobre o HLB e o HLD" icone={<BookOpen size={18} />}
      subtitulo="Para que serve esta sub-aba e como as duas ferramentas se ligam">
      <P>
        A sub-aba ajuda a escolher o tensoativo de uma formulação água / óleo / tensoativo, o mesmo sistema estudado nos
        diagramas ternários. São duas ferramentas sobre o mesmo catálogo de tensoativos:
      </P>
      <ul className="m-0 mb-2 list-disc space-y-1 pl-5 text-[13px] text-[var(--color-neutral-700)]">
        <li><strong>HLB</strong> (balanço hidrofílico-lipofílico): olha só a molécula do tensoativo. Bom para a primeira escolha: “que blend chega no HLB requerido do óleo?”.</li>
        <li><strong>HLD</strong> (desvio hidrofílico-lipofílico): olha a formulação inteira (tensoativo, óleo, sal e temperatura) e diz se ela forma O/A, A/O ou o ponto ótimo (Winsor III).</li>
      </ul>
      <P>
        Cada tensoativo do catálogo guarda o <strong>HLB</strong> (usado nas misturas) e o <strong>Cc</strong> (usado no HLD).
        Todas as contas abaixo são as mesmas do código (<code>src/hlbhld/calculoHlbHld.ts</code>), conferidas por testes.
      </P>
    </Card>

    <Card titulo="1. HLB — balanço hidrofílico-lipofílico" icone={<Calculator size={18} />}
      subtitulo="Número de 0 a 20: alto puxa para a água, baixo puxa para o óleo">
      <h3 className="m-0 mb-1 mt-1 text-[14px] font-bold text-[var(--color-blue-800)]">Griffin — fração de massa hidrofílica</h3>
      <Eq n="1">HLB = 20 · <Fr n={<>M<sub>h</sub></>} d="M" /></Eq>
      <Termos linhas={[
        [<>M<sub>h</sub></>, 'massa molar da parte hidrofílica da molécula', 'g/mol'],
        ['M', 'massa molar total da molécula', 'g/mol'],
      ]} />

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Griffin — tensoativos etoxilados</h3>
      <Eq n="2" nota="A parte hidrofílica é só o óxido de etileno e o poliol.">HLB = <Fr n="E + P" d="5" /></Eq>
      <Termos linhas={[
        ['E', 'teor de óxido de etileno', '% em massa'],
        ['P', 'teor de poliol (ex.: sorbitol)', '% em massa (0 se não houver)'],
      ]} />

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Griffin — ésteres de poliálcool</h3>
      <Eq n="3">HLB = 20 · <span className="mx-0.5">(</span>1 − <Fr n="S" d="A" /><span className="mx-0.5">)</span></Eq>
      <Termos linhas={[
        ['S', 'índice de saponificação do éster', 'mg KOH/g'],
        ['A', 'índice de acidez do ácido graxo de origem', 'mg KOH/g'],
      ]} />

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Davies — contribuição de grupos</h3>
      <Eq n="4" nota="Grupos hidrofílicos entram positivos e os lipofílicos negativos; a tabela de números de grupo fica editável na tela.">
        HLB = 7 + Σ<sub>i</sub> n<sub>i</sub> · h<sub>i</sub>
      </Eq>
      <Termos linhas={[
        [<>n<sub>i</sub></>, 'quantidade do grupo i na molécula', 'adimensional'],
        [<>h<sub>i</sub></>, 'número de grupo de Davies', <>ex.: −SO<sub>4</sub><sup>−</sup>Na<sup>+</sup> +38,7; −COO<sup>−</sup>Na<sup>+</sup> +19,1; −OH livre +1,9; −(CH<sub>2</sub>CH<sub>2</sub>O)− +0,33; −CH<sub>2</sub>−, −CH<sub>3</sub> −0,475</>],
      ]} />

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Mistura de tensoativos (HLB requerido)</h3>
      <Eq n="5" nota="Média dos HLB pesada pelas proporções (Eq. 1 do artigo de nanoemulsão de referência do laboratório). As proporções podem ser em % ou em fração.">
        HLB<sub>r</sub> = <Fr n={<>Σ<sub>j</sub> HLB<sub>j</sub> · x<sub>j</sub></>} d={<>Σ<sub>j</sub> x<sub>j</sub></>} />
      </Eq>
      <P>Com dois tensoativos A (lipofílico) e B (hidrofílico), a fração de B que atinge um HLB alvo vem da Eq. 5 invertida:</P>
      <Eq n="6" nota="Se x sair fora de 0–1, o alvo está fora da faixa dos dois tensoativos e a tela avisa.">
        x<sub>B</sub> = <Fr n={<>HLB<sub>alvo</sub> − HLB<sub>A</sub></>} d={<>HLB<sub>B</sub> − HLB<sub>A</sub></>} />, &nbsp; x<sub>A</sub> = 1 − x<sub>B</sub>
      </Eq>
    </Card>

    <Card titulo="2. HLD — desvio hidrofílico-lipofílico" icone={<Droplets size={18} />}
      subtitulo="Modelo de Salager: tensoativo, óleo, sal e temperatura num só número">
      <Eq n="7">HLD = f(S) − k · EACN − α · (T − 25) + C<sub>c</sub></Eq>
      <P>O efeito do sal depende do tipo de tensoativo:</P>
      <Eq n="8">
        f(S) = ln(S + S<sub>t</sub>) &nbsp;<span className="text-[13px] text-[var(--color-neutral-600)]">(iônico)</span>
        &nbsp;&nbsp;|&nbsp;&nbsp; f(S) = b · S &nbsp;<span className="text-[13px] text-[var(--color-neutral-600)]">(não-iônico etoxilado)</span>
        &nbsp;&nbsp;|&nbsp;&nbsp; f(S) = 0 &nbsp;<span className="text-[13px] text-[var(--color-neutral-600)]">(outros: Span, APG)</span>
      </Eq>
      <Termos linhas={[
        ['S', 'salinidade da fase aquosa', 'g/100 mL (1 mol/L de NaCl = 5,844 g/100 mL)'],
        [<>S<sub>t</sub></>, 'contribuição do próprio tensoativo iônico à salinidade (opcional)', 'g/100 mL; regra de bolso: ≈ 30 % do equivalente molar em NaCl'],
        ['b', 'coeficiente de salinidade do etoxilado', '0,13 (padrão)'],
        ['k', 'coeficiente do EACN', '0,16 (0,15–0,17); tensoativo estendido ≈ 0,06'],
        ['EACN', 'número de carbonos alcano equivalente do óleo (mede a oleosidade)', 'adimensional; usual 0–30'],
        ['α', 'coeficiente de temperatura', 'iônico +0,01 (HLD cai com o calor); etoxilado −0,06 (HLD sobe com o calor); outros 0'],
        ['T', 'temperatura', '°C (referência 25 °C)'],
        [<>C<sub>c</sub></>, 'curvatura característica do tensoativo (quanto mais positivo, mais lipofílico)', 'adimensional; do catálogo'],
      ]} />

      <h3 className="m-0 mb-2 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Classificação de Winsor pelo sinal do HLD</h3>
      <div className="overflow-x-auto">
        <table className="table text-[13px]">
          <thead><tr><th>HLD</th><th>Winsor</th><th>Sistema</th></tr></thead>
          <tbody>
            <tr><td className="font-serif">&lt; 0</td><td><strong style={{ color: COR_WINSOR.I }}>I</strong></td><td>óleo em água (O/A): tensoativo mais hidrofílico</td></tr>
            <tr><td className="font-serif">= 0</td><td><strong style={{ color: COR_WINSOR.III }}>III</strong></td><td>bicontínuo: tensão interfacial mínima, formulação ótima</td></tr>
            <tr><td className="font-serif">&gt; 0</td><td><strong style={{ color: COR_WINSOR.II }}>II</strong></td><td>água em óleo (A/O): tensoativo mais lipofílico</td></tr>
          </tbody>
        </table>
      </div>

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Formulação ótima (HLD = 0)</h3>
      <P>Zerando a Eq. 7 e isolando cada variável, com as demais fixas (solução fechada, sem iteração):</P>
      <Eq n="9" nota="Salinidade ótima, iônico. Sem solução (—) quando sai negativa.">
        S* = exp[ k · EACN + α · (T − 25) − C<sub>c</sub> ] − S<sub>t</sub>
      </Eq>
      <Eq n="10" nota="Salinidade ótima, não-iônico etoxilado. Para “outros” a salinidade não entra no HLD.">
        S* = <Fr n={<>k · EACN + α · (T − 25) − C<sub>c</sub></>} d="b" />
      </Eq>
      <Eq n="11" nota="EACN do óleo que dá o ponto ótimo nessas condições.">
        EACN* = <Fr n={<>f(S) − α · (T − 25) + C<sub>c</sub></>} d="k" />
      </Eq>
      <Eq n="12" nota="Temperatura ótima. Sem solução quando α = 0 (o HLD não depende da temperatura).">
        T* = 25 + <Fr n={<>f(S) + C<sub>c</sub> − k · EACN</>} d="α" />
      </Eq>

      <h3 className="m-0 mb-1 mt-5 text-[14px] font-bold text-[var(--color-blue-800)]">Varredura</h3>
      <P>
        A varredura calcula a Eq. 7 em N + 1 valores igualmente espaçados da variável escolhida (salinidade, temperatura,
        EACN ou C<sub>c</sub>). O cruzamento do zero é dado pela solução fechada (Eqs. 9–12, ou C<sub>c</sub>* = −HLD com
        C<sub>c</sub> = 0) quando ela cai dentro da faixa; senão, por interpolação linear entre os dois pontos em que o HLD troca de sinal:
      </P>
      <Eq n="13">
        x<sub>0</sub> = x<sub>i</sub> − HLD<sub>i</sub> · <Fr n={<>x<sub>i+1</sub> − x<sub>i</sub></>} d={<>HLD<sub>i+1</sub> − HLD<sub>i</sub></>} />
      </Eq>
    </Card>

    <Card titulo="3. Limites e cuidados" icone={<BookOpen size={18} />}>
      <ul className="m-0 list-disc space-y-1.5 pl-5 text-[13px] text-[var(--color-neutral-700)]">
        <li><strong>C<sub>c</sub> da semente:</strong> os valores que vieram no catálogo são aproximados, da literatura. O ideal é ajustá-los com varreduras de salinidade feitas no laboratório; até lá, trate o HLD como estimativa.</li>
        <li><strong>Cotensoativo (álcool):</strong> o modelo da Eq. 7 não tem termo de álcool. Com muito cotensoativo (ex.: n-butanol), o HLD é uma aproximação; na prática o álcool desloca o C<sub>c</sub> efetivo.</li>
        <li><strong>EACN de óleos vegetais:</strong> não costuma ser tabelado; normalmente é medido por varredura. A tela avisa quando sai de 0–30.</li>
        <li><strong>HLB:</strong> não considera óleo, sal nem temperatura. Dois tensoativos com o mesmo HLB podem se comportar de formas diferentes; por isso o HLD refina a escolha.</li>
        <li><strong>Mistura de tensoativos no HLD:</strong> a sub-aba calcula o HLD de um tensoativo por cenário. Para um blend, use um C<sub>c</sub> efetivo medido para a mistura.</li>
      </ul>
    </Card>

    <Card titulo="Referências" icone={<Library size={18} />}>
      <ol className="m-0 list-decimal space-y-2 pl-5 text-[13px] leading-relaxed text-[var(--color-neutral-700)]">
        <li>GRIFFIN, W. C. Classification of surface-active agents by “HLB”. <em>Journal of the Society of Cosmetic Chemists</em>, v. 1, p. 311–326, 1949. — Eqs. 1 e 2.</li>
        <li>GRIFFIN, W. C. Calculation of HLB values of non-ionic surfactants. <em>Journal of the Society of Cosmetic Chemists</em>, v. 5, p. 249–256, 1954. — Eqs. 2 e 3.</li>
        <li>DAVIES, J. T. A quantitative kinetic theory of emulsion type, I. Physical chemistry of the emulsifying agent. In: <em>Proceedings of the 2nd International Congress of Surface Activity</em>, v. 1. London: Butterworths, 1957. p. 426–438. — Eq. 4 e números de grupo.</li>
        <li>WINSOR, P. A. Hydrotropy, solubilisation and related emulsification processes. <em>Transactions of the Faraday Society</em>, v. 44, p. 376–398, 1948. — Classificação Winsor I, II e III.</li>
        <li>SALAGER, J. L.; MORGAN, J. C.; SCHECHTER, R. S.; WADE, W. H.; VASQUEZ, E. Optimum formulation of surfactant/water/oil systems for minimum interfacial tension or phase behavior. <em>Society of Petroleum Engineers Journal</em>, v. 19, n. 2, p. 107–115, 1979. — Formulação ótima e correlação de salinidade, EACN e temperatura (base da Eq. 7).</li>
        <li>ACOSTA, E.; SZEKERES, E.; SABATINI, D. A.; HARWELL, J. H. Net-average curvature model for solubilization and supersolubilization in surfactant microemulsions. <em>Langmuir</em>, v. 19, n. 1, p. 186–195, 2003. — Curvatura característica C<sub>c</sub>.</li>
        <li>SALAGER, J. L.; ANTÓN, R. E.; SABATINI, D. A.; HARWELL, J. H.; ACOSTA, E. J.; TOLOSA, L. I. Enhancing solubilization in microemulsions — state of the art and current trends. <em>Journal of Surfactants and Detergents</em>, v. 8, n. 1, p. 3–21, 2005. — Forma da Eq. 7 com f(S), k, α e C<sub>c</sub> por tipo de tensoativo.</li>
        <li>ABBOTT, S. <em>Surfactant Science: Principles and Practice</em>. Lancaster: DEStech Publications, 2016. — Apresentação prática do HLD, valores típicos de k e α e a regra da salinidade do tensoativo iônico.</li>
        <li>Artigo de nanoemulsão de referência do laboratório (óleo de tucumã), Eq. 1: HLB requerido da mistura (Eq. 5) e a tabela de HLB<sub>r</sub> usada na conferência dos testes.</li>
      </ol>
    </Card>
  </div>
)

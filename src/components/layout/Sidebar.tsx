import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  BookOpen,
  ChevronLeft,
  ChartScatter,
  ChevronRight,
  Database,
  LayoutDashboard,
  Microscope,
  Repeat,
  Triangle,
  X,
} from "lucide-react";
import { LogoEmpresa } from "../LogoEmpresa";
import { useContexto } from "../../store/useContexto";
import logoLcPetro from "../../assets/lcpetro-logo.png";
import iconeLcPetro from "../../assets/lcpetro-icone.png";

/** `mobile`: versão da gaveta do celular (sempre aberta, com botão de fechar). */
export function Sidebar({ mobile = false }: { mobile?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const recolhidoSalvo = useContexto((s) => s.menuRecolhido);
  const recolhido = mobile ? false : recolhidoSalvo;
  const alternarRecolhido = useContexto((s) => s.alternarMenu);
  const abrirMenuMobile = useContexto((s) => s.abrirMenuMobile);
  const alternarMenu = mobile ? () => abrirMenuMobile(false) : alternarRecolhido;
  const empresaSigla = useContexto((s) => s.empresaSigla);
  const empresaNome = useContexto((s) => s.empresaNome);
  const empresaLogoUrl = useContexto((s) => s.empresaLogoUrl);
  const projetoNome = useContexto((s) => s.projetoNome);
  const podeVerTernario = useContexto((s) => s.podeVerTernario || Boolean(s.perfil?.administrador));

  const navItems = [
    { to: "/dashboard", label: "Dashboard Gerencial", icon: LayoutDashboard },
    { to: "/amostras", label: "Banco de Amostras", icon: Database },
    { to: "/comparacao", label: "Comparação de resultados", icon: ChartScatter },
    { to: "/drx-mev", label: "DRX / MEV", icon: Microscope },
    ...(podeVerTernario ? [{ to: "/ternario", label: "Diagrama ternário", icon: Triangle }] : []),
  ];
  const abaLiteratura = new URLSearchParams(location.search).get("aba") ?? "geral";
  const naLiteratura = location.pathname.startsWith("/literatura");

  const classeItem = (ativo: boolean) => `lcp-nav ${ativo ? "active" : ""} ${recolhido ? "justify-center px-0" : ""}`;

  return (
    <aside className={`flex h-full shrink-0 flex-col bg-[var(--color-blue-900)] transition-all duration-300 ${recolhido ? "w-[72px]" : mobile ? "w-[min(280px,85vw)]" : "w-[248px]"}`}>
      {/* logos sobre fundo branco */}
      <div className="bg-white p-5 border-b-4 border-[var(--color-orange)] flex items-center justify-center relative cursor-pointer group"
        onClick={alternarMenu} title={mobile ? "Fechar menu" : recolhido ? "Expandir menu" : "Recolher menu"}>
        {recolhido ? (
          <img src={iconeLcPetro} alt="LC PETRO" className="w-[32px] h-[32px] object-contain" />
        ) : (
          <div className="flex flex-col items-start w-full">
            <img src={logoLcPetro} alt="LC PETRO" className="w-[180px] h-auto object-contain" />
            <p className="mt-2.5 text-[10px] tracking-[0.07em] uppercase font-semibold text-[var(--color-red)]">
              Memória Experimental
            </p>
          </div>
        )}
        <div className={`${mobile ? "hidden" : ""} absolute right-[-12px] top-1/2 -translate-y-1/2 bg-white border border-[var(--color-neutral-300)] rounded-full p-0.5 text-[var(--color-neutral-500)] opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-sm ${recolhido ? "opacity-100 right-[-14px]" : ""}`}>
          {recolhido ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </div>
        {mobile && (
          <span className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-[var(--color-neutral-500)]" aria-label="Fechar menu">
            <X size={18} />
          </span>
        )}
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {!recolhido && <Secao texto="Navegação" />}
        <div className={recolhido ? "pt-5" : ""}>
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} title={recolhido ? label : undefined}
              className={({ isActive }) => classeItem(isActive)}>
              <Icon size={17} className="shrink-0" />
              {!recolhido && label}
            </NavLink>
          ))}

          <NavLink to="/literatura?aba=geral" title={recolhido ? "Literatura" : undefined}
            className={() => classeItem(naLiteratura)}>
            <BookOpen size={17} className="shrink-0" />
            {!recolhido && "Literatura"}
          </NavLink>
          {!recolhido && naLiteratura && (
            <div className="flex flex-col pb-1">
              {[["geral", "Geral"], ["propria", "Própria (LC PETRO)"]].map(([aba, rotulo]) => (
                <NavLink key={aba} to={`/literatura?aba=${aba}`}
                  className={`pl-[49px] pr-5 py-1.5 text-[13px] ${abaLiteratura === aba ? "text-[var(--color-orange-400)] font-semibold" : "text-[var(--color-blue-200)] hover:text-white"}`}>
                  {rotulo}
                </NavLink>
              ))}
            </div>
          )}
        </div>

        {!recolhido && <Secao texto="Laboratório" />}
        <div className={`flex items-center text-sm text-[var(--color-blue-400)] cursor-not-allowed ${recolhido ? "justify-center py-4" : "gap-3 px-5 py-2.5"}`}
          title="Em breve">
          <Microscope size={17} />
          {!recolhido && "Equipamentos"}
        </div>
      </nav>

      <div className={`flex flex-col items-center border-t border-white/10 bg-white/5 pt-4 pb-5 ${recolhido ? "px-2" : "px-5"}`}>
        {empresaSigla && (
          <div className="rounded-xl bg-white p-2">
            <LogoEmpresa sigla={empresaSigla} nome={empresaNome} url={empresaLogoUrl} tamanho={recolhido ? 36 : 96} />
          </div>
        )}
        {!recolhido && (
          <p className="mt-2 text-center text-[12px] font-semibold text-white leading-tight">
            {projetoNome ?? (empresaNome ? "Todos os projetos" : "")}
          </p>
        )}
        <button
          onClick={() => navigate("/projetos")}
          title="Alternar projeto"
          className={`flex items-center justify-center gap-1.5 mt-3 text-[11px] font-semibold text-[var(--color-orange-400)] hover:text-white transition-colors cursor-pointer`}
        >
          <Repeat size={recolhido ? 15 : 13} />
          {!recolhido && "Alternar projeto"}
        </button>
      </div>
    </aside>
  );
}

function Secao({ texto }: { texto: string }) {
  return (
    <p className="m-0 px-5 pt-5 pb-2 text-[10px] font-semibold tracking-[0.07em] uppercase text-[var(--color-blue-400)]">
      {texto}
    </p>
  );
}

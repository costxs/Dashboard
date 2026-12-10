import { Languages } from 'lucide-react'
import { useIdiomaGraficos } from './idiomaGraficos'

/** Liga/desliga o inglês como idioma padrão de todos os gráficos de reatividade (fica salvo no navegador). */
export function BotaoIdiomaGraficos() {
  const [idioma, setIdioma] = useIdiomaGraficos()
  const ingles = idioma === 'en'
  return (
    <button
      type="button"
      aria-pressed={ingles}
      onClick={() => setIdioma(ingles ? 'pt' : 'en')}
      title="Títulos, eixos, legenda e casas decimais dos gráficos de reatividade em inglês. Vale para todos os gráficos de reatividade neste navegador."
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
        ingles
          ? 'bg-[var(--color-blue)] border-[var(--color-blue)] text-white'
          : 'bg-white border-[var(--color-neutral-300)] text-[var(--color-neutral-700)] hover:border-[var(--color-blue)]'
      }`}
    >
      <Languages size={13} /> {ingles ? 'Gráficos em inglês (padrão)' : 'Deixar gráficos em inglês'}
    </button>
  )
}

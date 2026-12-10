// Idioma padrão dos textos dos gráficos de reatividade (títulos, eixos, legenda e separador decimal).
// Fica salvo no navegador e vale para todos os gráficos de reatividade (dissolução estática e RDA).
import { useEffect, useState } from 'react'

export type IdiomaGrafico = 'pt' | 'en'

const CHAVE = 'lcpetro.reatividade.idiomaGraficos'
const EVENTO = 'lcpetro:idioma-graficos'

export function lerIdiomaGraficos(): IdiomaGrafico {
  try {
    return localStorage.getItem(CHAVE) === 'en' ? 'en' : 'pt'
  } catch {
    return 'pt'
  }
}

export function gravarIdiomaGraficos(idioma: IdiomaGrafico) {
  try {
    localStorage.setItem(CHAVE, idioma)
  } catch {
    /* navegador sem localStorage: vale só nesta tela */
  }
  window.dispatchEvent(new CustomEvent(EVENTO, { detail: idioma }))
}

/** Idioma atual dos gráficos; muda em todas as telas abertas quando o botão é usado. */
export function useIdiomaGraficos(): [IdiomaGrafico, (i: IdiomaGrafico) => void] {
  const [idioma, setIdioma] = useState<IdiomaGrafico>(lerIdiomaGraficos)
  useEffect(() => {
    const aoMudar = () => setIdioma(lerIdiomaGraficos())
    window.addEventListener(EVENTO, aoMudar)
    window.addEventListener('storage', aoMudar)
    return () => {
      window.removeEventListener(EVENTO, aoMudar)
      window.removeEventListener('storage', aoMudar)
    }
  }, [])
  return [idioma, gravarIdiomaGraficos]
}

/** Escolhe o texto no idioma do gráfico. */
export const tr = (idioma: IdiomaGrafico, pt: string, en: string) => (idioma === 'en' ? en : pt)

/** Número com vírgula (pt) ou ponto (en). */
export function numGrafico(idioma: IdiomaGrafico, valor: number, casas: number): string {
  const s = valor.toFixed(casas)
  return idioma === 'en' ? s : s.replace('.', ',')
}


// =============================================================================
// Lê Word (.docx), Excel (.xlsx/.xls), PDF (texto e imagens, via pdf.js — ver pdf.ts) e texto (.csv/.txt/.xy/.asc) e devolve uma sequência de BLOCOS na ordem
// em que aparecem: parágrafos, tabelas e imagens. Os importadores de DRX e MEV procuram neles o que interessa
// (tabelas de picos, de fases, de EDS…), sem depender de célula ou página fixa.
// Roda no navegador e no Node (sem DOMParser): o .docx é um zip; o XML é lido por um leitor simples de tags.
// =============================================================================
import { unzipSync, strFromU8 } from "fflate";
import * as XLSX from "xlsx";

export type Celula = string | number | null;
export type Bloco =
  | { tipo: "paragrafo"; texto: string }
  | { tipo: "tabela"; linhas: Celula[][]; aba?: string }
  | {
      tipo: "imagem"; nome: string; mime: string; dados: Uint8Array; legenda: string | null;
      /** página do PDF (só PDF) */
      pagina?: number;
      /** o que a imagem parece ser (ver pixels.ts); null = não deu para verificar */
      classe?: "micrografia" | "mapa_eds" | "grafico_eds" | null;
      largura?: number; altura?: number;
    };

export interface Documento {
  nomeArquivo: string;
  formato: "docx" | "planilha" | "texto" | "pdf";
  blocos: Bloco[];
  /** todo o texto (parágrafos + células), para buscar parâmetros soltos */
  texto: string;
}

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp",
  tif: "image/tiff", tiff: "image/tiff", emf: "image/emf", wmf: "image/wmf", webp: "image/webp",
};
export const extensao = (nome: string) => (/\.([a-z0-9]+)$/i.exec(nome)?.[1] ?? "").toLowerCase();

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const desescapa = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()]);

/** Texto de um arquivo: UTF-8 (com ou sem BOM); se vier quebrado, tenta Latin-1 (Windows). */
export function decodificarTexto(dados: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(dados).replace(/^﻿/, "");
  if (!utf8.includes("�")) return utf8;
  return new TextDecoder("latin1").decode(dados);
}

// ---------------------------------------------------------------------------
// Word
// ---------------------------------------------------------------------------
function lerDocx(nome: string, zip: Record<string, Uint8Array>): Documento {
  const xml = strFromU8(zip["word/document.xml"]);
  const rels: Record<string, string> = {};
  const relsXml = zip["word/_rels/document.xml.rels"] ? strFromU8(zip["word/_rels/document.xml.rels"]) : "";
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1], alvo = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && alvo) rels[id] = alvo.replace(/^\.?\//, "").replace(/^word\//, "");
  }

  const blocos: Bloco[] = [];
  type Tabela = { linhas: string[][]; linha: string[] | null; celula: string[] | null; imagens: Bloco[] };
  const pilha: Tabela[] = [];
  let paragrafo: string[] | null = null, emTexto = false;
  let imagensDoParagrafo: Bloco[] = [];

  const imagem = (rid: string) => {
    const alvo = rels[rid];
    const dados = alvo ? zip[`word/${alvo}`] : undefined;
    if (!alvo || !dados) return;
    const b: Bloco = { tipo: "imagem", nome: alvo.split("/").pop()!, mime: MIME[extensao(alvo)] ?? "application/octet-stream", dados, legenda: null };
    if (pilha.length) pilha[pilha.length - 1].imagens.push(b); else imagensDoParagrafo.push(b);
  };

  const re = /<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [, fecha, tag, attrs, auto, texto] = m;
    if (texto !== undefined) { if (emTexto && paragrafo) paragrafo.push(desescapa(texto)); continue; }
    const t = pilha[pilha.length - 1];
    if (!fecha) {
      switch (tag) {
        case "w:p": paragrafo = []; imagensDoParagrafo = []; break;
        case "w:t": if (!auto) emTexto = true; break;
        case "w:tab": paragrafo?.push("\t"); break;
        case "w:br": case "w:cr": paragrafo?.push("\n"); break;
        case "w:tbl": pilha.push({ linhas: [], linha: null, celula: null, imagens: [] }); break;
        case "w:tr": if (t) t.linha = []; break;
        case "w:tc": if (t) t.celula = []; break;
        case "a:blip": { const rid = /r:embed="([^"]+)"/.exec(attrs)?.[1]; if (rid) imagem(rid); break; }
        case "v:imagedata": { const rid = /r:id="([^"]+)"/.exec(attrs)?.[1]; if (rid) imagem(rid); break; }
      }
      if (auto && tag === "w:p") { paragrafo = null; }
    } else {
      switch (tag) {
        case "w:t": emTexto = false; break;
        case "w:p": {
          const s = (paragrafo ?? []).join("").replace(/[  ]+/g, " ").trim();
          if (t?.celula) t.celula.push(s);
          else {
            if (s) blocos.push({ tipo: "paragrafo", texto: s });
            blocos.push(...imagensDoParagrafo);
          }
          paragrafo = null; imagensDoParagrafo = [];
          break;
        }
        case "w:tc": if (t?.celula && t.linha) { t.linha.push(t.celula.filter(Boolean).join("\n")); t.celula = null; } break;
        case "w:tr": if (t?.linha) { t.linhas.push(t.linha); t.linha = null; } break;
        case "w:tbl": {
          const fechada = pilha.pop()!;
          const pai = pilha[pilha.length - 1];
          if (pai?.celula) {   // tabela dentro de tabela: vira texto da célula de fora
            pai.celula.push(fechada.linhas.map((l) => l.join("\t")).join("\n"));
            pai.imagens.push(...fechada.imagens);
          } else {
            // imagens dentro da tabela: a legenda é o texto da tabela (relatórios põem foto + legenda em tabela)
            const textoTabela = fechada.linhas.flat().filter(Boolean).join(" · ").trim();
            for (const im of fechada.imagens) if (im.tipo === "imagem") im.legenda = textoTabela || null;
            blocos.push(...fechada.imagens);
            if (fechada.linhas.some((l) => l.some(Boolean))) blocos.push({ tipo: "tabela", linhas: fechada.linhas });
          }
          break;
        }
      }
    }
  }
  legendasPorVizinhanca(blocos);
  return { nomeArquivo: nome, formato: "docx", blocos, texto: textoDe(blocos) };
}

/** Imagem sem legenda: usa o parágrafo logo depois (ou logo antes) se ele parecer legenda. */
export function legendasPorVizinhanca(blocos: Bloco[]) {
  const pareceLegenda = (s: string) => s.length <= 300 && /(figura|figure|fig\.|imagem|image|micrograf|aumento|mag|kv|wd|x\s*\d|\d\s*x\b|µm|um\b|spectrum|espectro|ponto|área|area)/i.test(s);
  blocos.forEach((b, i) => {
    if (b.tipo !== "imagem" || b.legenda) return;
    const depois = blocos[i + 1], antes = blocos[i - 1];
    if (depois?.tipo === "paragrafo" && pareceLegenda(depois.texto)) b.legenda = depois.texto;
    else if (antes?.tipo === "paragrafo" && pareceLegenda(antes.texto)) b.legenda = antes.texto;
  });
}

export const textoDe = (blocos: Bloco[]) =>
  blocos.map((b) => (b.tipo === "paragrafo" ? b.texto : b.tipo === "tabela" ? b.linhas.map((l) => l.map((c) => c ?? "").join("\t")).join("\n") : "")).filter(Boolean).join("\n");

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------
function lerPlanilha(nome: string, dados: Uint8Array): Documento {
  const wb = XLSX.read(dados, { type: "array", cellDates: false });
  const blocos: Bloco[] = [];
  for (const aba of wb.SheetNames) {
    const ws = wb.Sheets[aba];
    if (!ws["!ref"]) continue;
    // o AZtec grava a dimensão da aba errada (A1:O22 com dados até a linha 26): recalcula pelas células
    let maxL = 0, maxC = 0;
    for (const k of Object.keys(ws)) {
      if (k.startsWith("!")) continue;
      const { r, c } = XLSX.utils.decode_cell(k);
      if (r > maxL) maxL = r;
      if (c > maxC) maxC = c;
    }
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxL, c: maxC } });
    const linhas = XLSX.utils.sheet_to_json<Celula[]>(ws, { header: 1, defval: null, raw: true, blankrows: true });
    blocos.push({ tipo: "tabela", linhas, aba });
  }
  // imagens coladas na planilha (sem legenda: o Excel não guarda isso junto)
  if (extensao(nome) === "xlsx") {
    try {
      const zip = unzipSync(dados, { filter: (f) => f.name.startsWith("xl/media/") || f.name.startsWith("xl/drawings/_rels/") });
      // imagens do cabeçalho/rodapé (logotipo) ficam em vmlDrawing*.vml.rels: não são do relatório
      const doRodape = new Set<string>();
      for (const [caminho, d] of Object.entries(zip)) {
        if (!/vmlDrawing\d*\.vml\.rels$/.test(caminho)) continue;
        for (const m of decodificarTexto(d).matchAll(/Target="([^"]+)"/g)) doRodape.add("xl/media/" + m[1].split("/").pop());
      }
      for (const [caminho, d] of Object.entries(zip).filter(([c]) => c.startsWith("xl/media/") && !doRodape.has(c)).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })))
        blocos.push({ tipo: "imagem", nome: caminho.split("/").pop()!, mime: MIME[extensao(caminho)] ?? "application/octet-stream", dados: d, legenda: null });
    } catch { /* xlsx sem imagens */ }
  }
  return { nomeArquivo: nome, formato: "planilha", blocos, texto: textoDe(blocos) };
}

// ---------------------------------------------------------------------------
// Texto (csv, txt, xy, asc)
// ---------------------------------------------------------------------------
export function separarLinhaTexto(linha: string, sep: string | null): string[] {
  if (sep === null) return linha.trim().split(/\s+/);
  const out: string[] = []; let atual = "", aspas = false;
  for (const ch of linha) {
    if (ch === '"') aspas = !aspas;
    else if (ch === sep && !aspas) { out.push(atual.trim()); atual = ""; }
    else atual += ch;
  }
  out.push(atual.trim());
  return out;
}

export function lerTexto(nome: string, texto: string): Documento {
  const linhas = texto.split(/\r?\n/);
  const candidatos = [";", "\t", ","];
  const uteis = linhas.filter((l) => l.trim()).slice(0, 200);
  // separador: o que aparece no maior número de linhas (vírgula só se não houver ; nem tab — pode ser decimal)
  let sep: string | null = null, melhor = 0;
  for (const s of candidatos) {
    const n = uteis.filter((l) => l.includes(s)).length;
    if (n > melhor && (s !== "," || melhor === 0)) { melhor = n; sep = s; }
  }
  if (sep === "," && uteis.filter((l) => /^\s*-?\d+,\d+\s+-?\d/.test(l)).length > uteis.length / 2) sep = null;  // "29,4 1234": vírgula decimal
  if (melhor < uteis.length / 3) sep = null;
  const tabela: Celula[][] = linhas.map((l) => (l.trim() ? separarLinhaTexto(l, sep) : []));
  const blocos: Bloco[] = [{ tipo: "tabela", linhas: tabela }];
  return { nomeArquivo: nome, formato: "texto", blocos, texto };
}

// ---------------------------------------------------------------------------
export async function lerDocumento(nome: string, dados: ArrayBuffer | Uint8Array): Promise<Documento> {
  const u8 = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  const ext = extensao(nome);
  if (ext === "docx") {
    const zip = unzipSync(u8, { filter: (f) => f.name.startsWith("word/") });
    if (!zip["word/document.xml"]) throw new Error(`${nome}: não parece um .docx válido`);
    return lerDocx(nome, zip);
  }
  if (ext === "pdf") return (await import("./pdf")).lerPdf(nome, u8);
  if (ext === "doc") throw new Error(`${nome}: arquivo .doc antigo. Abra no Word e salve como .docx`);
  if (["xlsx", "xlsm", "xls", "ods"].includes(ext)) return lerPlanilha(nome, u8);
  return lerTexto(nome, decodificarTexto(u8));
}

// ---------------------------------------------------------------------------
// Utilidades comuns
// ---------------------------------------------------------------------------
/** Número em formato brasileiro ou americano: "29,4", "1.234,5", "1,234.5", "5,1E-07". Vazio/traço -> null. */
export function num(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[\s ]/g, "");
  if (!s || /^[-–—]$/.test(s) || /^(n\.?d\.?|nd|na|n\/a)$/i.test(s)) return null;
  s = s.replace(/^[<>~≈]/, "");
  const ultimoPonto = s.lastIndexOf("."), ultimaVirgula = s.lastIndexOf(",");
  if (ultimoPonto >= 0 && ultimaVirgula >= 0) {
    s = ultimaVirgula > ultimoPonto ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (ultimaVirgula >= 0) {
    // uma vírgula só = decimal ("4,255" é 4,255 em dado científico); várias = milhar ("1,234,567")
    s = (s.match(/,/g) ?? []).length > 1 ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const normalizarRotulo = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Pares "chave: valor" de parágrafos e de tabelas de duas colunas (ou chave | valor | chave | valor). */
export function paresChaveValor(doc: Documento): { chave: string; valor: string }[] {
  const pares: { chave: string; valor: string }[] = [];
  for (const b of doc.blocos) {
    if (b.tipo === "paragrafo") {
      for (const linha of b.texto.split(/\n/)) {
        const m = /^\s*([^:]{2,80}?)\s*:\s*(.+?)\s*$/.exec(linha);
        if (m) pares.push({ chave: m[1], valor: m[2] });
      }
    } else if (b.tipo === "tabela") {
      for (const l of b.linhas) {
        const cel = l.map((c) => (c == null ? "" : String(c).trim()));
        const cheias = cel.filter(Boolean);
        if (cheias.length === 2 || cheias.length === 4) {
          for (let i = 0; i + 1 < cheias.length; i += 2) pares.push({ chave: cheias[i].replace(/:\s*$/, ""), valor: cheias[i + 1] });
        } else if (cheias.length === 1) {
          const m = /^\s*([^:]{2,80}?)\s*:\s*(.+?)\s*$/.exec(cheias[0]);
          if (m) pares.push({ chave: m[1], valor: m[2] });
        }
      }
    }
  }
  return pares;
}

export interface Aviso { severidade: "ERRO" | "AVISO" | "CORRIGIDO"; campo: string; mensagem: string }

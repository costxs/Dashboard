// =============================================================================
// Imagens soltas do MEV: TIFF -> PNG (o navegador não mostra TIFF) e leitura das condições gravadas no TIFF pelo
// próprio microscópio (TESCAN, Zeiss, FEI/Thermo): aumento, kV, WD, detector, tamanho do pixel, data e equipamento.
// Também decide se uma imagem "parece micrografia" (tons de cinza, com textura) ou é gráfico/logotipo.
// =============================================================================
import UTIF from "utif";
import { classificarImagem, codificarPng, type ClasseImagem } from "./pixels";
import type { CondicoesMev } from "./lerMev";

export interface TiffLido {
  png: Uint8Array; largura: number; altura: number; classe: ClasseImagem;
  condicoes: Partial<CondicoesMev> & { data?: string; equipamento?: string; pixel_nm?: number };
  metadados: Record<string, string>;
}

const ab = (d: Uint8Array) => d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer;

export function lerTiff(dados: Uint8Array): TiffLido {
  const buf = ab(dados);
  const ifds = UTIF.decode(buf);
  if (!ifds.length) throw new Error("TIFF sem imagem");
  // a maior imagem do arquivo (alguns TIFF trazem miniatura antes)
  const ifd = ifds.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  UTIF.decodeImage(buf, ifd);
  const rgba = UTIF.toRGBA8(ifd);
  const metadados = metadadosTiff(ifd);
  return {
    png: codificarPng(ifd.width, ifd.height, rgba, 3), largura: ifd.width, altura: ifd.height,
    classe: classificarImagem(rgba, 4, ifd.width, ifd.height),
    condicoes: condicoesDosMetadados(metadados, ifd.width), metadados,
  };
}

/** Texto "chave=valor" que os microscópios gravam em tags próprias do TIFF. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function metadadosTiff(ifd: Record<string, any>): Record<string, string> {
  const m: Record<string, string> = {};
  const texto = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (Array.isArray(v) && typeof v[0] === "string") return v.join("\n");
    if (v && typeof v === "object" && "length" in (v as ArrayLike<number>)) {
      const arr = v as ArrayLike<number>;
      let s = ""; for (let i = 0; i < arr.length; i++) { const c = arr[i]; s += c >= 32 && c < 127 ? String.fromCharCode(c) : "\n"; }
      return s;
    }
    return "";
  };
  if (ifd.t271) m["Fabricante"] = texto(ifd.t271).trim();
  if (ifd.t272) m["Modelo"] = texto(ifd.t272).trim();
  if (ifd.t306) m["DataHora"] = texto(ifd.t306).trim();
  // TESCAN (50431), Zeiss (34118), FEI/Thermo (34680/34682): linhas "Chave=Valor" ou "Chave = Valor"
  for (const tag of ["t50431", "t34118", "t34680", "t34682"]) {
    if (!ifd[tag]) continue;
    for (const linha of texto(ifd[tag]).split(/[\n\r]+/)) {
      const kv = /^\s*([A-Za-z][\w .()/-]{1,40}?)\s*=\s*(.+?)\s*$/.exec(linha);
      if (kv && kv[2].length < 120) m[kv[1].trim()] ??= kv[2];
    }
  }
  return m;
}

const numero = (v: string | undefined) => {
  if (v == null) return null;
  const x = Number(String(v).trim().split(/\s+/)[0].replace(",", "."));
  return Number.isFinite(x) ? x : null;
};

function condicoesDosMetadados(m: Record<string, string>, largura: number): TiffLido["condicoes"] {
  const c: TiffLido["condicoes"] = {};
  // TESCAN: valores em unidades SI (HV em V, WD em m, PixelSize em m)
  const mag = numero(m["Magnification"]);
  if (mag) c.aumento = `${Math.round(mag)}x`;
  const hv = numero(m["HV"]);
  if (hv) c.tensao_kv = hv > 1000 ? hv / 1000 : hv;
  const wd = numero(m["WD"]);
  if (wd) c.distancia_trabalho_mm = Math.round((wd < 1 ? wd * 1000 : wd) * 100) / 100;
  if (m["Detector"]) c.detector = m["Detector"].trim();
  const px = numero(m["PixelSizeX"]);
  // Zeiss: "Mag = 4.00 K X", "EHT = 15.00 kV", "WD = 9.8 mm", "Signal A = SE2", "Pixel Size = 67.6 nm"
  if (!c.aumento && m["Mag"]) { const z = /([\d.]+)\s*(k)?\s*x/i.exec(m["Mag"]); if (z) c.aumento = `${Math.round(Number(z[1]) * (z[2] ? 1000 : 1))}x`; }
  if (!c.tensao_kv && m["EHT"]) c.tensao_kv = numero(m["EHT"]) ?? undefined;
  if (!c.detector && m["Signal A"]) c.detector = m["Signal A"].trim();
  let pixelNm = px ? px * 1e9 : null;
  if (!pixelNm && m["Pixel Size"]) { const z = /([\d.]+)\s*(nm|µm|um)/i.exec(m["Pixel Size"]); if (z) pixelNm = Number(z[1]) * (/nm/i.test(z[2]) ? 1 : 1000); }
  if (pixelNm) {
    c.pixel_nm = Math.round(pixelNm * 100) / 100;
    const campo = (pixelNm * largura) / 1000;   // µm
    c.escala = `campo de ${campo.toFixed(1).replace(".", ",")} µm (${c.pixel_nm.toString().replace(".", ",")} nm/pixel)`;
  }
  const data = m["Date"] ?? (m["DataHora"] ? m["DataHora"].slice(0, 10).replace(/:/g, "-") : undefined);
  if (data && /^\d{4}-\d{2}-\d{2}$/.test(data)) c.data = data;
  const equip = [m["Fabricante"]?.replace(/\s*-\s*https?:\S+/, ""), m["Device"] ?? m["Modelo"]?.split(/\s+/).slice(0, 2).join(" ")].filter(Boolean).join(" ");
  if (equip) c.equipamento = equip;
  return c;
}

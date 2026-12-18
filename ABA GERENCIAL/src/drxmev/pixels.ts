// Pixels: tons de cinza x colorido, "parece micrografia" e um codificador PNG mínimo (sem outras dependências).
import { zlibSync } from "fflate";

/** Micrografia de MEV é em tons de cinza; gráfico de espectro, logotipo etc. têm cor. */
export function tonsDeCinza(d: Uint8Array | Uint8ClampedArray, canais: number): boolean {
  if (canais < 3) return true;
  const total = d.length / canais, passo = Math.max(1, Math.floor(total / 20000));
  let coloridos = 0, vistos = 0;
  for (let p = 0; p < total; p += passo) {
    const i = p * canais, r = d[i], g = d[i + 1], b = d[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 24) coloridos++;
    vistos++;
  }
  return coloridos / vistos < 0.03;   // tolera marcações coloridas pequenas sobre a foto
}

/** Micrografia: tons de cinza, não é quase toda branca (gráfico de espectro) e não é miniatura (logotipo). */
export function pareceMicrografia(d: Uint8Array | Uint8ClampedArray, canais: number, largura: number, altura: number): boolean {
  if (Math.min(largura, altura) < 200) return false;
  if (!tonsDeCinza(d, canais)) return false;
  const total = d.length / canais, passo = Math.max(1, Math.floor(total / 20000));
  let brancos = 0, vistos = 0;
  for (let p = 0; p < total; p += passo) { if (d[p * canais] >= 240 && d[p * canais + (canais >= 3 ? 1 : 0)] >= 240) brancos++; vistos++; }
  return brancos / vistos < 0.6;
}

// --- PNG mínimo (sem dependências além do zlib do fflate) ---
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function bloco(tipo: string, dados: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + dados.length), dv = new DataView(out.buffer);
  dv.setUint32(0, dados.length);
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i);
  out.set(dados, 8);
  dv.setUint32(8 + dados.length, crc32(out.subarray(4, 8 + dados.length)));
  return out;
}
/** kind do pdf.js: 1 = 1 bit/pixel (cinza), 2 = RGB, 3 = RGBA */
export function codificarPng(w: number, h: number, d: Uint8Array | Uint8ClampedArray, kind: number): Uint8Array {
  const canais = kind === 3 ? 4 : kind === 2 ? 3 : 1;
  const bruto = new Uint8Array((w * canais + 1) * h);
  if (kind === 1) {
    const porLinha = (w + 7) >> 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      bruto[y * (w + 1) + 1 + x] = (d[y * porLinha + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
  } else {
    for (let y = 0; y < h; y++) bruto.set(d.subarray(y * w * canais, (y + 1) * w * canais), y * (w * canais + 1) + 1);
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = canais === 4 ? 6 : canais === 3 ? 2 : 0;
  const partes = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), bloco("IHDR", ihdr), bloco("IDAT", zlibSync(bruto, { level: 6 })), bloco("IEND", new Uint8Array())];
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
}

export type ClasseImagem = "micrografia" | "mapa_eds" | "grafico_eds";
/** micrografia = cinza com textura · mapa_eds = mapa de elementos colorido (quadrado, sem fundo branco) ·
 *  grafico_eds = espectro (largo, ou quase todo branco), logotipo e miniaturas */
export function classificarImagem(d: Uint8Array | Uint8ClampedArray, canais: number, largura: number, altura: number): ClasseImagem {
  if (Math.min(largura, altura) < 200 || largura / altura >= 2) return "grafico_eds";
  const total = d.length / canais, passo = Math.max(1, Math.floor(total / 20000));
  let brancos = 0, vistos = 0;
  for (let p = 0; p < total; p += passo) { if (d[p * canais] >= 240 && d[p * canais + (canais >= 3 ? 1 : 0)] >= 240) brancos++; vistos++; }
  if (brancos / vistos >= 0.7) return "grafico_eds";
  return tonsDeCinza(d, canais) ? "micrografia" : "mapa_eds";
}

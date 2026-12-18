// =============================================================================
// A imagem é micrografia (cinza), mapa de EDS (colorido) ou gráfico do espectro / logotipo?
//   • PNG: decodificado aqui mesmo (funciona no navegador e no Node);
//   • JPEG e outros: no navegador, pelo canvas; no Node, sem resposta (null).
// =============================================================================
import { unzlibSync } from "fflate";
import { classificarImagem, type ClasseImagem } from "./pixels";

export async function classeDaImagem(dados: Uint8Array, mime: string): Promise<ClasseImagem | null> {
  try {
    if (mime === "image/png") {
      const p = decodificarPng(dados);
      if (p) return classificarImagem(p.pixels, p.canais, p.largura, p.altura);
    }
    const g = globalThis as unknown as { createImageBitmap?: (b: Blob) => Promise<ImageBitmap>; OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas };
    if (g.createImageBitmap && g.OffscreenCanvas && /^image\/(png|jpeg|gif|webp|bmp)$/.test(mime)) {
      const bmp = await g.createImageBitmap(new Blob([dados as BlobPart], { type: mime }));
      const escala = Math.min(1, 400 / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * escala)), h = Math.max(1, Math.round(bmp.height * escala));
      const ctx = new g.OffscreenCanvas(w, h).getContext("2d")!;
      ctx.drawImage(bmp, 0, 0, w, h);
      return classificarImagem(ctx.getImageData(0, 0, w, h).data, 4, bmp.width, bmp.height);
    }
  } catch { /* imagem que não deu para ler: sem resposta */ }
  return null;
}

/** PNG de 8 bits por canal, sem entrelaçamento (o que os softwares de microscópio e o Word costumam gerar). */
export function decodificarPng(d: Uint8Array): { largura: number; altura: number; canais: number; pixels: Uint8Array } | null {
  if (d.length < 33 || d[0] !== 137 || d[1] !== 80) return null;
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let o = 8, w = 0, h = 0, prof = 0, tipo = 0, entrel = 0, paleta: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (o + 8 <= d.length) {
    const len = dv.getUint32(o), t = String.fromCharCode(d[o + 4], d[o + 5], d[o + 6], d[o + 7]), corpo = d.subarray(o + 8, o + 8 + len);
    if (t === "IHDR") { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); prof = d[o + 16]; tipo = d[o + 17]; entrel = d[o + 20]; }
    else if (t === "PLTE") paleta = corpo;
    else if (t === "IDAT") idat.push(corpo);
    else if (t === "IEND") break;
    o += 12 + len;
  }
  if (prof !== 8 || entrel !== 0 || !w || !h) return null;
  const canaisArq = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[tipo];
  if (!canaisArq) return null;
  const junto = new Uint8Array(idat.reduce((s, x) => s + x.length, 0));
  let k = 0; for (const x of idat) { junto.set(x, k); k += x.length; }
  const bruto = unzlibSync(junto);
  const passo = w * canaisArq, px = new Uint8Array(passo * h);
  for (let y = 0; y < h; y++) {
    const filtro = bruto[y * (passo + 1)], lin = bruto.subarray(y * (passo + 1) + 1, (y + 1) * (passo + 1));
    for (let x = 0; x < passo; x++) {
      const a = x >= canaisArq ? px[y * passo + x - canaisArq] : 0, b = y ? px[(y - 1) * passo + x] : 0, c = x >= canaisArq && y ? px[(y - 1) * passo + x - canaisArq] : 0;
      let v = lin[x];
      if (filtro === 1) v += a; else if (filtro === 2) v += b; else if (filtro === 3) v += (a + b) >> 1;
      else if (filtro === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[y * passo + x] = v & 255;
    }
  }
  if (tipo === 3 && paleta) {   // paleta -> RGB
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) rgb.set(paleta.subarray(px[i] * 3, px[i] * 3 + 3), i * 3);
    return { largura: w, altura: h, canais: 3, pixels: rgb };
  }
  if (tipo === 4) return { largura: w, altura: h, canais: 1, pixels: px.filter((_, i) => i % 2 === 0) };
  return { largura: w, altura: h, canais: canaisArq, pixels: px };
}

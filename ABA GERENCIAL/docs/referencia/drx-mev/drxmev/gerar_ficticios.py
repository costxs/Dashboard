"""Gera arquivos FICTÍCIOS de DRX e MEV no formato do que sai do HighScore e dos relatórios de MEV-EDS,
para testar os leitores sem usar dados do laboratório. Amostras XX901/XX902, códigos de ficha inventados
(00-000-0001…), equipamentos e números inventados.

    python gerar_ficticios.py   ->  ficticios/*.xrdml, *.csv, *.docx, *.xlsx e esperado.json
"""
import io
import json
import math
import random
from pathlib import Path

import numpy as np
from docx import Document
from docx.shared import Cm
from openpyxl import Workbook
from openpyxl.drawing.image import Image as XLImage
from PIL import Image, ImageDraw, ImageFilter

AQUI = Path(__file__).parent / "ficticios"
AQUI.mkdir(exist_ok=True)
random.seed(3)
np.random.seed(3)
LAMBDA = 1.5406

# picos aproximados (Cu Kα) — servem só para o teste
FASES = {
    "Calcite":  {"ref": "00-000-0001", "formula": "Ca ( C O3 )", "pct": 85, "escala": 0.912, "score": 71,
                 "picos": [(23.06, 8), (29.41, 100), (35.97, 14), (39.41, 18), (43.16, 18), (47.49, 17), (48.51, 17)]},
    "Dolomite": {"ref": "00-000-0002", "formula": "Ca Mg ( C O3 )2", "pct": 12, "escala": 0.143, "score": 48,
                 "picos": [(30.94, 100), (41.13, 30), (50.55, 20), (51.06, 15)]},
    "Quartz":   {"ref": "96-000-0003", "formula": "Si O2", "pct": 3, "escala": 0.031, "score": 33,
                 "picos": [(20.86, 22), (26.64, 100)]},
}


def bragg_d(tt):
    return LAMBDA / (2 * math.sin(math.radians(tt / 2)))


def difratograma():
    x = np.round(np.arange(5.0, 70.0 + 1e-9, 0.0167), 4)
    y = 120 + 40 * np.exp(-x / 15)
    for f in FASES.values():
        for pos, irel in f["picos"]:
            y += f["pct"] * 60 * irel / 100 * np.exp(-0.5 * ((x - pos) / 0.06) ** 2)
    y = np.random.poisson(np.maximum(y, 1)).astype(int)
    return x, y


def gerar_xrdml(x, y):
    ints = " ".join(str(int(v)) for v in y)
    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<xrdMeasurements xmlns="http://www.xrdml.com/XRDMeasurement/1.5" status="Completed">
  <comment><entry>Arquivo FICTÍCIO para teste</entry></comment>
  <sample type="To be analyzed"><id>XX901</id><name>XX901 calcario ficticio</name></sample>
  <xrdMeasurement measurementType="Scan" status="Completed">
    <usedWavelength intended="K-Alpha 1"><kAlpha1 unit="Angstrom">1.5405980</kAlpha1><kAlpha2 unit="Angstrom">1.5444260</kAlpha2><ratioKAlpha2KAlpha1>0.5</ratioKAlpha2KAlpha1></usedWavelength>
    <incidentBeamPath><xRayTube name="Tubo ficticio"><tension unit="kV">40</tension><current unit="mA">30</current><anodeMaterial>Cu</anodeMaterial></xRayTube></incidentBeamPath>
    <scan appendNumber="0" mode="Continuous" scanAxis="Gonio" status="Completed">
      <header><startTimeStamp>2026-03-10T09:15:00-03:00</startTimeStamp><endTimeStamp>2026-03-10T09:45:00-03:00</endTimeStamp></header>
      <dataPoints>
        <positions axis="2Theta" unit="deg"><startPosition>{x[0]:.4f}</startPosition><endPosition>{x[-1]:.4f}</endPosition></positions>
        <positions axis="Omega" unit="deg"><startPosition>2.5</startPosition><endPosition>35.0</endPosition></positions>
        <commonCountingTime unit="seconds">25.0</commonCountingTime>
        <intensities unit="counts">{ints}</intensities>
      </dataPoints>
    </scan>
  </xrdMeasurement>
</xrdMeasurements>
"""
    (AQUI / "XX901_drx_ficticio.xrdml").write_text(xml, encoding="utf-8")


def lista_picos():
    linhas = []
    for nome, f in FASES.items():
        for pos, irel in f["picos"]:
            altura = round(f["pct"] * 60 * irel / 100, 1)
            linhas.append((pos, altura, 0.1004, round(bragg_d(pos), 5), nome))
    linhas.sort()
    maxh = max(l[1] for l in linhas)
    return [(p, h, fw, d, round(100 * h / maxh, 2), fase) for p, h, fw, d, fase in linhas]


def gerar_csvs(picos):
    cab = ["Pos. [°2Th.]", "Height [cts]", "FWHM Left [°2Th.]", "d-spacing [Å]", "Rel. Int. [%]", "Matched by"]
    with open(AQUI / "XX901_peak_list_ficticio.csv", "w", encoding="utf-8") as f:
        f.write(";".join(cab) + "\n")
        for p in picos:
            f.write(";".join(str(v).replace(".", ",") if isinstance(v, float) else str(v) for v in p) + "\n")
    cab2 = ["Visible", "Ref. Code", "Score", "Compound Name", "Displacement [°2Th.]", "Scale Factor", "Chemical Formula", "SemiQuant [%]"]
    with open(AQUI / "XX901_pattern_list_ficticio.csv", "w", encoding="utf-8") as f:
        f.write(",".join(f'"{c}"' for c in cab2) + "\n")
        for nome, d in FASES.items():
            f.write(",".join(f'"{v}"' for v in ["*", d["ref"], d["score"], nome, "0.000", d["escala"], d["formula"], d["pct"]]) + "\n")


def gerar_relatorio_highscore(picos):
    doc = Document()
    doc.add_heading("Relatório de análise — DOCUMENTO FICTÍCIO", 1)
    doc.add_paragraph("Gerado para testar o importador. Exportado do X'Pert HighScore (simulado).")
    doc.add_heading("Anchor Scan Parameters", 2)
    params = [("Dataset Name", "XX901 teste"), ("File name", "C:\\dados\\XX901.xrdml"), ("Sample Identification", "XX901"),
              ("Measurement Date / Time", "10/03/2026 09:15:00"), ("Raw Data Origin", "XRD measurement (*.XRDML)"),
              ("Scan Axis", "Gonio"), ("Start Position [°2Th.]", "5.0000"), ("End Position [°2Th.]", "70.0000"),
              ("Step Size [°2Th.]", "0.0167"), ("Scan Step Time [s]", "25.0000"), ("Scan Type", "Continuous"),
              ("Anode Material", "Cu"), ("K-Alpha1 [Å]", "1.54060"), ("K-Alpha2 [Å]", "1.54443"),
              ("Generator Settings", "30 mA, 40 kV"), ("Diffractometer Type", "Difratômetro Fictício X1")]
    t = doc.add_table(rows=0, cols=2)
    for k, v in params:
        c = t.add_row().cells; c[0].text = k + ":"; c[1].text = v
    doc.add_heading("Peak List", 2)
    t = doc.add_table(rows=1, cols=6)
    for i, h in enumerate(["Pos. [°2Th.]", "Height [cts]", "FWHM Left [°2Th.]", "d-spacing [Å]", "Rel. Int. [%]", "Matched by"]):
        t.rows[0].cells[i].text = h
    for p in picos:
        c = t.add_row().cells
        for i, v in enumerate(p):
            c[i].text = f"{v}"
    doc.add_heading("Pattern List", 2)
    t = doc.add_table(rows=1, cols=8)
    for i, h in enumerate(["Visible", "Ref. Code", "Score", "Compound Name", "Displacement [°2Th.]", "Scale Factor", "Chemical Formula", "SemiQuant [%]"]):
        t.rows[0].cells[i].text = h
    for nome, d in FASES.items():
        c = t.add_row().cells
        for i, v in enumerate(["*", d["ref"], d["score"], nome, "0.000", d["escala"], d["formula"], d["pct"]]):
            c[i].text = str(v)
    doc.add_heading("Document History", 2)
    doc.add_paragraph("Insert Pattern: - Calcite, - Dolomite, - Quartz")
    doc.save(AQUI / "XX901_relatorio_highscore_ficticio.docx")


# ----------------------------------------------------------------------------- MEV
MASSA = {"P": 30.974, "C": 12.011, "O": 15.999, "Mg": 24.305, "Ca": 40.078, "Si": 28.085, "Al": 26.982, "Au": 196.97}
ESPECTROS = {
    "Spectrum 1": {"C": 12.0, "O": 47.9, "Ca": 40.1},
    "Spectrum 2": {"C": 13.0, "O": 52.0, "Mg": 13.1, "Ca": 21.9},
    "Spectrum 3": {"C": 6.0, "O": 50.0, "Al": 4.0, "Si": 36.0, "Ca": 4.0},
}


def atomico(comp):
    mols = {k: v / MASSA[k] for k, v in comp.items()}
    s = sum(mols.values())
    return {k: round(100 * v / s, 2) for k, v in mols.items()}


def micrografia(seed, fmt):
    rnd = random.Random(seed)
    im = Image.new("L", (640, 480), 90)
    d = ImageDraw.Draw(im)
    for _ in range(260):
        x, y, r = rnd.randint(0, 640), rnd.randint(0, 440), rnd.randint(4, 28)
        d.ellipse([x - r, y - r, x + r, y + r], fill=rnd.randint(60, 210))
    im = im.filter(ImageFilter.GaussianBlur(1.2))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 440, 640, 480], fill=0)
    d.text((10, 452), "FICTICIO  EHT 15.00 kV  WD 10.2 mm  500x  BSE", fill=255)
    d.line([520, 462, 620, 462], fill=255, width=3)
    buf = io.BytesIO(); im.convert("RGB").save(buf, fmt); buf.seek(0)
    return buf


def gerar_mev_docx():
    doc = Document()
    doc.add_heading("Relatório MEV-EDS — DOCUMENTO FICTÍCIO", 1)
    doc.add_paragraph("Sample: XX902")
    doc.add_paragraph("Microscope: Microscópio Fictício MEV-1000")
    doc.add_paragraph("Software: AZtec (simulado)")
    doc.add_picture(micrografia(1, "PNG"), width=Cm(12))
    doc.add_paragraph("Figura 1 – Superfície antes do ataque ácido. Mag = 500x, EHT = 15.00 kV, WD = 10.2 mm, Detector = BSE, barra de 100 µm.")
    doc.add_picture(micrografia(2, "JPEG"), width=Cm(12))
    doc.add_paragraph("Figura 2 – Detalhe dos cristais, 2.00 kx, EHT = 15.00 kV, WD = 9.8 mm, SE, 20 µm.")
    for rot in ("Spectrum 1", "Spectrum 2"):
        doc.add_paragraph(rot)
        comp = ESPECTROS[rot]; at = atomico(comp)
        t = doc.add_table(rows=1, cols=7)
        for i, h in enumerate(["Element", "Line Type", "Apparent Concentration", "k Ratio", "Wt%", "Wt% Sigma", "Atomic %"]):
            t.rows[0].cells[i].text = h
        for el, wt in comp.items():
            c = t.add_row().cells
            for i, v in enumerate([el, "K series", f"{wt * 0.8:.2f}", f"{wt / 300:.5f}", f"{wt:.2f}", "0.21", f"{at[el]:.2f}"]):
                c[i].text = v
        c = t.add_row().cells; c[0].text = "Total:"; c[4].text = "100.00"; c[6].text = "100.00"
    doc.add_paragraph("All results in weight%")
    els = ["C", "O", "Mg", "Al", "Si", "Ca"]
    t = doc.add_table(rows=1, cols=len(els) + 2)
    for i, h in enumerate(["Spectrum Label"] + els + ["Total"]):
        t.rows[0].cells[i].text = h
    for rot, comp in ESPECTROS.items():
        c = t.add_row().cells
        c[0].text = rot
        for i, el in enumerate(els):
            c[i + 1].text = f"{comp[el]:.2f}" if el in comp else ""
        c[-1].text = "100.00"
    for rot in ("Mean", "Std. deviation"):
        c = t.add_row().cells; c[0].text = rot; c[1].text = "10.33"
    doc.save(AQUI / "XX902_mev_relatorio_ficticio.docx")


def gerar_mev_xlsx():
    wb = Workbook(); ws = wb.active; ws.title = "EDS"
    ws.append(["Amostra: XX902 (FICTÍCIO)"])
    ws.append([])
    ws.append(["Ponto", "Elemento", "% Massa", "% Atômico"])
    for i, rot in enumerate(("Spectrum 1", "Spectrum 2"), start=1):
        comp = ESPECTROS[rot]; at = atomico(comp)
        primeiro = True
        for el, wt in comp.items():
            ws.append([f"Ponto {i}" if primeiro else None, el, wt, at[el]])
            primeiro = False
        ws.append([None, "Total", 100.0, 100.0])
    buf = micrografia(3, "PNG")
    img = XLImage(buf); ws.add_image(img, "G2")
    wb.save(AQUI / "XX902_mev_eds_ficticio.xlsx")


# --- relatório no estilo do AZtec (Oxford): uma página por ponto, micrografia abrindo cada grupo ------------------
# Valores e nomes inventados. Reproduz só a ESTRUTURA: cabeçalho repetido, logotipo colorido em toda página,
# micrografia em cinza com os pontos numerados, gráfico colorido do espectro e a tabela com o número do ponto
# numa linha acima do cabeçalho (Element | Line Type | Weight % | Weight % Sigma | Atomic %).
AZTEC = {
    "XX903": {"1": {"C": 12.1, "O": 52.0, "Mg": 13.0, "Ca": 22.9}, "2": {"C": 11.8, "O": 48.1, "Mg": 0.4, "Ca": 39.7},
              "3": {"C": 12.5, "O": 51.2, "Mg": 12.6, "Ca": 23.7}},
    "XX904": {"1": {"C": 12.0, "O": 47.6, "Mg": 0.3, "Ca": 40.1}, "2": {"C": 11.9, "O": 46.9, "P": 1.6, "Mg": 0.2, "Ca": 39.4}},
}


def img_logo():
    im = Image.new("RGB", (150, 71), (20, 40, 110)); d = ImageDraw.Draw(im); d.text((14, 28), "LOGO FICTICIO", fill=(255, 255, 255))
    b = io.BytesIO(); im.save(b, "PNG"); b.seek(0); return b


def img_micro_aztec(nome, n_pontos, seed):
    rnd = random.Random(seed)
    im = Image.new("L", (700, 560), 255); d = ImageDraw.Draw(im)
    d.text((300, 8), nome, fill=0)
    for _ in range(300):
        x, y, r = rnd.randint(0, 700), rnd.randint(30, 520), rnd.randint(4, 30)
        d.ellipse([x - r, y - r, x + r, y + r], fill=rnd.randint(60, 210))
    for k in range(1, n_pontos + 1):
        d.text((80 + 120 * k, 200 + 30 * k), str(k), fill=255)
    d.line([10, 545, 110, 545], fill=0, width=2); d.text((40, 530), "50um", fill=0)
    b = io.BytesIO(); im.convert("RGB").save(b, "PNG"); b.seek(0); return b


def img_espectro(comp, seed):
    im = Image.new("RGB", (900, 400), (30, 70, 120)); d = ImageDraw.Draw(im)
    pos = {"C": 0.28, "O": 0.52, "Mg": 1.25, "P": 2.0, "Ca": 3.69}
    for el, wt in comp.items():
        x = 40 + int(pos.get(el, 5) / 20 * 840); d.line([x, 380, x, 380 - int(wt * 6)], fill=(255, 255, 0), width=4)
    b = io.BytesIO(); im.save(b, "PNG"); b.seek(0); return b


def linhas_aztec(comp):
    at = atomico(comp)
    return [[el, "K series", f"{wt:.2f}", "0.20", f"{at[el]:.2f}"] for el, wt in comp.items()]


def gerar_aztec_pdf():
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    W, H = landscape(A4)
    c = canvas.Canvas(str(AQUI / "XX903_mev_aztec_ficticio.pdf"), pagesize=(W, H))
    logo = ImageReader(img_logo())
    def pagina():
        c.setFont("Helvetica-Bold", 12); c.drawString(74, H - 50, "Carbonato FICTICIO"); c.drawString(W - 130, H - 50, "01-Jan-26")
        c.drawImage(logo, W - 150, 40, 100, 47)
    seed = 10
    for amostra, pontos in AZTEC.items():
        pagina(); c.drawImage(ImageReader(img_micro_aztec(amostra, len(pontos), seed)), 240, 110, 360, 288); c.showPage(); seed += 1
        for rot, comp in pontos.items():
            pagina(); c.drawImage(ImageReader(img_espectro(comp, seed)), 150, 300, 540, 220)
            xs = [77, 266, 460, 606, 740]
            c.setFont("Helvetica", 9); c.drawString(141, 272, rot)
            y = 259
            for x, h in zip([125, 261, 399, 524, 679], ["Element", "Line Type", "Weight %", "Weight % Sigma", "Atomic %"]): c.drawString(x, y, h)
            for linha in linhas_aztec(comp):
                y -= 14
                for x, v in zip(xs, linha): c.drawString(x, y, v)
            y -= 14; c.drawString(77, y, "Total"); c.drawString(456, y, "100.00"); c.drawString(733, y, "100.00")
            c.showPage(); seed += 1
    c.save()


def gerar_aztec_docx():
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = "Carbonato FICTICIO\t\t01-Jan-26"
    doc.add_paragraph("Relatório EDS carbonatos fictício 01 01 2026")   # título no corpo (o AZtec põe): não pode virar nome de ponto
    seed = 10
    for amostra, pontos in AZTEC.items():
        doc.add_picture(img_micro_aztec(amostra, len(pontos), seed), width=Cm(12)); seed += 1
        for rot, comp in pontos.items():
            doc.add_picture(img_espectro(comp, seed), width=Cm(15)); seed += 1
            t = doc.add_table(rows=2, cols=5)
            t.rows[0].cells[0].text = rot
            for i, h in enumerate(["Element", "Line Type", "Weight %", "Weight % Sigma", "Atomic %"]): t.rows[1].cells[i].text = h
            for linha in linhas_aztec(comp):
                cel = t.add_row().cells
                for i, v in enumerate(linha): cel[i].text = v
            cel = t.add_row().cells; cel[0].text = "Total"; cel[2].text = "100.00"; cel[4].text = "100.00"
            doc.add_page_break()
    doc.save(AQUI / "XX903_mev_aztec_ficticio.docx")


# --- exportação do AZtec para Excel (em português) + imagens TIFF do microscópio ------------------------------------
# Reproduz o que o AZtec grava de verdade (valores e imagens inventados):
#   • a aba declara uma dimensão menor que a usada (A1:O22, mas a tabela vai até a linha 26);
#   • colunas "Elemento | Tipo de Linha | Concentração Aparente | Razão k | Wt% | Sigma Wt% | Rótulo Padrão | ...";
#   • o logotipo vem no cabeçalho/rodapé (vmlDrawing) e o gráfico do espectro como desenho na aba;
#   • TIFF de 16 bits do microscópio com as condições numa tag própria (como a 50431 da TESCAN);
#   • TIFF colorido (RGBA, LZW) com o mapa de elementos do EDS.
EW = {"C": 12.0, "O": 48.0, "Ca": 40.0}


def gerar_aztec_xlsx():
    import zipfile
    sst = ["_Placeholder", "Elemento", "Tipo de Linha", "Concentração Aparente", "Razão k", "Wt%", "Sigma Wt%", "Rótulo Padrão",
           "Padrão de Fábrica", "Data de Calibração do Padrão", "Série K", "Sim", "", "Total:", "C Vit", "SiO2", "Wollastonite"]
    idx = {t: i for i, t in enumerate(sst)}
    def cs(ref, t): return f'<x:c r="{ref}" t="s"><x:v>{idx[t]}</x:v></x:c>'
    def cn(ref, v): return f'<x:c r="{ref}" t="n"><x:v>{v}</x:v></x:c>'
    linhas = ['<x:row r="1"><x:c r="A1"/></x:row>']
    cab = ["Elemento", "Tipo de Linha", "Concentração Aparente", "Razão k", "Wt%", "Sigma Wt%", "Rótulo Padrão", "Padrão de Fábrica", "Data de Calibração do Padrão"]
    linhas.append('<x:row r="22">' + "".join(cs(f"{chr(65 + i)}22", t) for i, t in enumerate(cab)) + "</x:row>")
    padrao = {"C": "C Vit", "O": "SiO2", "Ca": "Wollastonite"}
    for k, (el, wt) in enumerate(EW.items()):
        r = 23 + k
        if el not in idx: idx[el] = len(sst); sst.append(el)
        linhas.append(f'<x:row r="{r}">' + cs(f"A{r}", el) + cs(f"B{r}", "Série K") + cn(f"C{r}", 0.1) + cn(f"D{r}", 0.0005) + cn(f"E{r}", f"{wt:.2f}")
                      + cn(f"F{r}", "0.20") + cs(f"G{r}", padrao[el]) + cs(f"H{r}", "Sim") + cs(f"I{r}", "") + "</x:row>")
    linhas.append('<x:row r="26">' + cs("A26", "Total:") + cn("E26", "100.00") + "</x:row>")
    ns = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
    sheet = (f'<?xml version="1.0" encoding="utf-8"?><x:worksheet {ns}><x:dimension ref="A1:O22"/><x:sheetData>' + "".join(linhas)
             + '</x:sheetData><x:drawing r:id="rId3"/><x:legacyDrawingHF r:id="rId2"/></x:worksheet>')
    sst_xml = (f'<?xml version="1.0" encoding="utf-8"?><x:sst {ns} count="2" uniqueCount="2">'
               + "".join(f"<x:si><x:t>{t}</x:t></x:si>" for t in sst) + "</x:sst>")
    R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    arquivos = {
        "[Content_Types].xml": '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
            '<Default Extension="png" ContentType="image/png"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            '<Override PartName="/xl/drawings/drawing.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>',
        "_rels/.rels": f'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="{R}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": f'<?xml version="1.0" encoding="utf-8"?><x:workbook {ns}><x:sheets><x:sheet name="Sheet1" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>',
        "xl/_rels/workbook.xml.rels": f'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": sheet,
        "xl/sharedStrings.xml": sst_xml,
        "xl/worksheets/_rels/sheet1.xml.rels": f'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="{R}/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/><Relationship Id="rId3" Type="{R}/drawing" Target="../drawings/drawing.xml"/></Relationships>',
        "xl/drawings/drawing.xml": '<?xml version="1.0" encoding="utf-8"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>',
        "xl/drawings/_rels/drawing.xml.rels": f'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/image" Target="../media/image2.png"/></Relationships>',
        "xl/drawings/vmlDrawing1.vml": '<xml xmlns:v="urn:schemas-microsoft-com:vml"><v:shape id="RF"><v:imagedata o:relid="rId1" o:title="LOGO"/></v:shape></xml>',
        "xl/drawings/_rels/vmlDrawing1.vml.rels": f'<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/image" Target="../media/image1.png"/></Relationships>',
    }
    plot = Image.new("RGB", (816, 340), (255, 255, 255)); d = ImageDraw.Draw(plot)
    d.line([30, 320, 800, 320], fill=0); d.line([30, 20, 30, 320], fill=0)
    for x, h in [(40, 280), (60, 120), (190, 160)]: d.line([x, 320, x, 320 - h], fill=0, width=2)
    pb = io.BytesIO(); plot.save(pb, "PNG")
    with zipfile.ZipFile(AQUI / "XX905_mev_eds_aztec_ficticio.xlsx", "w", zipfile.ZIP_DEFLATED) as z:
        for nome, conteudo in arquivos.items(): z.writestr(nome, conteudo)
        z.writestr("xl/media/image1.png", img_logo().getvalue())
        z.writestr("xl/media/image2.png", pb.getvalue())


def gerar_tiffs():
    from PIL import TiffImagePlugin
    rnd = random.Random(5)
    arr = np.full((480, 400), 20000, dtype=np.uint16)
    for _ in range(400):
        x, y, r = rnd.randint(0, 400), rnd.randint(0, 480), rnd.randint(4, 25)
        yy, xx = np.ogrid[:480, :400]; arr[(xx - x) ** 2 + (yy - y) ** 2 <= r * r] = rnd.randint(8000, 60000)
    im = Image.fromarray(arr)   # uint16 -> modo I;16
    meta = ("Magnification=2.0000e3\nDate=2026-01-01\nDevice=MICROSCOPIO FICTICIO\nPixelSizeX=100.00e-9\n"
            "Detector=BSE\nHV=15.0000e3\nWD=10.000e-3\n").encode()
    info = TiffImagePlugin.ImageFileDirectory_v2()
    info[271] = "FABRICANTE FICTICIO"
    info[50431] = b"\x00\x01" + meta
    info.tagtype[50431] = 7   # UNDEFINED (bytes), como no arquivo real
    im.save(AQUI / "XX905_mev_micrografia_ficticia.tif", tiffinfo=info)
    mapa = Image.new("RGBA", (300, 320), (0, 0, 0, 255)); px = mapa.load()
    cores = [(230, 0, 200, 255), (230, 230, 0, 255), (0, 200, 0, 255), (0, 120, 255, 255)]
    for y in range(320):
        for x in range(300): px[x, y] = cores[rnd.randrange(4)] if rnd.random() < 0.8 else (40, 40, 40, 255)
    mapa.save(AQUI / "XX905_mev_mapa_eds_ficticio.tiff", compression="tiff_lzw")


if __name__ == "__main__":
    x, y = difratograma()
    gerar_xrdml(x, y)
    picos = lista_picos()
    gerar_csvs(picos)
    gerar_relatorio_highscore(picos)
    gerar_mev_docx()
    gerar_mev_xlsx()
    gerar_aztec_pdf()
    gerar_aztec_docx()
    gerar_aztec_xlsx()
    gerar_tiffs()
    esperado = {
        "drx": {"n_pontos": int(len(x)), "n_picos": len(picos),
                "fases": {n: {"ref": f["ref"], "pct": f["pct"], "formula": f["formula"]} for n, f in FASES.items()}},
        "mev": {k: {"massa": v, "atomico": atomico(v)} for k, v in ESPECTROS.items()},
        "aztec_xlsx": {"massa": EW, "atomico": atomico(EW)},
        "aztec": {a: {r: {"massa": c, "atomico": atomico(c)} for r, c in pts.items()} for a, pts in AZTEC.items()},
    }
    (AQUI / "esperado.json").write_text(json.dumps(esperado, indent=2, ensure_ascii=False), encoding="utf-8")
    print("arquivos fictícios em", AQUI)

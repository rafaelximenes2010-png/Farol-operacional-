// Publica a edição do dia a partir dos PDFs do Power BI (indicadores_flash diário + D-1 REGIONAIS),
// igual ao "Carregar PDF" do app, opcionalmente com a revista do dia (DDS, editorial, farol).
// Grava data/edicoes/<iso>.enc, data/ultimo.enc e, se houver revista, data/revistas/<iso>.enc.
// Uso: FAROL_SENHA=... node scripts/publicar-bi.mjs dia.pdf regionais.pdf [revista.pdf] [--seco]
// dia e regionais também podem ser .txt já no formato do texto do PDF (gerados por scripts/entrada-bi.mjs).
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter(a => !a.startsWith("--"));
const seco = process.argv.includes("--seco"), senha = process.env.FAROL_SENHA || "";
const [dia, reg, rev] = args;
for (const f of [dia, reg, rev].filter(Boolean)) if (!fs.existsSync(f)) { console.error("PDF não encontrado: " + f); process.exit(1); }
if (!dia || !reg) { console.error("Uso: dia.pdf regionais.pdf [revista.pdf]"); process.exit(1); }
if (!seco && !senha) { console.error("Falta FAROL_SENHA"); process.exit(1); }

const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/json" };
const srv = http.createServer((q, r) => {
  const p = path.join(RAIZ, decodeURIComponent(q.url.split("?")[0]).replace(/^\/$/, "/index.html"));
  if (!p.startsWith(RAIZ) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(r);
}).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/index.html`;

// edições já publicadas (cifradas), para calcular o acumulado a partir do dia anterior
const dirEd = path.join(RAIZ, "data/edicoes");
const edicoes = Object.fromEntries(fs.readdirSync(dirEd).filter(f => f.endsWith(".enc")).map(f => [f.slice(0, 10), fs.readFileSync(path.join(dirEd, f), "utf8")]));

// mensagens do dia escritas à mão (textos.json na mesma pasta de dia.txt, gravado por entrada-bi.mjs abrir)
const arqTx = path.join(path.dirname(path.resolve(dia)), "textos.json");
const TEXTOS = dia.endsWith(".txt") && fs.existsSync(arqTx) ? JSON.parse(fs.readFileSync(arqTx, "utf8")) : null;

const nav = await chromium.launch(); const pg = await nav.newPage();
await pg.goto(url); await pg.waitForFunction(() => window.FarolPDF && FarolPDF.parseBI && typeof textoPDF === "function" && typeof mergeFarol === "function");
const bytes = f => Array.from(fs.readFileSync(f));
const entrada = f => f.endsWith(".txt") ? { texto: fs.readFileSync(f, "utf8") } : { bytes: bytes(f) };

const res = await pg.evaluate(async ({ dia, reg, rev, senha, seco, edicoes, DDSX, FAROLX, TEXTOS }) => {
  const toU = arr => Uint8Array.from(arr);
  const txtDe = async (arr, nome) => (await textoPDF(new File([toU(arr)], nome, { type: "application/pdf" }))).join("\n");
  const txtDia = dia.texto != null ? dia.texto : await txtDe(dia.bytes, "dia.pdf"), txtReg = reg.texto != null ? reg.texto : await txtDe(reg.bytes, "regionais.pdf");
  if (FarolPDF.tipo(txtDia) !== "dia") throw new Error("O primeiro arquivo não é o indicadores_flash diário (tabela por dia).");
  if (FarolPDF.tipo(txtReg) !== "reg") throw new Error("O segundo arquivo não é o D-1 REGIONAIS (fechamento por gerente/regional).");
  // dia anterior já publicado, para o acumulado (como o app faz)
  const base0 = Object.keys(edicoes).sort().pop();
  const iso = isoOf(FarolPDF.parseBI(txtDia, txtReg, null).d1.data);
  let prev = null;
  for (const k of Object.keys(edicoes).filter(k => k < iso).sort().reverse()) { try { prev = await decifrar(edicoes[k], senha); break; } catch (e) {} }
  if (!prev && base0) prev = await decifrar(edicoes[base0], senha);
  const Dx = FarolPDF.parseBI(txtDia, txtReg, prev);
  let R = null;
  if (rev) { const txtRev = await txtDe(rev.bytes, "revista.pdf"); const pages = await textoPDF(new File([toU(rev.bytes)], "revista.pdf", { type: "application/pdf" }));
    if (!/MORNING|OPERATIONAL NEWS|Performance por dia/i.test(txtRev)) throw new Error("O PDF da revista não é a Morning Operational News.");
    R = FarolPDF.parse(pages); Dx.dds = R.dds || Dx.dds; Dx.editorial = R.editorial || Dx.editorial; Dx.frase = R.frase || Dx.frase; if (DDSX) Dx.dds = { titulo: "Pare, pense e aja", texto: DDSX, autor: "" }; if (Dx.frase && Dx.frase.autor) Dx.frase.autor = String(Dx.frase.autor).replace(/[.\s]+$/, "");
    if (R.d1 && R.d1.data === Dx.d1.data) { normRegs(Dx); normRegs(R); Dx.farol = R.farol.map(f => [f[0], f[1]]); } }
  if (FAROLX) { mergeFarol(Dx, { farol: JSON.parse(FAROLX) }); Dx.meta = Object.assign(Dx.meta || {}, { farolTipo: "dia" }); }  // farol D-1 lançado à mão
  if (TEXTOS) for (const k of ["dds", "editorial", "frase"]) if (TEXTOS[k]) Dx[k] = Object.assign({ autor: "" }, TEXTOS[k], { manual: true });  // manual: o app não troca pelo banco
  Dx.meta = Object.assign(Dx.meta || {}, { modo: "pdf" });
  const resumo = { chaves: Dx.reg && Dx.reg[0] ? Object.keys(Dx.reg[0]) : null, amostra: Dx.reg && Dx.reg[0], prevFarol: prev && prev.farol ? prev.farol.map(f => f[0]) : null, prevRegNomes: prev && prev.reg ? prev.reg.map(r => r[0]) : null, data: Dx.d1.data, fat: Dx.d1.fat, meta: Dx.d1.meta, acum: Dx.mes && Dx.mes.acum, regionais: (Dx.reg || []).map(r => [r[0], r[1], r[3]]), dds: Dx.dds, frase: Dx.frase, farol: Dx.farol, revista: !!R };
  if (seco) return { resumo };
  if (!prev && !base0) throw new Error("Sem edição anterior para conferir a senha.");
  const ed = await cifrar(Dx, senha);
  const volta = await decifrar(ed, senha); if (volta.d1.data !== Dx.d1.data) throw new Error("Falha na conferência da criptografia.");
  const rv = rev ? await cifrarBytes(toU(rev.bytes), senha) : null;
  return { resumo, iso: isoOf(Dx.d1.data), ed, rv };
}, { dia: entrada(dia), reg: entrada(reg), rev: rev ? { bytes: bytes(rev) } : null, senha, seco, edicoes, DDSX: process.env.DDSX || "", FAROLX: process.env.FAROLX || "", TEXTOS });
await nav.close(); srv.close();

console.log(JSON.stringify(res.resumo, null, 1));
if (!seco) {
  fs.writeFileSync(path.join(RAIZ, `data/edicoes/${res.iso}.enc`), res.ed);
  if (res.rv) fs.writeFileSync(path.join(RAIZ, `data/revistas/${res.iso}.enc`), res.rv);
  fs.writeFileSync(path.join(RAIZ, "data/ultimo.enc"), res.ed);
  console.log("GRAVADO", res.iso);
}

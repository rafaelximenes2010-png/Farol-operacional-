// Entrada automática do Power BI (tarefa diária das 5h).
// A tarefa lê as páginas "Painel de Resultados" e "Fechamento" do indicadores_flash no Chrome do Rafael
// (scripts/ler-powerbi.js), cifra os números com a CHAVE PÚBLICA do repositório e grava data/entrada/<data>.enc.
// O GitHub Actions (publicar-entrada.yml), com o segredo FAROL_SENHA, abre a entrada, monta os textos
// no mesmo formato dos PDFs e publica a edição com scripts/publicar-bi.mjs e publicar-projecao.mjs.
// Ninguém além do Actions precisa da senha da equipe; o repositório é público, mas os números nunca ficam abertos.
//
// Uso:
//   node scripts/entrada-bi.mjs chave                          (Actions, com FAROL_SENHA) imprime a chave pública
//   node scripts/entrada-bi.mjs cifrar painel.json fechamento.json [farol.json] [textos.json]   (tarefa diária) grava data/entrada/<iso>.enc
//     farol.json (opcional): farol D-1 lançado à mão, [["CEARA/NORTE",78], ...]; substitui o % calculado dessas regionais
//     textos.json (opcional): mensagens do dia {dds:{titulo,texto,autor}, editorial:{texto,autor}, frase:{texto,autor}}; vão para o app sem precisar do PDF da revista
//   node scripts/entrada-bi.mjs cifrar-revista revista.pdf AAAA-MM-DD   revista do dia em PDF (publicada com publicar-revista.mjs)
//   node scripts/entrada-bi.mjs abrir data/entrada/<iso>.enc pasta    (Actions, com FAROL_SENHA) grava dia.txt, reg.txt, proj.txt
//   node scripts/entrada-bi.mjs textos painel.json fechamento.json pasta  (teste local, sem cifrar)
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARQ_CHAVE = path.join(RAIZ, "data/entrada-chave.txt");
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex"), SPKI = Buffer.from("302a300506032b656e032100", "hex");
const b64 = b => Buffer.from(b).toString("base64");

function privada(senha) {
  if (!senha) throw new Error("Falta FAROL_SENHA");
  const d = Buffer.from(crypto.hkdfSync("sha256", senha, "farol-entrada-v1", "x25519", 32));
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8, d]), format: "der", type: "pkcs8" });
}
const cruaPub = k => crypto.createPublicKey(k).export({ format: "der", type: "spki" }).subarray(-32);
const objPub = raw => crypto.createPublicKey({ key: Buffer.concat([SPKI, raw]), format: "der", type: "spki" });
const chaveAes = (seg, epk) => Buffer.from(crypto.hkdfSync("sha256", seg, epk, "farol-entrada-aes", 32));

function cifrar(obj) {
  if (!fs.existsSync(ARQ_CHAVE)) throw new Error("data/entrada-chave.txt não existe: rode o workflow publicar-entrada uma vez.");
  const pub = objPub(Buffer.from(fs.readFileSync(ARQ_CHAVE, "utf8").trim(), "base64"));
  const eph = crypto.generateKeyPairSync("x25519"), epk = cruaPub(eph.privateKey);
  const k = chaveAes(crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: pub }), epk);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return JSON.stringify({ v: 1, alg: "x25519-hkdf-aes256gcm", epk: b64(epk), iv: b64(iv), ct: b64(ct), tag: b64(c.getAuthTag()) });
}
function abrir(txt, senha) {
  const j = JSON.parse(txt), epk = Buffer.from(j.epk, "base64");
  const k = chaveAes(crypto.diffieHellman({ privateKey: privada(senha), publicKey: objPub(epk) }), epk);
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(j.iv, "base64")); d.setAuthTag(Buffer.from(j.tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(j.ct, "base64")), d.final()]).toString("utf8"));
}

// ---------- conferência do que foi lido na tela
const lerJson = f => { const t = fs.readFileSync(f, "utf8").trim(); const j = JSON.parse(t); return typeof j === "string" ? JSON.parse(j) : j; };
const num = s => Number(String(s).replace(/\./g, "").replace(",", "."));
function conferir(P, F) {
  const erros = [];
  const filtro = (o, nome) => (o.filtros || []).find(f => new RegExp("^" + nome, "i").test(f[0] || ""));
  const reg = filtro(P, "Regional"); if (!reg || reg[1] !== "Todos") erros.push("Painel: a segmentação Regional precisa estar em “Todos” (está “" + (reg && reg[1]) + "”).");
  const g = (P.grids || []).find(x => x[0] && x[0].includes("Data")); if (!g) { erros.push("Painel: tabela diária não encontrada."); return { erros }; }
  const dias = g.filter(r => /^\d\d\/\d\d$/.test(r[0])), tot = g.find(r => r[0] === "Total");
  if (!dias.length || !tot) erros.push("Painel: tabela diária sem dias ou sem a linha Total.");
  dias.forEach((r, i) => { if (+r[0].slice(0, 2) !== i + 1) erros.push(`Painel: falta o dia ${String(i + 1).padStart(2, "0")} (a lista da tabela precisa ser rolada até o fim).`); });
  const soma = dias.reduce((s, r) => s + num(r[1]), 0); if (tot && Math.abs(soma - num(tot[1])) > dias.length) erros.push(`Painel: soma dos dias (${soma}) difere do Total (${tot[1]}).`);
  const gg = (F.grids || []).find(x => x[0] && x[0][0] === "Gerente"), gr = (F.grids || []).find(x => x[0] && x[0][0] === "Regional");
  if (!gr) erros.push("Fechamento: tabela por regional não encontrada.");
  const tr = gr && gr.find(r => r[0] === "Total"), tol = Math.max(0, +P.toleranciaTotal || 0);   // toleranciaTotal: aceita à mão uma diferença pequena entre os dois relatórios
  if (tr && tot && Math.abs(num(tr[1]) - num(tot[1])) > tol) erros.push(`Fechamento: total por regional (${tr[1]}) difere do acumulado do painel (${tot[1]}).`);
  const m = (P.atualizado || "").match(/(\d\d)\/(\d\d)\/(\d\d)/); if (!m) erros.push("Painel: data “Dados atualizados em” não encontrada.");
  return { erros, dias, tot, gg, gr, atualizado: m ? `${m[1]}/${m[2]}/20${m[3]}` : null };
}

// ---------- textos no mesmo formato que o leitor de PDF do app (parser.js) entende
function textos(P, F) {
  const c = conferir(P, F); if (c.erros.length) throw new Error(c.erros.join("\n"));
  const ult = c.dias[c.dias.length - 1][0], [dd, mm] = ult.split("/").map(Number), anoAt = +c.atualizado.slice(6);
  // virada do ano: relatório atualizado em janeiro com D-1 em dezembro pertence ao ano anterior (o app tira o ano da data "gerado em")
  const virada = mm > +c.atualizado.slice(3, 5), ano = virada ? anoAt - 1 : anoAt;
  const gerado = virada ? `${String(dd).padStart(2, "0")}/${String(mm).padStart(2, "0")}/${ano}, 23:59` : `${c.atualizado}, 05:00`;
  const rs = P.cards.filter(t => /^R\$/.test(t)), pc = P.cards.filter(t => /^\d+%$/.test(t)), base = P.cards.find(t => /^\d{1,3}(\.\d{3}){2,}$/.test(t));
  if (rs.length < 3 || pc.length < 2 || !base) throw new Error("Painel: cartões do topo incompletos: " + JSON.stringify(P.cards));
  const dia = [`indicadores_flash · Painel de Resultados · gerado em ${gerado}`,
    `${rs[0]} ${rs[1]} ${rs[2]} ${pc[0]}`, `${pc[1]}`, `Base`, base,
    `Data Faturamento do dia Meta do dia Atingimento por dia % Faturamento acumulado Margem terceiros Margem agregados`,
    ...c.dias.map(r => r.join(" ")), c.tot.join(" ")].join("\n");
  const linha = r => r.join(" ");
  const reg = [`indicadores_flash · Fechamento · gerado em ${gerado}`,
    `Fechamento por gerente`, ...(c.gg || []).slice(1).map(linha),
    `Fechamento por regional`, ...c.gr.slice(1).map(linha)].join("\n");
  const ultimoDia = new Date(Date.UTC(ano, mm, 0)).getUTCDate(), M = String(mm).padStart(2, "0");
  const semFat = r => /^\d/.test(r[0]) ? r.slice(1) : [r[0], ...r.slice(2)];  // a projeção do PDF não tem a coluna Faturamento
  const proj = [`Projeção de cada regional · ${(F.cards || []).join(" ")}`, `Período 01/${M}/${ano} a ${ultimoDia}/${M}/${ano}`, `Gerado em ${gerado}`,
    `Fechamento por regional`, `Regional Meta Total Atingimento total Atingimento parcial Margem terceiros Margem agregados Projeção Volume`,
    ...c.gr.slice(1).map(r => linha(semFat(r)))].join("\n");
  return { dia, reg, proj, iso: `${ano}-${M}-${String(dd).padStart(2, "0")}` };
}

const [cmd, a, b, d, e] = process.argv.slice(2);
if (cmd === "chave") console.log(b64(cruaPub(privada(process.env.FAROL_SENHA))));
else if (cmd === "cifrar" || cmd === "textos") {
  const P = lerJson(a), F = lerJson(b), t = textos(P, F);   // confere antes de gravar
  if (cmd === "textos") { fs.mkdirSync(d || ".", { recursive: true }); for (const k of ["dia", "reg", "proj"]) fs.writeFileSync(path.join(d || ".", k + ".txt"), t[k]); console.log("Textos gravados para", t.iso); }
  else { const dir = path.join(RAIZ, "data/entrada"); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, t.iso + ".enc");
    const farol = d ? lerJson(d) : null;   // opcional: farol D-1 por regional lançado à mão [[regional, %], ...]
    if (farol && !(Array.isArray(farol) && farol.every(x => Array.isArray(x) && typeof x[0] === "string" && Number.isFinite(+x[1])))) throw new Error("farol.json precisa ser [[regional, %], ...]");
    const msgs = e ? lerJson(e) : null;   // opcional: mensagens do dia
    if (msgs) for (const k of Object.keys(msgs)) if (!["dds", "editorial", "frase"].includes(k) || !msgs[k] || !msgs[k].texto || (k === "dds" && !msgs[k].titulo)) throw new Error("textos.json: campo inválido ou vazio: " + k);
    fs.writeFileSync(f, cifrar({ painel: P, fechamento: F, farol, textos: msgs, lidoEm: new Date().toISOString() })); console.log("GRAVADO", path.relative(RAIZ, f)); }
}
else if (cmd === "cifrar-revista") {
  // revista do dia (Morning Operational News) em PDF: data/entrada/<iso>.enc; o Actions publica com publicar-revista.mjs
  if (!a || !fs.existsSync(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b || "")) throw new Error("Uso: cifrar-revista revista.pdf AAAA-MM-DD (data do D-1)");
  const pdf = fs.readFileSync(a); if (pdf.subarray(0, 5).toString() !== "%PDF-") throw new Error("O arquivo não é PDF.");
  const dir = path.join(RAIZ, "data/entrada"); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, b + ".enc");
  fs.writeFileSync(f, cifrar({ tipo: "revista", iso: b, pdf: b64(pdf), lidoEm: new Date().toISOString() })); console.log("GRAVADO", path.relative(RAIZ, f));
}
else if (cmd === "abrir") {
  const o = abrir(fs.readFileSync(a, "utf8"), process.env.FAROL_SENHA);
  if (o.tipo === "revista") { fs.mkdirSync(b, { recursive: true }); fs.writeFileSync(path.join(b, "revista.pdf"), Buffer.from(o.pdf, "base64")); console.log(o.iso); process.exit(0); }
  const t = textos(o.painel, o.fechamento);
  fs.mkdirSync(b, { recursive: true }); for (const k of ["dia", "reg", "proj"]) fs.writeFileSync(path.join(b, k + ".txt"), t[k]);
  if (o.farol && o.farol.length) fs.writeFileSync(path.join(b, "farol.json"), JSON.stringify(o.farol));
  if (o.textos) fs.writeFileSync(path.join(b, "textos.json"), JSON.stringify(o.textos));   // lido por publicar-bi.mjs na mesma pasta de dia.txt
  console.log(t.iso);
}
else { console.error("Uso: chave | cifrar painel.json fechamento.json | abrir arquivo.enc pasta | textos painel.json fechamento.json pasta"); process.exit(1); }

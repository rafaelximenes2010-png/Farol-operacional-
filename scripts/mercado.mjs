// Busca diária de indicadores oficiais de mercado (Banco Central) e geração de alertas.
// Roda no GitHub Actions; grava data/mercado.json e data/alertas-mercado.json.
import fs from "fs";
import { execFileSync } from "child_process";
const MK = "data/mercado.json", AL = "data/alertas-mercado.json";
const m = JSON.parse(fs.readFileSync(MK, "utf8"));
const al = fs.existsSync(AL) ? JSON.parse(fs.readFileSync(AL, "utf8")) : { alertas: [] };
const hoje = new Date(Date.now() - 3 * 3600e3), dBR = hoje.toISOString().slice(0, 10).split("-").reverse().join("/");
const nf = (v, c) => v.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
const get = async u => { for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: { accept: "application/json" } }); if (r.ok) return r.json(); } catch (e) {} await new Promise(r => setTimeout(r, 2000)); } throw new Error("falha " + u); };
const sgs = async (n, k) => (await get(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${n}/dados/ultimos/${k}?formato=json`)).map(x => ({ d: x.data, v: parseFloat(String(x.valor).replace(",", ".")) }));
const it = id => m.itens.find(x => x.id === id) || (m.macro || []).find(x => x.id === id);
const novos = [];
const alerta = (id, nivel, titulo, texto) => { if (!al.alertas.some(a => a.id === id)) novos.push({ id, nivel, titulo, texto, data: dBR, em: new Date().toISOString() }); };
const log = [];
// PTAX
try {
  const f = d => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}-${d.getFullYear()}`;
  const v = (await get(`https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@a,dataFinalCotacao=@b)?@a='${f(new Date(hoje - 12 * 864e5))}'&@b='${f(hoje)}'&$format=json`)).value;
  if (v.length) { const a = v[v.length - 1], b = v[v.length - 2], p = b ? (a.cotacaoVenda / b.cotacaoVenda - 1) * 100 : 0, dt = a.dataHoraCotacao.slice(0, 10).split("-").reverse().join("/");
    Object.assign(it("usd"), { valor: "R$ " + nf(a.cotacaoVenda, 4), var: (p >= 0 ? "+" : "−") + nf(Math.abs(p), 2) + "%", dir: p >= 0 ? 1 : -1, ref: dt.slice(0, 5) + " · Banco Central" });
    if (Math.abs(p) >= 1) alerta("ptax-" + dt, "importante", `Dólar ${p > 0 ? "sobe" : "cai"} ${nf(Math.abs(p), 2)}%`, `PTAX de ${dt}: R$ ${nf(a.cotacaoVenda, 4)} (Banco Central). Impacta diesel, peças e contratos atrelados ao câmbio.`);
    log.push("ptax ok"); }
} catch (e) { log.push("ptax erro"); }
// Selic
try { const s = await sgs(432, 1), u = it("selic"), ant = parseFloat(String(u.valor).replace(",", "."));
  if (!isNaN(ant) && Math.abs(ant - s[0].v) > 0.001) alerta("selic-" + s[0].d, "importante", `Selic ${s[0].v > ant ? "sobe" : "cai"} para ${nf(s[0].v, 2)}% a.a.`, `Decisão do Copom (Banco Central): de ${nf(ant, 2)}% para ${nf(s[0].v, 2)}% ao ano. Afeta custo de financiamento de frota.`);
  Object.assign(u, { valor: nf(s[0].v, 2) + "% a.a.", ref: "meta vigente · Copom/Banco Central" }); log.push("selic ok");
} catch (e) { log.push("selic erro"); }
// IPCA
try { const [mm, aa] = await Promise.all([sgs(433, 1), sgs(13522, 1)]), u = it("ipca"), ref = mm[0].d.slice(3);
  if (!String(u.ref).startsWith(ref)) alerta("ipca-" + ref, aa[0].v > 4.5 ? "importante" : "info", `IPCA de ${ref}: ${nf(mm[0].v, 2)}%`, `Inflação oficial (IBGE): ${nf(mm[0].v, 2)}% no mês e ${nf(aa[0].v, 2)}% em 12 meses${aa[0].v > 4.5 ? ", acima do teto da meta (4,5%)" : ""}.`);
  Object.assign(u, { valor: nf(mm[0].v, 2) + "%", var: "12 meses: " + nf(aa[0].v, 2) + "%", ref: ref + " · IBGE/BCB" }); log.push("ipca ok");
} catch (e) { log.push("ipca erro"); }
// Ouro B3
try { const g = await sgs(4, 2); const _d = g.length ? g[g.length - 1].d.split("/") : null; if (g.length && (Date.now() - new Date(+_d[2], _d[1] - 1, +_d[0])) < 7 * 864e5) { const a = g[g.length - 1], p = g.length > 1 ? (a.v / g[0].v - 1) * 100 : 0;
  Object.assign(it("ouro"), { valor: "R$ " + nf(a.v, 2) + "/g", var: (p >= 0 ? "+" : "−") + nf(Math.abs(p), 2) + "% no dia", dir: p >= 0 ? 1 : -1, ref: a.d.slice(0, 5) + " · B3 via Banco Central" });
  if (Math.abs(p) >= 2) alerta("ouro-" + a.d, "info", `Ouro ${p > 0 ? "sobe" : "cai"} ${nf(Math.abs(p), 2)}%`, `Ouro na B3: R$ ${nf(a.v, 2)} por grama em ${a.d} (série oficial do Banco Central).`);
  log.push("ouro ok"); } } catch (e) { log.push("ouro erro"); }
// IPCA: texto do detalhe sempre do mesmo mês do número
try { const h = (await get(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados?formato=json&dataInicial=01/12/${hoje.getUTCFullYear() - 2}&dataFinal=${dBR}`)).map(x => ({ d: x.data, v: parseFloat(String(x.valor).replace(",", ".")) })), u = it("ipca"), a = h[h.length - 1], b = h[h.length - 2], [, mm, aa] = a.d.split("/").map(Number), a12 = (await sgs(13522, 1))[0].v;
  const ano = (h.filter(x => x.d.endsWith("/" + aa)).reduce((p, x) => p * (1 + x.v / 100), 1) - 1) * 100;
  if (u.notaRef !== a.d) { if (u.notaRef) { u.nota = `${a.d.slice(3)}: ${nf(a.v, 2)}% (mês anterior ${nf(b.v, 2)}%). No ano: ${nf(ano, 2)}%. Em 12 meses: ${nf(a12, 2)}%${a12 > 4.5 ? ", acima do teto de 4,5% da meta" : ""}.`; u.link = "https://www.ibge.gov.br/estatisticas/economicas/precos-e-custos/9256-indice-nacional-de-precos-ao-consumidor-amplo.html"; } u.notaRef = a.d; }
  u.dir = a.v >= b.v ? 1 : -1; u.validade = new Date(Date.UTC(aa, mm + 1, 13)).toISOString().slice(0, 10); log.push(`ipca detalhe ok (ano ${nf(ano, 2)}%)`);
} catch (e) { log.push("ipca detalhe erro " + (e.message || "")); }
// Copom: data e decisão da última reunião
try { const c = (await get("https://www.bcb.gov.br/api/servico/sitebcb/historicotaxasjuros")).conteudo.filter(x => x.MetaSelic != null && String(x.DataReuniaoCopom).slice(0, 10) <= hoje.toISOString().slice(0, 10)).sort((a, b) => String(b.DataReuniaoCopom).localeCompare(String(a.DataReuniaoCopom)));
  const u = it("selic"), a = c[0], b = c[1], d = String(a.DataReuniaoCopom).slice(0, 10).split("-").reverse().join("/"), dif = a.MetaSelic - b.MetaSelic, v = `${dif > 0 ? "alta" : dif < 0 ? "corte" : "mantida"} (Copom ${d.slice(0, 5)})`;
  if (Math.abs(parseFloat(String(u.valor).replace(",", ".")) - a.MetaSelic) < 0.001) { if (u.var !== v) { u.var = v; u.nota = `Taxa básica de juros definida pelo Copom. Na reunião de ${d}: ${nf(a.MetaSelic, 2)}% a.a. (antes ${nf(b.MetaSelic, 2)}%).`; } u.dir = Math.sign(dif); }
  log.push("copom ok " + d);
} catch (e) { log.push("copom erro"); }
// PIB trimestral (IBGE · SIDRA 5932, PIB a preços de mercado)
try { const j = await get("https://servicodados.ibge.gov.br/api/v3/agregados/5932/periodos/-1/variaveis/6561%7C6562%7C6563%7C6564?localidades=N1%5Ball%5D&classificacao=11255%5B90707%5D"), g = {}; let per;
  j.forEach(v => { const s = v.resultados[0].series[0].serie; per = Object.keys(s)[0]; g[v.id] = parseFloat(s[per]); });
  if ([6561, 6562, 6563, 6564].some(k => !isFinite(g[k]))) throw 0;
  const aa = +per.slice(0, 4), t = +per.slice(4), u = it("pib"), s = v => (v >= 0 ? "+" : "−") + nf(Math.abs(v), 1) + "%", ref = `${t}º tri/${String(aa).slice(2)} · IBGE`;
  if (u.ref !== ref) { u.nota = `${t}º trimestre de ${aa}: ${s(g[6564])} sobre o trimestre anterior (com ajuste sazonal), ${s(g[6561])} sobre o mesmo trimestre do ano anterior, ${s(g[6563])} no ano e ${s(g[6562])} em 4 trimestres.`; u.link = "https://sidra.ibge.gov.br/tabela/5932";
    alerta("pib-" + per, "importante", `PIB do ${t}º tri/${aa}: ${s(g[6564])}`, u.nota); }
  Object.assign(u, { valor: s(g[6564]) + " no tri", var: s(g[6561]) + " a/a", dir: g[6564] >= 0 ? 1 : -1, ref, validade: new Date(Date.UTC(aa, t * 3 + 5, 10)).toISOString().slice(0, 10) }); log.push(`pib ok ${per} ${u.valor} ${u.var}`);
} catch (e) { log.push("pib erro " + (e.message || "")); }
// Diesel S10 (ANP · resumo semanal em planilha); só avança, nunca volta de semana
try { const iso = d => d.toISOString().slice(0, 10), sab = new Date(hoje); sab.setUTCDate(sab.getUTCDate() - ((sab.getUTCDay() + 1) % 7 || 7)); let ok = 0; const erros = [];
  const semana = async fim => { const ini = new Date(fim - 6 * 864e5), url = `https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/arquivos-lpc/${iso(fim).slice(0, 4)}/resumo_semanal_lpc_${iso(ini)}_${iso(fim)}.xlsx`;
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } }); if (!r.ok) throw new Error("http " + r.status);
    fs.writeFileSync("/tmp/anp.xlsx", Buffer.from(await r.arrayBuffer())); const z = f => execFileSync("unzip", ["-p", "/tmp/anp.xlsx", f], { maxBuffer: 1e9 }).toString();
    const tx = x => [...x.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(a => a[1]).join(""), ss = [...z("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(a => tx(a[1]));
    for (const f of execFileSync("unzip", ["-Z1", "/tmp/anp.xlsx"]).toString().split("\n").filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f))) { let cab = null;
      for (const l of z(f).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) { const o = {}; for (const c of l[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) { const v = (c[3] || "").match(/<v>([^<]*)<\/v>/); o[c[1]] = /t="s"/.test(c[2]) ? ss[+v?.[1]] : v ? v[1] : tx(c[3] || ""); }
        const vals = Object.values(o).map(v => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase());
        if (vals.includes("PRODUTO")) { if (vals.some(v => /^(ESTADOS?|REGIAO|MUNICIPIOS?)$/.test(v))) break; cab = {}; Object.keys(o).forEach((k, i) => cab[vals[i]] = k); continue; }
        if (cab && vals.some(v => /DIESEL S-?10/.test(v))) { const n = k => parseFloat(o[cab[k]]), p = n("PRECO MEDIO REVENDA"); if (p > 3 && p < 15) return { p, postos: n("NUMERO DE POSTOS PESQUISADOS"), min: n("PRECO MINIMO REVENDA"), max: n("PRECO MAXIMO REVENDA"), ini, fim }; } } } throw new Error("layout"); };
  for (let k = 0; k < 3 && !ok; k++) { const fim = new Date(sab - k * 7 * 864e5), u = it("diesel"); if (u.semFim && iso(fim) < u.semFim) break;
    try { const a = await semana(fim), b = await semana(new Date(fim - 7 * 864e5)), p = (a.p / b.p - 1) * 100, dm = d => iso(d).slice(5).split("-").reverse().join("/");
      Object.assign(u, { valor: "R$ " + nf(a.p, 2) + "/L", var: (p >= 0 ? "+" : "−") + nf(Math.abs(p), 2) + "% na semana", dir: Math.sign(p), ref: `semana ${dm(a.ini)}–${dm(a.fim)}`, semFim: iso(fim), validade: iso(new Date(+fim + 11 * 864e5)), nota: `Média nacional de revenda da ANP: R$ ${nf(a.p, 2)} por litro (semana anterior R$ ${nf(b.p, 2)}).${a.postos ? ` ${a.postos.toLocaleString("pt-BR")} postos.` : ""}${a.min && a.max ? ` Mínimo R$ ${nf(a.min, 2)} e máximo R$ ${nf(a.max, 2)}.` : ""}` }); 
      const SD = "data/setores-dia.json", hd = JSON.parse(fs.readFileSync(SD, "utf8")), c = hd.setores.combustiveis, q = c.det[0], g = q.grafs[0].it, lb = dm(a.fim), v = nf(a.p, 2);
      c.ref = "ANP · " + u.ref; c.linhas[0][0] = `Diesel S10: ${u.valor} (${u.var})`; q.kpis[0] = ["Diesel S10 revenda", u.valor, u.var.replace("na ", ""), u.dir]; if (g[g.length - 1][0] !== lb) { g.push([lb, a.p, v, "", u.dir]); if (g.length > 8) g.shift(); q.pontos = [`Média nacional de R$ ${v} na semana até ${lb}, contra R$ ${nf(b.p, 2)} na anterior.`, q.pontos[q.pontos.length - 1]]; }
      fs.writeFileSync(SD, JSON.stringify(hd, null, 1)); ok = 1; log.push(`diesel ok ${u.ref} ${u.valor}`); } catch (e) { erros.push(iso(fim) + " " + e.message); } }
  if (!ok) log.push("diesel sem novidade (" + erros.join("; ") + ")");
} catch (e) { log.push("diesel erro " + e.message); }
const venc = m.itens.concat(m.macro || [], m.setores || []).filter(x => x.validade && x.validade < hoje.toISOString().slice(0, 10)).map(x => x.id);
if (venc.length) console.log("::warning::Aguardando dado novo: " + venc.join(", "));
if (log.some(l => / ok/.test(l))) m.atualizado = dBR; m.buscaAuto = new Date().toISOString();
al.alertas = novos.concat(al.alertas).slice(0, 40); al.atualizado = new Date().toISOString();
fs.writeFileSync(MK, JSON.stringify(m, null, 1)); fs.writeFileSync(AL, JSON.stringify(al, null, 1));
console.log(log.join(" | "), "· novos alertas:", novos.length);

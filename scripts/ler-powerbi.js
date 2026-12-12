// Lê a página aberta do relatório indicadores_flash no Power BI (no Chrome do Rafael) e devolve JSON
// com os cartões do topo e as tabelas, como aparecem na tela. Usado pela tarefa diária das 5h:
// o texto deste arquivo é executado na aba do Power BI (javascript_tool) e o resultado vai para
// node scripts/entrada-bi.mjs. Células vazias são omitidas, como no PDF exportado.
(() => {
  const limpa = t => (t || "").split("\n")[0].trim();
  const grids = [...document.querySelectorAll("[role=grid]")].map(g =>
    [...g.querySelectorAll("[role=row]")].map(r =>
      [...r.querySelectorAll("[role=gridcell],[role=columnheader],[role=rowheader]")]
        .map(c => limpa(c.innerText)).filter(t => t && !/^Sele[çc][ãa]o|^Selecionar|^Formata/.test(t))
    ).filter(r => r.length));
  const cards = [...document.querySelectorAll("visual-container, .visual-container")]
    .filter(v => !v.querySelector("[role=grid]"))
    .map(v => v.innerText.replace(/\s+/g, " ").trim())
    .filter(t => t && t.length < 160 && /\d/.test(t));
  const topo = [...document.querySelectorAll("button, span, div")].map(e => e.childElementCount ? "" : e.textContent.trim())
    .find(t => /^Dados atualizados em \d\d\/\d\d\/\d\d/.test(t)) || "";
  const regional = [...document.querySelectorAll("[role=combobox]")].map(c => [c.getAttribute("aria-label"), c.innerText.trim()]);
  return JSON.stringify({ atualizado: topo, filtros: regional, cards: [...new Set(cards)], grids });
})()

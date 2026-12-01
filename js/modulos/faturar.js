// ============================================================
// MÓDULO FATURAR — nota a prazo → fatura (réplica TecnoX, dark)
// Fase A: Títulos em Aberto (fiado agrupado por cliente), lê oct_pdv_notas_prazo.
// Fase B: gera/lista Faturas — usa oct_faturas (acende quando a migração rodar).
// Abas: Títulos em Aberto · Faturas em Aberto · Faturas Liquidadas.
// ============================================================

function _fatEsc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
function _fatMoney(v) { return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function _fatData(v) {
  if (!v) return "";
  // "AAAA-MM-DD" sem hora: new Date() le como UTC e o Brasil (UTC-3) volta um
  // dia -- vencimento 31/08 aparecia 30/08. Data pura se formata na mao.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  if (m) return m[3] + "/" + m[2] + "/" + m[1];
  return new Date(v).toLocaleDateString("pt-BR");
}
// prazo padrão da empresa (dias) — sugestão da 1ª parcela ao parcelar um título.
function _fatPrazoDias() { return Number(window._fatPrazo || 30); }
// Vencimento do TÍTULO = o DIA DA VENDA, como no TecnoX (pedido do Ronan,
// 03/10/2026): o atraso conta desde o abastecimento. Antes era a venda + o prazo
// padrão (30 dias) -- vencimento inventado, que o TecnoX não usa. O prazo de
// pagamento de verdade é o da FATURA (gerada com o prazo do cliente).
// Vencimento gravado no próprio título (parcela de título) continua valendo.
function _fatVencDe(t) {
  if (t && t.vencimento) return new Date(String(t.vencimento).slice(0, 10) + "T00:00:00");
  const base = t && (t.registrado_em || t.criado_em);
  if (!base) return null;
  const d = new Date(base); d.setHours(0, 0, 0, 0);
  return d;
}
// SALDO ANTERIOR DO TECNOX (03/10/2026): dívida antiga que o TecnoX mostra no
// saldo do cliente e não tem cupom no banco do posto (o espelho cria com data de
// 31/07). No TecnoX ela JÁ É faturada/cobrada (ex.: JOAO VITOR fatura 259032 de
// R$ 315,63, MARCINHO fatura 258770) -- as faturas de lá ficam no servidor
// remoto, fora do alcance do Octano. Faturar aqui de novo cobraria o cliente duas
// vezes; quando ele paga no TecnoX, o espelho dá baixa sozinho.
function _fatEhSaldoAnt(t) { return /^\s*saldo anterior/i.test((t && t.observacao) || ""); }
function _fatAtrasoDias(venc) {
  if (!venc) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const v = new Date(venc); v.setHours(0, 0, 0, 0);
  return Math.round((hoje - v) / 86400000);   // >0 vencido
}

async function moduloFaturar() {
  const conteudo = document.getElementById("conteudo");
  conteudo.innerHTML = "<p style='color:#888;padding:20px'>Carregando...</p>";
  const session = await getSession();
  const { data: perfil } = await sb.from("oct_perfis").select("empresa_id").eq("id", session.user.id).single();
  const eid = (typeof empresaAtiva === "function") ? empresaAtiva() : perfil?.empresa_id;
  if (!eid) { conteudo.innerHTML = "<p style='color:#f44;padding:20px'>Configure sua empresa.</p>"; return; }
  window._fatEid = eid;
  window._fatSel = window._fatSel || new Set();
  window._fatAba = window._fatAba || "abertos";
  window._fatF = window._fatF || _fatFVazio();
  // clientes do posto: o filtro de cliente vale para as três abas
  if (!window._fatClientes || window._fatClientes.eid !== eid || !window._fatClientes.func) {
    const r = await _fatTodas(() => sb.from("oct_pessoas").select("id,nome,tecnox_cod,classificacoes").eq("empresa_id", eid).order("nome").order("id"));
    // código do cliente (20/10/2026): o do TecnoX para quem veio de lá, 10001+ para cliente novo
    window._fatClientes = { eid, lista: r.data || [], cod: Object.fromEntries((r.data || []).filter(p => p.tecnox_cod != null).map(p => [p.id, p.tecnox_cod])),
      // funcionário = cadastro de Pessoas com a classificação "Funcionário" (07/11/2026)
      func: new Set((r.data || []).filter(p => (p.classificacoes || []).includes("funcionario")).map(p => p.id)) };
  }
  conteudo.innerHTML = `
    ${_fatEstilo()}
    <div class="fat-janela" id="fat-janela">
      <div class="fat-titbar">🧾 Faturamento — Notas a Prazo</div>
      <div id="fat-filtros-c"></div>
      <div class="fat-abas">
        <button class="fat-aba" id="fat-aba-abertos" onclick="fatAba('abertos')">Notas/Títulos em Aberto</button>
        <button class="fat-aba" id="fat-aba-faturas" onclick="fatAba('faturas')">Faturas em Aberto</button>
        <button class="fat-aba" id="fat-aba-liquidadas" onclick="fatAba('liquidadas')">Faturas Liquidadas</button>
      </div>
      <div id="fat-corpo" style="padding:0"></div>
    </div>`;
  _fatPainelRender();
  _fatAjustarAltura();
  if (!window._fatAlturaOn) { window.addEventListener("resize", _fatAjustarAltura); window._fatAlturaOn = true; }
  fatAba(window._fatAba);
  // as outras duas listas já ficam lidas: trocar de aba depois é instantâneo
  setTimeout(() => _fatPreCarregar(eid), 400);
}

// ---------- LISTAS GUARDADAS: trocar de aba sem piscar (03/10/2026) ----------
// Trocar de aba apagava a lista ("Carregando...") até o banco responder, e o
// recebido/saldo chegava linha a linha -- a tela piscava a cada troca. Como no
// TecnoX, agora a troca desenha NA HORA o que já foi lido; a conferência com o
// banco roda por trás e só redesenha se algo mudou (mantendo a rolagem).
// Depois de qualquer ação (gerar, receber, excluir...) o guardado é descartado.
function _fatInvalidar() {
  window._fatListas = null;
  window._fatTitCache = null;
}
function _fatPreCarregar(eid) {
  if (window._fatEid !== eid || !document.getElementById("fat-corpo")) return;
  ["aberta", "liquidada"].forEach(st => {
    if (_fatListaCache(st)) return;
    if (window._fatAba === (st === "liquidada" ? "liquidadas" : "faturas")) return;   // essa a aba já está lendo
    _fatBuscarFaturas(st).then(d => { if (!d.error && window._fatEid === eid && !_fatListaCache(st)) _fatGuardaLista(st, d); });
  });
  if (window._fatAba !== "abertos" && !window._fatTitCache) fatListarTitulos();   // só guarda (aba não é a dela)
}

function fatAba(aba) {
  window._fatAba = aba;
  clearTimeout(_fatAutoTimer);      // troca de aba cancela a reconferencia
  ["abertos", "faturas", "liquidadas"].forEach(a => {
    const el = document.getElementById("fat-aba-" + a);
    if (el) el.classList.toggle("ativa", a === aba);
  });
  _fatPainelAplicar();
  if (aba === "abertos") fatListarTitulos();
  else fatListarFaturas(aba === "liquidadas" ? "liquidada" : "aberta");
}

// O PostgREST devolve no máximo 1000 linhas e corta o resto CALADO. A aba
// carregava TODOS os títulos do posto (pagos, faturados, cancelados) e só depois
// filtrava "em aberto": no Florestal (1.246 títulos) os em aberto mais antigos
// ficavam fora do corte -- em 03/10/2026 a fatura do José Fernando foi excluída,
// os 2 títulos (mar/2025) voltaram para aberto no banco e não apareceram.
// Agora o status vai para o banco e a leitura pagina até acabar.
async function _fatTodas(montar) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const r = await montar().range(off, off + 999);
    if (r.error) return { data: out.length ? out : null, error: r.error };
    out.push(...(r.data || []));
    if ((r.data || []).length < 1000) return { data: out, error: null };
  }
}

// Cabeçalho parado e só a tabela rolando: a janela do Faturar tem de ter a
// altura EXATA da área de conteúdo. Calculada aqui (e a cada redimensionar) em
// vez de só no CSS -- o :has() que fazia isso é ignorado CALADO por navegador
// desatualizado, e aí a página voltava a rolar inteira (03/10/2026).
function _fatAjustarAltura() {
  const j = document.getElementById("fat-janela");
  const c = document.getElementById("conteudo");
  if (!j || !c || !c.contains(j)) return;
  const cs = getComputedStyle(c), js = getComputedStyle(j);
  const livre = c.clientHeight - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0)
    - parseFloat(js.marginTop || 0) - parseFloat(js.marginBottom || 0);
  // janela muito baixa: deixa a página rolar em vez de espremer a tabela
  j.style.height = Math.max(460, Math.floor(livre)) + "px";
}

// ---------- Aba: Títulos em Aberto ----------
async function fatListarTitulos() {
  const corpo = document.getElementById("fat-corpo");
  const eid = window._fatEid;
  const F = window._fatF = window._fatF || _fatFVazio();
  const naAba = () => window._fatAba === "abertos" && !!document.getElementById("fat-corpo");
  const c0 = window._fatTitCache;
  const temGuardado = c0 && c0.eid === eid && c0.status === F.status;
  let apaguei = false;
  if (naAba()) {
    if (temGuardado) _fatRenderTitulos();
    else if (!corpo.querySelector(".fat-gridwrap")) corpo.innerHTML = "<p style='color:#888;padding:20px'>Carregando títulos...</p>";
    else { corpo.style.opacity = ".55"; apaguei = true; }   // a anterior fica, apagada, até a nova chegar
  }
  const titQ = () => {
    let q = sb.from("oct_pdv_notas_prazo").select("*").eq("empresa_id", eid);
    if (F.status === "aberto" || F.status === "vencido") q = q.or("status.is.null,status.eq.aberto");
    else if (F.status === "pago" || F.status === "parcelado") q = q.eq("status", F.status);
    return q.order("registrado_em", { ascending: false }).order("id");   // id: ordem estável entre as páginas
  };
  const [tiRes, empRes] = await Promise.all([
    _fatTodas(titQ),
    sb.from("oct_empresas").select("prazo_padrao_dias").eq("id", eid).single().then(r => r, () => ({ data: null })),
  ]);
  if (apaguei && corpo) corpo.style.opacity = "";
  if (window._fatEid !== eid || tiRes.error) return;
  window._fatPrazo = (empRes.data && empRes.data.prazo_padrao_dias) || 30;
  const novo = { eid, status: F.status, todos: tiRes.data || [] };
  novo.ass = JSON.stringify(novo.todos);
  const mudou = !temGuardado || !c0 || c0.ass !== novo.ass;
  window._fatTitCache = novo;
  if (!naAba() || novo.status !== (window._fatF || {}).status) return;   // trocou de aba/status enquanto lia
  // o painel fica; só as formas podem mudar com o status (pagos têm outras)
  const selForma = document.getElementById("fat-c-forma");
  if (selForma && mudou) selForma.innerHTML = _fatFormasOpts();
  if (mudou) _fatRenderTitulos(true);
}

function _fatFormasOpts() {
  const c = window._fatTitCache || { todos: [] }, F = window._fatF || {};
  const formas = Array.from(new Set(c.todos.map(t => (t.forma_nome || "").trim()).filter(Boolean))).sort();
  return '<option value="">Todas</option>' +
    formas.map(fn => `<option value="${_fatEsc(fn)}" ${F.forma === fn ? "selected" : ""}>${_fatEsc(fn)}</option>`).join("");
}

// ---------- PAINEL DE FILTROS ÚNICO (03/10/2026) ----------
// Pedido do Ronan, comparando com o TecnoX: lá, trocar entre Notas/Títulos,
// Faturas em Aberto e Liquidadas só troca a LISTA -- os filtros de cima ficam
// congelados. Aqui também: um painel só, desenhado uma vez, que vale para as
// três listas (o que não se aplica à aba fica apagado, com o motivo no título).
// Filtrar nunca redesenha o painel: o cursor fica onde estava.
// título PAGO tem saldo (valor) zero: a lista mostra o valor da nota (23/10/2026 — aparecia R$ 0,00)
function _fatValorTela(t) { return t.status === "pago" && t.valor_original != null ? Number(t.valor_original) : Number(t.valor || 0); }
function _fatFVazio() {
  return { cli: "", forma: "", status: "aberto", de: "", ate: "", vde: "", vate: "", lde: "", late: "", busca: "", func: false };
}
// FILTRO DE FUNCIONÁRIOS (07/11/2026, Ronan: "quando clicar aparecer só faturas relacionadas a funcionários"):
// vale para as três abas; quem é funcionário vem do cadastro de Pessoas (classificação "Funcionário")
function _fatEhFunc(id) { const s = (window._fatClientes || {}).func; return !!(id && s && s.has(id)); }
function fatFiltroFunc() {
  const F = window._fatF = window._fatF || _fatFVazio();
  F.func = !F.func;
  if (F.func && F.cli && !_fatEhFunc(F.cli)) F.cli = "";   // cliente escolhido não é funcionário: sai do filtro
  if (window._fatAba === "abertos") window._fatSel = new Set();
  _fatPainelRender();   // o botão acende e a lista de clientes passa a ser só de funcionários
  _fatFiltrar();
}
function _fatIsoLocal(v) {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d)) return "";
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// código do cliente na frente do nome, como no TecnoX ("16 · UNIVERSIDADE…")
function _fatCod(id) { const m = (window._fatClientes || {}).cod || {}; return id && m[id] != null ? m[id] : null; }
function _fatCodHtml(id) { const c = _fatCod(id); return c != null ? `<span style="color:#93c5fd;font-variant-numeric:tabular-nums">${c}</span> · ` : ""; }
function _fatPainelRender() {
  const el = document.getElementById("fat-filtros-c");
  if (!el) return;
  const F = window._fatF = window._fatF || _fatFVazio();
  const nFunc = ((window._fatClientes || {}).func || new Set()).size;
  const cli = ((window._fatClientes || {}).lista || []).filter(p => !F.func || _fatEhFunc(p.id));
  const nomesFunc = ((window._fatClientes || {}).lista || []).filter(p => _fatEhFunc(p.id)).map(p => p.nome).join(", ");
  const data = (campo, tit) => `<input type="date" class="fat-inp" id="fat-c-${campo}" value="${F[campo] || ""}"
      onchange="fatSetF('${campo}',this.value)" title="${tit}">`;
  el.innerHTML = `
    <div class="fat-filtros" style="border-bottom:none;padding-bottom:4px">
      <span class="fat-c-g">Cliente:
        <select class="fat-sel" id="fat-c-cli" onchange="fatSetF('cli',this.value)" style="max-width:360px">
          <option value="">${F.func ? "Todos os funcionários" : "Todos os clientes"}</option>
          ${cli.map(p => `<option value="${p.id}" ${F.cli === p.id ? "selected" : ""}>${p.tecnox_cod != null ? p.tecnox_cod + " · " : ""}${_fatEsc(p.nome)}</option>`).join("")}
        </select></span>
      <button class="fat-btn mini${F.func ? " fat-func-on" : ""}" id="fat-c-func" onclick="fatFiltroFunc()"
        title="${nFunc ? (F.func ? "Mostrando só funcionários — clique para ver todos os clientes" : "Mostrar só o que é de funcionários") + " (" + nFunc + " no cadastro: " + _fatEsc(nomesFunc) + ")"
          : "Nenhuma pessoa com a classificação Funcionário no cadastro de Pessoas deste posto"}">👷 Funcionários${F.func ? " ✓" : ""}</button>
      <input class="fat-inp" id="fat-c-busca" type="search" autocomplete="off" placeholder="🔍 nome, NFC-e ou nº da fatura"
        value="${_fatEsc(F.busca || "")}" oninput="fatSetFBusca(this.value)" style="width:230px">
      <span class="fat-c-g" id="fat-c-g-status">Status:
        <select class="fat-sel" id="fat-c-status" onchange="fatSetF('status',this.value)">
          ${[["aberto", "Em aberto"], ["vencido", "Vencidos"], ["pago", "Pagos"], ["parcelado", "Parcelados"], ["todos", "Todos"]]
            .map(o => `<option value="${o[0]}" ${F.status === o[0] ? "selected" : ""}>${o[1]}</option>`).join("")}
        </select></span>
      <span class="fat-c-g" id="fat-c-g-forma">Forma:
        <select class="fat-sel" id="fat-c-forma" onchange="fatSetF('forma',this.value)">${_fatFormasOpts()}</select></span>
      <span class="fat-c-g">Ordenar por <select class="fat-sel" id="fat-c-ordem" onchange="fatOrdenarSelC(this.value)"></select></span>
    </div>
    <div class="fat-filtros">
      <span class="fat-c-g">Emissão: ${data("de", "de")} a ${data("ate", "até")}</span>
      <span class="fat-c-g">Vencimento: ${data("vde", "de")} a ${data("vate", "até")}</span>
      <span class="fat-c-g" id="fat-c-g-liq">Liquidação: ${data("lde", "de")} a ${data("late", "até")}</span>
      <button class="fat-btn mini" onclick="fatLimparF()" title="Limpar todos os filtros">🧽 Limpar</button>
      <span id="fat-c-resumo" style="margin-left:auto;color:#9aa"></span>
    </div>`;
  _fatPainelAplicar();
}
// liga/desliga o que não vale na aba aberta e mostra a ordem DESTA lista
function _fatPainelAplicar() {
  const aba = window._fatAba;
  const liga = (id, on, porque) => {
    const g = document.getElementById(id);
    if (!g) return;
    g.classList.toggle("fat-c-off", !on);
    g.title = on ? "" : porque;
    g.querySelectorAll("select,input").forEach(x => { x.disabled = !on; });
  };
  liga("fat-c-g-status", aba === "abertos", "Vale só para Notas/Títulos em Aberto");
  liga("fat-c-g-forma", aba === "abertos", "Vale só para Notas/Títulos em Aberto");
  liga("fat-c-g-liq", aba === "liquidadas", "Vale só para Faturas Liquidadas");
  const sel = document.getElementById("fat-c-ordem");
  if (!sel) return;
  const o = (aba === "abertos" ? window._fatOrdT : window._fatOrdF) || {};
  const atual = o.campo ? o.campo + ":" + o.dir : "";
  const ops = _FAT_ORD_OPCOES.filter(([v]) => aba !== "abertos" || !v.startsWith("numero"));
  sel.innerHTML = (!atual ? '<option value="" selected>Emissão — mais nova primeiro</option>' : "") +
    (atual && !ops.some(([v]) => v === atual) ? `<option value="${atual}" selected>(pela coluna)</option>` : "") +
    ops.map(([v, r]) => `<option value="${v}" ${v === atual ? "selected" : ""}>${r}</option>`).join("");
}
function fatOrdenarSelC(v) {
  if (!v) return;
  const [campo, dir] = v.split(":");
  // a mesma ordem vale para as três listas (Nº só existe nas faturas)
  window._fatOrdF = { campo, dir };
  if (campo !== "numero") window._fatOrdT = { campo, dir };
  _fatPainelAplicar();
  if (window._fatAba === "abertos") _fatTitulosDeNovo();
  else fatListarFaturas(window._fatAba === "liquidadas" ? "liquidada" : "aberta");
}
function _fatFiltrar() {
  if (!document.getElementById("fat-corpo")) return;
  if (window._fatAba === "abertos") _fatTitulosDeNovo();
  else _fatAplicarBuscaF();
}

// Maiores devedores: uma linha (antes eram cartões que empurravam a lista).
// Clicar no nome filtra o cliente; a linha recolhe e o estado fica guardado.
function _fatDevsHtml(devedores) {
  if (!devedores.length) return "";
  let fechado = false;
  try { fechado = localStorage.getItem("fat_devs_fechado") === "1"; } catch (e) { /* sem storage */ }
  const chips = devedores.slice(0, 12).map(d => `<span class="fat-dev">
      <span class="fat-dev-nome" ${d.id ? `onclick="fatDevFiltrar('${d.id}')" title="Filtrar por ${_fatEsc(d.nome)}"` : ""}>${_fatEsc(d.nome)}</span>
      <b>R$ ${_fatMoney(d.total)}</b> <span class="fat-dev-q">${d.qtd}</span>${d.id
        ? ` <span class="fat-dev-cob" onclick="fatCobrar('${d.id}')" title="Cobrar este cliente">💬</span>` : ""}</span>`).join("");
  return `<div class="fat-devs">
    <button class="fat-devs-bt" onclick="fatDevsAlternar()">${fechado ? "▸" : "▾"} Maiores devedores (${devedores.length})</button>
    ${fechado ? "" : `<div class="fat-devs-lista">${chips}</div>`}</div>`;
}
function fatDevsAlternar() {
  try {
    const f = localStorage.getItem("fat_devs_fechado") === "1";
    localStorage.setItem("fat_devs_fechado", f ? "0" : "1");
  } catch (e) { /* sem storage: fica como está */ }
  _fatTitulosDeNovo();
}
function fatDevFiltrar(id) {
  const sel = document.getElementById("fat-c-cli");
  if (sel) sel.value = id;
  fatSetF("cli", id);
}

// Desenha a aba com o que JÁ foi lido. Cliente, forma, datas, busca e ordem
// filtram na hora, sem voltar ao banco: ir ao banco a cada pausa da digitação
// apagava o campo de busca no meio ("jose fernando" virava "joser", 03/10/2026).
// Só o Status muda o que se lê (o filtro de status vai para o banco).
function _fatRenderTitulos(manterRolagem) {
  const corpo = document.getElementById("fat-corpo");
  const c = window._fatTitCache;
  if (!corpo || !c) return;
  const rolagem = manterRolagem ? (corpo.querySelector(".fat-gridwrap")?.scrollTop || 0) : 0;
  const F = window._fatF;
  const todos = c.todos;
  const ehAberto = t => !t.status || t.status === "aberto";
  // aplica filtros (client-side sobre o carregado)
  let titulos = todos.filter(t => {
    // status
    if (F.status === "aberto" && !ehAberto(t)) return false;
    if (F.status === "vencido") { if (!ehAberto(t)) return false; const a = _fatAtrasoDias(_fatVencDe(t)); if (!(a > 0)) return false; }
    if (F.status === "pago" && t.status !== "pago") return false;
    if (F.status === "parcelado" && t.status !== "parcelado") return false;
    if (F.cli && t.cliente_id !== F.cli) return false;
    if (F.func && !_fatEhFunc(t.cliente_id)) return false;
    if (F.forma) { const fn = (t.forma_nome || "").toLowerCase(); if (fn.indexOf(F.forma.toLowerCase()) < 0) return false; }
    const emi = _fatIsoLocal(t.registrado_em || t.criado_em);
    if (F.de && emi && emi < F.de) return false;
    if (F.ate && emi && emi > F.ate) return false;
    if (F.vde || F.vate) {
      const ven = _fatIsoLocal(_fatVencDe(t));
      if (F.vde && (!ven || ven < F.vde)) return false;
      if (F.vate && (!ven || ven > F.vate)) return false;
    }
    if (F.busca) { const b = _fatNorm(F.busca).trim(); const alvo = _fatNorm((t.cliente_nome || "") + " " + (t.numero_nfe || "") + " " + (_fatCod(t.cliente_id) ?? "")); if (b && alvo.indexOf(b) < 0) return false; }
    return true;
  });
  titulos = _fatOrdenar(titulos, window._fatOrdT, _FAT_ORD_T);
  window._fatTitulos = titulos;

  // resumo por cliente (quem deve quanto)
  const porCli = {};
  titulos.forEach(t => {
    const k = t.cliente_id || "_scli";
    if (!porCli[k]) porCli[k] = { id: t.cliente_id || null, nome: t.cliente_nome || "Sem cliente", total: 0, qtd: 0 };
    porCli[k].total += _fatValorTela(t); porCli[k].qtd++;
  });
  const devedores = Object.values(porCli).sort((a, b) => b.total - a.total);
  const totalGeral = titulos.reduce((s, t) => s + _fatValorTela(t), 0);
  const selTotal = titulos.filter(t => window._fatSel.has(t.id)).reduce((s, t) => s + _fatValorTela(t), 0);


  const linhas = titulos.map((t, i) => {
    const venc = _fatVencDe(t);
    const atr = _fatAtrasoDias(venc);
    const vencCor = atr > 0 ? "#f87171" : atr >= -3 ? "#fbbf24" : "#9aa";
    const atrTxt = atr == null ? "—" : atr > 0 ? `<b style="color:#f87171">${atr}d</b>` : atr === 0 ? '<span style="color:#fbbf24">hoje</span>' : "—";
    return `<tr id="fat-tr-${t.id}" data-idx="${i}" onclick="_fatCursor(${i})">
    <td class="fat-td" style="text-align:center"><input type="checkbox" id="fat-chk-${t.id}" ${window._fatSel.has(t.id) ? "checked" : ""} onchange="fatToggle('${t.id}')"></td>
    <td class="fat-td">${_fatData(t.registrado_em || t.criado_em)}</td>
    <td class="fat-td" style="color:${vencCor}">${venc ? _fatData(venc) : "—"}</td>
    <td class="fat-td" style="text-align:center">${atrTxt}</td>
    <td class="fat-td">${_fatCodHtml(t.cliente_id)}${_fatEsc(t.cliente_nome) || "<span style='color:#f59e0b'>Sem cliente</span>"}${t.status === "aberto" && !t.fatura_id
      ? ` <span title="Trocar o cliente deste título (lançado no nome errado no caixa)" onclick="event.stopPropagation();fatTrocarCliente('${t.id}')" style="cursor:pointer;color:#7cc4ff;margin-left:4px">✎</span>` : ""}${_fatEhSaldoAnt(t)
      ? ` <span class="fat-sa" title="${_fatEsc(t.observacao)} — já faturado/cobrado pelo TecnoX; o espelho dá baixa quando o cliente pagar lá">saldo anterior · TecnoX</span>` : ""}</td>
    <td class="fat-td">${_fatEsc(t.numero_nfe) || "—"}</td>
    <td class="fat-td">${_fatEsc(t.forma_nome) || "Prazo"}</td>
    <td class="fat-td fat-r">${t.status === "pago" ? `<span style="color:#4ade80" title="Título pago: valor da nota (o saldo é zero)">${_fatMoney(_fatValorTela(t))}</span>` : _fatMoney(t.valor)}</td>
    <td class="fat-td" style="white-space:nowrap">
      <button class="fat-abtn" style="background:#166534" onclick="fatLiquidarTitulo('${t.id}')">💰 Receber</button>
      <button class="fat-abtn" style="background:#7c3aed" onclick="fatParcelar('${t.id}')">🔀 Parcelar</button>
      <button class="fat-abtn" style="background:#0e7490" onclick="fatGerarNfConsolidada(['${t.id}'])">🧾 Gerar NF</button>
      <button class="fat-abtn" style="background:#334155" onclick="fatBoleto('${t.id}')">🏦 Boleto</button>
      <button class="fat-abtn" style="background:#1d4ed8" onclick="fatVerTitulo('${t.id}')">👁 Ver</button>
    </td>
  </tr>`;
  }).join("");

  const resumo = document.getElementById("fat-c-resumo");
  if (resumo) resumo.innerHTML = `${titulos.length} título(s) · <strong style="color:#f59e0b">R$ ${_fatMoney(totalGeral)}</strong>`;
  corpo.innerHTML = `
    ${_fatDevsHtml(devedores)}
    <div class="fat-gridwrap"><table class="fat-grid">
      <thead><tr><th style="width:34px;text-align:center"><input type="checkbox" id="fat-chk-todos" title="Marcar/desmarcar todos os títulos da lista" onchange="fatSelTodos(this.checked)"></th>${_fatTh("Emissão","emissao",window._fatOrdT,"fatOrdenarT")}${_fatTh("Vencimento","vencimento",window._fatOrdT,"fatOrdenarT")}${_fatTh("Atraso","atraso",window._fatOrdT,"fatOrdenarT",'style="text-align:center"')}${_fatTh("Cliente","cliente",window._fatOrdT,"fatOrdenarT")}${_fatTh("NFC-e","nfce",window._fatOrdT,"fatOrdenarT")}${_fatTh("Forma","forma",window._fatOrdT,"fatOrdenarT")}${_fatTh("Valor","valor",window._fatOrdT,"fatOrdenarT",'class="fat-r"')}<th style="text-align:center">Ações</th></tr></thead>
      <tbody id="fat-tbody">${linhas || '<tr><td colspan="9" style="padding:22px;text-align:center;color:#666">Nenhum título a prazo em aberto.</td></tr>'}</tbody>
    </table></div>
    <div class="fat-rodape">
      <span>Selecionados: <strong id="fat-selqtd">${window._fatSel.size}</strong> · Total: <strong style="color:#4ade80">R$ <span id="fat-seltot">${_fatMoney(selTotal)}</span></strong>
        <button class="fat-btn mini" style="margin-left:10px" onclick="fatSelTodos(true)">☑ Todos (${titulos.length})</button>
        <button class="fat-btn mini" onclick="fatSelTodos(false)">☐ Nenhum</button>
        <span style="color:#5b6474;font-size:11px;margin-left:10px">↑↓ navega · espaço marca · shift+↑↓ marca em sequência</span></span>
      <span style="display:flex;gap:8px">
        <button class="fat-btn azul" onclick="fatGerarFatura()">💠 Gerar Fatura</button>
        <button class="fat-btn" style="background:#0e7490" onclick="fatGerarNfConsolidada()" title="Consolida os cupons selecionados numa NF-e (modelo 55, CFOP 5929) — no ambiente da NF-e do posto">🧾 Gerar NF (consolidada)</button>
      </span>
    </div>`;

  if (rolagem) { const gw = corpo.querySelector(".fat-gridwrap"); if (gw) gw.scrollTop = rolagem; }
  window._fatCur = null;
  _fatSelSync();
  if (!window._fatTecladoOn) { document.addEventListener("keydown", _fatTeclado); window._fatTecladoOn = true; }
}

function fatToggle(id) {
  if (window._fatSel.has(id)) window._fatSel.delete(id); else window._fatSel.add(id);
  // o toggle agora vem tanto do clique quanto do teclado: quem manda e' o Set,
  // e o checkbox segue ele (antes o checkbox mandava e o teclado nao existia).
  const cx = document.getElementById("fat-chk-" + id);
  if (cx) cx.checked = window._fatSel.has(id);
  _fatSelSync();
}

// rodape + checkbox mestre refletindo a selecao atual
function _fatSelSync() {
  const titulos = window._fatTitulos || [];
  const marcados = titulos.filter(t => window._fatSel.has(t.id));
  const selTotal = marcados.reduce((s, t) => s + Number(t.valor || 0), 0);
  const q = document.getElementById("fat-selqtd"); if (q) q.textContent = window._fatSel.size;
  const tt = document.getElementById("fat-seltot"); if (tt) tt.textContent = _fatMoney(selTotal);
  const mestre = document.getElementById("fat-chk-todos");
  if (mestre) {
    mestre.checked = titulos.length > 0 && marcados.length === titulos.length;
    // meio-termo: o quadradinho cheio diz "tem coisa marcada, mas nao tudo"
    mestre.indeterminate = marcados.length > 0 && marcados.length < titulos.length;
  }
}

// marca/desmarca TUDO o que esta' na lista (respeita o filtro na tela --
// "todos" quer dizer os que voce esta' vendo, nao os 686 do banco)
function fatSelTodos(marcar) {
  const titulos = window._fatTitulos || [];
  titulos.forEach(t => {
    if (marcar) window._fatSel.add(t.id); else window._fatSel.delete(t.id);
    const cx = document.getElementById("fat-chk-" + t.id);
    if (cx) cx.checked = !!marcar;
  });
  _fatSelSync();
}

// ---------- NAVEGACAO POR TECLADO (02/09) ----------
// Faturar um cliente com 19 titulos custava 19 cliques em caixinhas de 13px.
// Agora: seta pra baixo anda, espaco marca, shift+seta marca em sequencia.
function _fatCursor(i) {
  const lista = window._fatTitulos || [];
  if (!lista.length) return;
  i = Math.max(0, Math.min(lista.length - 1, i));
  const ant = document.querySelector("#fat-tbody tr.fat-cursor");
  if (ant) ant.classList.remove("fat-cursor");
  const tr = document.getElementById("fat-tr-" + lista[i].id);
  if (tr) { tr.classList.add("fat-cursor"); tr.scrollIntoView({ block: "nearest" }); }
  window._fatCur = i;
}

function _fatTeclado(e) {
  // so' vale na aba de titulos, nunca com modal aberto nem enquanto se digita
  if (!document.getElementById("fat-tbody")) return;
  if (document.getElementById("fat-modal") || document.getElementById("fat-receber-modal")) return;
  const alvo = e.target || {};
  const tag = String(alvo.tagName || "").toLowerCase();
  // button tambem: com o foco num botao, o espaco pertence ao botao
  if (tag === "input" || tag === "select" || tag === "textarea" || tag === "button" || alvo.isContentEditable) return;
  const lista = window._fatTitulos || [];
  if (!lista.length) return;
  const k = e.key;

  if (k === "ArrowDown" || k === "ArrowUp") {
    e.preventDefault();
    const passo = (k === "ArrowDown") ? 1 : -1;
    const i = (window._fatCur == null)
      ? (passo > 0 ? 0 : lista.length - 1)
      : Math.max(0, Math.min(lista.length - 1, window._fatCur + passo));
    // shift arrasta a selecao junto com o cursor, como em lista de arquivos
    if (e.shiftKey && window._fatCur != null && i !== window._fatCur) fatToggle(lista[i].id);
    _fatCursor(i);
    return;
  }
  if (k === " " || k === "Spacebar" || k === "Space") {
    e.preventDefault();                       // senao a pagina rola
    if (window._fatCur == null) { _fatCursor(0); return; }
    fatToggle(lista[window._fatCur].id);
    return;
  }
  if (k === "Home") { e.preventDefault(); _fatCursor(0); return; }
  if (k === "End")  { e.preventDefault(); _fatCursor(lista.length - 1); return; }
  if ((e.ctrlKey || e.metaKey) && (k === "a" || k === "A")) { e.preventDefault(); fatSelTodos(true); return; }
  if (k === "Escape" && window._fatSel.size) { e.preventDefault(); fatSelTodos(false); }
}

// ---------- filtros ----------
function fatSetF(campo, valor) {
  window._fatF = window._fatF || _fatFVazio();
  window._fatF[campo] = valor;
  if (window._fatAba === "abertos") window._fatSel = new Set();
  _fatFiltrar();
}
// lê do banco só quando precisa (status mudou, outro posto); senão redesenha
function _fatTitulosDeNovo() {
  const c = window._fatTitCache, F = window._fatF || {};
  if (c && c.eid === window._fatEid && c.status === F.status && document.getElementById("fat-corpo")) _fatRenderTitulos();
  else fatListarTitulos();
}
let _fatBuscaTimer = null;
function fatSetFBusca(valor) {
  window._fatF = window._fatF || _fatFVazio();
  window._fatF.busca = valor;
  clearTimeout(_fatBuscaTimer);
  // o campo fica no painel fixo (não é recriado): só a lista se redesenha
  _fatBuscaTimer = setTimeout(_fatFiltrar, 200);
}
function fatLimparF() {
  window._fatF = _fatFVazio();
  window._fatSel = new Set();
  _fatPainelRender();   // o painel volta zerado
  _fatFiltrar();
}

// ---------- COBRAR cliente (WhatsApp via wa.me + copiar p/ e-mail) ----------
async function fatCobrar(clienteId) {
  if (!podeOuAvisa('faturar.cobrar')) return;
  const abertos = (window._fatTitulos || []).filter(t => t.cliente_id === clienteId && (!t.status || t.status === "aberto"));
  if (!abertos.length) { alert("Sem títulos em aberto para este cliente."); return; }
  let cli = {};
  try {
    const { data } = await sb.from("oct_pessoas").select("nome,whatsapp,telefone,email").eq("id", clienteId).single();
    cli = data || {};
  } catch (e) { cli = {}; }
  const total = abertos.reduce((s, t) => s + Number(t.valor || 0), 0);
  const emp = (typeof PDV !== "undefined" && PDV.empresa && PDV.empresa.nome) || "Posto";
  const linhasTxt = abertos.map(t => {
    // só título com vencimento próprio (parcela) fala em vencimento/atraso: os
    // demais vencem no dia da compra e o "atraso" seria só a idade da nota
    const v = t.vencimento ? _fatVencDe(t) : null, a = v ? _fatAtrasoDias(v) : 0;
    return `• ${_fatData(t.registrado_em)} — R$ ${_fatMoney(t.valor)}${v ? " (venc " + _fatData(v) + (a > 0 ? ", " + a + "d atraso" : "") + ")" : ""}`;
  }).join("\n");
  const msg = `Olá ${cli.nome || abertos[0].cliente_nome || ""}! 👋\n\n` +
    `Passando para lembrar dos seus títulos em aberto:\n${linhasTxt}\n\n` +
    `*Total em aberto: R$ ${_fatMoney(total)}*\n\nQualquer dúvida, estamos à disposição. Obrigado!`;
  const numDig = String(cli.whatsapp || cli.telefone || "").replace(/\D/g, "");
  const num55 = numDig ? (numDig.length <= 11 ? "55" + numDig : numDig) : "";
  const waUrl = num55 ? `https://wa.me/${num55}?text=${encodeURIComponent(msg)}` : "";
  _fatModal(`
    <div style="background:#13151f;color:#25d366;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>💬 Cobrar — ${_fatEsc(cli.nome || abertos[0].cliente_nome)}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px">
      <div style="color:#9aa;font-size:0.8rem;margin-bottom:8px">${abertos.length} título(s) · <b style="color:#f59e0b">R$ ${_fatMoney(total)}</b>${cli.whatsapp || cli.telefone ? " · 📱 " + _fatEsc(cli.whatsapp || cli.telefone) : " · <span style='color:#f87171'>sem telefone no cadastro</span>"}</div>
      <textarea id="fcob-msg" style="width:100%;height:170px;padding:10px;border-radius:8px;border:1px solid #2a2d3e;background:#0b0d14;color:#e5e7eb;font-size:0.82rem;box-sizing:border-box">${_fatEsc(msg)}</textarea>
      <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
        ${waUrl ? `<a href="${waUrl}" target="_blank" class="fat-btn" style="flex:2;background:#25d366;color:#fff;text-decoration:none;text-align:center;padding:11px">💬 Abrir WhatsApp</a>` : `<span style="flex:2;color:#f87171;font-size:0.8rem;align-self:center">Cadastre o WhatsApp do cliente para enviar.</span>`}
        <button class="fat-btn" onclick="fatCobrarCopiar()" style="flex:1">📋 Copiar</button>
        ${cli.email ? `<a href="mailto:${_fatEsc(cli.email)}?subject=Títulos em aberto&body=${encodeURIComponent(msg)}" class="fat-btn" style="flex:1;text-decoration:none;text-align:center;padding:11px">✉ E-mail</a>` : ""}
      </div>
    </div>`);
}
function fatCobrarCopiar() {
  const ta = document.getElementById("fcob-msg");
  if (!ta) return;
  ta.select();
  try { navigator.clipboard.writeText(ta.value); } catch (e) { document.execCommand("copy"); }
  alert("Mensagem copiada.");
}

// ============================================================
// GERAR NF CONSOLIDADA (modelo 55, CFOP 5929) — unifica os cupons dos títulos
// selecionados numa única NF-e que REFERENCIA as NFC-e (NFref), sem recolher
// imposto de novo (CST 90). Ambiente POR POSTO (_fatNfeConfig): homologação até
// o posto ser liberado (nfe_producao); a NFC-e do PDV tem a chave dela, separada.
// Só funciona para cupons DO OCTANO (chave real + itens em oct_pdv_vendas).
// ============================================================
const _FAT_SEFAZ = (typeof SEFAZ_URL !== "undefined" && SEFAZ_URL) || "https://octano-sefaz-production-66d4.up.railway.app";
// NF-e EM PRODUÇÃO SÓ A NF-e (17/10/2026, Ronan: "colocar só a emissão da nf em produção e deixar a nfce em
// homologação"). Em oct_parametros, por posto:
//   nfe_producao       true = a NF-e do Faturar vale (a NFC-e segue a chave nfce_producao, à parte)
//   nfe_serie          série da NF-e (Florestal = 0, a mesma do TecnoX); sem ele, 1
//   nfe_ultimo_numero  último número emitido FORA do Octano nessa série (o TecnoX); em produção o próximo
//                      nunca fica abaixo dele. Se a SEFAZ disser que o número já existe (539), pula para o seguinte.
// Sem leitura dos parâmetros = homologação (nada sai valendo por engano).
async function _fatNfeConfig(eid) {
  const cfg = { ambiente: "homologacao", serie: 1, ultimo: 0 };
  try {
    const { data, error } = await sb.from("oct_parametros").select("chave,valor").eq("empresa_id", eid)
      .in("chave", ["nfe_producao", "nfe_serie", "nfe_ultimo_numero"]);
    if (error) return cfg;
    const p = {};
    (data || []).forEach(r => { p[r.chave] = r.valor; });
    if (p.nfe_producao === true || /^(true|1|s|sim|on)$/i.test(String(p.nfe_producao == null ? "" : p.nfe_producao).trim())) cfg.ambiente = "producao";
    const s = String(p.nfe_serie == null ? "" : p.nfe_serie).trim();
    if (/^\d{1,3}$/.test(s)) cfg.serie = Number(s);          // série 0 é válida (Number(0 || 1) daria 1)
    cfg.ultimo = Number(p.nfe_ultimo_numero) || 0;
  } catch (e) { /* sem parâmetros: homologação */ }
  return cfg;
}
// opc.incluir = { titulo_id: codigo_do_produto } (17/11/2026): títulos SEM CUPOM da fatura que o operador mandou incluir
// na nota como item avulso — ver _fatNfSemCupomPerguntar
async function fatGerarNfConsolidada(ids, titulosArg, silencioso, opc) {
  if (!podeOuAvisa('faturar.emitir_nfe')) return;
  // no lote quem manda no que aparece na tela e' a barra de progresso
  const recusa = (motivo) => {
    if (silencioso) return { ok: false, erro: motivo };
    alert(motivo);
    return { ok: false, erro: motivo };
  };
  let titulos;
  if (titulosArg && titulosArg.length) titulos = titulosArg;
  else {
    const alvo = (ids && ids.length) ? new Set(ids) : window._fatSel;
    titulos = (window._fatTitulos || []).filter(t => alvo.has(t.id));
  }
  if (!titulos.length) return recusa("Selecione os títulos (cupons) a consolidar.");
  const clis = new Set(titulos.map(t => t.cliente_id));
  if (clis.size !== 1 || !titulos[0].cliente_id) return recusa("Selecione títulos de UM mesmo cliente com cadastro (uma NF-e por cliente).");
  const chaves = Array.from(new Set(titulos.map(t => t.chave_nfe).filter(c => /^\d{44}$/.test(String(c || "")))));
  if (!chaves.length) return recusa("Nenhum cupom do Octano (chave de 44 dígitos). Cupom do TecnoX ainda não pode ser consolidado.");

  const cfgNfe = await _fatNfeConfig(window._fatEid);
  const prod = cfgNfe.ambiente === "producao";
  const ambTxt = prod ? "PRODUÇÃO" : "HOMOLOGAÇÃO";
  if (!silencioso) _fatModal(`<div style="padding:26px;text-align:center;color:#9aa"><div style="font-size:1.6rem">📡</div><p style="margin-top:8px">Montando a NF-e consolidada em <b style="color:${prod ? "#4ade80" : "#f59e0b"}">${ambTxt}</b>...</p><div id="fnf-msg" style="margin-top:10px;font-size:0.85rem"></div></div>`);
  const msg = () => document.getElementById("fnf-msg");
  try {
    const eid = window._fatEid;
    // empresa (emitente) + cliente (destinatário) + cupons (itens)
    const [empR, cliR, vendasR] = await Promise.all([
      sb.from("oct_empresas").select("*").eq("id", eid).single(),
      sb.from("oct_pessoas").select("*").eq("id", titulos[0].cliente_id).single(),
      sb.from("oct_pdv_vendas").select("numero,nfce_chave,itens,valor_total").eq("empresa_id", eid).in("nfce_chave", chaves),
    ]);
    const emp = empR.data, cli = cliR.data, vendas = vendasR.data || [];
    // CUPOM DO TECNOX (17/10/2026, fatura 101 da Bread Life: NF-e de R$ 5.021,02 numa fatura de R$ 12.526,53): a cópia
    // da venda do TecnoX (oct_pdv_vendas.status 'tecnox') vem SEM nfce_chave — o título tem a chave, a venda não. Pela
    // chave só os cupons do Octano entravam (e os do TecnoX iam referenciados sem itens). Agora: o que não achou pela
    // chave procura pelo NÚMERO do cupom (= nNF da chave do título), só entre vendas sem chave.
    const achadas = new Set(vendas.map(v => String(v.nfce_chave)));
    const faltam = titulos.filter(t => /^\d{44}$/.test(String(t.chave_nfe || "")) && !achadas.has(String(t.chave_nfe)));
    if (faltam.length) {
      const nums = Array.from(new Set(faltam.map(t => String(Number(String(t.chave_nfe).slice(25, 34))))));
      const { data: vn } = await sb.from("oct_pdv_vendas").select("numero,nfce_chave,itens,valor_total")
        .eq("empresa_id", eid).in("numero", nums).is("nfce_chave", null);
      const porNum = {};
      (vn || []).forEach(v => { porNum[String(v.numero)] = v; });
      faltam.forEach(t => { const v = porNum[String(Number(String(t.chave_nfe).slice(25, 34)))]; if (v) { vendas.push(v); delete porNum[String(v.numero)]; } });
    }
    const semItens = titulos.filter(t => /^\d{44}$/.test(String(t.chave_nfe || ""))).filter(t =>
      !vendas.some(v => String(v.nfce_chave) === String(t.chave_nfe) || (!v.nfce_chave && String(v.numero) === String(Number(String(t.chave_nfe).slice(25, 34))))));
    if (semItens.length) throw new Error(`Não achei os itens de ${semItens.length} cupom(ns): ${semItens.map(t => t.numero_nfe || String(t.chave_nfe).slice(25, 34)).join(", ")}. A NF-e não foi emitida (sairia com valor menor que a fatura).`);
    if (!emp) throw new Error("Empresa não encontrada.");
    if (!emp.cert_path) throw new Error("Certificado não configurado (tela Empresa).");
    // CPF ou CNPJ (12/11/2026, fatura 176 do Eros Agnes: a tela só aceitava CNPJ; o servidor já emitia com CPF — NF-e 790)
    const docDest = (cli.documento || "").replace(/\D/g, "");
    if (docDest.length !== 14 && docDest.length !== 11) throw new Error("Cliente sem CPF/CNPJ válido no cadastro.");
    const senha = (typeof getCertSenha === "function") ? getCertSenha() : null;
    if (!senha) throw new Error("Senha do certificado não encontrada (tela Empresa).");

    // NF-e IGUAL À DO TECNOX (17/10/2026, NF-e 773 da Bread Life como modelo): itens AGRUPADOS por produto e preço,
    // CST do cadastro (61 combustível / 60 ARLA; o resto 90), unidade L no combustível, desconto da fatura por item,
    // bloco FATURA (cobr), data de saída, "Val. Aprox. Tributos (IBPT)" + "REFERENTE AOS CUPONS: ..." nas inf. compl.
    // O preço do item sai do VALOR (vProd / qCom): o cupom do TecnoX grava o preço da tabela (6,24) com o valor
    // cobrado de outro preço (25 L = 155,50) e a SEFAZ recusava (629: vProd ≠ vUnCom × qCom).
    const cods = Array.from(new Set(vendas.flatMap(v => (Array.isArray(v.itens) ? v.itens : []).map(it => String(it.cod || "")).filter(Boolean))
      .concat(Object.values((opc && opc.incluir) || {}).map(String))));
    const prodPorCod = {};
    if (cods.length) {
      const { data: ps } = await sb.from("oct_produtos").select("codigo,nome,ncm,cest,unidade,origem,cst_icms,aliq_icms_ad_rem,cod_anp,desc_anp,perc_bio,preco_venda_a").eq("empresa_id", eid).in("codigo", cods);
      (ps || []).forEach(p => { prodPorCod[String(p.codigo)] = p; });
    }
    // a fatura inteira? (todos os títulos dela) -> desconto por item + bloco FATURA
    let fatura = null;
    const fids = Array.from(new Set(titulos.map(t => t.fatura_id).filter(Boolean)));
    if (fids.length === 1 && titulos.every(t => t.fatura_id === fids[0])) {
      const [{ data: fx }, { data: tx }] = await Promise.all([
        sb.from("oct_faturas").select("id,numero,vencimento,valor,desconto,acrescimo,desconto_regra,boleto_id,parcela_de,nfe_chave,nfe_numero").eq("id", fids[0]).maybeSingle(),
        sb.from("oct_pdv_notas_prazo").select("id").eq("fatura_id", fids[0]),
      ]);
      if (fx && !fx.parcela_de && (tx || []).length === titulos.length) fatura = fx;
    }
    // em produção a nota vale: a fatura que já tem NF-e (do Octano ou anexada do TecnoX) não ganha outra
    if (prod && fatura && fatura.nfe_chave)
      throw new Error(`A fatura ${fatura.numero ?? ""} já tem a NF-e nº ${fatura.nfe_numero || String(fatura.nfe_chave).slice(25, 34)}. Uma fatura não leva duas NF-e valendo.`);
    // FATURA, NOTA E BOLETO COM O MESMO VALOR (regra do Ronan, 17/11/2026 — Bread Life 211: título lançado à mão no
    // F.Caixa, sem cupom, ficava fora da NF-e calado: fatura/boleto 11.497,94 × NF-e 10.284,12). Título sem cupom numa
    // fatura inteira: a tela PERGUNTA — tirar da fatura ou incluir na nota (item avulso). No lote, não emite.
    const incluir = (opc && opc.incluir) || {};
    const semCupom = titulos.filter(t => !/^\d{44}$/.test(String(t.chave_nfe || "")));
    const avulsos = semCupom.filter(t => incluir[t.id]);
    if (fatura && semCupom.length > avulsos.length) {
      const soma = semCupom.reduce((s, t) => s + Number(t.valor || 0), 0);
      if (silencioso) return recusa(`Valores diferentes: ${semCupom.length} título(s) sem cupom (R$ ${_fatMoney(soma)}) ficariam fora da NF-e. Abra a fatura e decida: tirar da fatura ou incluir na nota.`);
      await _fatNfSemCupomPerguntar(fatura, titulos, semCupom);
      return { ok: false, erro: "aguardando decisão" };
    }
    if (fatura && Number(fatura.acrescimo || 0) > 0)
      throw new Error(`A fatura tem acréscimo de R$ ${_fatMoney(fatura.acrescimo)}, que não entra na NF-e — fatura, nota e boleto têm de ter o mesmo valor. Tire o acréscimo da fatura (✎) ou ponha o valor nos títulos.`);
    // CUPOM QUE JÁ VIROU NF-e (26/10/2026: tela Cupom → NF-e do retaguarda, NF-e do PDV — oct_nfe_cupons): a fatura não
    // emite outra para ele (a mesma venda com duas NF-e)
    {
      const ja = [];
      for (let i = 0; i < chaves.length; i += 80) {
        const { data: ls } = await sb.from("oct_nfe_cupons").select("cupom_chave,nfe_numero,ambiente").in("cupom_chave", chaves.slice(i, i + 80));
        (ls || []).filter(l => l.ambiente === "producao" || l.ambiente === cfgNfe.ambiente).forEach(l => ja.push(l));
      }
      if (ja.length) throw new Error(`${new Set(ja.map(l => l.cupom_chave)).size} cupom(ns) destes títulos já têm NF-e (nº ${Array.from(new Set(ja.map(l => l.nfe_numero))).join(", ")}). A mesma venda não leva duas NF-e — confira em NF-e › Cupom → NF-e.`);
    }
    // CUPOM DE HOMOLOGAÇÃO NÃO ENTRA NA REFERÊNCIA DA NF-e DE PRODUÇÃO (17/10/2026, fatura 101 da Bread Life: 9 dos
    // 22 cupons eram NFC-e do Octano em homologação, sem valor fiscal). Decisão do Ronan: a NF-e 5929 sai INTEIRA,
    // com o valor da fatura; só não aponta (NFref / "REFERENTE AOS CUPONS") cupom que a SEFAZ de produção não conhece.
    const semValor = new Set();
    if (prod) {
      const { data: hs, error: eh } = await sb.from("oct_nfce").select("chave_nfe").eq("empresa_id", eid)
        .in("chave_nfe", chaves).eq("ambiente", "homologacao");
      if (eh) throw new Error("Não consegui conferir o ambiente dos cupons (" + (eh.message || eh) + "). A NF-e não foi emitida.");
      (hs || []).forEach(h => semValor.add(String(h.chave_nfe)));
    }
    // linhas dos cupons NA ORDEM DO PDF da fatura (títulos por data): o desconto por linha tem de ser o mesmo do PDF
    const ordTit = titulos.slice().sort((a, b) => String(a.registrado_em || "").localeCompare(String(b.registrado_em || "")));
    const vendaDo = t => vendas.find(v => String(v.nfce_chave) === String(t.chave_nfe))
      || vendas.find(v => !v.nfce_chave && String(v.numero) === String(Number(String(t.chave_nfe).slice(25, 34))));
    const linhas = [], semNcm = [], numsCupom = [];
    ordTit.filter(t => /^\d{44}$/.test(String(t.chave_nfe || ""))).forEach(t => {
      const v = vendaDo(t); if (!v) return;
      if (!semValor.has(String(t.chave_nfe))) numsCupom.push(String(v.numero));
      (Array.isArray(v.itens) ? v.itens : []).forEach(it => {
        const pc = prodPorCod[String(it.cod || "")] || {};
        const f = Object.assign({}, it.fiscal || {});
        ["ncm", "cest", "unidade", "origem", "cst_icms", "aliq_icms_ad_rem", "cod_anp", "desc_anp", "perc_bio"].forEach(c => { if ((f[c] == null || f[c] === "") && pc[c] != null && pc[c] !== "") f[c] = pc[c]; });   // o cadastro só completa o que falta
        if (!f.ncm) { semNcm.push(`${it.desc || "item"} (cupom ${v.numero})`); return; }
        const q = Number(it.qtd || 0) || 1;
        const total = Number(it.total != null ? it.total : q * Number(it.unit || 0));
        linhas.push({ cod: String(it.cod || ""), produto: it.desc || f.nome || "ITEM", qtd: q, total, f });
      });
    });
    // títulos SEM CUPOM que o operador mandou incluir (17/11/2026): item avulso com o produto escolhido, valor = o do
    // título, quantidade = valor ÷ preço de venda do cadastro (sem preço: 1). Sem referência de cupom (não há).
    avulsos.forEach(t => {
      const pc = prodPorCod[String(incluir[t.id])];
      if (!pc) { semNcm.push(`produto ${incluir[t.id]} (título de R$ ${_fatMoney(t.valor)})`); return; }
      const f = { ncm: pc.ncm, cest: pc.cest, unidade: pc.unidade, origem: pc.origem, cst_icms: pc.cst_icms, aliq_icms_ad_rem: pc.aliq_icms_ad_rem,
                  cod_anp: pc.cod_anp, desc_anp: pc.desc_anp, perc_bio: pc.perc_bio };
      if (!f.ncm) { semNcm.push(`${pc.nome} (título de R$ ${_fatMoney(t.valor)})`); return; }
      const total = +Number(t.valor || 0).toFixed(2), preco = Number(pc.preco_venda_a || 0);
      const qtd = preco > 0 ? Math.max(0.001, Math.round(total / preco * 1000) / 1000) : 1;
      linhas.push({ cod: String(pc.codigo), produto: pc.nome || "ITEM", qtd, total, f });
    });
    if (!linhas.length) throw new Error("Os cupons selecionados não têm itens em oct_pdv_vendas.");
    // antes o NCM vazio virava 2711.19.10 (GLP) calado: agora para e diz qual produto
    if (semNcm.length) throw new Error(`Item sem NCM no cadastro de produtos: ${semNcm.slice(0, 5).join("; ")}${semNcm.length > 5 ? "…" : ""}. Complete o NCM e gere de novo.`);
    // a NF-e tem de fechar com os cupons (títulos) que ela consolida
    const somaItens = +linhas.reduce((s, l) => s + l.total, 0).toFixed(2);
    const somaTit = +(titulos.filter(t => /^\d{44}$/.test(String(t.chave_nfe || ""))).reduce((s, t) => s + Number(t.valor_original != null && Number(t.valor_original) > 0 ? t.valor_original : t.valor || 0), 0)
      + avulsos.reduce((s, t) => s + Number(t.valor || 0), 0)).toFixed(2);
    // a NF-e leva o cupom INTEIRO; título com saldo diferente do cupom (pago em parte antes) deixaria a fatura diferente da nota
    if (fatura) {
      const parciais = titulos.filter(t => /^\d{44}$/.test(String(t.chave_nfe || "")) && t.valor_original != null && Number(t.valor_original) > 0 && Math.abs(Number(t.valor_original) - Number(t.valor || 0)) >= 0.01);
      if (parciais.length) throw new Error(`${parciais.length} título(s) desta fatura têm saldo diferente do cupom (${parciais.slice(0, 5).map(t => `${t.numero_nfe || "?"}: cupom R$ ${_fatMoney(t.valor_original)}, título R$ ${_fatMoney(t.valor)}`).join("; ")}). A NF-e leva o cupom inteiro e a fatura ficaria com outro valor — fatura, nota e boleto têm de ter o mesmo valor. Acerte os títulos antes.`);
    }
    if (Math.abs(somaItens - somaTit) > 0.05)
      throw new Error(`Os itens dos cupons somam R$ ${_fatMoney(somaItens)} e os títulos R$ ${_fatMoney(somaTit)}. A NF-e não foi emitida — confira os cupons.`);
    // desconto da fatura repartido linha a linha (MESMA conta do PDF da fatura)
    const descL = (fatura && Number(fatura.desconto) > 0) ? _fatDescontoPorLinha(linhas, fatura) : linhas.map(() => 0);
    // agrupa por produto + CST + preço cobrado (como o TecnoX: S-10 a 6,96 e S-10 a 6,98 em linhas separadas)
    const _cst = c => String(c || "").replace(/^0(?=\d\d$)/, "");
    // Contribuinte de ICMS? Se o cliente tem IE, indIEDest=1 + IE; senão 9. O que não é 61/60 vai sem destaque: CST 90
    // para contribuinte (como o TecnoX); para NÃO contribuinte a SEFAZ recusa o 90 (rejeição 508, fatura 176 do Eros
    // Agnes, 01/11) -> CST 41, não tributada (Ronan, 12/11/2026). Mesma regra em sefaz/nfe_fatura.py.
    const cliIE = (cli.ie || "").replace(/\D/g, "");
    const contribIE = !!cliIE && cliIE !== "0" && !/isent/i.test(cli.ie || "");
    const cstOutros = (contribIE || emp.regime_tributario === "simples") ? "90" : "41";
    const grupos = new Map();
    linhas.forEach((l, k) => {
      const cst = ["61", "60"].includes(_cst(l.f.cst_icms)) ? _cst(l.f.cst_icms) : cstOutros;
      const preco = Math.round(l.total / l.qtd * 100) / 100;
      const ch = [l.cod, l.f.ncm, cst, preco.toFixed(2)].join("|");
      const g = grupos.get(ch) || { l, cst, q: 0, v: 0, d: 0 };
      g.q += l.qtd; g.v += l.total; g.d += descL[k];
      grupos.set(ch, g);
    });
    const itens = [];
    grupos.forEach(g => {
      const f = g.l.f, ncm = String(f.ncm || "");
      const comb = g.cst === "61" || /^(2710|2207|2711)/.test(ncm);
      const un = comb ? "L" : (/^(LT|LTS|LITRO|LITROS)$/i.test(String(f.unidade || "")) ? "L" : (f.unidade || "UN"));
      const qCom = Math.round(g.q * 10000) / 10000, vProd = Math.round(g.v * 100) / 100;
      itens.push({
        nItem: itens.length + 1, cProd: g.l.cod || ("ITEM" + (itens.length + 1)), xProd: g.l.produto,
        cEAN: "SEM GTIN", cEANTrib: "SEM GTIN",
        ncm, cest: f.cest || null, cfop: "5929",
        uCom: un, uTrib: un,
        qCom, vUnCom: vProd / qCom, vProd, vDesc: Math.round(g.d * 100) / 100,
        origem: String(f.origem || "0"),
        cst_icms: g.cst, aliq_icms: 0, aliq_icms_ad_rem: g.cst === "61" ? Number(f.aliq_icms_ad_rem || 0) : 0,
        cst_pis: "49", cst_cofins: "49", aliq_pis: 0, aliq_cofins: 0,
        // CST 61 (monofásico) leva cClassTrib de combustível no IBS/CBS, e a SEFAZ exige o grupo <comb> (rejeição
        // 1106, 17/10/2026): cProdANP/descANP/UFCons/pBio/origComb do cadastro. Sem encerrante (é faturamento).
        ind_combustivel: g.cst === "61" ? "S" : "N", ind_monofasico: "N",
        // 1229: a NF-e 55 de HOMOLOGAÇÃO cobra a monofasia retida anteriormente no leiaute novo (IBS/CBS). Em PRODUÇÃO
        // vai como a NF-e 779 do TecnoX (16/10, autorizada só com os totais); se a SEFAZ passar a cobrar, o servidor
        // (MONO_LEIAUTE producao:auto) refaz a nota no leiaute novo na hora.
        gmono_ret: g.cst === "61" && !prod,
        cod_anp: g.cst === "61" ? (f.cod_anp || null) : null, desc_anp: g.cst === "61" ? (f.desc_anp || null) : null,
        perc_bio: g.cst === "61" && Number(f.perc_bio) > 0 ? Number(f.perc_bio) : null, uf_cons: emp.uf || "MG",
      });
    });
    const semAnp = itens.filter(i => i.cst_icms === "61" && !i.cod_anp).map(i => i.xProd);
    if (semAnp.length) throw new Error(`Combustível sem código ANP no cadastro de produtos: ${semAnp.join(", ")}. Complete o código ANP e gere de novo.`);
    const vOrig = +itens.reduce((s, i) => s + i.vProd, 0).toFixed(2);
    const vDescTot = +itens.reduce((s, i) => s + i.vDesc, 0).toFixed(2);
    const vLiq = +(vOrig - vDescTot).toFixed(2);
    // última conferência da regra (17/11/2026): a NF-e da fatura inteira tem o MESMO valor da fatura (e do boleto)
    if (fatura) {
      const liqFat = +(Number(fatura.valor || 0) - Number(fatura.desconto || 0) + Number(fatura.acrescimo || 0)).toFixed(2);
      if (Math.abs(vLiq - liqFat) >= 0.01)
        throw new Error(`A NF-e daria R$ ${_fatMoney(vLiq)} e a fatura é R$ ${_fatMoney(liqFat)} — fatura, nota e boleto têm de ter o mesmo valor. A NF-e não foi emitida; confira os títulos da fatura.`);
    }

    const empresa = {
      cnpj: (emp.cnpj || "").replace(/\D/g, ""), nome: emp.nome, ie: (emp.ie || "").replace(/\D/g, ""),
      logradouro: emp.endereco || "", numero: "S/N", bairro: emp.bairro || "CENTRO",
      municipio: emp.cidade || "", c_mun: emp.c_mun || "3123205", uf: emp.uf || "MG",
      cep: (emp.cep || "").replace(/\D/g, ""), crt: emp.regime_tributario === "simples" ? "1" : "3",
    };
    const destinatario = {
      cnpj_cpf: docDest, documento: docDest, nome: cli.nome || cli.razao_social || "CLIENTE",
      logradouro: cli.endereco || "SEM ENDERECO", numero: cli.num_endereco || "S/N", bairro: cli.bairro || "CENTRO",
      municipio: cli.cidade || "", c_mun: emp.c_mun || "3123205", uf: cli.uf || "MG",
      cep: (cli.cep || "").replace(/\D/g, ""),
      ie: contribIE ? cliIE : "", ind_ie: contribIE ? "1" : "9",
    };
    // 225 (schema) na NF-e do Eros Agnes, 01/11: endereço do cadastro com 77 caracteres; o XSD aceita até 60
    ["nome", "logradouro", "numero", "bairro", "municipio"].forEach(c => { destinatario[c] = String(destinatario[c] || "").trim().slice(0, 60); });
    // número da NF-e 55: por AMBIENTE e SÉRIE (a numeração de homologação não empurra a de produção); em produção
    // nunca abaixo do último do TecnoX (nfe_ultimo_numero). A data limita a busca: sem ela o oct_nfce (83 mil
    // cupons) estourava o tempo e a leitura voltava vazia — a NF-e saía de novo com o nº 1 (539).
    const desde = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    const { data: ult } = await sb.from("oct_nfce").select("numero").eq("empresa_id", eid).eq("modelo", "55")
      .eq("ambiente", cfgNfe.ambiente).eq("serie", cfgNfe.serie).gte("data_emissao", desde)
      .order("numero", { ascending: false }).limit(1);
    const numero = Math.max((ult && ult[0] && Number(ult[0].numero)) || 0, prod ? cfgNfe.ultimo : 0) + 1;

    const hojeIso = _fatHojeIso();
    const venc = fatura && fatura.vencimento ? String(fatura.vencimento).slice(0, 10) : null;
    const nota = {
      numero, serie: cfgNfe.serie, modelo: "55",
      natureza_op: "LANC DOC FISCAL REGISTRADO EM ECF", mod_frete: "9",
      emitente: empresa, destinatario, itens, refs: chaves.filter(c => !semValor.has(String(c))),
      dh_sai_ent: true, inf_ibpt: true,
      t_pag: fatura && fatura.boleto_id ? "15" : "05",
      inf_complementar: "NOTA FISCAL REFERENTE AOS CUPONS: " + numsCupom.join(", ") + (fatura ? ` | FATURA ${fatura.numero}` : ""),
      cobr: fatura ? { nFat: String(fatura.numero), vOrig, vDesc: vDescTot, vLiq,
                       dups: venc && venc >= hojeIso ? [{ nDup: "001", dVenc: venc, vDup: vLiq }] : [] } : null,
    };
    if (msg()) msg().textContent = `Consolidando ${chaves.length} cupom(ns), ${itens.length} item(ns)...`;
    // produção: confirma antes de sair a nota que vale (no lote, o confirm do lote já disse PRODUÇÃO)
    if (prod && !silencioso) {
      const vNfConf = +(vOrig - vDescTot).toFixed(2);
      const avisoRef = semValor.size ? `\n\n${semValor.size} cupom(ns) de homologação ficam fora da referência (a nota leva o valor inteiro).` : "";
      if (!confirm(`Emitir a NF-e nº ${numero} série ${cfgNfe.serie} em PRODUÇÃO (vale fiscalmente)?\n\n` +
                   `${destinatario.nome}\nR$ ${_fatMoney(vNfConf)} · ${itens.length} item(ns) · ${nota.refs.length} cupom(ns) referenciado(s)` + avisoRef)) {
        if (msg()) msg().innerHTML = `Cancelado — nenhuma NF-e foi emitida.<br><br><button class="fat-btn" onclick="_fatFechaModal()">Fechar</button>`;
        return { ok: false, erro: "cancelado" };
      }
    }

    // carrega o certificado (mesmo padrão do nfce.js)
    const { data: cb } = await sb.storage.from("octano-certs").download(emp.cert_path);
    const b64 = btoa(String.fromCharCode.apply(null, new Uint8Array(await cb.arrayBuffer())));

    // NÚMERO JÁ USADO (17/10/2026, 539 na 2ª NF-e da Bread Life: saiu de novo a nº 1 — a leitura de oct_nfce pelo
    // usuário logado pode não enxergar a nota anterior): a SEFAZ devolve a chave da nota que já tem o número; o
    // próximo é o nNF dela + 1. Até 5 tentativas (produção: 20 — o TecnoX pode ter emitido acima do último conhecido).
    let r = null;
    for (let tent = 0; tent < (prod ? 20 : 5); tent++) {
      const resp = await fetch(`${_FAT_SEFAZ}/emitir`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cert_base64: b64, cert_senha: senha, ambiente: cfgNfe.ambiente, nota }),
      });
      r = await resp.json();
      const cst = String(r.cstat_nfe || r.cstat_lote || "");
      const mDup = /chNFe:\s*(\d{44})/.exec(String(r.xmotivo || r.motivo || r.erro || ""));
      if (r.ok || cst !== "539" || !mDup) break;
      const usado = Number(mDup[1].slice(25, 34));
      nota.numero = Math.max(Number(nota.numero), usado) + 1;
      if (msg()) msg().textContent = `O número ${usado} já foi usado — tentando a NF-e nº ${nota.numero}...`;
    }
    const numeroUsado = nota.numero;
    if (r.ok) {
      window._fatUltimoDanfe = r.nfe_proc || null;  // p/ imprimir a DANFE agora
      // persiste a NF-e autorizada em oct_nfce (histórico + reimpressão + numeração da próxima)
      const valorNota = +itens.reduce((s, i) => s + Number(i.vProd || 0) - Number(i.vDesc || 0), 0).toFixed(2);   // vNF (com o desconto)
      const avisos = [];
      try {
        const { error: ei } = await sb.from("oct_nfce").insert({
          empresa_id: eid, numero: numeroUsado, serie: cfgNfe.serie, modelo: "55",
          status: "autorizada", ambiente: cfgNfe.ambiente, valor_total: valorNota,
          cpf_consumidor: docDest, chave_nfe: r.chave, protocolo: r.protocolo,
          xml_autorizado: r.nfe_proc || null, data_emissao: new Date().toISOString(),
        });
        if (ei) avisos.push("não gravou no histórico de notas (" + (ei.message || ei) + ")");
      } catch (e) { avisos.push("não gravou no histórico de notas"); }
      // produção: a NF-e vira a NF-e DA FATURA (XML + DANFE arquivados, como o 📎 Anexar) — vai no envio ao cliente
      // e o lote/“Gerar NF” não emitem outra para a mesma fatura
      if (prod && fatura && r.nfe_proc) {
        const e2 = await _fatAnexarNfeEmitida(fatura, r, numeroUsado, cfgNfe.serie, valorNota);
        if (e2) avisos.push(e2);
      }
      const btnDanfe = r.nfe_proc ? `<button class="fat-btn" onclick="fatImprimirDanfe()" style="background:#2a5a8a;margin-right:8px">📄 Imprimir DANFE</button>` : "";
      if (silencioso) return { ok: true, chave: r.chave, numero: numeroUsado, avisos };
      if (msg()) msg().innerHTML = `<span style="color:#7ee2a0">✅ NF-e consolidada nº ${numeroUsado} (série ${cfgNfe.serie}) autorizada em ${ambTxt}</span><br><span style="font-size:0.72rem;color:#667;word-break:break-all">chave ${r.chave || "—"}<br>protocolo ${r.protocolo || "—"}</span>` +
        (avisos.length ? `<p style="font-size:0.78rem;color:#f0b45c;margin-top:8px">⚠ ${_fatEsc(avisos.join(" · "))}</p>` : "") +
        `<br>${btnDanfe}<button class="fat-btn" onclick="_fatFechaModal()">Fechar</button>` +
        (prod ? "" : `<p style="font-size:0.74rem;color:#9aa;margin-top:10px">Envie esta NF-e ao contador para validar CFOP/CST/NFref antes de liberar em produção.</p>`);
      if (prod && fatura) _fatRecarregar();
    } else {
      // SEFAZ devolve cstat_nfe/cstat_lote + xmotivo; aviso_xsd quando falha no schema.
      const cstat = r.cstat_nfe || r.cstat_lote || "";
      const xsd = r.aviso_xsd ? (Array.isArray(r.aviso_xsd) ? r.aviso_xsd.join(" · ") : r.aviso_xsd) : "";
      // o motivo da SEFAZ vem primeiro; o aviso do XSD local é só complemento (17/10/2026: o XSD local é anterior à
      // NT 2025.002 v1.50 e acusava o grupo monofásico novo no lugar da rejeição real)
      const motivo = (r.xmotivo || r.erro || r.motivo || xsd || JSON.stringify(r).slice(0, 300)) + (xsd && (r.xmotivo || r.erro) && !cstat ? " · XSD local: " + xsd : "");
      if (silencioso) return { ok: false, erro: (cstat ? cstat + ": " : "") + motivo };
      if (msg()) msg().innerHTML = `<span style="color:#f87171;word-break:break-word;display:block">❌ Rejeitada${cstat ? " (" + _fatEsc(cstat) + ")" : ""}:<br>${_fatEsc(motivo)}</span><br><button class="fat-btn" onclick="_fatFechaModal()">Fechar</button>`;
    }
  } catch (e) {
    if (silencioso) return { ok: false, erro: String(e.message || e) };
    if (msg()) msg().innerHTML = `<span style="color:#f87171">Erro: ${_fatEsc(e.message || e)}</span><br><br><button class="fat-btn" onclick="_fatFechaModal()">Fechar</button>`;
  }
}

// TÍTULO SEM CUPOM NA FATURA (17/11/2026, regra do Ronan: fatura, nota e boleto com o MESMO valor; "se acontecer esse caso
// da duplicidade o sistema deve me perguntar se eu quero continuar mesmo assim"). Duas saídas, as duas deixam os três iguais:
//   ✂ tirar da fatura  -> os títulos voltam para Títulos em Aberto; a fatura baixa para o valor da nota; boleto trocado;
//   ➕ incluir na nota -> cada título vira item avulso (produto escolhido); a nota sai com o valor da fatura.
async function _fatNfSemCupomPerguntar(fatura, titulos, semCupom) {
  window._fatSemCupom = { fatura, titulos, semCupom };
  const soma = +semCupom.reduce((s, t) => s + Number(t.valor || 0), 0).toFixed(2);
  const liq = +(Number(fatura.valor || 0) - Number(fatura.desconto || 0) + Number(fatura.acrescimo || 0)).toFixed(2);
  const linhas = semCupom.slice().sort((a, b) => String(a.registrado_em || "").localeCompare(String(b.registrado_em || ""))).map(t =>
    `<tr><td style="padding:4px 6px;white-space:nowrap">${_fatData(t.registrado_em)}</td><td style="padding:4px 6px;text-align:right;white-space:nowrap">R$ ${_fatMoney(t.valor)}</td>
     <td style="padding:4px 6px;color:#aab;font-size:0.76rem">${_fatEsc(String(t.observacao || "—").slice(0, 140))}</td></tr>`).join("");
  _fatModal(`
    <div style="background:#13151f;color:#f87171;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>⚠ Fatura ${_fatEsc(fatura.numero ?? "")} — título(s) sem cupom</span><span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0;font-size:0.86rem" id="fsc-corpo">
      <p style="margin:0 0 8px"><b>${semCupom.length}</b> título(s) desta fatura não têm cupom fiscal — <b>R$ ${_fatMoney(soma)}</b>.
        A NF-e só leva cupons, então sairia com <b>R$ ${_fatMoney(+(liq - soma).toFixed(2))}</b> e a fatura é <b>R$ ${_fatMoney(liq)}</b>.</p>
      <p style="margin:0 0 10px;color:#f0b45c">Fatura, nota e boleto têm de ter o mesmo valor. Confira antes: notinha digitada à mão de uma venda
        que já foi cobrada é <b>lançamento em dobro</b> (caso Bread Life, 17/11).</p>
      <div style="max-height:200px;overflow:auto;border:1px solid #2a2d3e;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:0.8rem">${linhas}</table></div>
      <div id="fsc-acao" style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
        <button class="fat-btn azul" onclick="_fatNfSemCupomTirar()">✂ Tirar da fatura — fatura, boleto e nota ficam em R$ ${_fatMoney(+(liq - soma).toFixed(2))}</button>
        <button class="fat-btn" style="background:#0e7490" onclick="_fatNfSemCupomEscolher()">➕ Continuar mesmo assim: incluir na nota (escolher o produto) — os três ficam em R$ ${_fatMoney(liq)}</button>
        <button class="fat-btn" onclick="_fatFechaModal()">Cancelar — não emitir agora</button>
      </div>
      <div id="fsc-msg" style="margin-top:10px;font-size:0.8rem;min-height:1.2em"></div>
    </div>`);
}

async function _fatNfSemCupomTirar() {
  const c = window._fatSemCupom; if (!c) return;
  if (!podeOuAvisa('faturar.alterar_fatura')) return;
  const msg = document.getElementById("fsc-msg");
  const soma = +c.semCupom.reduce((s, t) => s + Number(t.valor || 0), 0).toFixed(2);
  const valorNovo = +(Number(c.fatura.valor || 0) - soma).toFixed(2);
  const liqNovo = +(valorNovo - Number(c.fatura.desconto || 0) + Number(c.fatura.acrescimo || 0)).toFixed(2);
  if (!confirm(`Tirar ${c.semCupom.length} título(s) (R$ ${_fatMoney(soma)}) da fatura ${c.fatura.numero ?? ""}?\n\n` +
               `Eles voltam para Títulos em Aberto (se forem lançamento em dobro, exclua lá).\nA fatura passa a R$ ${_fatMoney(liqNovo)}` +
               `; o boleto é trocado por um desse valor e depois sai a NF-e.`)) return;
  msg.style.color = "#9aa"; msg.textContent = "Tirando da fatura...";
  try {
    const ids = c.semCupom.map(t => t.id);
    const { error: e1 } = await sb.from("oct_pdv_notas_prazo").update({ fatura_id: null, status: "aberto" }).in("id", ids).eq("fatura_id", c.fatura.id);
    if (e1) throw e1;
    const { data: fa } = await sb.from("oct_faturas").select("observacoes").eq("id", c.fatura.id).single();
    const hist = `${new Date().toLocaleString("pt-BR")}: tirado(s) ${ids.length} título(s) sem cupom (R$ ${_fatMoney(soma)}) para a fatura ficar igual à NF-e — por ${await _fatUsuario()}`;
    const { error: e2 } = await sb.from("oct_faturas").update({
      valor: valorNovo, alterado_por: await _fatUsuario(), alterado_em: new Date().toISOString(),
      observacoes: ((fa && fa.observacoes) ? fa.observacoes + "\n" : "") + hist,
      fatura_pdf_path: null, fatura_pdf_pedido_em: new Date().toISOString(),
    }).eq("id", c.fatura.id);
    if (e2) throw e2;
    const { data: bs } = await sb.from("oct_boletos").select("id,nosso_numero,status,valor").eq("fatura_id", c.fatura.id)
      .in("status", ["pendente", "registrado"]).order("criado_em", { ascending: false }).limit(1);
    let avisoBol = "";
    if (bs && bs[0] && Math.abs(Number(bs[0].valor) - liqNovo) >= 0.01) {
      const e3 = await _fatBoletoDoValorNovo(c.fatura.id, bs[0], liqNovo);
      avisoBol = e3 ? ` ⚠ O boleto NÃO foi trocado (${e3}) — troque antes de enviar.` : ` Boleto novo de R$ ${_fatMoney(liqNovo)} pedido ao banco.`;
    }
    msg.style.color = "#7ee2a0"; msg.textContent = `Fatura ajustada para R$ ${_fatMoney(liqNovo)}.${avisoBol} Emitindo a NF-e...`;
    const resto = c.titulos.filter(t => !ids.includes(t.id));
    window._fatSemCupom = null;
    _fatInvalidar();
    if (resto.length) await fatGerarNfConsolidada(null, resto);
    else _fatFechaModal();
  } catch (e) {
    msg.style.color = "#f87171"; msg.textContent = "Erro: " + (e.message || e);
  }
}

async function _fatNfSemCupomEscolher() {
  const c = window._fatSemCupom; if (!c) return;
  const box = document.getElementById("fsc-acao"), msg = document.getElementById("fsc-msg");
  msg.style.color = "#9aa"; msg.textContent = "Carregando os produtos...";
  const eid = window._fatEid;
  const { data: ps } = await sb.from("oct_produtos").select("codigo,nome,ncm,preco_venda_a,tanque_id,ativo").eq("empresa_id", eid).not("ncm", "is", null).order("nome").limit(2000);
  const prods = (ps || []).filter(p => p.ativo !== false && p.codigo);
  // produto mais vendido nos cupons desta fatura (sugestão) e o que a observação do título disser ("produto: X")
  const chaves = c.titulos.map(t => t.chave_nfe).filter(x => /^\d{44}$/.test(String(x || ""))).slice(0, 80);
  const conta = {};
  if (chaves.length) {
    const { data: vs } = await sb.from("oct_pdv_vendas").select("itens").eq("empresa_id", eid).in("nfce_chave", chaves);
    (vs || []).forEach(v => (Array.isArray(v.itens) ? v.itens : []).forEach(it => { const k = String(it.cod || ""); if (k) conta[k] = (conta[k] || 0) + Number(it.total || 0); }));
  }
  const top = Object.keys(conta).sort((a, b) => conta[b] - conta[a])[0] || "";
  const comb = prods.filter(p => p.tanque_id), resto = prods.filter(p => !p.tanque_id);
  const opcoes = sel => `<option value="">— escolha o produto —</option>` +
    (comb.length ? `<optgroup label="Combustíveis">${comb.map(p => `<option value="${_fatEsc(p.codigo)}"${p.codigo === sel ? " selected" : ""}>${_fatEsc(p.nome)}${p.preco_venda_a ? " · R$ " + _fatMoney(p.preco_venda_a) : ""}</option>`).join("")}</optgroup>` : "") +
    `<optgroup label="Outros">${resto.map(p => `<option value="${_fatEsc(p.codigo)}"${p.codigo === sel ? " selected" : ""}>${_fatEsc(p.nome)}</option>`).join("")}</optgroup>`;
  const palpite = t => {
    const m = /produto:\s*([^;|]+)/i.exec(String(t.observacao || ""));
    if (m) { const n = _fatProdChave(m[1]); const p = prods.find(x => _fatProdChave(x.nome) === n); if (p) return p.codigo; }
    return top;
  };
  box.innerHTML = `<p style="margin:0;color:#aab;font-size:0.8rem">Cada título vira um item da nota com o valor dele (quantidade = valor ÷ preço do cadastro).
      Sem cupom, o item sai sem referência de cupom.</p>
    <div style="max-height:220px;overflow:auto">${c.semCupom.map(t => `
      <div style="display:flex;gap:8px;align-items:center;margin:4px 0">
        <span style="min-width:150px;font-size:0.8rem">${_fatData(t.registrado_em)} · <b>R$ ${_fatMoney(t.valor)}</b></span>
        <select class="fsc-prod" data-id="${_fatEsc(t.id)}" style="flex:1;padding:6px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">${opcoes(palpite(t))}</select>
      </div>`).join("")}</div>
    <button class="fat-btn" style="background:#0e7490" onclick="_fatNfSemCupomIncluir()">➕ Incluir na nota e emitir</button>
    <button class="fat-btn" onclick="_fatFechaModal()">Cancelar — não emitir agora</button>`;
  msg.textContent = "";
}

async function _fatNfSemCupomIncluir() {
  const c = window._fatSemCupom; if (!c) return;
  const msg = document.getElementById("fsc-msg");
  const map = {};
  let falta = 0;
  document.querySelectorAll("#fsc-acao select.fsc-prod").forEach(s => { if (s.value) map[s.dataset.id] = s.value; else { falta++; s.style.borderColor = "#f87171"; } });
  if (falta) { msg.style.color = "#f87171"; msg.textContent = `Escolha o produto de ${falta} título(s).`; return; }
  window._fatSemCupom = null;
  await fatGerarNfConsolidada(null, c.titulos, false, { incluir: map });
}

// NF-e de PRODUÇÃO emitida pelo Octano -> arquivada na fatura (mesmos campos do 📎 Anexar NF-e, origem "octano").
// Devolve o aviso (texto) se algo não foi gravado; a nota já está autorizada, então não desfaz nada.
async function _fatAnexarNfeEmitida(fatura, r, numero, serie, valor) {
  const hoje = _fatHojeIso();   // data do Brasil (toISOString vira o dia às 21h)
  const xmlPath = _fatDocPath(window._fatEid, hoje, `nfe-${r.chave}.xml`);
  let pdfPath = null;
  try {
    const up1 = await sb.storage.from(_FAT_BUCKET).upload(xmlPath, new Blob([r.nfe_proc], { type: "application/xml" }),
      { upsert: true, contentType: "application/xml" });
    if (up1.error) throw up1.error;
  } catch (e) { return "XML não arquivado na fatura (" + (e.message || e) + ") — anexe pelo 📎 NF-e"; }
  try {
    const resp = await fetch(`${_FAT_SEFAZ}/danfe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ xml: r.nfe_proc }) });
    if (resp.ok) {
      const p = _fatDocPath(window._fatEid, hoje, `nfe-${r.chave}.pdf`);
      const up2 = await sb.storage.from(_FAT_BUCKET).upload(p, await resp.blob(), { upsert: true, contentType: "application/pdf" });
      if (!up2.error) pdfPath = p;
    }
  } catch (e) { /* sem DANFE arquivada: o XML basta; a DANFE sai pelo botão */ }
  const { error } = await sb.from("oct_faturas").update({
    nfe_chave: r.chave, nfe_numero: String(numero), nfe_serie: String(serie), nfe_emissao: hoje, nfe_valor: valor,
    nfe_origem: "octano", nfe_xml_path: xmlPath, nfe_pdf_path: pdfPath,
  }).eq("id", fatura.id);
  if (error) return "NF-e não gravada na fatura (" + (error.message || error) + ") — anexe o XML pelo 📎 NF-e";
  return pdfPath ? null : "DANFE não arquivada na fatura (só o XML)";
}

// ---------- IMPRIMIR DANFE (reaproveita o /danfe do sefaz) ----------
async function fatImprimirDanfe(xmlOverride) {
  const xml = xmlOverride || window._fatUltimoDanfe;
  if (!xml) { alert("XML autorizado indisponível para gerar a DANFE."); return; }
  try {
    const resp = await fetch(`${_FAT_SEFAZ}/danfe`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xml }),
    });
    if (!resp.ok) {
      let det = ""; try { det = (await resp.json()).erro || ""; } catch (e) {}
      alert("Erro ao gerar DANFE. " + det); return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");   // abre o PDF em nova aba: visualizar / imprimir (Ctrl+P)
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { alert("Erro ao imprimir DANFE: " + (e.message || e)); }
}

// reimprime a DANFE de uma NF-e consolidada já salva (pela chave)
async function fatReimprimirDanfe(chave) {
  const { data } = await sb.from("oct_nfce").select("xml_autorizado").eq("empresa_id", window._fatEid).eq("chave_nfe", chave).limit(1);
  if (!data || !data[0] || !data[0].xml_autorizado) { alert("XML autorizado não encontrado para esta nota."); return; }
  fatImprimirDanfe(data[0].xml_autorizado);
}

// ---------- BOLETO (placeholder — pronto p/ integração bancária) ----------
// ---------- BOLETO DA FATURA (01/09) ----------
// Fluxo: a tela grava 'pendente' em oct_boletos; o worker do gateway Sicoob
// registra no banco e devolve linha digitavel/codigo de barras. A tela fica
// olhando ate' sair do 'pendente'.
const _FAT_BOL_CAMPOS = [
  ["documento", "CPF/CNPJ"], ["endereco", "endereço"], ["bairro", "bairro"],
  ["cidade", "cidade"], ["cep", "CEP"], ["uf", "UF"],
];

function _fatBolFaltando(p) {
  if (!p) return ["cadastro do cliente não encontrado"];
  return _FAT_BOL_CAMPOS.filter(([c]) => !String(p[c] || "").trim()).map(([, r]) => r);
}

async function fatBoleto(id) {
  if (!podeOuAvisa('faturar.boleto')) return;
  _fatModal(`<div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0">
      🏦 Boleto</div><div style="padding:22px;color:#9aa">Carregando...</div>`);
  // o botao aparece na lista de TITULOS e na de FATURAS: aceita os dois
  let fat = null;
  try {
    const r = await sb.from("oct_faturas").select("*").eq("id", id).maybeSingle();
    fat = r.data || null;
  } catch (e) { /* tabela pode nao existir ainda */ }
  if (!fat) {
    _fatBolCaixa(`<p style="color:#f59e0b">Boleto é emitido da <b>fatura</b>, não do título solto.</p>
      <p style="font-size:0.8rem;color:#889;margin-top:8px">Selecione os títulos do cliente na aba
      <b>Notas/Títulos em Aberto</b>, clique em <b>Gerar fatura</b> e emita o boleto por lá — assim o
      boleto cobre tudo o que o cliente deve, num documento só.</p>`);
    return;
  }

  // ja' existe boleto para esta fatura?
  let jaTem = null;
  try {
    const r = await sb.from("oct_boletos").select("*").eq("fatura_id", id)
      .order("id", { ascending: false }).limit(1);
    jaTem = (r.data || [])[0] || null;
    if (r.error) throw r.error;
  } catch (e) {
    _fatBolCaixa(`<p style="color:#f87171">A tabela de boletos ainda não existe.</p>
      <p style="font-size:0.8rem;color:#889;margin-top:8px">Rode <code>repo/sql/SQL-BOLETOS.sql</code>
      no Supabase e tente de novo.</p>`);
    return;
  }
  if (jaTem && ["registrado", "liquidado"].includes(jaTem.status)) {
    _fatBolMostrar(jaTem);
    return;
  }

  // cadastro do cliente: o Sicoob recusa sem endereco/CPF. Conferir aqui evita
  // uma ida ao banco e diz ao operador o que preencher.
  const { data: pes } = await sb.from("oct_pessoas").select("*").eq("id", fat.cliente_id).maybeSingle();
  const faltam = _fatBolFaltando(pes);
  if (faltam.length) {
    _fatBolCaixa(`<p style="color:#f59e0b">Não dá para emitir: o cadastro de
      <b>${_fatEsc(fat.cliente_nome || "")}</b> está incompleto.</p>
      <p style="margin-top:10px">Falta: <b style="color:#f87171">${faltam.join(", ")}</b></p>
      <p style="font-size:0.8rem;color:#889;margin-top:10px">Complete em <b>Pessoas</b> e volte aqui.
      O banco recusa o registro sem esses campos.</p>`);
    return;
  }
  if (!fat.vencimento) {
    _fatBolCaixa(`<p style="color:#f59e0b">A fatura está sem vencimento — o boleto precisa de uma data.</p>`);
    return;
  }
  // fatura, nota e boleto com o MESMO valor (regra do Ronan, 17/11/2026)
  if (fat.nfe_chave && fat.nfe_valor != null && Math.abs(Number(fat.nfe_valor) - _fatLiquido(fat)) >= 0.01) {
    _fatBolCaixa(`<p style="color:#f87171">Não dá para emitir: a fatura é de <b>R$ ${_fatMoney(_fatLiquido(fat))}</b> e a NF-e nº
      ${_fatEsc(fat.nfe_numero || "")} é de <b>R$ ${_fatMoney(fat.nfe_valor)}</b>.</p>
      <p style="font-size:0.8rem;color:#889;margin-top:8px">Fatura, nota e boleto têm de ter o mesmo valor. Acerte a fatura
      (ou cancele a NF-e e gere de novo) antes do boleto.</p>`);
    return;
  }

  // o banco cobra o LIQUIDO: emitir o bruto seria cobrar o desconto de volta
  const valorCobrar = _fatLiquido(fat);
  if (!confirm(`Emitir boleto de R$ ${_fatMoney(valorCobrar)} para ${fat.cliente_nome}?\n` +
               `Vencimento: ${_fatData(fat.vencimento)}`)) { _fatFechaModal(); return; }

  // enfileira (o worker do gateway e' quem fala com o Sicoob)
  const pedido = {
    empresa_id: fat.empresa_id, fatura_id: fat.id, cliente_id: fat.cliente_id,
    cliente_nome: fat.cliente_nome, valor: valorCobrar, vencimento: fat.vencimento,
    status: "pendente", criado_por: "retaguarda",
  };
  const { data: nova, error } = await sb.from("oct_boletos").insert(pedido).select("id").single();
  if (error) { _fatBolCaixa(`<p style="color:#f87171">Erro ao enfileirar: ${_fatEsc(error.message)}</p>`); return; }

  _fatBolCaixa(`<p>Registrando no Sicoob...</p>
    <p style="font-size:0.8rem;color:#889;margin-top:8px">O boleto é registrado no banco antes de
    existir — sem registro ele não é pago nem baixa.</p>`);
  const achou = await _fatBolEsperar(nova.id);
  if (achou) _fatBolMostrar(achou);
  _fatRecarregar();          // o status da linha muda no ato, sem F5
}

// olha a linha ate' sair de 'pendente' (o worker roda a cada ~20s)
async function _fatBolEsperar(boletoId) {
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data } = await sb.from("oct_boletos").select("*").eq("id", boletoId).maybeSingle();
    if (data && data.status !== "pendente") return data;
  }
  _fatBolCaixa(`<p style="color:#f59e0b">O registro ainda não voltou.</p>
    <p style="font-size:0.8rem;color:#889;margin-top:8px">O pedido ficou na fila. Se o worker de
    boletos (<code>BOLETO_WORKER=1</code> no Railway) não estiver ligado, ele não sai de "pendente".</p>`);
  return null;
}

function _fatBolMostrar(b) {
  if (b.status === "simulado") {
    const p = (b.resposta && b.resposta.payload) || {};
    _fatBolCaixa(`<p style="color:#f0b45c;font-weight:600">🧪 Simulação (COBRANCA_DRY_RUN ligado)</p>
      <p style="font-size:0.8rem;color:#889;margin-top:6px">Nada foi enviado ao banco. Este é o
      conteúdo exato que o Sicoob receberia:</p>
      <pre style="text-align:left;background:#0f1520;padding:10px;border-radius:6px;font-size:0.7rem;
        white-space:pre-wrap;color:#c8d0da;margin-top:10px;max-height:300px;overflow:auto">${
        _fatEsc(JSON.stringify(p, null, 2))}</pre>`);
    return;
  }
  if (b.status === "erro") {
    _fatBolCaixa(`<p style="color:#f87171">O banco não registrou o boleto.</p>
      <pre style="text-align:left;background:#0f1520;padding:10px;border-radius:6px;font-size:0.72rem;
        white-space:pre-wrap;color:#c8d0da;margin-top:10px">${_fatEsc(b.erro || "sem detalhe")}</pre>`);
    return;
  }
  const linha = b.linha_digitavel || "—";
  window._fatBolAtual = b;
  _fatBolCaixa(`
    <p style="color:#7ee2a0;font-weight:600">✔ Boleto registrado no Sicoob</p>
    <table style="width:100%;margin-top:12px;font-size:0.85rem;text-align:left">
      <tr><td style="color:#889;padding:3px 0">Cliente</td><td>${_fatEsc(b.cliente_nome || "")}</td></tr>
      <tr><td style="color:#889;padding:3px 0">Valor</td><td><b>R$ ${_fatMoney(b.valor)}</b></td></tr>
      <tr><td style="color:#889;padding:3px 0">Vencimento</td><td>${_fatData(b.vencimento)}</td></tr>
      <tr><td style="color:#889;padding:3px 0">Nosso número</td><td>${_fatEsc(b.nosso_numero || "—")}</td></tr>
    </table>
    <p style="color:#889;font-size:0.75rem;margin:12px 0 4px">Linha digitável</p>
    <div style="background:#0f1520;padding:10px;border-radius:6px;font-family:monospace;
      font-size:0.82rem;word-break:break-all;color:#e8eef5">${_fatEsc(linha)}</div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="fat-btn" onclick="navigator.clipboard.writeText('${_fatEsc(linha)}')">
        📋 Copiar linha digitável</button>
      <button class="fat-btn azul" style="flex:1" onclick="fatBoletoImprimir()">
        🖨 Imprimir boleto</button>
    </div>`);
}

// ---------- IMPRESSÃO DO BOLETO (02/09) ----------
// Mesmo layout do modelo do posto: RECIBO DO PAGADOR em cima, linha de corte,
// FICHA DE COMPENSAÇÃO embaixo. Abre em janela própria para a impressão sair
// limpa, sem o menu do sistema em volta.
const _I25 = { "0": "00110", "1": "10001", "2": "01001", "3": "11000", "4": "00101",
               "5": "10100", "6": "01100", "7": "00011", "8": "10010", "9": "01010" };

// Interleaved 2 of 5 (FEBRABAN, 44 dígitos): barras finas e largas 1:3.
function _fatBarras(codigo) {
  if (!codigo || codigo.length !== 44) return "";
  let fluxo = "0000";                                   // start
  for (let i = 0; i < codigo.length; i += 2) {
    const a = _I25[codigo[i]], b = _I25[codigo[i + 1]];
    if (!a || !b) return "";
    for (let j = 0; j < 5; j++) fluxo += a[j] + b[j];   // barra + espaço
  }
  fluxo += "100";                                       // stop
  let html = "";
  for (let i = 0; i < fluxo.length; i++) {
    const larg = (fluxo[i] === "1" ? 3 : 1);            // múltiplos da barra fina
    const cor = (i % 2 === 0) ? "#000" : "transparent"; // par = barra preta
    html += `<i style="width:${larg}px;background:${cor}"></i>`;
  }
  return html;
}

function _fatLdFmt(ld) {
  ld = String(ld || "").replace(/\D/g, "");
  if (ld.length !== 47) return ld;
  return `${ld.slice(0,5)}.${ld.slice(5,10)}  ${ld.slice(10,15)}.${ld.slice(15,21)}  ` +
         `${ld.slice(21,26)}.${ld.slice(26,32)}  ${ld.slice(32,33)}  ${ld.slice(33)}`;
}

// nosso número: posições 34-41 do campo livre. É o que o banco gravou —
// calcular o DV por conta própria deu resultado diferente do boleto real.
function _fatNossoNumero(cb, fallback) {
  cb = String(cb || "");
  if (cb.length === 44) {
    const nn = cb.slice(19).slice(14, 22);
    if (/^\d+$/.test(nn)) return String(parseInt(nn, 10));
  }
  return String(fallback || "");
}

async function fatBoletoImprimir() {
  const b = window._fatBolAtual;
  if (!b) { alert("Nenhum boleto carregado."); return; }
  const d = (b.resposta && (b.resposta.resultado || b.resposta)) || {};
  const [{ data: emp }, { data: conta }] = await Promise.all([
    sb.from("oct_empresas").select("nome,cnpj,endereco,cidade,uf,cep")
      .eq("id", b.empresa_id).maybeSingle(),
    sb.from("oct_sicoob_contas").select("numero_cliente,cobranca_modalidade,agencia")
      .eq("empresa_id", b.empresa_id).maybeSingle(),
  ]);
  const w = window.open("", "_blank", "width=900,height=1150");
  if (!w) { alert("O navegador bloqueou a janela de impressão. Libere o pop-up e tente de novo."); return; }
  w.document.write(_fatBoletoHtml(b, d, emp || {}, conta || {}));
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 400);
}

function _fatBoletoHtml(b, d, emp, conta) {
  const E = _fatEsc;
  const pag = d.pagador || {};
  const coop = String(conta.agencia || "4208");
  const coopBen = `${coop}/${conta.numero_cliente || ""}`;
  const nn = _fatNossoNumero(d.codigoBarras, d.nossoNumero || b.nosso_numero);
  const venc = _fatData(b.vencimento || d.dataVencimento);
  const emiss = _fatData(d.dataEmissao || b.criado_em);
  const val = _fatMoney(b.valor != null ? b.valor : d.valor);
  const instr = (d.mensagensInstrucao && d.mensagensInstrucao.length)
    ? d.mensagensInstrucao : ["Não cobrar encargos por atraso.", "Não conceder desconto."];
  const cx = (rot, v, cls) => `<td class="cx ${cls || ""}"><b class="rot">${E(rot)}</b>
      <span class="val">${v == null ? "" : E(v)}</span></td>`;
  const logo = `<div class="logo"><svg viewBox="0 0 26 20" width="26" height="20">
      <polygon points="0,0 17,0 8.5,20" fill="#00ae9d"/>
      <polygon points="8.5,0 17,0 12.7,10" fill="#ffc72c"/></svg><span>SICOOB</span></div>`;

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Boleto ${E(nn)} — ${E(b.cliente_nome || "")}</title>
<style>
  @page { size: A4; margin: 10mm 8mm; }
  body { font: 11px Arial, Helvetica, sans-serif; color:#000; margin:0; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  td.cx { border:1px solid #000; padding:1px 3px 3px; vertical-align:top; height:26px; }
  .rot { font-size:8px; font-weight:normal; display:block; line-height:11px; }
  .val { font-size:11px; font-weight:bold; display:block; text-align:right; padding-top:2px; }
  .val.esq { text-align:left; }
  .val.cen { text-align:center; }
  .cinza { background:#e9e9e9; }
  .semborda { border:0; }
  .logo { display:flex; align-items:center; gap:6px; margin:2px 0 4px; }
  .logo span { font-size:22px; font-weight:bold; color:#00766a; letter-spacing:.5px; }
  .topo { display:flex; align-items:center; gap:10px; margin:6px 0 4px; }
  .banco { font-size:20px; font-weight:bold; padding:0 10px;
           border-left:2px solid #000; border-right:2px solid #000; }
  .ld { flex:1; text-align:right; font-size:15px; font-weight:bold; letter-spacing:.3px; }
  .corte { border-top:1px dashed #777; margin:10px 0 6px; }
  .recibo-rod { display:flex; gap:10px; align-items:flex-start; margin-top:4px; }
  .recibo-rod .txt { background:#e9e9e9; padding:5px 6px; font-size:8.5px;
                     line-height:12px; width:58%; }
  .recibo-rod .aut { flex:1; text-align:right; font-size:9px; padding-top:4px;
                     border-left:1px solid #666; border-right:1px solid #666; min-height:34px; }
  .barras { margin-top:8px; height:44px; display:flex; align-items:flex-end; }
  .barras i { display:inline-block; height:44px; }
  .rodape { display:flex; justify-content:space-between; align-items:flex-end; }
  .peq { font-size:7.5px; line-height:10px; color:#000; }
  .lin { font-size:10.5px; font-weight:bold; line-height:14px; }
  .titulo { text-align:right; font-weight:bold; font-size:12px; margin-bottom:2px; }
  @media print { .naoimprime { display:none; } }
</style></head><body>

<div class="naoimprime" style="text-align:right;margin-bottom:6px">
  <button onclick="window.print()" style="padding:6px 14px;font-size:13px;cursor:pointer">🖨 Imprimir</button>
</div>

<div class="titulo">RECIBO DO PAGADOR</div>
${logo}
<table>
  <tr>
    <td class="cx" rowspan="4" colspan="4"><b class="rot">Beneficiário</b>
      <div class="lin">${E(emp.nome || "")} &nbsp;&nbsp; ${E(emp.cnpj || "")}</div>
      <div class="lin">${E(emp.endereco || "")}</div>
      <div class="lin">${E(emp.cidade || "")} - ${E(emp.uf || "")} &nbsp;&nbsp; ${E(emp.cep || "")}</div>
    </td>
    ${cx("Vencimento", venc)}${cx("Valor do Documento", val)}
  </tr>
  <tr>${cx("(+) Outros acréscimos", "")}${cx("(+) Mora / Multa", "")}</tr>
  <tr>${cx("(-) Desconto / Abatimento", "")}${cx("(-) Outras deduções", "")}</tr>
  <tr>${cx("Data de Emissão", emiss)}${cx("(=) Valor cobrado", "")}</tr>
  <tr>
    <td class="cx" colspan="4"><b class="rot">Instruções (texto de responsabilidade do beneficiário)</b>
      ${instr.map(t => `<div class="lin">${E(t)}</div>`).join("")}</td>
    <td class="cx" colspan="2"><b class="rot">Coop Contr/Cód. Beneficiário</b>
      <span class="val">${E(coopBen)}</span>
      <b class="rot" style="margin-top:4px">Nosso Número</b><span class="val">${E(nn)}</span></td>
  </tr>
</table>

<div style="font-size:8px;margin:6px 0 1px">Dados do Pagador</div>
<table>
  <tr>${cx("Nome do pagador", null)}<td class="cx" style="width:70px"><b class="rot">Número do Documento</b>
      <span class="val">${E(d.seuNumero || "")}</span></td></tr>
</table>
<table>
  <tr><td class="cx"><b class="rot">Nome do pagador</b>
    <span class="val esq">${E(pag.nome || b.cliente_nome || "")}</span></td></tr>
  <tr><td class="cx"><b class="rot">Endereço</b>
    <span class="val esq">${E(pag.endereco || "")}</span></td></tr>
  <tr><td class="cx"><b class="rot">Bairro / Distrito</b>
    <span class="val esq">${E(pag.bairro || "")}</span></td></tr>
</table>
<table>
  <tr>
    <td class="cx"><b class="rot">Munícipio</b><span class="val esq">${E(pag.cidade || "")}</span></td>
    <td class="cx" style="width:60px"><b class="rot">UF</b><span class="val cen">${E(pag.uf || "")}</span></td>
    <td class="cx" style="width:110px"><b class="rot">CEP</b><span class="val">${E(pag.cep || "")}</span></td>
  </tr>
  <tr><td class="cx" colspan="3" style="height:34px"><b class="rot">Mensagem Pagador</b></td></tr>
</table>

<div class="recibo-rod">
  <div class="txt">Este recibo somente terá validade com a autenticação mecânica ou acompanhado do
    recibo de pagamento emitido pelo Banco. Recebimento através do cheque n.________ do
    banco________ Esta quitação só terá validade após o pagamento do cheque pelo banco pagador.</div>
  <div class="aut">Autenticação mecânica &nbsp;-&nbsp; <b>Recibo do pagador</b></div>
</div>

<div class="corte"></div>

<div class="topo">${logo}<span class="banco">756</span>
  <span class="ld">${E(_fatLdFmt(d.linhaDigitavel || b.linha_digitavel))}</span></div>
<table>
  <tr>
    <td class="cx" colspan="5"><b class="rot">Local de pagamento</b>
      <span class="val esq">PAGAVEL PREFERENCIALMENTE NO SICOOB</span></td>
    <td class="cx cinza" style="width:150px"><b class="rot">Vencimento</b>
      <span class="val">${E(venc)}</span></td>
  </tr>
  <tr>
    <td class="cx" colspan="5"><b class="rot">Beneficiário</b>
      <span class="val esq">${E(emp.nome || "")} &nbsp;&nbsp; ${E(emp.cnpj || "")}</span></td>
    <td class="cx"><b class="rot">Cooperativa contratante/Cód. Beneficiário</b>
      <span class="val">${E(coopBen)}</span></td>
  </tr>
  <tr>
    ${cx("Data do documento", emiss, "")}${cx("N. documento", d.seuNumero || "")}
    ${cx("Espécie", d.codigoEspecieDocumento || "DM")}${cx("Aceite", "N")}
    ${cx("Data processamento", emiss)}
    <td class="cx"><b class="rot">Nosso número</b><span class="val">${E(nn)}</span></td>
  </tr>
  <tr>
    <td class="cx cinza"><b class="rot">Uso do Banco</b></td>
    ${cx("Carteira", String(conta.cobranca_modalidade || 1))}${cx("Espécie", "R$")}
    ${cx("Quantidade", "")}${cx("Valor", "")}
    <td class="cx"><b class="rot">Valor documento</b><span class="val">${E(val)}</span></td>
  </tr>
  <tr>
    <td class="cx" colspan="5" rowspan="5" style="height:96px">
      <b class="rot">Instruções (texto de responsabilidade do beneficiário)</b>
      ${instr.map(t => `<div class="lin">${E(t)}</div>`).join("")}
      <div class="peq" style="margin-top:34px">
        EMITIDO PELA COOPERATIVA CONTRATANTE SEM RESPONSABILIDADE DO BANCOOB<br>
        COOPERATIVA CONTRATANTE ${E(coop)} SICOOB UFVCREDI</div></td>
    ${cx("(-) Desconto / Abatimento", "")}
  </tr>
  <tr>${cx("(-) Outras deduções", "")}</tr>
  <tr>${cx("(+) Mora / Multa", "")}</tr>
  <tr>${cx("(+) Outros acréscimos", "")}</tr>
  <tr>${cx("(=) Valor cobrado", "")}</tr>
  <tr>
    <td class="cx" colspan="5" style="height:64px"><b class="rot">Pagador</b>
      <div class="lin">${E(pag.nome || b.cliente_nome || "")} &nbsp;&nbsp; ${E(pag.numeroCpfCnpj || "")}</div>
      <div class="lin">${E(pag.endereco || "")}</div>
      <div class="lin">${E(pag.bairro || "")}</div>
      <div class="lin">${E(pag.cidade || "")} - ${E(pag.uf || "")} &nbsp;&nbsp; ${E(pag.cep || "")}</div></td>
    <td class="cx"></td>
  </tr>
  <tr><td class="cx" colspan="6" style="height:20px"><b class="rot">Beneficiário final</b></td></tr>
</table>

<div class="rodape">
  <div class="barras">${_fatBarras(d.codigoBarras || b.codigo_barras)}</div>
  <div style="font-size:9px;padding-bottom:4px">Autenticação mecânica &nbsp;-&nbsp;
    <b>Ficha de compensação</b></div>
</div>
</body></html>`;
}

function _fatBolCaixa(html) {
  _fatModal(`<div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;
      border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🏦 Boleto</span><span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:22px;color:#cdd6e0">${html}
      <div style="margin-top:16px"><button class="fat-btn" onclick="_fatFechaModal()">Fechar</button></div>
    </div>`);
}

// ---------- DETALHES DA FATURA (os títulos que a compõem, modelo TecnoX) ----------
async function fatFaturaDetalhes(faturaId) {
  // parcela: os títulos continuam na fatura original
  const { data: fx } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
  const dona = fx && fx.parcela_de ? fx.parcela_de : faturaId;
  const { data: ts } = await sb.from("oct_pdv_notas_prazo").select("*")
    .eq("empresa_id", window._fatEid).eq("fatura_id", dona).order("registrado_em");
  const titulos = ts || [];
  const tot = titulos.reduce((s, t) => s + Number(t.valor || 0), 0);
  // recebimentos da fatura: onde/como entrou cada um (20/10/2026)
  let recsHtml = "";
  try {
    const { data: recs } = await sb.from("oct_recebimentos_titulo").select("id,valor,juros,desconto,forma,data_recebimento,autor,origem,conta_id,turno_id")
      .eq("fatura_id", faturaId).order("data_recebimento").order("id");
    if ((recs || []).length) {
      await _fatOndePreparar(recs);
      recsHtml = `<div style="color:#f97316;font-weight:600;font-size:0.82rem;margin:16px 0 6px">💰 Recebimentos</div>
      <table style="width:100%;border-collapse:collapse;font-size:0.8rem;color:#cdd6e0">
        <thead><tr style="background:#1a1d2e;color:#9fb0c4;text-align:left"><th style="padding:6px 7px">Data</th><th style="padding:6px 7px">Forma</th><th style="padding:6px 7px">Recebido em</th><th style="padding:6px 7px">Por</th><th style="padding:6px 7px;text-align:right">Valor</th></tr></thead>
        <tbody>${recs.map(r => `<tr style="border-bottom:1px solid #1c2130"><td style="padding:5px 7px">${_fatData(r.data_recebimento)}</td>
          <td style="padding:5px 7px">${_fatEsc(r.forma) || "—"}</td><td style="padding:5px 7px">${_fatOndeCel([r])}</td>
          <td style="padding:5px 7px">${_fatEsc(r.autor) || "—"}</td>
          <td style="padding:5px 7px;text-align:right;color:#4ade80">${_fatMoney(Number(r.valor || 0) + Number(r.juros || 0) - Number(r.desconto || 0))}</td></tr>`).join("")}</tbody>
      </table>`;
    }
  } catch (e) { /* sem a tabela de recebimentos: o quadro não aparece */ }
  const linhas = titulos.map(t => `<tr style="border-bottom:1px solid #1c2130">
    <td style="padding:5px 7px">${_fatData(t.registrado_em)}</td>
    <td style="padding:5px 7px">${_fatEsc(t.numero_nfe) || "—"}</td>
    <td style="padding:5px 7px">${_fatEsc(t.forma_nome) || "Prazo"}</td>
    <td style="padding:5px 7px;text-align:right;color:#fff">${_fatMoney(t.valor)}</td></tr>`).join("");
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>👁 Detalhes da Fatura — ${titulos.length} título(s)${fx && fx.parcela_de ? ` · parcela ${fx.parcela_num}/${fx.parcela_total} (R$ ${_fatMoney(_fatLiquido(fx))})` : ""}</span><span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px">
      <table style="width:100%;border-collapse:collapse;font-size:0.82rem;color:#cdd6e0">
        <thead><tr style="background:#1a1d2e;color:#9fb0c4;text-align:left"><th style="padding:6px 7px">Emissão</th><th style="padding:6px 7px">NFC-e</th><th style="padding:6px 7px">Forma</th><th style="padding:6px 7px;text-align:right">Valor</th></tr></thead>
        <tbody>${linhas || '<tr><td colspan="4" style="padding:14px;text-align:center;color:#667">Sem títulos.</td></tr>'}</tbody>
        <tfoot><tr style="border-top:2px solid #2a2d3e"><td colspan="3" style="padding:7px;font-weight:700">Total</td><td style="padding:7px;text-align:right;font-weight:700;color:#f59e0b">${_fatMoney(tot)}</td></tr></tfoot>
      </table>
      ${recsHtml}
      <div style="text-align:right;margin-top:12px"><button class="fat-btn" onclick="_fatFechaModal()">Fechar</button></div>
    </div>`);
}

// ⬇ EXCEL DA FATURA (09/11/2026, Ronan: "coloca o botão de Excel na tela de faturas"). As MESMAS linhas, descontos e
// totais do PDF da fatura (octano-sicoob/index.js montarFaturaPdf + fatura_pdf.js gerarFaturaPdf): títulos -> cupom ->
// itens, hora do cupom em Brasília, placa/km da venda, desconto linha a linha por _fatDescontoPorLinha. Mudar lá = mudar
// aqui. A biblioteca do Excel é a dos relatórios (_relCarregarXLSX), baixada só ao clicar.
function _fatXlsLocal(iso, jaLocal) {               // = _local do montarFaturaPdf: o banco guarda UTC
  const ms = Date.parse(iso || "");
  if (jaLocal || isNaN(ms)) return iso;
  return new Date(ms - 3 * 3600e3).toISOString().slice(0, 19);
}
async function _fatXlsLinhas(fat, orig) {
  const { data: titulos, error } = await sb.from("oct_pdv_notas_prazo").select("numero_nfe,valor,registrado_em,observacao")
    .eq("fatura_id", orig ? orig.id : fat.id).order("registrado_em");
  if (error) throw new Error("não consegui ler os títulos da fatura (" + (error.message || error) + ")");
  const nums = Array.from(new Set((titulos || []).map(t => String(t.numero_nfe || "")).filter(n => /^\d+$/.test(n))));
  const porNum = {};
  for (let i = 0; i < nums.length; i += 200) {
    const { data: vs, error: ev } = await sb.from("oct_pdv_vendas").select("numero,status,data_venda,placa,odometro,veiculo,prazo_dados,itens")
      .eq("empresa_id", fat.empresa_id).in("numero", nums.slice(i, i + 200));
    if (ev) throw new Error("não consegui ler os cupons da fatura (" + (ev.message || ev) + ")");
    (vs || []).forEach(v => { porNum[String(v.numero)] = v; });
  }
  const linhas = [];
  (titulos || []).forEach(t => {
    const v = porNum[String(t.numero_nfe)];
    const quando = v && v.data_venda ? _fatXlsLocal(v.data_venda, v.status === "tecnox")
                                     : _fatXlsLocal(t.registrado_em, /do TecnoX/i.test(String(t.observacao || "")));
    const itens = (v && Array.isArray(v.itens)) ? v.itens : [];
    if (!itens.length) {
      const pm = /produto:\s*(.+?)\s*(?:\s-\s|;|$)/i.exec(String(t.observacao || ""));
      linhas.push({ data: quando, produto: (pm && pm[1].trim().toUpperCase()) || "ABASTECIMENTO", cupom: t.numero_nfe,
                    hora: String(quando || "").slice(11, 19), qtd: 0, unit: 0, total: Number(t.valor || 0) });
      return;
    }
    const pd = (v.prazo_dados && typeof v.prazo_dados === "object") ? v.prazo_dados : {};
    itens.forEach(it => linhas.push({
      data: quando, produto: it.desc || it.produto || "", cod: it.cod,
      placa: v.placa || pd.placa || null, odometro: v.odometro || pd.km || pd.odometro || null,
      veiculo: v.veiculo || pd.veiculo || null,
      hora: String(quando || "").slice(11, 19), cupom: t.numero_nfe,
      qtd: Number(it.qtd || 0), unit: Number(it.unit || 0),
      total: Number(it.total != null ? it.total : (it.qtd || 0) * (it.unit || 0)),
    }));
  });
  return linhas;
}
async function fatExcelFatura(faturaId) {
  if (typeof _relCarregarXLSX !== "function") { alert("A biblioteca do Excel não carregou nesta tela. Atualize a página (F5)."); return; }
  let XLSX;
  try { XLSX = await _relCarregarXLSX(); } catch (e) { alert(e.message); return; }
  try {
    const { data: fat } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
    if (!fat) { alert("Fatura não encontrada."); return; }
    let orig = null;
    if (fat.parcela_de) orig = (await sb.from("oct_faturas").select("*").eq("id", fat.parcela_de).maybeSingle()).data || null;
    const emp = (await sb.from("oct_empresas").select("nome,cnpj,endereco,cidade,uf,cep").eq("id", fat.empresa_id).maybeSingle()).data || {};
    const cli = fat.cliente_id ? ((await sb.from("oct_pessoas").select("*").eq("id", fat.cliente_id).maybeSingle()).data || {}) : {};
    const linhas = await _fatXlsLinhas(fat, orig);
    let pagos = [];
    try {
      pagos = (await sb.from("oct_recebimentos_titulo").select("valor,forma,data_recebimento,criado_em")
        .eq("fatura_id", fat.id).order("data_recebimento")).data || [];
    } catch (e) { pagos = []; }

    // ---- as contas do PDF (gerarFaturaPdf) ----
    const base = orig || fat;
    const descL = _fatDescontoPorLinha(linhas, base);
    const comDesc = descL.some(v => v > 0);
    const pago = +pagos.reduce((s, p) => s + Number(p.valor || 0), 0).toFixed(2);
    const saldo = +(_fatLiquido(fat) - pago).toFixed(2);
    const parcial = pago > 0.004 && saldo > 0.004;
    const desc = Number(base.desconto || 0), acr = Number(base.acrescimo || 0);
    const dNotas = comDesc ? +descL.reduce((s, x) => s + x, 0).toFixed(2) : 0;

    const D = s => { s = String(s || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T12:00:00") : (s || ""); };
    const N = v => (v != null && /^\d+$/.test(String(v).trim())) ? Number(String(v).trim()) : (v || "");
    const aoa = [];
    aoa.push([orig ? `FATURA — PARCELA ${fat.parcela_num || "?"}/${fat.parcela_total || "?"} (FATURA ${orig.numero || "—"})` : `FATURA Nº ${fat.numero ?? ""}`]);
    aoa.push(["Origem", emp.nome || "", "", "", "", "Número", fat.numero ?? ""]);
    aoa.push(["CNPJ", emp.cnpj || "", "", "", "", "Emissão", D(fat.emissao || fat.criado_em)]);
    aoa.push(["Endereço", `${emp.endereco || ""}  ${emp.cidade || ""} - ${emp.uf || ""}`, "", "", "", "Vencimento", D(fat.vencimento)]);
    aoa.push(["Cliente", (cli.tecnox_cod != null ? cli.tecnox_cod + " - " : "") + (cli.nome || fat.cliente_nome || ""), "", "", "",
              "CNPJ/CPF", cli.documento || ""]);
    aoa.push(["Endereço", `${cli.endereco || ""}${cli.num_endereco ? ", " + cli.num_endereco : ""}${cli.bairro ? " — " + cli.bairro : ""}  ${cli.cidade || ""} - ${cli.uf || ""}  ${cli.cep || ""}`,
              "", "", "", parcial ? "Saldo em aberto R$" : "Valor R$", parcial ? saldo : _fatLiquido(fat)]);
    aoa.push([]);
    const cab = ["Emissão", "Produto", "Placa", "Odômetro", "Hora", "Nota fiscal (cupom)", "Quantidade", "Val. unitário", "Valor"]
      .concat(comDesc ? ["Desconto", "Líquido"] : []);
    const L0 = aoa.length;                           // linha do cabeçalho (0-based)
    aoa.push(cab);
    linhas.forEach((it, k) => {
      const r = [D(it.data), it.produto || "", it.placa || (it.veiculo ? String(it.veiculo) : ""), N(it.odometro), String(it.hora || "").slice(0, 8),
                 N(it.cupom), Number(it.qtd || 0), Number(it.unit || 0), Number(it.total || 0)];
      if (comDesc) r.push(descL[k] > 0 ? -descL[k] : 0, +(Number(it.total || 0) - descL[k]).toFixed(2));
      aoa.push(r);
    });
    const ultL = aoa.length - 1;                     // última linha de item (0-based)
    const totV = +linhas.reduce((s, l) => s + Number(l.total || 0), 0).toFixed(2);
    const totQ = +linhas.reduce((s, l) => s + Number(l.qtd || 0), 0).toFixed(4);
    aoa.push(["Totais", "", "", "", "", "", totQ, "", totV].concat(comDesc ? [-dNotas, +(totV - dNotas).toFixed(2)] : []));
    const linTot = aoa.length - 1;
    aoa.push([]);
    const resumo = [["Total produtos", Number(base.valor || 0)], ["Multa + juros + acréscimos", acr],
                    ["Descontos notas", -dNotas], ["Sub total", +(Number(base.valor || 0) + acr - dNotas).toFixed(2)],
                    ["Despesa acessória", 0], ["Desconto manual", -(+(desc - dNotas).toFixed(2))],
                    [orig ? `TOTAL DA FATURA ${orig.numero || ""}` : "TOTAL", _fatLiquido(base)]];
    if (orig) resumo.push([`Esta parcela (${fat.parcela_num || "?"}/${fat.parcela_total || "?"})`, _fatLiquido(fat)]);
    if (parcial) {
      resumo.push(["Valor original da fatura", _fatLiquido(fat)]);
      pagos.filter(p => Number(p.valor || 0) > 0.004).forEach(p =>
        resumo.push([`Pago em ${_fatData(p.data_recebimento || p.criado_em)}${p.forma ? " (" + p.forma + ")" : ""}`, -Number(p.valor || 0)]));
      resumo.push(["SALDO EM ABERTO", saldo]);
    }
    const linRes = aoa.length;
    resumo.forEach(([r, v]) => aoa.push(["", "", "", "", "", "", "", r, v]));
    if (fat.observacao) { aoa.push([]); aoa.push(["Observação", fat.observacao]); }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const A = (r, c) => XLSX.utils.encode_cell({ r, c });
    const fmt = (r, c, z) => { const cel = ws[A(r, c)]; if (cel && cel.t === "n") cel.z = z; };
    const MO = "#,##0.00;-#,##0.00;0.00";
    for (let r = L0 + 1; r <= linTot; r++) {
      fmt(r, 0, "dd/mm/yyyy"); fmt(r, 6, "#,##0.0000"); fmt(r, 7, "#,##0.000");
      [8, 9, 10].forEach(c => fmt(r, c, MO));
    }
    // totais com fórmula (e o valor já calculado, para quem abrir sem recalcular)
    const colL = c => XLSX.utils.encode_col(c);
    [[6, totQ, "#,##0.0000"], [8, totV, MO]].concat(comDesc ? [[9, -dNotas, MO], [10, +(totV - dNotas).toFixed(2), MO]] : [])
      .forEach(([c, v, z]) => { ws[A(linTot, c)] = { t: "n", v, z, f: `SUM(${colL(c)}${L0 + 2}:${colL(c)}${ultL + 1})` }; });
    for (let r = linRes; r < linRes + resumo.length; r++) fmt(r, 8, MO);
    [2, 3].forEach(r => fmt(r, 6, "dd/mm/yyyy"));
    fmt(5, 6, MO);
    ws["!cols"] = [11, 26, 12, 12, 9, 16, 12, 13, 13, 11, 13].slice(0, cab.length).map(w => ({ wch: w }));
    ws["!autofilter"] = { ref: `A${L0 + 1}:${colL(cab.length - 1)}${ultL + 1}` };

    // ---- por produto (o quadro "Totais de produtos" do PDF) ----
    const porProd = {};
    linhas.forEach((it, k) => {
      const nm = it.produto || "—";
      if (!porProd[nm]) porProd[nm] = { qtd: 0, total: 0, desc: 0 };
      porProd[nm].qtd += Number(it.qtd || 0); porProd[nm].total += Number(it.total || 0); porProd[nm].desc += descL[k];
    });
    const aoaP = [["Produto", "Quantidade", comDesc ? "Média líquida (R$/L)" : "Custo unitário médio", "Total", "Desconto", "Líquido"]];
    Object.entries(porProd).forEach(([nome, p]) => aoaP.push([nome, +p.qtd.toFixed(4),
      p.qtd ? +((p.total - (comDesc ? p.desc : 0)) / p.qtd).toFixed(4) : 0, +p.total.toFixed(2), p.desc > 0 ? -(+p.desc.toFixed(2)) : 0,
      +(p.total - p.desc).toFixed(2)]));
    const wp = XLSX.utils.aoa_to_sheet(aoaP);
    for (let r = 1; r < aoaP.length; r++) {
      const c = (cc, z) => { const x = wp[XLSX.utils.encode_cell({ r, c: cc })]; if (x && x.t === "n") x.z = z; };
      c(1, "#,##0.0000"); c(2, "#,##0.0000"); c(3, MO); c(4, MO); c(5, MO);
    }
    wp["!cols"] = [{ wch: 26 }, { wch: 13 }, { wch: 18 }, { wch: 13 }, { wch: 12 }, { wch: 13 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, ("Fatura " + (fat.numero ?? "")).slice(0, 31));
    XLSX.utils.book_append_sheet(wb, wp, "Por produto");
    const nomeCli = String(fat.cliente_nome || "cliente").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
    XLSX.writeFile(wb, `Fatura_${fat.numero ?? ""}${fat.parcela_de ? "_parcela_" + (fat.parcela_num || "") : ""}_${nomeCli}.xlsx`);
  } catch (e) {
    alert("Não consegui gerar o Excel da fatura: " + (e.message || e));
  }
}

// Gerar NF consolidada a partir de uma FATURA (usa os títulos dela)
async function fatGerarNfFatura(faturaId) {
  if (!podeOuAvisa('faturar.emitir_nfe')) return;
  const { data: ts } = await sb.from("oct_pdv_notas_prazo").select("*")
    .eq("empresa_id", window._fatEid).eq("fatura_id", faturaId);
  if (!ts || !ts.length) { alert("Fatura sem títulos."); return; }
  fatGerarNfConsolidada(null, ts);
}

// ================= ANEXAR NF-e (arquivo na nuvem) — 02/09 =================
// Enquanto a emissao propria nao liga, a NF-e da fatura e' a que o TecnoX emitiu.
// O operador anexa o XML aqui; o sistema NAO pede os dados digitados -- le' tudo
// do proprio arquivo (chave, numero, serie, emissao, valor). Digitar abriria a
// porta para a fatura dizer um numero e o arquivo dizer outro.
//
// O arquivo vai para o bucket octano-documentos (privado). Isso resolve o achado
// que motivou tudo: das 800 notas do Florestal so' 49 tem xml_autorizado -- 94%
// dos documentos fiscais so' existem no disco do posto, e a guarda legal e' 5 anos.
//
// Quando a emissao passar a ser nossa, os mesmos campos recebem o documento que o
// Octano gerar (nfe_origem = 'octano'): a tela e o envio nao mudam.
const _FAT_BUCKET = "octano-documentos";

function _fatNfeLerXml(txt) {
  let doc;
  try { doc = new DOMParser().parseFromString(txt, "application/xml"); }
  catch (e) { return { erro: "não consegui abrir o arquivo como XML" }; }
  if (doc.getElementsByTagName("parsererror").length) return { erro: "o arquivo não é um XML válido" };

  const infs = doc.getElementsByTagName("infNFe");
  if (!infs.length) return { erro: "não é um XML de nota fiscal (não encontrei infNFe)" };
  if (infs.length > 1) return { erro: `o arquivo tem ${infs.length} notas (lote). Anexe uma nota por fatura.` };
  const inf = infs[0];
  const T = (pai, tag) => {
    if (!pai) return "";
    const e = pai.getElementsByTagName(tag)[0];
    return e ? String(e.textContent || "").trim() : "";
  };
  const chave = String(inf.getAttribute("Id") || "").replace(/\D/g, "");
  if (chave.length !== 44) return { erro: "a chave da nota não tem 44 dígitos" };

  const ide  = inf.getElementsByTagName("ide")[0];
  const emit = inf.getElementsByTagName("emit")[0];
  const dest = inf.getElementsByTagName("dest")[0];
  const tot  = inf.getElementsByTagName("ICMSTot")[0];
  const dh   = T(ide, "dhEmi") || T(ide, "dEmi");

  return {
    chave,
    numero:  T(ide, "nNF"),
    serie:   T(ide, "serie"),
    modelo:  T(ide, "mod"),
    emissao: dh ? dh.slice(0, 10) : "",
    valor:   Number(T(tot, "vNF") || 0),
    emit_doc:  T(emit, "CNPJ") || T(emit, "CPF"),
    emit_nome: T(emit, "xNome"),
    dest_doc:  T(dest, "CNPJ") || T(dest, "CPF"),
    dest_nome: T(dest, "xNome"),
    // sem protNFe/nProt o arquivo e' o que foi ENVIADO, nao o AUTORIZADO --
    // guardar esse nao cumpre a obrigacao fiscal.
    protocolo: T(doc.documentElement, "nProt"),
  };
}

function _fatSoDig(v) { return String(v || "").replace(/\D/g, ""); }

async function fatAnexarNfe(faturaId) {
  const { data: fat } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
  if (!fat) { alert("Fatura não encontrada."); return; }
  window._fatNfe = { fatura: fat, dados: null, xml: null, pdf: null };
  const jaTem = fat.nfe_chave
    ? `<p style="color:#f59e0b;font-size:0.8rem;margin:0 0 10px">
         ⚠ Esta fatura já tem a NF-e ${_fatEsc(fat.nfe_numero || "")} anexada. Anexar de novo substitui.</p>` : "";
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>📎 Anexar NF-e — fatura ${fat.numero ?? ""} · ${_fatEsc(fat.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0">
      ${jaTem}
      <p style="font-size:0.8rem;color:#889;margin:0 0 14px">Anexe o XML <b>autorizado</b> da nota emitida
        no TecnoX. Os dados são lidos do arquivo — nada é digitado.</p>
      <label style="color:#9aa;font-size:0.76rem">XML da NF-e (obrigatório)</label>
      <input type="file" accept=".xml,text/xml,application/xml" onchange="_fatNfeSelXml(this)"
        style="width:100%;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#ccc;margin-bottom:12px">
      <label style="color:#9aa;font-size:0.76rem">DANFE em PDF (opcional — é o que o cliente lê)</label>
      <input type="file" accept=".pdf,application/pdf" onchange="_fatNfeSelPdf(this)"
        style="width:100%;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#ccc">
      <div id="fat-nfe-prev" style="margin-top:14px"></div>
      <div id="fat-nfe-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px"></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button class="fat-btn azul" style="flex:2" id="fat-nfe-ok" disabled
          onclick="fatAnexarNfeConfirmar()">Anexar e arquivar na nuvem</button>
      </div>
    </div>`);
}

function _fatNfeSelPdf(input) {
  window._fatNfe.pdf = (input.files || [])[0] || null;
}

function _fatNfeSelXml(input) {
  const f = (input.files || [])[0];
  const prev = document.getElementById("fat-nfe-prev");
  const btn = document.getElementById("fat-nfe-ok");
  window._fatNfe.dados = null; window._fatNfe.xml = null;
  if (btn) btn.disabled = true;
  if (!f) { if (prev) prev.innerHTML = ""; return; }
  const rd = new FileReader();
  rd.onload = () => {
    const txt = String(rd.result || "");
    const d = _fatNfeLerXml(txt);
    if (d.erro) {
      prev.innerHTML = `<p style="color:#f87171">❌ ${_fatEsc(d.erro)}</p>`;
      return;
    }
    window._fatNfe.dados = d; window._fatNfe.xml = txt;

    const fat = window._fatNfe.fatura;
    const avisos = [];
    if (!d.protocolo) avisos.push("este XML <b>não tem protocolo de autorização</b> — é o arquivo enviado, não o autorizado. O que vale para o fisco é o com protocolo.");
    if (d.modelo && d.modelo !== "55") avisos.push(`o modelo é <b>${_fatEsc(d.modelo)}</b>${d.modelo === "65" ? " (NFC-e, cupom)" : ""} — a fatura do cliente costuma ser NF-e modelo 55.`);
    const dif = Math.abs(Number(d.valor || 0) - _fatLiquido(fat));
    if (dif > 0.005) avisos.push(`o valor da nota (<b>R$ ${_fatMoney(d.valor)}</b>) não bate com o da fatura (<b>R$ ${_fatMoney(_fatLiquido(fat))}</b>) — diferença de R$ ${_fatMoney(dif)}.`);

    prev.innerHTML = `
      <table style="width:100%;font-size:0.84rem;text-align:left;background:#13151f;border-radius:8px;padding:6px">
        <tr><td style="color:#889;padding:3px 8px">Nota</td><td style="padding:3px 8px"><b>nº ${_fatEsc(d.numero)}</b> · série ${_fatEsc(d.serie)} · modelo ${_fatEsc(d.modelo)}</td></tr>
        <tr><td style="color:#889;padding:3px 8px">Emissão</td><td style="padding:3px 8px">${_fatData(d.emissao)}</td></tr>
        <tr><td style="color:#889;padding:3px 8px">Valor</td><td style="padding:3px 8px;color:#f59e0b;font-weight:700">R$ ${_fatMoney(d.valor)}</td></tr>
        <tr><td style="color:#889;padding:3px 8px">Destinatário</td><td style="padding:3px 8px">${_fatEsc(d.dest_nome || "—")}</td></tr>
        <tr><td style="color:#889;padding:3px 8px;vertical-align:top">Chave</td><td style="padding:3px 8px;font-family:monospace;font-size:0.72rem;word-break:break-all">${_fatEsc(d.chave)}</td></tr>
      </table>
      ${avisos.length ? `<div style="margin-top:10px;background:#2a2010;border:1px solid #63501f;border-radius:8px;padding:10px;font-size:0.78rem;color:#f0c98a">
         ⚠ ${avisos.join("<br>⚠ ")}<br><span style="color:#998">Dá para anexar assim mesmo — confira antes.</span></div>` : ""}`;
    if (btn) btn.disabled = false;
  };
  rd.onerror = () => { prev.innerHTML = `<p style="color:#f87171">Não consegui ler o arquivo.</p>`; };
  rd.readAsText(f, "UTF-8");
}

// caminho no bucket: <empresa>/<ano>/<mes>/nfe-<chave>.<ext>
function _fatDocPath(empresaId, dataIso, nome) {
  const d = String(dataIso || "").slice(0, 10);
  const ano = d.slice(0, 4) || String(new Date().getFullYear());
  const mes = d.slice(5, 7) || String(new Date().getMonth() + 1).padStart(2, "0");
  return `${empresaId}/${ano}/${mes}/${nome}`;
}

async function fatAnexarNfeConfirmar() {
  if (!podeOuAvisa('faturar.anexar_nfe')) return;
  const st = window._fatNfe || {};
  const d = st.dados, fat = st.fatura;
  const msg = document.getElementById("fat-nfe-msg");
  const btn = document.getElementById("fat-nfe-ok");
  if (!d || !st.xml) { return; }

  // a mesma nota em duas faturas seria a mesma receita cobrada duas vezes
  const { data: outra } = await sb.from("oct_faturas").select("id,numero")
    .eq("nfe_chave", d.chave).neq("id", fat.id).limit(1);
  if (outra && outra.length) {
    msg.style.color = "#f87171";
    msg.innerHTML = `Esta NF-e já está anexada à fatura ${outra[0].numero ?? outra[0].id}. Uma nota não cobre duas faturas.`;
    return;
  }

  if (btn) btn.disabled = true;
  msg.style.color = "#9aa"; msg.textContent = "Enviando para a nuvem...";

  const xmlPath = _fatDocPath(fat.empresa_id, d.emissao, `nfe-${d.chave}.xml`);
  const pdfPath = st.pdf ? _fatDocPath(fat.empresa_id, d.emissao, `nfe-${d.chave}.pdf`) : null;
  try {
    const up1 = await sb.storage.from(_FAT_BUCKET).upload(
      xmlPath, new Blob([st.xml], { type: "application/xml" }),
      { upsert: true, contentType: "application/xml" });
    if (up1.error) throw up1.error;
    if (pdfPath) {
      const up2 = await sb.storage.from(_FAT_BUCKET).upload(
        pdfPath, st.pdf, { upsert: true, contentType: "application/pdf" });
      if (up2.error) throw up2.error;
    }
  } catch (e) {
    msg.style.color = "#f87171";
    const m = String(e.message || e);
    msg.innerHTML = /not found|does not exist|Bucket/i.test(m)
      ? `O bucket <code>${_FAT_BUCKET}</code> não existe ou não está liberado para gravar.`
      : "Erro ao enviar: " + _fatEsc(m);
    if (btn) btn.disabled = false;
    return;
  }

  msg.textContent = "Gravando na fatura...";
  const { error } = await sb.from("oct_faturas").update({
    nfe_chave: d.chave, nfe_numero: d.numero, nfe_serie: d.serie,
    nfe_emissao: d.emissao || null, nfe_valor: d.valor || null,
    nfe_origem: "tecnox", nfe_xml_path: xmlPath, nfe_pdf_path: pdfPath,
  }).eq("id", fat.id);
  if (error) {
    msg.style.color = "#f87171";
    msg.innerHTML = /nfe_chave|column/i.test(error.message || "")
      ? "Faltam as colunas da NF-e — rode <code>repo/sql/SQL-DOCUMENTOS-FATURA.sql</code>."
      : "Erro ao gravar: " + _fatEsc(error.message);
    if (btn) btn.disabled = false;
    return;
  }
  _fatFechaModal();
  alert(`NF-e ${d.numero} anexada e arquivada na nuvem.`);
  _fatRecarregar();
}

// link assinado e temporario: documento fiscal nao fica em URL publica eterna
async function fatVerDoc(path) {
  if (!path) return;
  // a janela abre AGORA, junto ao clique: se abrisse depois do await o Chrome
  // trataria como pop-up e bloquearia calado
  const w = window.open("", "_blank");
  const { data, error } = await sb.storage.from(_FAT_BUCKET).createSignedUrl(path, 600);
  if (error || !data) {
    if (w) w.close();
    alert("Não consegui abrir o arquivo: " + (error?.message || "sem link"));
    return;
  }
  if (w) w.location = data.signedUrl; else window.open(data.signedUrl, "_blank");
}

// ---------- ENVIAR FATURA AO CLIENTE (03/09) ----------
// Mesmo padrao do boleto e do PDF: a tela nao fala com o gateway. Marca o
// pedido na fatura e espera -- a senha do SMTP e o token do WhatsApp ficam no
// servidor, longe do navegador.
// Para onde vai a fatura (03/10/2026): o e-mail e o WhatsApp do cadastro + os extras
// "tambem enviar a fatura para" (fatura_emails / fatura_whatsapps). MESMA regra do
// nucleo (rotas_faturas_envio.py), para a tela mostrar exatamente quem recebe.
function _fatDestinos(cli) {
  cli = cli || {};
  const emails = [], vistosE = new Set();
  [cli.email, cli.fatura_emails].forEach(b => String(b || "").split(/[;,\s]+/).forEach(e => {
    e = e.trim();
    if (e.includes("@") && !vistosE.has(e.toLowerCase())) { vistosE.add(e.toLowerCase()); emails.push(e); }
  }));
  const fones = [], vistosF = new Set();
  [cli.whatsapp || cli.telefone, cli.fatura_whatsapps].forEach(b => String(b || "").split(/[;,/\n]+/).forEach(t => {
    let d = t.replace(/\D/g, "");
    if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
    if (d.length < 10 || vistosF.has(d)) return;
    vistosF.add(d);
    // celular tem 9 digitos depois do DDD: 10 digitos comecando em 9 e' celular com digito faltando
    const aviso = d.length === 10 && d[2] === "9" ? "parece faltar um dígito" : (d.length > 11 ? "número longo demais" : "");
    fones.push({ txt: t.trim(), d, aviso });
  }));
  return { emails: emails.slice(0, 10), fones: fones.slice(0, 10) };
}

async function fatEnviar(faturaId) {
  const { data: f } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
  if (!f) { alert("Fatura não encontrada."); return; }
  const { data: cli } = f.cliente_id
    ? await sb.from("oct_pessoas").select("*").eq("id", f.cliente_id).maybeSingle()
    : { data: null };

  let bol = null;
  try {
    const r = await sb.from("oct_boletos").select("nosso_numero,status")
      .eq("fatura_id", faturaId).order("id", { ascending: false }).limit(1);
    bol = (r.data || [])[0] || null;
  } catch (e) { /* sem boletos */ }
  const temBol = !!(bol && ["registrado", "liquidado"].includes(bol.status));
  // fatura, nota e boleto com o MESMO valor (regra do Ronan, 17/11/2026) — o banco recusa o envio se não baterem
  const dif = await _fatValoresDiferentes(f);

  const dest = _fatDestinos(cli);
  const email = dest.emails.join(", ");
  const zap = dest.fones.map(x => x.txt).join(", ");
  const item = (ok, txt, falta) => `<li style="color:${ok ? "#86efac" : "#6b7688"};margin:2px 0">
      ${ok ? "✔" : "○"} ${txt}${ok ? "" : ` <span style="color:#f0b45c">(${falta})</span>`}</li>`;

  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>📤 Enviar fatura ${f.numero ?? ""} — ${_fatEsc(f.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0" id="fen-corpo">
      ${f.enviada_em ? `<p style="color:#f0b45c;font-size:0.82rem;margin:0 0 10px">
        ⚠ Já foi enviada em ${_fatData(f.enviada_em)} por ${_fatEsc(f.enviada_por || "—")}. Enviar de novo é reenvio.</p>` : ""}
      <p style="color:#889;font-size:0.8rem;margin:0 0 6px">Vai anexado:</p>
      <ul style="list-style:none;padding:0;margin:0 0 14px;font-size:0.84rem">
        ${item(!!f.fatura_pdf_path, "Fatura detalhada (PDF)", "ainda sendo gerada")}
        ${item(temBol, "Boleto", "sem boleto registrado")}
        ${item(!!f.nfe_pdf_path, "NF-e em PDF (DANFE)", "não anexada")}
        ${item(!!f.nfe_xml_path, "NF-e em XML", "não anexada")}
      </ul>
      <p style="color:#889;font-size:0.8rem;margin:0 0 6px">Para onde:</p>
      <ul style="list-style:none;padding:0;margin:0 0 12px;font-size:0.84rem">
        ${dest.emails.length ? dest.emails.map(e => item(true, "E-mail: " + _fatEsc(e))).join("")
          : item(false, "E-mail: —", "cliente sem e-mail no cadastro")}
        ${dest.fones.length ? dest.fones.map(x => x.aviso
            ? `<li style="color:#f0b45c;margin:2px 0">⚠ WhatsApp: ${_fatEsc(x.txt)} <span>(${x.aviso} — confira no cadastro)</span></li>`
            : item(true, "WhatsApp: " + _fatEsc(x.txt))).join("")
          : item(false, "WhatsApp: —", "cliente sem telefone no cadastro")}
        <li style="color:#6b7688;margin:6px 0 0;font-size:0.74rem">Para mandar a mais gente: cadastro do cliente em Pessoas ›
          "Também enviar a fatura para".</li>
      </ul>
      <label style="color:#9aa;font-size:0.78rem">Canais</label>
      <select id="fen-canais" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
        <option value="ambos">E-mail e WhatsApp</option>
        <option value="email">Só e-mail</option>
        <option value="whatsapp">Só WhatsApp</option>
      </select>
      ${(!email && !zap) ? `<p style="color:#f87171;font-size:0.8rem;margin-top:10px">
        O cliente não tem e-mail nem telefone no cadastro — não há para onde enviar.</p>` : ""}
      ${dif ? `<p style="color:#f87171;font-size:0.82rem;margin-top:10px;background:#2a0f0f;border:1px solid #5a2a2a;border-radius:6px;padding:8px 10px">
        ⛔ Não pode enviar — valores diferentes: <b>${_fatEsc(dif)}</b>.<br>Fatura, nota e boleto têm de ter o mesmo valor: acerte a fatura, o boleto ou a NF-e antes.</p>` : ""}
      <div id="fen-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button class="fat-btn azul" style="flex:2" id="fen-ok" ${(!email && !zap) || dif ? "disabled" : ""}
          onclick="fatEnviarOk('${faturaId}')">📤 Enviar agora</button>
      </div>
    </div>`);
}

async function fatEnviarOk(faturaId) {
  if (!podeOuAvisa('faturar.enviar')) return;
  const canais = document.getElementById("fen-canais").value;
  const btn = document.getElementById("fen-ok");
  const msg = document.getElementById("fen-msg");
  if (btn) btn.disabled = true;
  msg.style.color = "#9aa"; msg.textContent = "Enviando...";

  const { error } = await sb.from("oct_faturas").update({
    envio_canais: canais, envio_tipo: "fatura",
    envio_pedido_em: new Date().toISOString(),
    // enviada_em NAO e' zerado: era so' para driblar o filtro do worker, e
    // apagava a data do envio anterior antes de o novo dar certo
    envio_erro: null,
  }).eq("id", faturaId);
  if (error) {
    msg.style.color = "#f87171";
    msg.innerHTML = /envio_pedido_em|envio_canais|column/i.test(error.message || "")
      ? "Falta rodar <code>repo/sql/SQL-ENVIO-FATURA.sql</code>."
      : "Erro: " + _fatEsc(error.message);
    if (btn) btn.disabled = false;
    return;
  }

  for (let i = 0; i < 24; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data: at } = await sb.from("oct_faturas")
      .select("enviada_em,enviada_por,envio_destino,envio_erro,envio_pedido_em")
      .eq("id", faturaId).maybeSingle();
    if (at && at.enviada_em && !at.envio_pedido_em) {
      _fatEnvCaixa(`<p style="color:#7ee2a0;font-weight:600">✔ Fatura enviada</p>
        <table style="width:100%;margin-top:10px;font-size:0.84rem;text-align:left">
          <tr><td style="color:#889;padding:3px 0">Quando</td><td>${new Date(at.enviada_em).toLocaleString("pt-BR")}</td></tr>
          <tr><td style="color:#889;padding:3px 0">Por</td><td>${_fatEsc(at.enviada_por || "")}</td></tr>
          <tr><td style="color:#889;padding:3px 0">Para</td><td>${_fatEsc(at.envio_destino || "—")}</td></tr>
        </table>
        ${at.envio_erro ? `<p style="color:#f0b45c;font-size:0.78rem;margin-top:10px">
          Um dos canais falhou: ${_fatEsc(at.envio_erro)}</p>` : ""}
        <button class="fat-btn azul" style="margin-top:12px;width:100%"
          onclick="_fatFechaModal();_fatRecarregar()">Fechar</button>`);
      return;
    }
    if (at && !at.envio_pedido_em && at.envio_erro) {
      _fatEnvCaixa(`<p style="color:#f87171;font-weight:600">Não consegui enviar</p>
        <pre style="text-align:left;background:#0f1520;padding:10px;border-radius:6px;font-size:0.74rem;
          white-space:pre-wrap;color:#c8d0da;margin-top:8px">${_fatEsc(at.envio_erro)}</pre>
        <button class="fat-btn" style="margin-top:12px;width:100%" onclick="_fatFechaModal()">Fechar</button>`);
      return;
    }
  }
  _fatEnvCaixa(`<p style="color:#f59e0b">O envio ainda não voltou.</p>
    <p style="font-size:0.8rem;color:#889;margin-top:8px">O pedido está na fila. Se o worker do gateway
    (<code>BOLETO_WORKER=1</code> no Railway) não estiver ligado, ele não sai da fila.</p>
    <button class="fat-btn" style="margin-top:12px;width:100%" onclick="_fatFechaModal()">Fechar</button>`);
}

function _fatEnvCaixa(html) {
  const c = document.getElementById("fen-corpo");
  if (c) c.innerHTML = html;
}

// ---------- VER A FATURA (o documento que o cliente recebe) ----------
// A tela nao chama o gateway: marca o pedido na fatura e o worker do
// octano-sicoob gera o PDF, guarda no bucket e devolve o caminho. E' o MESMO
// arquivo que o envio vai anexar -- desenhar a fatura aqui tambem criaria dois
// documentos para divergirem.
async function fatVerFatura(faturaId) {
  const { data: f } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
  if (!f) { alert("Fatura não encontrada."); return; }
  if (f.fatura_pdf_path) { fatVerDoc(f.fatura_pdf_path); return; }
  // ja' pedida (nasce assim): so' espera, nao pede de novo
  const jaNaFila = !!f.fatura_pdf_pedido_em;

  _fatModal(`<div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0">
      📄 Fatura ${f.numero ?? ""}</div>
    <div style="padding:22px;color:#cdd6e0" id="fvf-corpo">
      <p>Gerando a fatura...</p>
      <p style="font-size:0.8rem;color:#889;margin-top:8px">O extrato traz um abastecimento por linha,
      com placa, odômetro e cupom. Fica arquivado na nuvem — na próxima vez abre na hora.</p></div>`);

  const { error } = jaNaFila ? { error: null } : await sb.from("oct_faturas")
    .update({ fatura_pdf_pedido_em: new Date().toISOString() }).eq("id", faturaId);
  if (error) {
    _fatVfCaixa(/fatura_pdf_pedido_em|column/i.test(error.message || "")
      ? `<p style="color:#f87171">Falta rodar <code>repo/sql/SQL-FATURA-PDF.sql</code>.</p>`
      : `<p style="color:#f87171">Erro: ${_fatEsc(error.message)}</p>`);
    return;
  }
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data: at } = await sb.from("oct_faturas")
      .select("fatura_pdf_path,fatura_pdf_pedido_em,envio_erro").eq("id", faturaId).maybeSingle();
    if (at && at.fatura_pdf_path) {
      // o botao e' de proposito: abrir sozinho aqui seria pop-up bloqueado
      _fatRecarregar();
      _fatVfCaixa(`<p style="color:#7ee2a0">✔ Fatura pronta.</p>
        <button class="fat-btn azul" style="margin-top:12px;width:100%"
          onclick="_fatFechaModal();fatVerDoc('${_fatEsc(at.fatura_pdf_path)}')">📄 Abrir a fatura</button>`);
      return;
    }
    if (at && !at.fatura_pdf_pedido_em && at.envio_erro) {
      _fatVfCaixa(`<p style="color:#f87171">Não consegui gerar:</p>
        <pre style="text-align:left;background:#0f1520;padding:10px;border-radius:6px;font-size:0.72rem;
          white-space:pre-wrap;color:#c8d0da;margin-top:8px">${_fatEsc(at.envio_erro)}</pre>`);
      return;
    }
  }
  _fatVfCaixa(`<p style="color:#f59e0b">A fatura ainda não ficou pronta.</p>
    <p style="font-size:0.8rem;color:#889;margin-top:8px">O pedido está na fila. Se o worker do gateway
    (<code>BOLETO_WORKER=1</code> no Railway) não estiver ligado, ele não sai da fila.</p>`);
}

function _fatVfCaixa(html) {
  const c = document.getElementById("fvf-corpo");
  if (c) c.innerHTML = html;
}

// ---------- modal genérico (self-contained) ----------
function _fatModal(html) {
  let m = document.getElementById("fat-modal");
  if (!m) { m = document.createElement("div"); m.id = "fat-modal"; document.body.appendChild(m); }
  m.innerHTML = `<div onclick="document.getElementById('fat-modal').remove()" style="position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:9998"></div>
    <div style="position:fixed;top:8vh;left:50%;transform:translateX(-50%);width:min(560px,94vw);max-height:84vh;overflow:auto;background:#0f1119;border:1px solid #2a2d3e;border-radius:12px;z-index:9999;box-shadow:0 10px 40px rgba(0,0,0,.6)">${html}</div>`;
  return m;
}
function _fatFechaModal() { const m = document.getElementById("fat-modal"); if (m) m.remove(); }

// ---------- LIQUIDAR TÍTULO na linha (receber direto) ----------
async function fatLiquidarTitulo(id) {
  const t = (window._fatTitulos || []).find(x => x.id === id);
  if (!t) return;
  const saldo = Number(t.valor || 0);
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>💰 Receber título — ${_fatEsc(t.cliente_nome) || "Cliente"}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px">
      <div style="color:#9aa;font-size:0.82rem;margin-bottom:12px">Saldo do título: <b style="color:#f59e0b">R$ ${_fatMoney(saldo)}</b> · NFC-e ${_fatEsc(t.numero_nfe) || "—"} · emissão ${_fatData(t.registrado_em)}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><label style="color:#9aa;font-size:0.74rem">Valor recebido (R$)</label>
          <input id="flt-valor" type="number" step="0.01" min="0" value="${saldo.toFixed(2)}" oninput="_fatDifCalc('flt-', ${saldo})" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff;font-size:1.1rem"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Forma</label>
          <select id="flt-forma" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff">
            <option>Dinheiro</option><option>Pix</option><option>Cartão</option><option>Cheque</option><option>Boleto</option><option>Transferência</option></select></div>
        <div><label style="color:#9aa;font-size:0.74rem">Juros/multa (R$)</label>
          <input id="flt-juros" type="number" step="0.01" min="0" value="0" oninput="_fatDifResumo('flt-', ${saldo})" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Desconto (R$)</label>
          <input id="flt-desc" type="number" step="0.01" min="0" value="0" oninput="_fatDifResumo('flt-', ${saldo})" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
      </div>
      <label id="flt-parcial-box" style="display:none;gap:8px;align-items:center;margin-top:8px;font-size:0.8rem;color:#cbd5e1;cursor:pointer">
        <input type="checkbox" id="flt-parcial" onchange="_fatDifCalc('flt-', ${saldo})"> Pagamento parcial — o restante continua em aberto (sem desconto)</label>
      <div id="flt-resumo" style="font-size:0.8rem;margin-top:6px"></div>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Data do pagamento (quando o cliente pagou)</label>
      <input id="flt-data" type="date" value="${_fatHojeIso()}" max="${_fatHojeIso()}" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff">
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Conta onde o dinheiro caiu <b style="color:#f87171">*</b> — já entra na conciliação bancária</label>
      <select id="flt-conta" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff">
        <option value="">— escolha a conta —</option></select>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Quem recebeu</label>
      <input id="flt-autor" placeholder="nome" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff">
      <div id="flt-vinc" style="margin-top:12px"></div>
      <div id="flt-msg" style="color:#f87171;font-size:0.78rem;text-align:center;margin-top:8px"></div>
      <div style="display:flex;gap:10px;margin-top:14px">
        <button class="fat-btn" onclick="_fatFechaModal()" style="flex:1">Cancelar</button>
        <button class="fat-btn azul" onclick="fatLiquidarTituloOk('${id}')" style="flex:2">Confirmar recebimento</button>
      </div>
    </div>`);
  window._fltReceb = null;
  window._fltTituloId = id;
  fatCarregarRecebPendentes(t);
  _fatCarregarContas("flt-conta");
}

// CONTA ONDE O DINHEIRO CAIU (19/10/2026, Ronan: "quando vou receber um título ele tem que pedir em qual conta foi
// pago — assim já vai direto para a conciliação bancária"). A baixa (oct_recebimentos_titulo.conta_id) vira crédito
// nessa conta do livro pelo oct_fin_sincronizar (SQL-RECEBIMENTO-CONTA.sql). Antes a conta saía da forma (Pix→Sicoob)
// e o Pix que caiu no PagBank ia para a conta errada. Agora a tela pergunta; o recebimento da maquininha escolhido na
// lista já sugere a conta dele (PagBank / cofre → Caixa / Sicoob).
window._fatContas = null;
async function _fatCarregarContas(selId) {
  try {
    if (!window._fatContas || window._fatContas.eid !== window._fatEid) {
      const { data } = await sb.from("oct_fin_contas").select("id,nome,tipo").eq("empresa_id", window._fatEid).eq("ativo", true).order("ordem");
      window._fatContas = { eid: window._fatEid, lista: data || [] };
    }
    const sel = document.getElementById(selId);
    if (sel) sel.innerHTML = '<option value="">— escolha a conta —</option>'
      + window._fatContas.lista.map(c => `<option value="${c.id}" data-tipo="${_fatEsc(c.tipo || "")}">${_fatEsc(c.nome)}</option>`).join("");
  } catch (e) { /* sem contas cadastradas: a confirmação avisa */ }
}
// VALOR DIFERENTE DO SALDO (19/10/2026, Ronan: "quando eu digitar um valor diferente da fatura ele já tem que gerar
// um desconto ou acréscimo se for o caso com a diferença"). O campo é o que ENTROU (o que vai para a conta/conciliação):
//   menor que o saldo -> Desconto = a diferença e o título/fatura QUITA (ou, marcando "Pagamento parcial", o resto fica
//                        em aberto, sem desconto);
//   maior que o saldo -> Juros/multa (acréscimo) = a diferença e quita.
// Gravado: valor = o que abate do saldo (recebido + desconto − acréscimo); o livro credita valor + juros − desconto =
// o recebido (oct_fin_sincronizar). Juros e desconto continuam editáveis.
function _fatNum(id) { const el = document.getElementById(id); return el ? (parseFloat(String(el.value || "0").replace(",", ".")) || 0) : 0; }
function _fatDifCalc(pref, saldo) {
  const v = _fatNum(pref + "valor"), dif = +(v - Number(saldo || 0)).toFixed(2);
  const elJ = document.getElementById(pref + "juros"), elD = document.getElementById(pref + "desc");
  const par = document.getElementById(pref + "parcial"), box = document.getElementById(pref + "parcial-box");
  if (box) box.style.display = dif < -0.004 ? "flex" : "none";
  const parcial = !!(par && par.checked && dif < -0.004);
  if (elJ) elJ.value = dif > 0.004 ? dif.toFixed(2) : "0";
  if (elD) elD.value = (dif < -0.004 && !parcial) ? (-dif).toFixed(2) : "0";
  _fatDifResumo(pref, saldo);
}
function _fatDifResumo(pref, saldo) {
  const el = document.getElementById(pref + "resumo"); if (!el) return;
  const v = _fatNum(pref + "valor"), j = _fatNum(pref + "juros"), d = _fatNum(pref + "desc");
  const abate = +(v + d - j).toFixed(2), resta = +(Number(saldo || 0) - abate).toFixed(2);
  const partes = [];
  if (d > 0.004) partes.push(`desconto de <b>R$ ${_fatMoney(d)}</b>`);
  if (j > 0.004) partes.push(`acréscimo de <b>R$ ${_fatMoney(j)}</b>`);
  el.innerHTML = !(v > 0) ? ""
    : resta < -0.004 ? `<span style="color:#f87171">Recebido + desconto − acréscimo passa do saldo em R$ ${_fatMoney(-resta)}. Ajuste os valores.</span>`
    : resta <= 0.004 ? `<span style="color:#7ee2a0">✓ Quita${partes.length ? " com " + partes.join(" e ") : ""}.</span>`
    : `<span style="color:#f59e0b">Pagamento parcial${partes.length ? " (" + partes.join(" e ") + ")" : ""}: fica em aberto <b>R$ ${_fatMoney(resta)}</b>.</span>`;
}
function _fatContaDoReceb(r) {
  const o = String((r && r.origem) || "").toLowerCase();
  const tipo = /pagbank/.test(o) ? "pagbank" : /cofre|brinks/.test(o) ? "caixa" : /sicoob/.test(o) ? "sicoob" : "";
  const c = tipo && window._fatContas ? window._fatContas.lista.find(x => x.tipo === tipo) : null;
  return c ? String(c.id) : "";
}

// ---- LOCALIZAR RECEBIMENTO PENDENTE (maquininha/Pix/cofre) p/ o título ----
// A notinha paga no cartão/Pix chega como recebimento pendente no painel do
// posto e é espelhada em oct_recebimentos (conciliado=0). Aqui o escritório
// LOCALIZA esse recebimento e o vincula ao título — mesmo efeito do PDV. Como a
// retaguarda não fala com o núcleo, grava o vínculo na nuvem (recebimento_id +
// origem 'faturar'); o núcleo lê isso no ciclo e tira do painel do frentista.
function _fatFormaReceb(r) {
  const f = `${r.forma || ""} ${r.bandeira || ""} ${r.origem || ""}`.toLowerCase();
  if (/pix/.test(f)) return "Pix";
  if (/d[eé]b|cr[eé]d|cart/.test(f)) return "Cartão";
  if (/dinh|cofre/.test(f)) return "Dinheiro";
  if (/transf/.test(f)) return "Transferência";
  return "Cartão";
}

async function fatCarregarRecebPendentes(t) {
  const el = document.getElementById("flt-vinc");
  if (!el) return;
  let recebs = [], usados = new Set();
  try {
    const [{ data: r1 }, { data: r2 }] = await Promise.all([
      sb.from("oct_recebimentos")
        .select("id,valor,forma,bandeira,origem,recebido_em,dia,hora")
        .eq("empresa_id", window._fatEid).eq("conciliado", false).is("abastecimento_id", null)
        .order("recebido_em", { ascending: false }).limit(80),
      sb.from("oct_recebimentos_titulo").select("recebimento_id")
        .eq("empresa_id", window._fatEid).not("recebimento_id", "is", null).limit(2000),
    ]);
    recebs = r1 || [];
    (r2 || []).forEach(x => x.recebimento_id && usados.add(String(x.recebimento_id)));
  } catch (e) { el.innerHTML = ""; return; }
  const lista = recebs.filter(x => !usados.has(String(x.id))).slice(0, 60);
  window._fltRecebs = lista;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hora = x => `${esc(x.dia || (x.recebido_em || "").slice(0, 10))} ${esc(x.hora || (x.recebido_em || "").slice(11, 16))}`;
  const item = x => `<label style="display:flex;gap:8px;align-items:center;padding:6px 8px;border-bottom:1px solid #1c2130;cursor:pointer;font-size:0.8rem;color:#e5e7eb">
      <input type="radio" name="flt-receb" value="${esc(x.id)}" onchange="fatEscolherReceb(this.value)">
      <span style="flex:1">${hora(x)} · ${esc(x.bandeira || "")} ${esc(x.forma || "")} <span style="color:#7b8598">(${esc(x.origem || "")})</span></span>
      <b>R$ ${_fatMoney(x.valor)}</b></label>`;
  el.innerHTML = `<div style="border:1px solid #23406b;background:#0d1a2e;border-radius:8px;padding:10px">
      <div style="font-weight:600;color:#93c5fd;font-size:0.82rem;margin-bottom:6px">💳 Pagou na maquininha, Pix ou cofre? Localize o recebimento</div>
      <label style="display:flex;gap:8px;align-items:center;padding:6px 8px;border-bottom:1px solid #1c2130;cursor:pointer;font-size:0.8rem;color:#e5e7eb">
        <input type="radio" name="flt-receb" value="" checked onchange="fatEscolherReceb('')"> Não — informar a forma manualmente (dinheiro, cheque…)</label>
      <div style="max-height:20vh;overflow:auto">${lista.map(item).join("") || '<p style="color:#7b8598;font-size:0.78rem;padding:6px 8px">Nenhum recebimento pendente no painel deste posto.</p>'}</div>
      <div id="flt-vinc-status" style="font-size:0.78rem;margin-top:6px"></div>
    </div>`;
}

function fatEscolherReceb(id) {
  const r = id ? (window._fltRecebs || []).find(x => String(x.id) === String(id)) : null;
  window._fltReceb = r || null;
  const elV = document.getElementById("flt-valor");
  const elF = document.getElementById("flt-forma");
  const st = document.getElementById("flt-vinc-status");
  if (r) {
    if (elV) { elV.value = Number(r.valor || 0).toFixed(2); elV.readOnly = true; }
    if (elF) { elF.value = _fatFormaReceb(r); elF.disabled = true; }
    const elC = document.getElementById("flt-conta"), sug = _fatContaDoReceb(r);
    if (elC && sug) elC.value = sug;
    const tR = (window._fatTitulos || []).find(x => x.id === window._fltTituloId);
    const saldoR = tR ? Number(tR.valor || 0) : 0;
    const difR = +(Number(r.valor || 0) - saldoR).toFixed(2);
    if (difR > 0.004) {   // maior que o saldo: a sobra é de outra nota — não vira acréscimo
      if (st) st.innerHTML = `<span style="color:#f87171">Recebimento maior que o saldo (sobra R$ ${_fatMoney(difR)}): vincule pelo PDV a várias notas, ou baixe manual.</span>`;
    } else {
      if (st) st.innerHTML = "";
      _fatDifCalc("flt-", saldoR);
    }
  } else {
    if (elV) elV.readOnly = false;
    if (elF) elF.disabled = false;
    if (st) st.innerHTML = "";
    const tN = (window._fatTitulos || []).find(x => x.id === window._fltTituloId);
    _fatDifCalc("flt-", tN ? Number(tN.valor || 0) : 0);
  }
}

async function fatLiquidarTituloOk(id) {
  if (!podeOuAvisa('faturar.receber_titulo')) return;
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  const msg = document.getElementById("flt-msg");
  const receb = window._fltReceb || null;                 // recebimento pendente vinculado (opcional)
  // o campo é o que ENTROU; o que abate do saldo = recebido + desconto − acréscimo (19/10/2026)
  const recebido = receb ? Number(receb.valor || 0) : _fatNum("flt-valor");
  const juros = _fatNum("flt-juros");
  const desconto = _fatNum("flt-desc");
  const valor = +(recebido + desconto - juros).toFixed(2);
  const forma = receb ? _fatFormaReceb(receb) : document.getElementById("flt-forma").value;
  const autor = (document.getElementById("flt-autor").value || "").trim();
  const contaEl = document.getElementById("flt-conta");
  const contaId = contaEl && contaEl.value ? Number(contaEl.value) : null;
  // DATA DO PAGAMENTO (19/10/2026): a data que o cliente pagou — vai para a baixa (data do crédito na conciliação) e
  // para o pago_em do título; hoje leva a hora de agora, data passada leva meio-dia daquele dia (sem virar de dia no fuso)
  const hojeRec = _fatHojeIso();
  const dataRec = ((document.getElementById("flt-data") || {}).value || hojeRec).slice(0, 10);
  const pagoEmIso = dataRec === hojeRec ? new Date().toISOString() : dataRec + "T12:00:00-03:00";
  if (!(recebido > 0) || !(valor > 0)) { msg.textContent = "Informe o valor recebido."; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRec) || dataRec > hojeRec) { msg.textContent = "Data do pagamento inválida (não pode ser no futuro)."; return; }
  if (!contaId) { msg.textContent = "Escolha a conta onde o dinheiro caiu (vai para a conciliação bancária)."; return; }
  if (!autor) { msg.textContent = "Informe quem recebeu."; return; }
  const saldo = Number(t.valor || 0);
  if (receb && Number(receb.valor || 0) > saldo + 0.005) {
    msg.textContent = "Recebimento maior que o saldo: vincule pelo PDV a várias notas, ou baixe manual."; return;
  }
  if (valor > saldo + 0.005) { msg.textContent = "Recebido + desconto − acréscimo passa do saldo do título. Ajuste os valores."; return; }
  msg.style.color = "#9aa"; msg.textContent = "Registrando...";
  try {
    // 1) baixa vinculada ao título (com recebimento_id quando veio do painel)
    await sb.from("oct_recebimentos_titulo").insert({
      empresa_id: window._fatEid, nota_prazo_id: id, cliente_id: t.cliente_id || null,
      cliente_nome: t.cliente_nome, valor: Number(valor.toFixed(2)), juros, desconto, forma,
      data_recebimento: dataRec, autor, origem: "faturar",   // data em que o cliente pagou (campo da tela)
      recebimento_id: receb ? receb.id : null,
      conta_id: contaId,   // onde caiu: vira crédito nessa conta na conciliação (oct_fin_sincronizar)
    });
    // 2) atualiza o título (reduz saldo; quita se zerou)
    const novoSaldo = Number((saldo - valor).toFixed(2));
    const patch = novoSaldo <= 0.005
      ? { valor: 0, status: "pago", pago_em: pagoEmIso }
      : { valor: novoSaldo };
    await sb.from("oct_pdv_notas_prazo").update(patch).eq("id", id);
    // 3) marca o recebimento como consumido para não reaparecer no painel do
    //    escritório antes do núcleo reconciliar (o núcleo confirma pelo vínculo).
    if (receb) {
      try { await sb.from("oct_recebimentos").update({ conciliado: true }).eq("id", receb.id); } catch (e) { /* o núcleo reconcilia pelo oct_recebimentos_titulo mesmo assim */ }
    }
  } catch (e) {
    msg.style.color = "#f87171";
    msg.textContent = /nota_prazo_id|column|does not exist/i.test(e.message || "")
      ? "Rode a migração SQL (SQL-FATURAR-FASE1.sql) e tente de novo." : "Erro: " + (e.message || e);
    return;
  }
  _fatFechaModal();
  _fatInvalidar();
  fatListarTitulos();
}

// ---------- VER TÍTULO (detalhe + histórico de baixas) ----------
async function fatVerTitulo(id) {
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  let baixas = [];
  try {
    const { data } = await sb.from("oct_recebimentos_titulo").select("*")
      .eq("empresa_id", window._fatEid).eq("nota_prazo_id", id).order("data_recebimento");
    baixas = data || [];
  } catch (e) { baixas = []; }
  const venc = _fatVencDe(t); const atr = _fatAtrasoDias(venc);
  const orig = t.valor_original != null ? Number(t.valor_original) : Number(t.valor || 0);
  const recebido = baixas.reduce((s, b) => s + Number(b.valor || 0), 0);
  const campo = (r, v) => `<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:0.82rem"><span style="color:#8aa">${r}</span><span style="color:#e5e7eb">${v}</span></div>`;
  const linhasB = baixas.map(b => `<tr style="border-bottom:1px solid #1c2130">
    <td style="padding:5px 7px">${_fatData(b.data_recebimento)}</td>
    <td style="padding:5px 7px">${_fatEsc(b.forma) || "—"}</td>
    <td style="padding:5px 7px;text-align:right">${(Number(b.juros || 0) || Number(b.desconto || 0)) ? "+" + _fatMoney(b.juros) + " / -" + _fatMoney(b.desconto) : "—"}</td>
    <td style="padding:5px 7px;text-align:right;color:#7ee2a0">${_fatMoney(b.valor)}</td>
    <td style="padding:5px 7px;color:#9aa">${_fatEsc(b.autor) || "—"}</td></tr>`).join("");
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>👁 Título — ${_fatEsc(t.cliente_nome) || "Cliente"}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px">
      <div style="background:#13151f;border:1px solid #2a2d3e;border-radius:8px;padding:12px;margin-bottom:12px">
        ${campo("NFC-e", _fatEsc(t.numero_nfe) || "—")}
        ${campo("Forma", _fatEsc(t.forma_nome) || "Nota a prazo")}
        ${campo("Emissão", _fatData(t.registrado_em))}
        ${campo("Vencimento", venc ? _fatData(venc) + (atr > 0 ? ` <b style="color:#f87171">(${atr}d atraso)</b>` : "") : "—")}
        ${campo("Status", t.status === "pago" ? '<span style="color:#7ee2a0">PAGO</span>' : '<span style="color:#f59e0b">ABERTO</span>')}
        ${campo("Valor original", "R$ " + _fatMoney(orig))}
        ${campo("Já recebido", "R$ " + _fatMoney(recebido))}
        ${campo("Saldo atual", '<b style="color:#f59e0b">R$ ' + _fatMoney(t.valor) + "</b>")}
      </div>
      <div style="color:#f97316;font-size:0.76rem;font-weight:700;margin-bottom:5px">HISTÓRICO DE RECEBIMENTOS</div>
      <table style="width:100%;border-collapse:collapse;font-size:0.8rem;color:#cdd6e0">
        <thead><tr style="background:#1a1d2e;color:#9fb0c4;text-align:left"><th style="padding:6px 7px">Data</th><th style="padding:6px 7px">Forma</th><th style="padding:6px 7px;text-align:right">Juros/Desc</th><th style="padding:6px 7px;text-align:right">Valor</th><th style="padding:6px 7px">Recebeu</th></tr></thead>
        <tbody>${linhasB || '<tr><td colspan="5" style="padding:14px;text-align:center;color:#667">Nenhum recebimento ainda.</td></tr>'}</tbody>
      </table>
      <div style="display:flex;gap:10px;margin-top:14px">
        <button class="fat-btn" onclick="_fatFechaModal()" style="flex:1">Fechar</button>
        ${t.status === "aberto" && !t.fatura_id ? `<button class="fat-btn" onclick="fatTrocarCliente('${id}')" style="flex:1">👤 Trocar cliente</button>` : ""}
        ${t.status !== "pago" ? `<button class="fat-btn azul" onclick="_fatFechaModal();fatLiquidarTitulo('${id}')" style="flex:1">💰 Receber</button>` : ""}
      </div>
    </div>`);
}

// ---------- TROCAR O CLIENTE DO TÍTULO (21/10/2026) ----------
// Ronan: "preciso que em faturamento tenha a opção de editar o responsável pelo título, caso no caixa tenha colocado em
// nome da pessoa errada". Só título EM ABERTO e FORA de fatura (na fatura ele já foi cobrado do outro: tire da fatura
// antes) e sem recebimento (a baixa ficaria no nome errado). Muda cliente_id/cliente_nome do título; o cupom fiscal já
// emitido não muda (documento fiscal). A troca fica registrada na observação do título: de quem, para quem, quem fez,
// quando e por quê.
async function fatTrocarCliente(id) {
  if (!podeOuAvisa("faturar.alterar_fatura")) return;
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  if (t.status !== "aberto" || t.fatura_id) { alert("Só dá para trocar o cliente de título em aberto que ainda não está em fatura."); return; }
  const { data: rec } = await sb.from("oct_recebimentos_titulo").select("id").eq("nota_prazo_id", id).limit(1);
  if ((rec || []).length) { alert("Este título já tem recebimento lançado. Exclua o recebimento antes de trocar o cliente (senão a baixa fica no nome errado)."); return; }
  window._fatTc = null;
  const inp = 'style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"';
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>👤 Trocar o cliente do título</span><span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0;font-size:0.85rem">
      <div style="background:#13151f;border:1px solid #2a2d3e;border-radius:8px;padding:10px 12px;margin-bottom:12px;line-height:1.6">
        NFC-e <b>${_fatEsc(t.numero_nfe) || "—"}</b> · ${_fatData(t.registrado_em)} · <b style="color:#f59e0b">R$ ${_fatMoney(t.valor)}</b><br>
        Hoje está em nome de: <b>${_fatCodHtml(t.cliente_id)}${_fatEsc(t.cliente_nome) || "—"}</b></div>
      <label style="color:#9aa;font-size:0.76rem">Passar para o cliente</label>
      <input id="ftc-busca" placeholder="Buscar por nome, código ou CPF/CNPJ..." oninput="_fatTcBuscar(this.value)" ${inp}>
      <div id="ftc-lista" style="max-height:180px;overflow:auto;margin-top:4px"></div>
      <div id="ftc-escolhido" style="margin-top:6px;color:#7ee2a0;font-size:0.82rem"></div>
      <label style="color:#9aa;font-size:0.76rem;display:block;margin-top:10px">Motivo</label>
      <input id="ftc-motivo" placeholder="ex.: frentista lançou no nome do pai" ${inp}>
      <div id="ftc-msg" style="color:#f87171;font-size:0.78rem;min-height:16px;margin-top:8px"></div>
      <div style="display:flex;gap:10px;margin-top:4px">
        <button class="fat-btn" onclick="_fatFechaModal()" style="flex:1">Cancelar</button>
        <button class="fat-btn azul" onclick="fatTrocarClienteOk('${id}')" style="flex:2">✔ Trocar cliente</button>
      </div>
      <p style="color:#778;font-size:0.72rem;margin-top:8px">O cupom fiscal já emitido não muda. A troca fica anotada na observação do título.</p>
    </div>`);
  setTimeout(() => document.getElementById("ftc-busca")?.focus(), 60);
}

let _fatTcT = null;
function _fatTcBuscar(termo) {
  clearTimeout(_fatTcT);
  _fatTcT = setTimeout(async () => {
    const el = document.getElementById("ftc-lista"); if (!el) return;
    termo = String(termo || "").trim().replace(/[,()]/g, " ");
    if (termo.length < 2) { el.innerHTML = ""; return; }
    const ehCod = /^\d{1,6}$/.test(termo);
    let q = sb.from("oct_pessoas").select("id,nome,documento,tecnox_cod,credito_bloqueado,ativo").eq("empresa_id", window._fatEid).eq("ativo", true);
    q = ehCod ? q.or(`tecnox_cod.eq.${termo},documento.ilike.%${termo}%`) : q.or(`nome.ilike.%${termo}%,documento.ilike.%${termo}%`);
    const { data } = await q.order("nome").limit(25);
    el.innerHTML = (data || []).map(p => `<div onclick="_fatTcEscolher('${p.id}', ${JSON.stringify(String(p.nome || "")).replace(/"/g, "&quot;")})"
        style="padding:6px 8px;border-bottom:1px solid #1c2130;cursor:pointer;font-size:0.82rem"
        onmouseover="this.style.background='#141826'" onmouseout="this.style.background='transparent'">
        ${p.tecnox_cod ? _fatEsc(p.tecnox_cod) + " · " : ""}${_fatEsc(p.nome)} <span style="color:#667">${_fatEsc(p.documento || "")}</span>
        ${p.credito_bloqueado ? '<span style="color:#f87171;font-size:0.72rem"> · crédito bloqueado</span>' : ""}</div>`).join("")
      || '<div style="padding:6px 8px;color:#667;font-size:0.8rem">Nenhum cliente.</div>';
  }, 250);
}
function _fatTcEscolher(id, nome) {
  window._fatTc = { id, nome };
  const el = document.getElementById("ftc-escolhido"); if (el) el.textContent = "✔ " + nome;
  const l = document.getElementById("ftc-lista"); if (l) l.innerHTML = "";
}

async function fatTrocarClienteOk(id) {
  if (!podeOuAvisa("faturar.alterar_fatura")) return;
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  const msg = document.getElementById("ftc-msg");
  const novo = window._fatTc;
  const motivo = (document.getElementById("ftc-motivo")?.value || "").trim();
  if (!novo || !novo.id) { msg.textContent = "Escolha o cliente certo."; return; }
  if (novo.id === t.cliente_id) { msg.textContent = "É o mesmo cliente de hoje."; return; }
  if (!motivo) { msg.textContent = "Informe o motivo."; return; }
  const quem = await _fatUsuario();
  const agora = new Date();
  const quando = agora.toLocaleDateString("pt-BR") + " " + agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const nota = `Cliente trocado em ${quando} por ${quem}: de ${t.cliente_nome || "—"} para ${novo.nome} (${motivo})`;
  const { data, error } = await sb.from("oct_pdv_notas_prazo")
    .update({ cliente_id: novo.id, cliente_nome: novo.nome, observacao: t.observacao ? t.observacao + " | " + nota : nota })
    .eq("id", id).eq("status", "aberto").is("fatura_id", null).select("id");
  if (error) { msg.textContent = "Erro: " + error.message; return; }
  if (!data || !data.length) { msg.textContent = "Não troquei: o título mudou (entrou em fatura ou foi recebido). Atualize a lista."; return; }
  _fatFechaModal();
  alert(`Título da NFC-e ${t.numero_nfe || ""} passou para ${novo.nome}.`);
  if (typeof fatListarTitulos === "function") fatListarTitulos();
}

// ---------- PARCELAR título (divide o saldo em N parcelas) ----------
function _fatParcelas(saldo, n, primeiroVenc, intervalo) {
  const parc = [];
  const base = Math.floor((saldo / n) * 100) / 100;   // valor por parcela (2 casas)
  let acumulado = 0;
  for (let k = 1; k <= n; k++) {
    const val = (k === n) ? Number((saldo - acumulado).toFixed(2)) : base;   // última absorve arredondamento
    acumulado = Number((acumulado + val).toFixed(2));
    const d = new Date(primeiroVenc + "T00:00:00");
    d.setDate(d.getDate() + intervalo * (k - 1));
    parc.push({ k, valor: val, venc: d.toISOString().slice(0, 10) });
  }
  return parc;
}
function fatParcelar(id) {
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  const saldo = Number(t.valor || 0);
  const hoje = new Date(); hoje.setDate(hoje.getDate() + _fatPrazoDias());
  const primeiro = hoje.toISOString().slice(0, 10);
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🔀 Parcelar título — ${_fatEsc(t.cliente_nome) || "Cliente"}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px">
      <div style="color:#9aa;font-size:0.82rem;margin-bottom:12px">Saldo a parcelar: <b style="color:#f59e0b">R$ ${_fatMoney(saldo)}</b></div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
        <div><label style="color:#9aa;font-size:0.74rem">Nº parcelas</label>
          <input id="fpc-n" type="number" min="2" max="60" value="2" oninput="fatParcelarPreview('${id}')" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
        <div><label style="color:#9aa;font-size:0.74rem">1º vencimento</label>
          <input id="fpc-venc" type="date" value="${primeiro}" oninput="fatParcelarPreview('${id}')" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Intervalo (dias)</label>
          <input id="fpc-int" type="number" min="1" value="30" oninput="fatParcelarPreview('${id}')" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
      </div>
      <div style="color:#f97316;font-size:0.76rem;font-weight:700;margin:12px 0 5px">PARCELAS</div>
      <div id="fpc-preview" style="max-height:34vh;overflow:auto"></div>
      <div id="fpc-msg" style="color:#f87171;font-size:0.78rem;text-align:center;margin-top:8px"></div>
      <div style="display:flex;gap:10px;margin-top:14px">
        <button class="fat-btn" onclick="_fatFechaModal()" style="flex:1">Cancelar</button>
        <button class="fat-btn azul" onclick="fatParcelarOk('${id}')" style="flex:2">Confirmar parcelamento</button>
      </div>
    </div>`);
  fatParcelarPreview(id);
}
function fatParcelarPreview(id) {
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  const saldo = Number(t.valor || 0);
  const n = Math.max(2, Math.min(60, parseInt(document.getElementById("fpc-n").value || "2", 10)));
  const venc = document.getElementById("fpc-venc").value || new Date().toISOString().slice(0, 10);
  const intervalo = Math.max(1, parseInt(document.getElementById("fpc-int").value || "30", 10));
  const parc = _fatParcelas(saldo, n, venc, intervalo);
  document.getElementById("fpc-preview").innerHTML = `
    <table style="width:100%;border-collapse:collapse;font-size:0.82rem;color:#cdd6e0">
      <thead><tr style="background:#1a1d2e;color:#9fb0c4;text-align:left"><th style="padding:5px 7px">Parcela</th><th style="padding:5px 7px">Vencimento</th><th style="padding:5px 7px;text-align:right">Valor</th></tr></thead>
      <tbody>${parc.map(p => `<tr style="border-bottom:1px solid #1c2130"><td style="padding:5px 7px">${p.k}/${n}</td><td style="padding:5px 7px">${_fatData(p.venc)}</td><td style="padding:5px 7px;text-align:right;color:#fff">${_fatMoney(p.valor)}</td></tr>`).join("")}</tbody>
    </table>`;
}
async function fatParcelarOk(id) {
  if (!podeOuAvisa('faturar.parcelar')) return;
  const t = (window._fatTitulos || []).find(x => x.id === id); if (!t) return;
  const msg = document.getElementById("fpc-msg");
  const saldo = Number(t.valor || 0);
  const n = Math.max(2, Math.min(60, parseInt(document.getElementById("fpc-n").value || "2", 10)));
  const venc = document.getElementById("fpc-venc").value;
  const intervalo = Math.max(1, parseInt(document.getElementById("fpc-int").value || "30", 10));
  if (!venc) { msg.textContent = "Informe o 1º vencimento."; return; }
  if (t.status === "pago") { msg.textContent = "Título já quitado."; return; }
  msg.style.color = "#9aa"; msg.textContent = "Criando parcelas...";
  const parc = _fatParcelas(saldo, n, venc, intervalo);
  const rows = parc.map(p => ({
    empresa_id: window._fatEid, cliente_id: t.cliente_id || null, cliente_nome: t.cliente_nome,
    valor: p.valor, valor_original: p.valor, vencimento: p.venc,
    forma_nome: "Nota a prazo (parcela " + p.k + "/" + n + ")",
    numero_nfe: t.numero_nfe || null,
    chave_nfe: "parcela-" + id + "-" + p.k,
    registrado_em: t.registrado_em || new Date().toISOString(),
    status: "aberto",
    observacao: "Parcela " + p.k + "/" + n + " do título " + (t.numero_nfe || id),
  }));
  try {
    // apaga parcelas antigas deste título (idempotência) e recria
    await sb.from("oct_pdv_notas_prazo").delete().eq("empresa_id", window._fatEid).like("chave_nfe", "parcela-" + id + "-%");
    await sb.from("oct_pdv_notas_prazo").insert(rows);
    // marca o título original como parcelado (sai da lista de abertos)
    await sb.from("oct_pdv_notas_prazo").update({ status: "parcelado", observacao: "Parcelado em " + n + "x" }).eq("id", id);
  } catch (e) {
    msg.style.color = "#f87171";
    msg.textContent = "Erro: " + (e.message || e);
    return;
  }
  _fatFechaModal();
  _fatInvalidar();
  fatListarTitulos();
}

// ---------- Gerar Fatura (Fase B — precisa da migração oct_faturas) ----------
// ---------- VENCIMENTO DA FATURA (02/09) ----------
// O vencimento saia' de um campo de data solto no rodape que quase nunca era
// preenchido -- as duas faturas existentes nasceram sem vencimento. Agora o
// prazo e' do CLIENTE (oct_pessoas.prazo_dias) e a geracao PEDE confirmacao com
// a data ja' proposta. Sem prazo cadastrado, propoe o dia da geracao: data
// errada na tela o operador ve', data em branco ninguem ve'.
function _fatHojeIso() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
// soma dias sem passar por UTC (new Date("2026-09-02") volta um dia no Brasil)
function _fatSomaDias(iso, dias) {
  const p = String(iso).split("-").map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  d.setDate(d.getDate() + Number(dias || 0));
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function _fatDiasEntre(isoA, isoB) {
  const a = String(isoA).split("-").map(Number), b = String(isoB).split("-").map(Number);
  return Math.round((new Date(b[0], b[1] - 1, b[2]) - new Date(a[0], a[1] - 1, a[2])) / 86400000);
}

// ---------- VENCIMENTO EM DIA FIXO DO MÊS (20/10/2026) ----------
// Ronan: "fechamento mensal com vencimento no dia 10, caso o dia 10 caia em um final de semana o pagamento deve
// ser feito no dia útil anterior" — e "dia útil conta feriado também". Expetaculo dia 15; Jessica, Cristiane e
// Mariana dia 20. O dia fica em oct_pessoas.venc_dia; vazio = prazo em dias (prazo_dias), como sempre.
// A MESMA regra está no núcleo (nucleo/api/faturamento_auto.py, vencimento_dia_fixo): mudar os dois juntos.
// Feriados: os nacionais em que o banco não abre (com Carnaval, Sexta-feira Santa e Corpus Christi) + os do
// posto em Parâmetros › Cobrança › "Feriados municipais" (dd/mm separados por ;).
function _fatIsoDe(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function _fatPascoa(ano) {   // algoritmo de Meeus/Jones/Butcher
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(ano, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function fatFeriados(ano, extras) {
  const s = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map(md => ano + "-" + md));
  const p = _fatPascoa(ano);
  [-48, -47, -2, 60].forEach(n => s.add(_fatIsoDe(new Date(p.getFullYear(), p.getMonth(), p.getDate() + n))));
  String(extras || "").split(/[;,\s]+/).forEach(x => {
    const m = /^(\d{1,2})\/(\d{1,2})$/.exec(x.trim());
    if (m) s.add(ano + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0"));
  });
  return s;
}
// primeiro "dia X" DEPOIS de baseIso, recuado ao dia útil anterior (sábado, domingo, feriado)
function fatVencDiaFixo(baseIso, dia, extras) {
  const [a, m] = String(baseIso).split("-").map(Number);
  for (let k = 0; k < 3; k++) {
    const ano = a + Math.floor((m - 1 + k) / 12), mes = (m - 1 + k) % 12;
    const d = new Date(ano, mes, Math.min(Math.max(Number(dia) || 1, 1), new Date(ano, mes + 1, 0).getDate()));
    const fer = new Set([...fatFeriados(ano - 1, extras), ...fatFeriados(ano, extras)]);
    while (d.getDay() === 0 || d.getDay() === 6 || fer.has(_fatIsoDe(d))) d.setDate(d.getDate() - 1);
    if (_fatIsoDe(d) > baseIso) return _fatIsoDe(d);
  }
  return null;
}
// feriados municipais do posto (oct_parametros.feriados_locais), lidos uma vez por empresa
window._fatFerLocais = window._fatFerLocais || {};
async function fatFeriadosLocais(eid) {
  if (!eid) return "";
  if (window._fatFerLocais[eid] != null) return window._fatFerLocais[eid];
  try {
    const { data } = await sb.from("oct_parametros").select("valor").eq("empresa_id", eid).eq("chave", "feriados_locais").maybeSingle();
    window._fatFerLocais[eid] = (data && data.valor) || "";
  } catch (e) { return ""; }
  return window._fatFerLocais[eid];
}

// ---------- MULTA E JUROS POR ATRASO (02/11/2026) ----------
// Ronan: "a partir desse mês vamos cobrar multa e juros para quem atrasar os pagamentos, pode colocar no cadastro de
// todos calculando multa e juros, como é praticado no mercado". Regra de mercado (a mesma que o banco aplica no boleto):
//   multa = % do saldo, cobrada UMA vez; juros de mora = % ao mês, proporcional aos dias (mês de 30 dias), juros simples,
//   do dia seguinte ao vencimento até o pagamento. Vencimento em sábado, domingo ou feriado: pago no dia útil seguinte
//   não tem encargo (pago depois, conta do vencimento).
// Taxas: cadastro do cliente (multa_atraso_pct / juros_atraso_mes_pct; vazio = padrão do posto) e Parâmetros › Cobrança
// (cobranca_multa_pct / cobranca_juros_mes_pct). Só fatura que vence a partir de cobranca_encargos_desde ("a partir
// desse mês" = 01/11/2026). A mesma conta está no gateway (pix_cobranca.js, boleto), no servidor (empresas_portal.encargos)
// e no núcleo (cobrança por mensagem): mudar todos juntos.
window._fatTaxasPostoCache = window._fatTaxasPostoCache || {};
function _fatPct(v) {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(/"/g, "").replace(",", ".").trim());
  return isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
}
async function fatTaxasPosto(eid) {
  const c = window._fatTaxasPostoCache[eid];
  if (c && Date.now() - c.t < 60000) return c.v;
  const v = { multa: 0, juros: 0, desde: "", extras: "" };
  try {
    const { data } = await sb.from("oct_parametros").select("chave,valor").eq("empresa_id", eid)
      .in("chave", ["cobranca_multa_pct", "cobranca_juros_mes_pct", "cobranca_encargos_desde", "feriados_locais"]);
    (data || []).forEach(r => {
      if (r.chave === "cobranca_multa_pct") v.multa = _fatPct(r.valor) || 0;
      else if (r.chave === "cobranca_juros_mes_pct") v.juros = _fatPct(r.valor) || 0;
      else if (r.chave === "cobranca_encargos_desde") v.desde = String(r.valor || "").replace(/"/g, "").slice(0, 10);
      else if (r.chave === "feriados_locais") v.extras = String(r.valor || "");
    });
  } catch (e) { /* sem parâmetro = sem encargo */ }
  window._fatTaxasPostoCache[eid] = { t: Date.now(), v };
  return v;
}
// taxas que valem para o cliente: o cadastro manda; vazio = o padrão do posto
function fatTaxasCliente(posto, pessoa) {
  const m = _fatPct(pessoa && pessoa.multa_atraso_pct), j = _fatPct(pessoa && pessoa.juros_atraso_mes_pct);
  return { multa: m != null ? m : posto.multa, juros: j != null ? j : posto.juros, desde: posto.desde, extras: posto.extras };
}
async function fatTaxasDaFatura(f) {
  const posto = await fatTaxasPosto(f.empresa_id || window._fatEid);
  let pessoa = null;
  if (f.cliente_id) {
    try {
      const { data } = await sb.from("oct_pessoas").select("multa_atraso_pct,juros_atraso_mes_pct").eq("id", f.cliente_id).maybeSingle();
      pessoa = data;
    } catch (e) { /* colunas novas ainda não criadas: padrão do posto */ }
  }
  return fatTaxasCliente(posto, pessoa);
}
// encargos de um saldo vencido em vencIso, pago em pagIso -> {dias, multa, juros, total}
function fatEncargos(saldo, vencIso, pagIso, tx) {
  const zero = { dias: 0, multa: 0, juros: 0, total: 0 };
  const venc = String(vencIso || "").slice(0, 10), pag = String(pagIso || "").slice(0, 10);
  if (!tx || !(saldo > 0.004) || venc.length !== 10 || pag.length !== 10 || pag <= venc) return zero;
  if (!(tx.multa > 0 || tx.juros > 0)) return zero;
  if (tx.desde && venc < tx.desde) return zero;            // venceu antes da regra valer
  // vencimento em fim de semana/feriado: o dia útil seguinte ainda é "em dia"
  const ano = Number(venc.slice(0, 4));
  const fer = new Set([...fatFeriados(ano, tx.extras), ...fatFeriados(ano + 1, tx.extras)]);
  let util = venc;
  for (let k = 0; k < 10; k++) {
    const p = util.split("-").map(Number), d = new Date(p[0], p[1] - 1, p[2]);
    if (d.getDay() !== 0 && d.getDay() !== 6 && !fer.has(util)) break;
    util = _fatSomaDias(util, 1);
  }
  if (pag <= util) return zero;
  const dias = _fatDiasEntre(venc, pag);
  const multa = +(saldo * tx.multa / 100).toFixed(2);
  const juros = +(saldo * tx.juros / 100 / 30 * dias).toFixed(2);
  return { dias, multa, juros, total: +(multa + juros).toFixed(2) };
}
function _fatEncargosTxt(e, tx) {
  if (!e || !(e.total > 0)) return "";
  const pct = n => String(+Number(n).toFixed(4)).replace(".", ",");
  return `multa ${pct(tx.multa)}% R$ ${_fatMoney(e.multa)} + juros ${pct(tx.juros)}% a.m. × ${e.dias} dia(s) R$ ${_fatMoney(e.juros)}`;
}

async function fatGerarFatura() {
  const sel = [...window._fatSel];
  if (!sel.length) { alert("Selecione ao menos um título."); return; }
  // SELEÇÃO ESCONDIDA PELA BUSCA (03/11/2026, fatura 119 do Alex Pereira, Florestal): a busca por nome não limpa a
  // seleção; marcou 3 notas do Gilberto Lopes, buscou "alex", marcou as 2 dele -- a conta e a trava de "um cliente
  // só" olhavam só o que estava na tela, mas a gravação levava TODO o marcado. As 3 do Gilberto ficaram "faturadas"
  // na fatura do Alex (paga) e nunca foram cobradas. Agora a seleção é conferida contra tudo o que foi lido.
  const visiveis = new Set((window._fatTitulos || []).map(t => t.id));
  const lidos = (window._fatTitCache && window._fatTitCache.todos) || window._fatTitulos || [];
  const titulos = lidos.filter(t => sel.includes(t.id));
  const escondidos = titulos.filter(t => !visiveis.has(t.id));
  if (escondidos.length) {
    const nomes = [...new Set(escondidos.map(t => t.cliente_nome || "sem cliente"))].join(", ");
    alert(`Há ${escondidos.length} título(s) marcado(s) que o filtro/busca está escondendo (${nomes}).\n\n` +
          "Limpe a busca para ver tudo o que está marcado, ou desmarque (Esc) e marque de novo.");
    return;
  }
  if (titulos.length !== sel.length) { alert("A lista mudou depois da seleção. Desmarque (Esc) e marque de novo."); return; }
  const cliIds = [...new Set(titulos.map(t => t.cliente_id))];
  if (cliIds.length > 1) { alert("Selecione títulos de UM cliente só por fatura."); return; }
  const total = titulos.reduce((s, t) => s + Number(t.valor || 0), 0);
  const cliId = titulos[0].cliente_id || null;
  const sa = titulos.filter(_fatEhSaldoAnt);
  if (sa.length && !confirm(
    `Atenção: ${sa.length} título(s) marcado(s) são SALDO ANTERIOR DO TECNOX (` +
    `R$ ${_fatMoney(sa.reduce((a, t) => a + Number(t.valor || 0), 0))}).\n\n` +
    "Essa dívida já é faturada e cobrada pelo TecnoX. Gerar a fatura aqui também " +
    "cobra o cliente DUAS VEZES pela mesma dívida.\n\n" +
    "Só continue se este saldo NÃO estiver em fatura do TecnoX. Gerar assim mesmo?")) return;

  // prazo do cadastro. Le' a pessoa inteira de proposito: se a coluna
  // prazo_dias ainda nao existir (SQL nao rodado), isso nao quebra a geracao.
  let prazo = null, vencDia = null, cliNome = titulos[0].cliente_nome || "";
  if (cliId) {
    const { data: p } = await sb.from("oct_pessoas").select("*").eq("id", cliId).maybeSingle();
    if (p) {
      if (p.prazo_dias != null && p.prazo_dias !== "") prazo = Number(p.prazo_dias);
      if (Number(p.venc_dia) >= 1 && Number(p.venc_dia) <= 31) vencDia = Number(p.venc_dia);
      cliNome = p.nome || cliNome;
    }
  }
  const hoje = _fatHojeIso();
  // dia fixo do cadastro (20/10/2026) vale no lugar do prazo em dias
  const vencFixo = vencDia ? fatVencDiaFixo(hoje, vencDia, await fatFeriadosLocais((typeof empresaAtiva === "function") ? empresaAtiva() : null)) : null;
  const venc = vencFixo || ((prazo != null && !isNaN(prazo)) ? _fatSomaDias(hoje, prazo) : hoje);
  window._fatNovaFat = { sel, titulos, total, cliId, cliNome, prazo, hoje };

  const origem = vencFixo
    ? `<span style="color:#7ee2a0">vencimento todo dia ${vencDia} (cadastro de ${_fatEsc(cliNome)}; em fim de semana ou feriado, o dia útil anterior)</span>`
    : (prazo != null && !isNaN(prazo))
    ? `<span style="color:#7ee2a0">prazo de ${prazo} dia(s) do cadastro de ${_fatEsc(cliNome)}</span>`
    : `<span style="color:#f0b45c">${_fatEsc(cliNome) || "Este cliente"} não tem prazo cadastrado — proposto o dia de hoje. Ajuste abaixo.</span>`;

  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>💠 Gerar fatura</span><span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0">
      <table style="width:100%;font-size:0.86rem;text-align:left;margin-bottom:14px">
        <tr><td style="color:#889;padding:3px 0">Cliente</td><td><b>${_fatEsc(cliNome) || "—"}</b></td></tr>
        <tr><td style="color:#889;padding:3px 0">Títulos</td><td>${titulos.length}</td></tr>
        <tr><td style="color:#889;padding:3px 0">Total</td><td style="color:#f59e0b;font-weight:700">R$ ${_fatMoney(total)}</td></tr>
        <tr><td style="color:#889;padding:3px 0">Emissão</td><td>${_fatData(hoje)}</td></tr>
      </table>
      <label style="color:#9aa;font-size:0.78rem">Vencimento</label>
      <input type="date" id="fgf-venc" value="${venc}" oninput="_fatVencDica()"
        style="width:100%;padding:10px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff;font-size:1.05rem">
      <p id="fgf-dica" style="font-size:0.78rem;margin:6px 0 0">${origem}</p>
      <label style="display:flex;align-items:center;gap:8px;margin-top:12px;font-size:0.8rem;color:#9aa;cursor:pointer">
        <input type="checkbox" id="fgf-salvar" ${prazo == null && !vencFixo ? "checked" : ""} style="width:auto">
        <span id="fgf-salvar-txt">Gravar este prazo no cadastro do cliente</span></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px">
        ${_fatAjCampo("fgf-desc", "Desconto", "#4ade80")}
        ${_fatAjCampo("fgf-acr", "Acréscimo", "#f0b45c")}
      </div>
      <div style="margin-top:10px;background:#13151f;border-radius:8px;padding:10px 11px;display:flex;justify-content:space-between;align-items:center">
        <span style="color:#9aa;font-size:0.82rem">Valor líquido — é o que se cobra</span>
        <b id="fgf-liq" style="color:#f59e0b;font-size:1.2rem">R$ ${_fatMoney(total)}</b></div>
      <div id="fgf-obs-box" style="display:none;margin-top:10px">
        <label style="color:#9aa;font-size:0.74rem">Motivo <span style="color:#667">(fica registrado na fatura)</span></label>
        <input id="fgf-obs" placeholder="ex.: preço negociado R$ 5,79/L · juros de atraso"
          style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></div>
      <div id="fgf-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button class="fat-btn azul" style="flex:2" id="fgf-ok" onclick="fatGerarFaturaOk()">Gerar fatura</button>
      </div>
    </div>`);
  _fatVencDica();
}

// DESCONTO / ACRESCIMO NA GERACAO (03/10/2026): so' existiam no "Editar", depois da
// fatura pronta -- e o PDF da fatura ja' tinha nascido com o valor cheio. Mesmo
// modelo do Editar: o bruto e' a soma dos titulos e nao muda; desconto e acrescimo
// ficam ao lado e o banco calcula o liquido (valor_liquido), que e' o que o boleto cobra.
function _fatAjCampo(id, rot, cor) {
  return `<div><label style="color:#9aa;font-size:0.74rem">${rot}</label>
    <div style="display:flex;gap:4px">
      <input id="${id}" type="number" step="0.01" min="0" placeholder="0,00" oninput="_fatGerarCalc()"
        style="flex:1;min-width:0;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:${cor};font-weight:700">
      <select id="${id}-tipo" onchange="_fatGerarCalc()" title="Em reais ou em % do total"
        style="width:58px;padding:0 4px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#cdd6e0">
        <option value="rs">R$</option><option value="pct">%</option></select>
    </div><div id="${id}-rs" style="font-size:0.72rem;color:#889;min-height:15px;margin-top:3px"></div></div>`;
}

// le' um campo de ajuste e devolve o valor em REAIS (o % e' sobre o bruto)
function _fatAjValor(id, bruto) {
  const n = Number(String(document.getElementById(id)?.value || "0").replace(",", ".")) || 0;
  const pct = document.getElementById(id + "-tipo")?.value === "pct";
  return { rs: +(pct ? bruto * n / 100 : n).toFixed(2), pct, n };
}

function _fatGerarCalc() {
  const st = window._fatNovaFat; if (!st) return;
  const d = _fatAjValor("fgf-desc", st.total), a = _fatAjValor("fgf-acr", st.total);
  const liq = +(st.total - d.rs + a.rs).toFixed(2);
  const lb = document.getElementById("fgf-liq");
  if (lb) { lb.textContent = "R$ " + _fatMoney(liq); lb.style.color = liq <= 0 ? "#f87171" : "#f59e0b"; }
  const dr = document.getElementById("fgf-desc-rs"), ar = document.getElementById("fgf-acr-rs");
  if (dr) dr.textContent = d.pct && d.rs ? "= R$ " + _fatMoney(d.rs) : "";
  if (ar) ar.textContent = a.pct && a.rs ? "= R$ " + _fatMoney(a.rs) : "";
  const box = document.getElementById("fgf-obs-box");
  if (box) box.style.display = (d.rs > 0 || a.rs > 0) ? "block" : "none";
  const msg = document.getElementById("fgf-msg");
  if (msg) msg.textContent = liq <= 0 ? "O desconto é maior ou igual ao total — a fatura ficaria zerada ou negativa." : "";
  return { desc: d, acr: a, liq };
}

function _fatVencDica() {
  const st = window._fatNovaFat; if (!st) return;
  const v = document.getElementById("fgf-venc")?.value;
  const dica = document.getElementById("fgf-dica");
  const txt = document.getElementById("fgf-salvar-txt");
  if (!v || !dica) return;
  const d = _fatDiasEntre(st.hoje, v);
  dica.innerHTML = d < 0
    ? `<span style="color:#f87171">⚠ ${-d} dia(s) ANTES de hoje — a fatura já nasceria vencida.</span>`
    : d === 0
      ? `<span style="color:#f0b45c">Vence hoje mesmo (sem prazo).</span>`
      : `<span style="color:#7ee2a0">${d} dia(s) de prazo.</span>` +
        (st.prazo != null && st.prazo !== d ? `<span style="color:#889"> · cadastro diz ${st.prazo}</span>` : "");
  if (txt) txt.textContent = d > 0
    ? `Gravar ${d} dia(s) como prazo padrão deste cliente`
    : "Gravar este prazo no cadastro do cliente";
}

// numeracao propria: o TecnoX numera as faturas dele, a nossa serie comeca do 1
// por posto. O indice unico (empresa_id, numero) e' a garantia de verdade.
async function _fatProximoNumero() {
  const { data } = await sb.from("oct_faturas").select("numero")
    .eq("empresa_id", window._fatEid).not("numero", "is", null)
    .order("numero", { ascending: false }).limit(1);
  return ((data && data[0] && Number(data[0].numero)) || 0) + 1;
}

async function fatGerarFaturaOk() {
  if (!podeOuAvisa('faturar.gerar_fatura')) return;
  const st = window._fatNovaFat; if (!st) return;
  const msg = document.getElementById("fgf-msg");
  const btn = document.getElementById("fgf-ok");
  const venc = document.getElementById("fgf-venc").value || "";
  if (!venc) { msg.textContent = "Informe o vencimento."; return; }
  if (venc < st.hoje && !confirm("O vencimento é anterior a hoje — a fatura nasce vencida. Gerar assim mesmo?")) return;

  const aj = _fatGerarCalc();
  const desc = aj.desc.rs, acr = aj.acr.rs;
  if (aj.liq <= 0) { msg.textContent = "O desconto é maior ou igual ao total da fatura."; return; }
  let motivo = (document.getElementById("fgf-obs")?.value || "").trim();
  if (desc > 0 || acr > 0) {
    // mexer no valor cobrado e' a mesma permissao do "Editar fatura"
    if (!podeOuAvisa('faturar.alterar_fatura')) return;
    if (desc > 0 && !motivo && !confirm("Gerar a fatura com desconto sem escrever o motivo?")) return;
    const pct = [aj.desc.pct && desc ? `desconto ${aj.desc.n}%` : "", aj.acr.pct && acr ? `acréscimo ${aj.acr.n}%` : ""]
      .filter(Boolean).join(", ");
    if (pct) motivo = (motivo ? motivo + " " : "") + `(${pct} sobre R$ ${_fatMoney(st.total)})`;
  }

  btn.disabled = true;
  msg.style.color = "#9aa"; msg.textContent = "Gerando...";

  const base = {
    empresa_id: window._fatEid, cliente_id: st.cliId,
    cliente_nome: st.cliNome || null, valor: st.total,
    vencimento: venc, status: "aberta",
    ...((desc > 0 || acr > 0) ? {
      desconto: desc, acrescimo: acr, observacao: motivo || null,
      alterado_por: await _fatUsuario(), alterado_em: new Date().toISOString(),
    } : {}),
    // ja' nasce pedindo o PDF: o worker gera em segundos e o documento existe
    // desde o comeco, em vez de so' quando alguem lembra de abrir a fatura
    fatura_pdf_pedido_em: new Date().toISOString(),
    criado_por: await _fatUsuario(),     // coluna "Usuário" (SQL-FATURA-CRIADO-POR.sql)
  };
  let nova = null, erro = null;
  for (let tent = 0; tent < 3 && !nova; tent++) {
    const numero = await _fatProximoNumero();
    const r = await sb.from("oct_faturas").insert({ ...base, numero }).select("id,numero").single();
    if (!r.error) { nova = r.data; break; }
    erro = r.error;
    // sem a coluna criado_por (SQL ainda não rodado) a fatura tem de sair do mesmo jeito
    if (/criado_por/.test(r.error.message || "") && base.criado_por !== undefined) { delete base.criado_por; tent--; continue; }
    // 23505 = outro faturamento pegou o mesmo numero; tenta o proximo
    if (String(r.error.code) !== "23505") break;
  }
  if (!nova) {
    // sem a coluna numero (SQL nao rodado) a fatura ainda tem de sair
    const r = await sb.from("oct_faturas").insert(base).select("id,numero").single();
    if (r.error) {
      msg.style.color = "#f87171";
      msg.textContent = /oct_faturas|does not exist|relation|PGRST/i.test(String(erro?.message || r.error.message))
        ? "A tabela de faturas ainda não existe — rode a migração SQL."
        : "Erro ao gerar fatura: " + (r.error.message || r.error.code);
      btn.disabled = false;
      return;
    }
    nova = r.data;
  }

  // só os títulos conferidos (mesmo cliente, os que somaram o total), e só se ainda estão livres
  let qTit = sb.from("oct_pdv_notas_prazo").update({ fatura_id: nova.id, status: "faturado" })
    .in("id", st.titulos.map(t => t.id)).is("fatura_id", null);
  qTit = st.cliId ? qTit.eq("cliente_id", st.cliId) : qTit.is("cliente_id", null);
  await qTit;

  // grava o prazo no cadastro (falha aqui nao desfaz a fatura -- so' avisa)
  let avisoPrazo = "";
  const dias = _fatDiasEntre(st.hoje, venc);
  if (document.getElementById("fgf-salvar")?.checked && st.cliId && dias > 0) {
    const { error } = await sb.from("oct_pessoas").update({ prazo_dias: dias }).eq("id", st.cliId);
    if (error) avisoPrazo = /prazo_dias|column/i.test(error.message || "")
      ? "\n\n(O prazo não foi salvo no cadastro: falta rodar SQL-PRAZO-CLIENTE.sql.)"
      : "\n\n(O prazo não foi salvo no cadastro: " + error.message + ")";
  }
  window._fatSel.clear();
  _fatFechaModal();
  const txtAj = (desc > 0 || acr > 0)
    ? `\nBruto R$ ${_fatMoney(st.total)}` + (desc > 0 ? ` − desconto R$ ${_fatMoney(desc)}` : "")
      + (acr > 0 ? ` + acréscimo R$ ${_fatMoney(acr)}` : "") + ` = líquido R$ ${_fatMoney(aj.liq)}.`
    : "";
  alert(`Fatura ${nova.numero ?? ""} gerada — vence em ${_fatData(venc)}.` + txtAj + avisoPrazo);
  _fatInvalidar();
  fatAba("faturas");
}

// ---------- VER/EDITAR FATURA (03/09) — desconto, acrescimo, vencimento ----------
// Equivalente ao "Ver Titulo" do TecnoX: bruto, desconto, acrescimo e liquido na
// mesma tela. O bruto NAO se edita -- ele e' a soma dos titulos e tem de
// continuar batendo com os cupons. O desconto entra ao lado.
function _fatLiquido(f) {
  if (!f) return 0;
  // o banco calcula (coluna gerada); a conta local so' vale enquanto o SQL
  // de desconto nao rodou -- sem ela a tela mostraria o bruto como se fosse tudo
  if (f.valor_liquido != null) return Number(f.valor_liquido);
  return +(Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0)).toFixed(2);
}

// DESCONTO POR ABASTECIMENTO (17/10/2026, Ronan: "colocar o desconto em reais ... tem que mostrar o desconto por
// abastecimento"; duas opções: POR LITRO e VALOR TOTAL). A regra fica em oct_faturas.desconto_regra:
// {modo:"litro", por_produto:{"OLEO DIESEL S-10": 0.30, ...}} = R$/L de cada produto; {modo:"total"} (ou sem regra) =
// o desconto repartido pelo VALOR de cada abastecimento (maior resto: fecha no centavo). O PDF da fatura (gateway,
// octano-sicoob/fatura_pdf.js descontoPorLinha) faz a MESMA conta, linha a linha: mudar uma = mudar a outra.
function _fatProdChave(n) {
  return String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
}
// desconto de UMA linha, em centavos: "litro" = qtd × R$/L de desconto; "preco" = PREÇO NEGOCIADO por litro (17/10/2026:
// na 1ª fatura o Ronan digitou o preço no campo de desconto) -> o que passou de qtd × preço (a linha fecha em qtd × preço)
function _fatDescLinhaCents(l, t, modo) {
  if (!(t > 0)) return 0;
  if (modo === "preco") return Math.max(0, Math.round(Number(l.total || 0) * 100) - Math.round(Number(l.qtd || 0) * t * 100));
  return Math.round(Number(l.qtd || 0) * t * 100);
}
function _fatDescontoPorLinha(linhas, fat) {
  const zero = linhas.map(() => 0);
  const desc = Math.round(Number((fat && fat.desconto) || 0) * 100);
  if (!(desc > 0) || !linhas.length) return zero;
  const regra = fat.desconto_regra || null;
  if (regra && (regra.modo === "litro" || regra.modo === "preco") && regra.por_produto) {
    const tab = {};
    Object.keys(regra.por_produto).forEach(k => { tab[_fatProdChave(k)] = Number(regra.por_produto[k] || 0); });
    const v = linhas.map(l => _fatDescLinhaCents(l, tab[_fatProdChave(l.produto)] || 0, regra.modo));
    if (v.reduce((s, x) => s + x, 0) === desc) return v.map(x => x / 100);
  }
  const tot = linhas.map(l => Math.max(0, Math.round(Number(l.total || 0) * 100)));
  const base = tot.reduce((s, x) => s + x, 0);
  if (!(base > 0)) return zero;
  const bruto = tot.map(t => t * desc / base);
  const out = bruto.map(b => Math.floor(b));
  let resto = desc - out.reduce((s, x) => s + x, 0);
  const ordem = bruto.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => (b[0] - a[0]) || (a[1] - b[1]));
  for (let k = 0; resto > 0 && k < ordem.length; k++, resto--) out[ordem[k][1]] += 1;
  return out.map(x => x / 100);
}
// as linhas da fatura como o PDF monta (títulos -> cupom -> itens; parcela usa os títulos da original)
async function _fatLinhasDaFatura(f) {
  const fid = f.parcela_de || f.id;
  const { data: tits } = await sb.from("oct_pdv_notas_prazo").select("numero_nfe,valor,registrado_em")
    .eq("fatura_id", fid).order("registrado_em");
  const nums = (tits || []).map(t => t.numero_nfe).filter(Boolean);
  const porNum = {};
  for (let i = 0; i < nums.length; i += 200) {
    const { data: vs } = await sb.from("oct_pdv_vendas").select("numero,itens")
      .eq("empresa_id", f.empresa_id).in("numero", nums.slice(i, i + 200));
    (vs || []).forEach(v => { porNum[String(v.numero)] = v; });
  }
  const linhas = [];
  (tits || []).forEach(t => {
    const v = porNum[String(t.numero_nfe)];
    const itens = (v && Array.isArray(v.itens)) ? v.itens : [];
    if (!itens.length) { linhas.push({ produto: "ABASTECIMENTO", qtd: 0, total: Number(t.valor || 0) }); return; }
    itens.forEach(it => linhas.push({ produto: it.desc || it.produto || "", qtd: Number(it.qtd || 0),
      total: Number(it.total != null ? it.total : (it.qtd || 0) * (it.unit || 0)) }));
  });
  return linhas;
}

async function _fatUsuario() {
  if (window._fatUser) return window._fatUser;
  try {
    const { data } = await sb.auth.getSession();
    window._fatUser = (data?.session?.user?.email || "").replace("@octano.interno", "") || "retaguarda";
  } catch (e) { window._fatUser = "retaguarda"; }
  return window._fatUser;
}

async function fatEditarFatura(faturaId) {
  const { data: f } = await sb.from("oct_faturas").select("*").eq("id", faturaId).maybeSingle();
  if (!f) { alert("Fatura não encontrada."); return; }
  const recebido = await _fatRecebidoDa(faturaId);
  let bol = null;
  try {
    const r = await sb.from("oct_boletos").select("nosso_numero,status,vencimento,valor")
      .eq("fatura_id", faturaId).order("id", { ascending: false }).limit(1);
    bol = (r.data || [])[0] || null;
  } catch (e) { /* tabela pode nao existir */ }
  const temBoleto = bol && ["registrado", "liquidado"].includes(bol.status);
  // linhas da fatura (as mesmas do PDF) para o desconto POR LITRO, produto a produto
  let linhas = [];
  try { linhas = await _fatLinhasDaFatura(f); } catch (e) { linhas = []; }
  const pm = {};
  linhas.forEach(l => {
    if (!(l.qtd > 0)) return;
    const k = _fatProdChave(l.produto);
    pm[k] = pm[k] || { k, nome: l.produto, qtd: 0, total: 0 };
    pm[k].qtd += l.qtd; pm[k].total += l.total;
  });
  const prods = Object.values(pm).sort((a, b) => b.total - a.total);
  const regra = f.desconto_regra || null;
  const taxa = {};
  if (regra && regra.por_produto) Object.keys(regra.por_produto).forEach(k => { taxa[_fatProdChave(k)] = Number(regra.por_produto[k] || 0); });
  const podeLitro = prods.length > 0 && !f.parcela_de;
  const modo = podeLitro && regra && (regra.modo === "litro" || regra.modo === "preco") ? regra.modo : "total";
  window._fatEdit = { f, recebido, temBoleto, linhas, prods, modo, modoTab: modo };

  const campo = (id, rot, val, cor) => `
    <div><label style="color:#9aa;font-size:0.74rem">${rot}</label>
      <input id="${id}" type="number" step="0.01" min="0" value="${val}" oninput="_fatEditCalc()"
        style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:${cor};font-weight:700"></div>`;

  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>✏ Fatura ${f.numero ?? ""} — ${_fatEsc(f.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:18px;color:#cdd6e0">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><label style="color:#9aa;font-size:0.74rem">Valor bruto (soma dos títulos)</label>
          <div style="padding:9px;background:#13151f;border-radius:6px;color:#cdd6e0;font-weight:700">R$ ${_fatMoney(f.valor)}</div></div>
        <div><label style="color:#9aa;font-size:0.74rem">Vencimento</label>
          <input type="date" id="fed-venc" value="${f.vencimento ? String(f.vencimento).slice(0, 10) : _fatHojeIso()}"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
        ${campo("fed-desc", "Desconto (R$)", Number(f.desconto || 0).toFixed(2), "#4ade80")}
        ${campo("fed-acr", "Acréscimo (R$)", Number(f.acrescimo || 0).toFixed(2), "#f0b45c")}
      </div>
      <div style="margin-top:12px;background:#0f1119;border:1px solid #2a2d3e;border-radius:8px;padding:10px">
        <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:0.8rem">
          <label style="cursor:pointer"><input type="radio" name="fed-modo" value="total" ${modo === "total" ? "checked" : ""} onchange="_fatEditModo()"> Desconto em <b>valor total</b> (R$)</label>
          <label style="cursor:${podeLitro ? "pointer" : "not-allowed"};opacity:${podeLitro ? 1 : 0.5}"><input type="radio" name="fed-modo" value="litro" ${modo === "litro" ? "checked" : ""} ${podeLitro ? "" : "disabled"} onchange="_fatEditModo()"> Desconto <b>por litro</b> (R$/L de cada produto)</label>
          <label style="cursor:${podeLitro ? "pointer" : "not-allowed"};opacity:${podeLitro ? 1 : 0.5}"><input type="radio" name="fed-modo" value="preco" ${modo === "preco" ? "checked" : ""} ${podeLitro ? "" : "disabled"} onchange="_fatEditModo()"> <b>Preço por litro</b> negociado (R$/L final)</label>
        </div>
        <div id="fed-litro" style="display:${modo === "litro" ? "block" : "none"};margin-top:8px">
          <table style="width:100%;border-collapse:collapse;font-size:0.78rem">
            <tr style="color:#9aa;text-align:right"><th style="text-align:left;padding:3px 4px">Produto</th><th style="padding:3px 4px">Litros</th><th style="padding:3px 4px">Preço médio</th><th id="fed-rl-cab" style="padding:3px 4px">${modo === "preco" ? "Preço negociado R$/L" : "Desconto R$/L"}</th><th style="padding:3px 4px">Desconto</th></tr>
            ${prods.map((p, i) => `<tr style="text-align:right;border-top:1px solid #1f2230">
              <td style="text-align:left;padding:4px">${_fatEsc(p.nome)}</td>
              <td style="padding:4px">${p.qtd.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td>
              <td style="padding:4px;color:#9aa">${(p.qtd ? p.total / p.qtd : 0).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</td>
              <td style="padding:4px"><input class="fed-rl" data-k="${_fatEsc(p.k)}" type="number" step="0.001" min="0" value="${taxa[p.k] ? taxa[p.k] : ""}" placeholder="0,000" oninput="_fatEditCalc()"
                style="width:90px;padding:5px;border-radius:5px;border:1px solid #2a2d3e;background:#0b0d14;color:#4ade80;text-align:right;font-weight:700"></td>
              <td id="fed-rl-d-${i}" style="padding:4px;color:#4ade80">—</td></tr>`).join("")}
          </table>
        </div>
        <p style="color:#778;font-size:0.72rem;margin:8px 0 0">Na fatura (PDF), cada abastecimento mostra a sua parte do desconto e o valor líquido. ${podeLitro ? "Em valor total, a parte de cada abastecimento é proporcional ao valor dele." : (f.parcela_de ? "Parcela: o desconto por litro se lança na fatura original." : "")}</p>
      </div>
      <div style="margin-top:12px;background:#13151f;border-radius:8px;padding:11px;display:flex;justify-content:space-between;align-items:center">
        <span style="color:#9aa;font-size:0.82rem">Valor líquido — é o que se cobra</span>
        <b id="fed-liq" style="color:#f59e0b;font-size:1.25rem">R$ ${_fatMoney(_fatLiquido(f))}</b></div>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:12px">Observação <span style="color:#667">(por que o desconto — fica registrado)</span></label>
      <input id="fed-obs" value="${_fatEsc(f.observacao || "")}" placeholder="ex.: preço negociado R$ 5,79/L"
        style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      ${recebido > 0 ? `<p style="color:#889;font-size:0.78rem;margin-top:10px">Já recebido nesta fatura: <b style="color:#4ade80">${_fatBRL(recebido)}</b>.</p>` : ""}
      ${temBoleto ? `<div style="margin-top:12px;background:#2a2010;border:1px solid #63501f;border-radius:8px;padding:10px;font-size:0.78rem;color:#f0c98a">
        ⚠ Já existe o boleto <b>${_fatEsc(bol.nosso_numero || "")}</b> registrado no Sicoob
        (R$ ${_fatMoney(bol.valor)}, vence ${_fatData(bol.vencimento)}). Alterar aqui <b>não altera no banco</b> —
        o boleto que o cliente tem continua com o valor e a data antigos. Para valer, o título tem de ser
        alterado no Sicoob.</div>` : ""}
      <div id="fed-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button class="fat-btn azul" style="flex:2" onclick="fatEditarFaturaOk('${faturaId}')">Salvar</button>
      </div>
    </div>`);
  _fatEditModo();
}

// troca total x por litro: no por litro o total é a soma das linhas (o campo Desconto fica só de leitura)
function _fatEditModo() {
  const st = window._fatEdit; if (!st) return;
  const el = document.querySelector('input[name="fed-modo"]:checked');
  st.modo = el ? el.value : "total";
  const tab = st.modo === "litro" || st.modo === "preco";
  const box = document.getElementById("fed-litro");
  if (box) box.style.display = tab ? "block" : "none";
  // trocar desconto/L <-> preço/L: o número digitado muda de sentido, então a tabela começa limpa
  if (tab && st.modoTab && st.modoTab !== "total" && st.modoTab !== st.modo) document.querySelectorAll(".fed-rl").forEach(i => { i.value = ""; });
  if (tab) st.modoTab = st.modo;
  const cab = document.getElementById("fed-rl-cab");
  if (cab) cab.textContent = st.modo === "preco" ? "Preço negociado R$/L" : "Desconto R$/L";
  document.querySelectorAll(".fed-rl").forEach(i => { i.placeholder = st.modo === "preco" ? "preço" : "0,000"; i.style.color = st.modo === "preco" ? "#93c5fd" : "#4ade80"; });
  const d = document.getElementById("fed-desc");
  if (d) { d.readOnly = tab; d.style.opacity = tab ? 0.75 : 1; }
  _fatEditCalc();
}

// R$/L digitado por produto -> {chave: taxa}
function _fatEditTaxas() {
  const t = {};
  document.querySelectorAll(".fed-rl").forEach(i => { const v = Number(String(i.value || "").replace(",", ".")); if (v > 0) t[i.dataset.k] = v; });
  return t;
}

function _fatEditCalc() {
  const st = window._fatEdit; if (!st) return;
  let erroLitro = "";
  if (st.modo === "litro" || st.modo === "preco") {
    // MESMA conta do PDF: centavo POR LINHA (_fatDescLinhaCents), depois somado
    const taxa = _fatEditTaxas();
    const porProd = {};
    let cents = 0;
    (st.linhas || []).forEach(l => {
      const k = _fatProdChave(l.produto);
      const c = _fatDescLinhaCents(l, taxa[k] || 0, st.modo);
      cents += c; porProd[k] = (porProd[k] || 0) + c;
    });
    (st.prods || []).forEach((p, i) => {
      const td = document.getElementById("fed-rl-d-" + i);
      if (td) td.textContent = porProd[p.k] ? "- R$ " + _fatMoney(porProd[p.k] / 100) : "—";
      const media = p.qtd ? p.total / p.qtd : 0;
      if (st.modo === "litro" && (taxa[p.k] || 0) >= media && media > 0) erroLitro = `O desconto por litro de ${p.nome} é maior que o preço médio (${media.toFixed(3)}).`;
    });
    const dEl = document.getElementById("fed-desc");
    if (dEl) dEl.value = (cents / 100).toFixed(2);
  }
  const d = Number(document.getElementById("fed-desc")?.value || 0);
  const a = Number(document.getElementById("fed-acr")?.value || 0);
  const liq = +(Number(st.f.valor || 0) - d + a).toFixed(2);
  const el = document.getElementById("fed-liq");
  if (el) { el.textContent = "R$ " + _fatMoney(liq); el.style.color = liq < 0 ? "#f87171" : "#f59e0b"; }
  const msg = document.getElementById("fed-msg");
  if (!msg) return;
  if (erroLitro) msg.textContent = erroLitro;
  else if (liq < 0) msg.textContent = "O desconto é maior que a fatura — o líquido ficaria negativo.";
  else if (st.recebido > liq + 0.005) msg.textContent = `Atenção: já foram recebidos ${_fatBRL(st.recebido)}, mais que o líquido. Sobraria crédito para o cliente.`;
  else msg.textContent = "";
}

async function fatEditarFaturaOk(faturaId) {
  if (!podeOuAvisa('faturar.alterar_fatura')) return;
  const st = window._fatEdit; if (!st) return;
  const msg = document.getElementById("fed-msg");
  const venc = document.getElementById("fed-venc").value || null;
  const desc = +Number(document.getElementById("fed-desc").value || 0).toFixed(2);
  const acr = +Number(document.getElementById("fed-acr").value || 0).toFixed(2);
  const obs = (document.getElementById("fed-obs").value || "").trim() || null;
  const liq = +(Number(st.f.valor || 0) - desc + acr).toFixed(2);
  if (liq < 0) { msg.textContent = "O desconto é maior que a fatura."; return; }
  // regra do desconto por abastecimento (o PDF reparte linha a linha com ela)
  let regra = null;
  if (st.modo === "litro" || st.modo === "preco") {
    const taxa = _fatEditTaxas();
    const oque = st.modo === "preco" ? "o preço negociado por litro" : "o desconto por litro";
    if (!Object.keys(taxa).length) { msg.textContent = `Digite ${oque} de pelo menos um produto (ou escolha valor total).`; return; }
    const media = p => (p.qtd ? p.total / p.qtd : 0);
    if (st.modo === "litro") {
      const ruim = (st.prods || []).find(p => (taxa[p.k] || 0) >= media(p) && p.qtd > 0);
      if (ruim) { msg.textContent = `O desconto por litro de ${ruim.nome} é maior que o preço médio.`; return; }
      // 17/10/2026: na 1ª fatura o preço negociado foi digitado como DESCONTO (6,17/L na gasolina)
      const alto = (st.prods || []).find(p => (taxa[p.k] || 0) > media(p) * 0.5);
      if (alto && !confirm(`Desconto de R$ ${taxa[alto.k].toFixed(3).replace(".", ",")} POR LITRO em ${alto.nome} (preço médio ${media(alto).toFixed(3).replace(".", ",")})?

Se ${taxa[alto.k].toFixed(2).replace(".", ",")} é o PREÇO negociado, cancele e use "Preço por litro".`)) return;
    } else {
      const baixo = (st.prods || []).find(p => taxa[p.k] > 0 && taxa[p.k] < media(p) * 0.5);
      if (baixo && !confirm(`Preço negociado de R$ ${taxa[baixo.k].toFixed(3).replace(".", ",")} por litro em ${baixo.nome} (o preço médio cobrado foi ${media(baixo).toFixed(3).replace(".", ",")})?

Se ${taxa[baixo.k].toFixed(2).replace(".", ",")} é o DESCONTO por litro, cancele e use "Desconto por litro".`)) return;
    }
    const por = {};
    (st.prods || []).forEach(p => { if (taxa[p.k] > 0) por[p.nome] = taxa[p.k]; });
    regra = { modo: st.modo, por_produto: por };
  } else if (desc > 0) {
    regra = { modo: "total" };
  }
  if (desc > 0 && !obs && !confirm("Salvar o desconto sem escrever o motivo?")) return;

  // FATURA, NOTA E BOLETO COM O MESMO VALOR (17/11/2026, regra do Ronan): mudar o valor da fatura que já tem NF-e não
  // pode (a nota não muda — cancela e gera de novo); com boleto vivo, o boleto é trocado por um do valor novo.
  const liqAntes = _fatLiquido(st.f);
  let bolTrocar = null;
  if (Math.abs(liq - liqAntes) >= 0.01) {
    if (st.f.nfe_chave) {
      msg.style.color = "#f87171";
      msg.innerHTML = `Esta fatura já tem a NF-e nº ${_fatEsc(st.f.nfe_numero || String(st.f.nfe_chave).slice(25, 34))} de R$ ${_fatMoney(st.f.nfe_valor != null ? st.f.nfe_valor : liqAntes)}. ` +
        `Com a alteração a fatura ficaria R$ ${_fatMoney(liq)} — fatura, nota e boleto têm de ter o mesmo valor. Para mudar o valor, cancele a NF-e e gere de novo.`;
      return;
    }
    const { data: bs } = await sb.from("oct_boletos").select("id,nosso_numero,status,valor").eq("fatura_id", faturaId)
      .in("status", ["pendente", "registrado", "liquidado"]).order("criado_em", { ascending: false }).limit(1);
    const b = (bs || [])[0];
    if (b && b.status === "liquidado") { msg.style.color = "#f87171"; msg.textContent = `O boleto ${b.nosso_numero || ""} desta fatura já foi pago (R$ ${_fatMoney(b.valor)}). O valor não pode mudar.`; return; }
    if (b) {
      if (!confirm(`O boleto ${b.nosso_numero || "(na fila)"} é de R$ ${_fatMoney(b.valor)}. Fatura e boleto têm de ter o mesmo valor:\n\n` +
                   `${b.status === "registrado" ? "um boleto novo de R$ " + _fatMoney(liq) + " vai substituir o antigo (o antigo é baixado no banco)" : "o boleto da fila sai com R$ " + _fatMoney(liq)}.\n\nContinuar?`)) return;
      bolTrocar = b;
    }
  }

  msg.style.color = "#9aa"; msg.textContent = "Salvando...";
  const patch = {
    vencimento: venc, desconto: desc, acrescimo: acr, observacao: obs, desconto_regra: regra,
    alterado_por: await _fatUsuario(), alterado_em: new Date().toISOString(),
    // o PDF guardado virou mentira: joga fora e ja' pede outro -- pior que nao
    // ter a fatura e' ter a fatura errada, e pior ainda e' nao ter nenhuma
    fatura_pdf_path: null,
    fatura_pdf_pedido_em: new Date().toISOString(),
  };
  let { error } = await sb.from("oct_faturas").update(patch).eq("id", faturaId);
  if (error && /desconto_regra/i.test(error.message || "")) {
    // sem o SQL novo (SQL-FATURA-DESCONTO-REGRA.sql): valor total funciona sem a regra (o PDF reparte pelo valor);
    // por litro precisa da coluna
    if (st.modo === "litro" || st.modo === "preco") { msg.style.color = "#f87171"; msg.textContent = "O desconto por litro precisa do SQL repo/sql/SQL-FATURA-DESCONTO-REGRA.sql (rodar no Supabase)."; return; }
    delete patch.desconto_regra;
    ({ error } = await sb.from("oct_faturas").update(patch).eq("id", faturaId));
  }
  if (error && /desconto|acrescimo|observacao|alterado_|column/i.test(error.message || "")) {
    // sem o SQL de desconto ainda da' para corrigir a data, que ja' funcionava
    const r2 = await sb.from("oct_faturas").update({ vencimento: venc }).eq("id", faturaId);
    if (!r2.error) {
      _fatFechaModal();
      alert("Vencimento salvo. O desconto NÃO foi salvo: falta rodar repo/sql/SQL-DESCONTO-FATURA.sql.");
      _fatInvalidar();
      fatListarFaturas(st.f.status || "aberta");
      return;
    }
    error = r2.error;
  }
  if (error) { msg.style.color = "#f87171"; msg.textContent = "Erro: " + error.message; return; }
  if (bolTrocar) {
    const e3 = await _fatBoletoDoValorNovo(faturaId, bolTrocar, liq);
    if (e3) alert("A fatura foi salva, mas o boleto NÃO foi trocado: " + e3 + "\nTroque o boleto antes de enviar (o envio com valores diferentes é recusado).");
  }
  _fatFechaModal();
  _fatRecarregar();
}

// boleto do valor novo da fatura (17/11/2026): na fila ('pendente') só acerta o valor (o gateway registra pelo líquido da
// fatura); registrado = pedido novo que SUBSTITUI o antigo (o worker do gateway registra o novo e baixa o antigo no banco)
async function _fatBoletoDoValorNovo(faturaId, b, liq) {
  try {
    if (b.status === "pendente") {
      const { error } = await sb.from("oct_boletos").update({ valor: liq }).eq("id", b.id).eq("status", "pendente");
      return error ? (error.message || String(error)) : null;
    }
    const { data: f } = await sb.from("oct_faturas").select("empresa_id,cliente_id,cliente_nome,vencimento").eq("id", faturaId).single();
    const { error } = await sb.from("oct_boletos").insert({
      empresa_id: f.empresa_id, fatura_id: faturaId, cliente_id: f.cliente_id, cliente_nome: f.cliente_nome,
      valor: liq, vencimento: f.vencimento, status: "pendente", criado_por: await _fatUsuario(), substitui_nosso_numero: String(b.nosso_numero),
    });
    return error ? (error.message || String(error)) : null;
  } catch (e) { return String(e.message || e); }
}

// FATURA, NOTA E BOLETO COM O MESMO VALOR (regra do Ronan, 17/11/2026). Devolve null quando batem; senão o texto com os
// valores. O banco recusa o ENVIO com valores diferentes (gatilho trg_fatura_envio_valores); aqui a tela explica antes.
async function _fatValoresDiferentes(f) {
  const liq = _fatLiquido(f);
  const { data: bs } = await sb.from("oct_boletos").select("valor,status,nosso_numero").eq("fatura_id", f.id)
    .in("status", ["pendente", "registrado", "liquidado"]).order("criado_em", { ascending: false }).limit(1);
  const bol = (bs || [])[0] ? Number(bs[0].valor) : null;
  const nfe = f.nfe_chave ? Number(f.nfe_valor != null ? f.nfe_valor : liq) : null;
  if ((bol == null || Math.abs(bol - liq) < 0.01) && (nfe == null || Math.abs(nfe - liq) < 0.01)) return null;
  return `fatura R$ ${_fatMoney(liq)}` + (bol != null ? ` · boleto R$ ${_fatMoney(bol)}` : "") + (nfe != null ? ` · NF-e R$ ${_fatMoney(nfe)}` : "");
}

// redesenha a aba que esta' aberta (sem F5, sem perder o lugar)
function _fatRecarregar() {
  _fatInvalidar();                                     // depois de uma ação o guardado é velho
  if (!document.getElementById("fat-corpo")) return;   // saiu da tela
  if (window._fatAba === "abertos") fatListarTitulos();
  else fatListarFaturas(window._fatAba === "liquidadas" ? "liquidada" : "aberta");
}

// enquanto o gateway estiver trabalhando em alguma linha, a lista se reconfere
// sozinha. Um timer so' -- cada render cancela o anterior.
let _fatAutoTimer = null;
function _fatAutoAtualizar(temPendente, status) {
  clearTimeout(_fatAutoTimer);
  if (!temPendente) return;
  _fatAutoTimer = setTimeout(() => {
    // nao redesenha por baixo de um modal aberto: tenta de novo depois
    if (document.getElementById("fat-modal") || document.getElementById("fat-receber-modal")) {
      _fatAutoAtualizar(true, status);
      return;
    }
    if (window._fatAba !== _fatAbaDoStatus(status)) return;
    if (!document.getElementById("fat-corpo")) return;
    _fatReconferir(status);
  }, 10000);
}

// Reconferencia sem piscar: busca os dados e troca so' o que mudou. Trocar o
// innerHTML da tabela inteira a cada 10s fazia a tela tremer, perder a rolagem
// e reabrir os selects -- o operador achava que o sistema estava com defeito.
async function _fatReconferir(status) {
  const corpo = document.getElementById("fat-corpo");
  if (!corpo || window._fatAba !== _fatAbaDoStatus(status)) return;
  const { data, error } = await _fatTodas(() => sb.from("oct_faturas").select("*")
    .eq("empresa_id", window._fatEid).eq("status", status).order("emissao", { ascending: false }).order("id"));
  if (error) return;
  // trocou de aba enquanto lia: esta conferência não é mais da tela
  if (window._fatAba !== _fatAbaDoStatus(status) || !document.getElementById("fat-corpo")) return;

  const antes = window._fatFaturas || [];
  const guard = _fatListaCache(status) || {};
  (data || []).forEach(f => { if (f.parcela_de) f._origNum = (window._fatFaturas || []).find(x => x.id === f.id)?._origNum; _fatAnotar(f, status, guard.recPor, (guard.bolPorFat || {})[f.id]); });
  const novas = _fatOrdenar(data || [], window._fatOrdF, _FAT_ORD_F);
  // a lista mudou de composicao? ai' redesenhar e' o certo -- linha nova nao
  // nasce de uma troca de celula
  const mesmas = antes.length === novas.length &&
                 antes.every((f, i) => f.id === novas[i].id);
  if (!mesmas) { fatListarFaturas(status); return; }

  let bolPorFat = {};
  try {
    const r = await sb.from("oct_boletos").select("fatura_id,nosso_numero,status,valor,criado_em")
      .in("fatura_id", novas.map(x => x.id)).order("criado_em");
    (r.data || []).forEach(b => { if (b.status !== "cancelado" || !bolPorFat[b.fatura_id]) bolPorFat[b.fatura_id] = b; });
  } catch (e) { /* segue sem */ }

  window._fatFaturas = novas;
  novas.forEach(f => {
    _fatTrocaCel("fatf-st-" + f.id, _fatStatusCel(f, bolPorFat[f.id]));
    _fatTrocaCel("fatf-dc-" + f.id, _fatDocsCol(f));
    _fatTrocaCel("fatf-vl-" + f.id, _fatValorCel(f));
  });
  _fatSelFSync();

  const emAndamento = novas.some(fr => fr.fatura_pdf_pedido_em || fr.envio_pedido_em) ||
    Object.values(bolPorFat).some(b => b && b.status === "pendente");
  _fatAutoAtualizar(emAndamento, status);
}

// so' escreve se mudou: escrever igual pisca do mesmo jeito
function _fatTrocaCel(id, html) {
  const el = document.getElementById(id);
  if (el && el.innerHTML !== html) el.innerHTML = html;
}

// ---------- ORDENAÇÃO das listas (03/09) ----------
// Clicar no cabecalho ordena; clicar de novo inverte. Vazio vai sempre para o
// FIM, nos dois sentidos: uma fatura sem vencimento no topo esconderia as que
// vencem amanha, que e' justamente o que se procura ao ordenar por vencimento.
function _fatCmp(a, b) {
  const va = (a === null || a === undefined || a === "");
  const vb = (b === null || b === undefined || b === "");
  if (va && vb) return 0;
  if (va) return 1;          // vazio depois, independente da direcao
  if (vb) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" });
}

function _fatOrdenar(lista, ord, campos) {
  if (!ord || !ord.campo || !campos[ord.campo]) return lista;
  const val = campos[ord.campo];
  const sinal = ord.dir === "asc" ? 1 : -1;
  return lista.slice().sort((x, y) => {
    const c = _fatCmp(val(x), val(y));
    return c === 0 ? 0 : c * sinal;   // o "vazio por ultimo" ja' saiu do _fatCmp
  });
}

// cabecalho clicavel, com a seta de quem esta' mandando na ordem
function _fatTh(rot, campo, ord, fn, extra) {
  const ativo = ord && ord.campo === campo;
  const seta = ativo ? (ord.dir === "asc" ? " ▲" : " ▼") : '<span style="opacity:.35"> ↕</span>';
  return `<th ${extra || ""} onclick="${fn}('${campo}')" title="Ordenar por ${rot}"
    style="cursor:pointer;user-select:none;${ativo ? "color:#f97316" : ""}">${rot}${seta}</th>`;
}

// ---- faturas ----
const _FAT_ORD_F = {
  numero:     f => Number(f.numero || 0),
  cliente:    f => f.cliente_nome || "",
  emissao:    f => String(f.emissao || f.criado_em || "").slice(0, 10),
  vencimento: f => String(f.vencimento || "").slice(0, 10),
  liquidacao: f => _fatIsoLocal(f.liquidado_em),
  atraso:     f => f._atraso,
  valor:      f => _fatSaldoAberto(f),
  nf:         f => Number(f.nfe_numero || 0) || null,
  usuario:    f => f._usuario === "—" ? "" : (f._usuario || ""),
};

// ---------- colunas Atraso / Usuário / Nº NF (03/10/2026, como o TecnoX) ----------
// Atraso: em aberto = dias desde o vencimento (negativo = quantos faltam, como o
// "-7" do TecnoX); liquidada = quantos dias depois do vencimento foi paga.
// Usuário: em aberto = quem GEROU (criado_por; as antigas sem registro mostram
// "—", as do fechamento automático/lote dizem isso); liquidada = quem RECEBEU
// (autor do último recebimento; boleto pago no banco = "Sicoob (boleto)").
function _fatAnotar(f, status, recPor, bol) {
  // com boleto, vale o vencimento que o BANCO aceita: venceu em feriado ou fim de
  // semana, paga no dia útil seguinte sem atraso (07/09 pago em 08/09 = em dia)
  // Boleto JÁ PAGO numa fatura em aberto (diferença reaberta, 02/11/2026 — Degraus 6 aparecia "48d" de atraso pelo boleto
  // de 15/09): o vencimento que vale é o da fatura.
  const bolVale = bol && bol.vence_ate && (status === "liquidada" || bol.status === "registrado");
  const venc = bolVale ? String(bol.vence_ate).slice(0, 10)
    : f.vencimento ? String(f.vencimento).slice(0, 10) : "";
  const ref = status === "liquidada" ? _fatIsoLocal(f.liquidado_em) : _fatHojeIso();
  f._atraso = venc && ref ? Math.round((new Date(ref + "T12:00:00") - new Date(venc + "T12:00:00")) / 86400000) : null;
  if (status === "liquidada") {
    const a = ((recPor || {})[f.id] || {}).autor || "";
    f._usuario = /^sicoob/i.test(a) || (!a && f.forma_liquidacao === "Boleto") ? "Sicoob (boleto)" : (a || "—");
  } else {
    f._usuario = f.criado_por || (f.auto_gerada ? "automático" : /gerada em lote/i.test(f.observacao || "") ? "lote" : "—");
  }
}
function _fatAtrasoCel(f, status) {
  const a = f._atraso;
  if (a == null) return '<span style="color:#4a5160">—</span>';
  if (status === "liquidada") {
    return a > 0 ? `<span style="color:#f87171" title="paga ${a} dia(s) depois do vencimento">${a}d</span>`
                 : '<span style="color:#4ade80" title="paga até o vencimento">em dia</span>';
  }
  if (a > 0) return `<b style="color:#f87171" title="vencida há ${a} dia(s)">${a}d</b>`;
  if (a === 0) return '<span style="color:#fbbf24" title="vence hoje">hoje</span>';
  return `<span style="color:#6b7688" title="faltam ${-a} dia(s) para vencer">${a}</span>`;
}

function fatOrdenarF(campo) {
  const o = window._fatOrdF || {};
  // mesma coluna inverte; coluna nova comeca decrescente em numero/valor/data,
  // crescente em texto -- e' o que a pessoa espera em cada caso
  window._fatOrdF = (o.campo === campo)
    ? { campo, dir: o.dir === "asc" ? "desc" : "asc" }
    : { campo, dir: campo === "cliente" ? "asc" : "desc" };
  _fatPainelAplicar();
  fatListarFaturas(window._fatAba === "liquidadas" ? "liquidada" : "aberta");
}

// ---- titulos ----
const _FAT_ORD_T = {
  emissao:    t => String(t.registrado_em || t.criado_em || "").slice(0, 10),
  vencimento: t => { const v = _fatVencDe(t); return v ? v.toISOString().slice(0, 10) : ""; },
  atraso:     t => { const a = _fatAtrasoDias(_fatVencDe(t)); return a == null ? null : Number(a); },
  cliente:    t => t.cliente_nome || "",
  nfce:       t => Number(String(t.numero_nfe || "").replace(/\D/g, "")) || null,
  forma:      t => t.forma_nome || "",
  valor:      t => Number(t.valor || 0),
};

function fatOrdenarT(campo) {
  const o = window._fatOrdT || {};
  window._fatOrdT = (o.campo === campo)
    ? { campo, dir: o.dir === "asc" ? "desc" : "asc" }
    : { campo, dir: (campo === "cliente" || campo === "forma") ? "asc" : "desc" };
  _fatPainelAplicar();
  _fatTitulosDeNovo();
}

// ============================================================
// AÇÃO EM MASSA nas faturas (03/09)
// ------------------------------------------------------------
// Faturar dez clientes custava trinta cliques em botões de 11px, um por linha,
// sem nenhuma noção de quanto falta. Agora: marca as faturas e manda a ação uma
// vez, com barra de progresso e o resultado de CADA uma no fim.
//
// Regra que vale para as três ações: o que já está pronto é PULADO, não refeito.
// Reemitir boleto de quem já tem seria um segundo título no banco; reenviar para
// quem já recebeu é cobrança em duplicidade.
// ============================================================
function _fatSelF() {
  if (!window._fatSelFat) window._fatSelFat = new Set();
  return window._fatSelFat;
}

function fatToggleF(id) {
  const s = _fatSelF();
  if (s.has(id)) s.delete(id); else s.add(id);
  const cx = document.getElementById("fatf-chk-" + id);
  if (cx) cx.checked = s.has(id);
  _fatSelFSync();
}

function fatSelTodasF(marcar) {
  const s = _fatSelF();
  _fatVisiveisF().forEach(f => {
    if (marcar) s.add(f.id); else s.delete(f.id);
    const cx = document.getElementById("fatf-chk-" + f.id);
    if (cx) cx.checked = !!marcar;
  });
  _fatSelFSync();
}

function _fatSelFSync() {
  const s = _fatSelF();
  const lista = window._fatFaturas || [];
  const marcadas = lista.filter(f => s.has(f.id));
  const tot = marcadas.reduce((a, f) => a + _fatSaldoAberto(f), 0);
  const el = document.getElementById("fatf-selinfo");
  if (el) {
    el.innerHTML = marcadas.length
      ? `<b style="color:#4ade80">${marcadas.length}</b> selecionada(s) · <b style="color:#f59e0b">R$ ${_fatMoney(tot)}</b>`
      : `<span style="color:#6b7688">nenhuma selecionada</span>`;
  }
  ["fatf-btn-boleto", "fatf-btn-nf", "fatf-btn-enviar", "fatf-btn-cobrar"].forEach(b => {
    const x = document.getElementById(b);
    if (x) x.disabled = !marcadas.length;
  });
  // unificar: 2+ faturas do MESMO cliente
  const un = document.getElementById("fatf-btn-unir");
  if (un) {
    const clis = new Set(marcadas.map(f => f.cliente_id || ""));
    const ok = marcadas.length >= 2 && clis.size === 1 && !clis.has("");
    un.disabled = !ok;
    un.title = ok ? `Juntar as ${marcadas.length} faturas de ${marcadas[0].cliente_nome || "cliente"} numa só`
      : marcadas.length < 2 ? "Marque 2 ou mais faturas do mesmo cliente" : "Só dá para unificar faturas do MESMO cliente";
  }
  const mestre = document.getElementById("fatf-chk-todas");
  if (mestre) {
    const vis = _fatVisiveisF(), marcVis = vis.filter(f => s.has(f.id));
    mestre.checked = vis.length > 0 && marcVis.length === vis.length;
    mestre.indeterminate = marcVis.length > 0 && marcVis.length < vis.length;
  }
}

// ---------- BUSCA E ORDEM DAS FATURAS (03/10/2026) ----------
// Busca por cliente ou numero sem redesenhar a lista (redesenhar tirava o cursor do
// campo a cada letra): esconde as linhas que nao batem e refaz contagem e total.
// Fatura escondida pela busca SAI da selecao -- senao "Enviar faturas" mandaria o
// que nao esta' na tela.
function _fatNorm(t) {
  return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function _fatVisiveisF() {
  const F = window._fatF || _fatFVazio();
  const termo = _fatNorm(F.busca || "").trim();
  const lista = window._fatFaturas || [];
  const entre = (v, de, ate) => (!de || (v && v >= de)) && (!ate || (v && v <= ate));
  const liq = window._fatAba === "liquidadas";
  return lista.filter(f => {
    if (termo && !_fatNorm((f.cliente_nome || "") + " " + (f.numero ?? "") + " " + (_fatCod(f.cliente_id) ?? "") +
        (f.parcela_de ? " " + (f._origNum ?? "") + "/" + f.parcela_num : "")).includes(termo)) return false;
    if (F.cli && f.cliente_id !== F.cli) return false;
    if (F.func && !_fatEhFunc(f.cliente_id)) return false;
    if (!entre(_fatIsoLocal(f.emissao || f.criado_em), F.de, F.ate)) return false;
    if (!entre(_fatIsoLocal(f.vencimento), F.vde, F.vate)) return false;
    if (liq && !entre(_fatIsoLocal(f.liquidado_em), F.lde, F.late)) return false;
    if (liq && window._fatEsconderConf && f.conferido) return false;     // conferência: só o que falta
    return true;
  });
}
const _FAT_ORD_OPCOES = [
  ["vencimento:asc", "Vencimento — mais próximo primeiro"], ["vencimento:desc", "Vencimento — mais distante primeiro"],
  ["valor:desc", "Valor — maior primeiro"], ["valor:asc", "Valor — menor primeiro"],
  ["atraso:desc", "Atraso — mais atrasada primeiro"],
  ["cliente:asc", "Cliente — A a Z"], ["emissao:desc", "Emissão — mais nova primeiro"], ["numero:desc", "Nº da fatura — maior primeiro"],
];
function _fatAplicarBuscaF() {
  const vis = _fatVisiveisF(), ids = new Set(vis.map(f => f.id));
  document.querySelectorAll("tr[data-fid]").forEach(tr => { tr.style.display = ids.has(tr.dataset.fid) ? "" : "none"; });
  const dir = _fatDiretosAplicar();   // títulos recebidos direto: mesma lista, mesmos filtros (23 e 25/10/2026)
  const s = _fatSelF();
  (window._fatFaturas || []).forEach(f => {
    if (!ids.has(f.id) && s.has(f.id)) {
      s.delete(f.id);
      const cx = document.getElementById("fatf-chk-" + f.id);
      if (cx) cx.checked = false;
    }
  });
  const todas = (window._fatFaturas || []).length;
  const tot = vis.reduce((a, f) => a + _fatSaldoAberto(f), 0);   // em aberto: o que falta receber
  const res = document.getElementById("fat-c-resumo");
  const totDir = dir.reduce((a, t) => a + Number(t._nota || 0), 0);
  const nTecnox = window._fatAba === "liquidadas" ? (window._fatDiretos || []).filter(t => !(t._recs || []).length).length : 0;
  if (res) res.innerHTML = `${vis.length} fatura(s)${vis.length < todas ? ` de ${todas}` : ""}${dir.length ? ` + ${dir.length} título(s) recebido(s) direto` : ""} · Total: <strong style="color:#f59e0b">R$ ${_fatMoney(tot + totDir)}</strong>`
    + (nTecnox ? ` <button class="fat-abtn" style="background:#334155;margin-left:6px" onclick="fatDiretosTecnox()" title="Títulos que o espelho do TecnoX deu baixa (pagos lá, sem recebimento lançado no Octano)">${window._fatDiretosTecnox ? "Ocultar" : "Mostrar"} os ${nTecnox} baixados pelo TecnoX</button>` : "");
  const bt = document.getElementById("fatf-btn-todas");
  if (bt) bt.textContent = `☑ Marcar todas (${vis.length})`;
  _fatSelFSync();
  if (window._fatAba === "liquidadas") {
    // a conta da conferência vale para o filtro da tela, com ou sem as conferidas escondidas
    const esc = window._fatEsconderConf; window._fatEsconderConf = false;
    const vF = _fatVisiveisF(), vT = _fatDiretosVisiveis();
    window._fatEsconderConf = esc;
    _fatConfSync(vF, vT);
  }
}

// rodapé da lista de faturas (como no TecnoX): seleção à esquerda, ações em lote à direita
function _fatRodapeF(faturas, status) {
  const b = (id, cor, rot, fn) =>
    `<button id="${id}" disabled onclick="${fn}" style="background:${cor};border:none;border-radius:6px;
      padding:7px 13px;color:#fff;font-size:12px;font-weight:600;cursor:pointer"
      class="fat-lote">${rot}</button>`;
  // Liquidadas: a caixinha é de CONFERÊNCIA (gravada), não de seleção — o rodapé conta o que já foi conferido (02/11/2026)
  if (status === "liquidada") return `<div class="fat-rodape">
    <span id="fatf-confinfo" style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:12px;color:#9aa"></span></div>`;
  return `<div class="fat-rodape">
    <span style="display:flex;align-items:center;flex-wrap:wrap;gap:6px">
      <button class="fat-btn mini" id="fatf-btn-todas" onclick="fatSelTodasF(true)">☑ Marcar todas (${faturas.length})</button>
      <button class="fat-btn mini" onclick="fatSelTodasF(false)">☐ Desmarcar</button>
      <span id="fatf-selinfo" style="margin-left:6px;font-size:12px;color:#9aa"></span></span>
    <span style="display:flex;flex-wrap:wrap;gap:6px">
      ${status === "aberta" ? b("fatf-btn-nf", "#0e7490", "🧾 Gerar NF", "fatLoteNf()") +
        b("fatf-btn-boleto", "#334155", "🏦 Gerar boletos", "fatLoteBoleto()") +
        b("fatf-btn-enviar", "#15803d", "📤 Enviar faturas", "fatLoteEnviar()") +
        b("fatf-btn-cobrar", "#b45309", "📣 Cobrar", "fatLoteCobrar()") +
        b("fatf-btn-unir", "#7c3aed", "🔗 Unificar", "fatUnificar()") : ""}
    </span></div>`;
}

// ---------- barra de progresso ----------
function _fatProgAbrir(titulo, total) {
  window._fatProg = { total, feitos: 0, linhas: [], cancelar: false };
  _fatModal(`
    <div style="background:#13151f;color:#f97316;padding:12px 18px;font-weight:700;border-radius:12px 12px 0 0">
      ${titulo}</div>
    <div style="padding:18px;color:#cdd6e0">
      <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:6px">
        <span id="fatp-atual">Começando...</span>
        <span id="fatp-cont" style="color:#9aa">0 de ${total}</span></div>
      <div style="height:12px;background:#0b0d14;border-radius:8px;overflow:hidden;border:1px solid #2a2d3e">
        <div id="fatp-barra" style="height:100%;width:0%;background:linear-gradient(90deg,#f97316,#fbbf24);
          transition:width .25s"></div></div>
      <div id="fatp-lista" style="margin-top:12px;max-height:240px;overflow:auto;font-size:0.8rem"></div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="fat-btn" style="flex:1" onclick="_fatProgCancelar()" id="fatp-cancelar">Parar depois desta</button>
        <button class="fat-btn azul" style="flex:1;display:none" id="fatp-fechar"
          onclick="_fatFechaModal();_fatRecarregar()">Fechar</button>
      </div>
    </div>`);
}

function _fatProgCancelar() {
  if (window._fatProg) window._fatProg.cancelar = true;
  const b = document.getElementById("fatp-cancelar");
  if (b) { b.disabled = true; b.textContent = "Parando..."; }
}

function _fatProgPasso(nome, resultado, detalhe) {
  const p = window._fatProg; if (!p) return;
  p.feitos++;
  const pct = Math.round((p.feitos / p.total) * 100);
  const barra = document.getElementById("fatp-barra");
  if (barra) barra.style.width = pct + "%";
  const cont = document.getElementById("fatp-cont");
  if (cont) cont.textContent = `${p.feitos} de ${p.total} · ${pct}%`;
  const cor = resultado === "ok" ? "#7ee2a0" : resultado === "pulou" ? "#8b93a3" : "#f87171";
  const icone = resultado === "ok" ? "✔" : resultado === "pulou" ? "○" : "✕";
  const lista = document.getElementById("fatp-lista");
  if (lista) {
    lista.insertAdjacentHTML("beforeend",
      `<div style="padding:3px 0;border-bottom:1px solid #1c2130;color:${cor}">
        ${icone} ${_fatEsc(nome)}${detalhe ? ` <span style="color:#6b7688">— ${_fatEsc(detalhe)}</span>` : ""}</div>`);
    lista.scrollTop = lista.scrollHeight;
  }
}

function _fatProgAgora(nome) {
  const el = document.getElementById("fatp-atual");
  if (el) el.textContent = nome;
}

function _fatProgFim() {
  const p = window._fatProg || {};
  _fatProgAgora(p.cancelar ? "Parado pelo operador." : "Concluído.");
  const c = document.getElementById("fatp-cancelar");
  if (c) c.style.display = "none";
  const f = document.getElementById("fatp-fechar");
  if (f) f.style.display = "";
}

function _fatSelecionadas() {
  const s = _fatSelF();
  return (window._fatFaturas || []).filter(f => s.has(f.id));
}

// ---------- LOTE: gerar NF-e ----------
async function fatLoteNf() {
  if (!podeOuAvisa('faturar.emitir_nfe')) return;
  const alvo = _fatSelecionadas();
  if (!alvo.length) return;
  const cfgNfe = await _fatNfeConfig(window._fatEid);
  const prod = cfgNfe.ambiente === "producao";
  if (!confirm(`Emitir NF-e de ${alvo.length} fatura(s), em ${prod ? "PRODUÇÃO (valem fiscalmente), série " + cfgNfe.serie : "HOMOLOGAÇÃO"}?\n\n` +
               `Faturas que já têm NF-e anexada serão puladas.`)) return;
  _fatProgAbrir("🧾 Emitindo NF-e", alvo.length);
  for (const f of alvo) {
    if (window._fatProg.cancelar) { _fatProgPasso(f.cliente_nome || "", "pulou", "cancelado"); continue; }
    _fatProgAgora(`${f.cliente_nome || ""} — fatura ${f.numero ?? ""}`);
    if (f.nfe_chave) { _fatProgPasso(f.cliente_nome || "", "pulou", "já tem NF-e"); continue; }
    if (f.parcela_de) { _fatProgPasso(f.cliente_nome || "", "pulou", "parcela — a NF-e é da fatura original"); continue; }
    const { data: ts } = await sb.from("oct_pdv_notas_prazo").select("*")
      .eq("empresa_id", window._fatEid).eq("fatura_id", f.id);
    if (!ts || !ts.length) { _fatProgPasso(f.cliente_nome || "", "erro", "fatura sem títulos"); continue; }
    const r = await fatGerarNfConsolidada(null, ts, true) || {};
    _fatProgPasso(f.cliente_nome || "", r.ok ? "ok" : "erro",
                  r.ok ? ("NF-e " + (r.numero || "")) : (r.erro || "falhou"));
  }
  _fatProgFim();
}

// ---------- LOTE: boletos ----------
// Enfileira TODOS e depois acompanha. Um a um seria 20s de espera vezes o número
// de faturas -- o worker do gateway processa a fila em paralelo com a espera.
async function fatLoteBoleto() {
  if (!podeOuAvisa('faturar.boleto')) return;
  const alvo = _fatSelecionadas();
  if (!alvo.length) return;
  const semVenc = alvo.filter(f => !f.vencimento);
  if (semVenc.length) {
    alert(`${semVenc.length} fatura(s) sem vencimento. O banco recusa boleto sem data — ` +
          `ajuste pelo ✏ Editar antes.`);
    return;
  }
  if (!confirm(`Emitir boleto de ${alvo.length} fatura(s) no Sicoob?\n\n` +
               `Faturas que já têm boleto registrado serão puladas.`)) return;
  _fatProgAbrir("🏦 Registrando boletos no Sicoob", alvo.length);

  const naFila = [];
  for (const f of alvo) {
    _fatProgAgora(`${f.cliente_nome || ""} — enfileirando`);
    const { data: ja } = await sb.from("oct_boletos").select("id,status")
      .eq("fatura_id", f.id).in("status", ["registrado", "liquidado", "pendente"]).limit(1);
    if (ja && ja.length) { _fatProgPasso(f.cliente_nome || "", "pulou", "já tem boleto"); continue; }
    const { data: nova, error } = await sb.from("oct_boletos").insert({
      empresa_id: f.empresa_id, fatura_id: f.id, cliente_id: f.cliente_id,
      cliente_nome: f.cliente_nome, valor: _fatLiquido(f), vencimento: f.vencimento,
      status: "pendente", criado_por: "retaguarda-lote",
    }).select("id").single();
    if (error) { _fatProgPasso(f.cliente_nome || "", "erro", error.message); continue; }
    naFila.push({ id: nova.id, nome: f.cliente_nome || "" });
  }
  if (!naFila.length) { _fatProgFim(); return; }

  _fatProgAgora(`Aguardando o banco registrar ${naFila.length}...`);
  const pendentes = new Map(naFila.map(x => [x.id, x.nome]));
  for (let volta = 0; volta < 40 && pendentes.size; volta++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data } = await sb.from("oct_boletos").select("id,status,nosso_numero,erro")
      .in("id", [...pendentes.keys()]);
    (data || []).forEach(b => {
      if (b.status === "pendente") return;
      const nome = pendentes.get(b.id);
      pendentes.delete(b.id);
      _fatProgPasso(nome, b.status === "registrado" ? "ok" : "erro",
                    b.status === "registrado" ? ("nosso nº " + b.nosso_numero) : (b.erro || b.status));
    });
  }
  pendentes.forEach(nome => _fatProgPasso(nome, "erro", "o banco não respondeu a tempo (segue na fila)"));
  _fatProgFim();
}

// ---------- LOTE: cobrar ----------
// Mesmos anexos do envio normal, texto diferente. Reaproveita a mesma fila --
// o que muda e' envio_tipo, que diz ao nucleo qual modelo usar.
//
// Ao contrario do "Enviar", aqui NAO pula quem ja' recebeu: cobrar e' justamente
// insistir com quem ja' recebeu a fatura e nao pagou. O que se pula e' quem nao
// deve mais nada.
async function fatLoteCobrar() {
  if (!podeOuAvisa('faturar.cobrar')) return;
  const alvo = _fatSelecionadas();
  if (!alvo.length) return;
  const hoje = _fatHojeIso();
  const vencidas = alvo.filter(f => f.vencimento && String(f.vencimento).slice(0, 10) < hoje).length;
  const aVencer = alvo.length - vencidas;
  const semDoc = alvo.filter(f => !f.fatura_pdf_path).length;
  const jaCobradas = alvo.filter(f => Number(f.cobrancas || 0) > 0).length;

  if (!confirm(
      `Enviar COBRANÇA de ${alvo.length} fatura(s) ao cliente?\n\n` +
      `${vencidas} vencida(s)` + (aVencer ? ` e ${aVencer} ainda a vencer (vai como lembrete)` : "") + `.\n` +
      (jaCobradas ? `${jaCobradas} já receberam cobrança antes.\n` : "") +
      (semDoc ? `${semDoc} sem fatura em PDF serão puladas.\n` : "") +
      `\nIsto manda mensagem de verdade para os clientes.`)) return;

  _fatProgAbrir("📣 Enviando cobranças", alvo.length);
  const naFila = [];
  for (const f of alvo) {
    if (!f.fatura_pdf_path) { _fatProgPasso(f.cliente_nome || "", "pulou", "sem fatura em PDF"); continue; }
    const recebido = await _fatRecebidoDa(f.id);
    if (recebido + 0.005 >= _fatLiquido(f)) {
      _fatProgPasso(f.cliente_nome || "", "pulou", "já está paga");
      continue;
    }
    const { error } = await sb.from("oct_faturas").update({
      envio_canais: "ambos", envio_tipo: "cobranca",
      envio_pedido_em: new Date().toISOString(), envio_erro: null,
    }).eq("id", f.id);
    if (error) {
      _fatProgPasso(f.cliente_nome || "", "erro",
        /envio_tipo|column/i.test(error.message || "") ? "falta rodar SQL-COBRANCA.sql" : error.message);
      continue;
    }
    naFila.push({ id: f.id, nome: f.cliente_nome || "", antes: Number(f.cobrancas || 0) });
  }
  if (!naFila.length) { _fatProgFim(); return; }

  _fatProgAgora(`Aguardando o posto enviar ${naFila.length}...`);
  const pend = new Map(naFila.map(x => [x.id, x]));
  for (let volta = 0; volta < 60 && pend.size; volta++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data } = await sb.from("oct_faturas")
      .select("id,cobrancas,cobrada_em,envio_pedido_em,envio_erro").in("id", [...pend.keys()]);
    (data || []).forEach(f => {
      const x = pend.get(f.id);
      if (!x) return;
      if (Number(f.cobrancas || 0) > x.antes) {
        _fatProgPasso(x.nome, "ok", "cobrança nº " + f.cobrancas);
        pend.delete(f.id);
      } else if (!f.envio_pedido_em && f.envio_erro) {
        _fatProgPasso(x.nome, "erro", f.envio_erro);
        pend.delete(f.id);
      }
    });
  }
  pend.forEach(x => _fatProgPasso(x.nome, "erro", "não voltou a tempo (o posto pode estar desligado)"));
  _fatProgFim();
}

// ---------- LOTE: enviar ----------
async function fatLoteEnviar() {
  if (!podeOuAvisa('faturar.enviar')) return;
  const alvo = _fatSelecionadas();
  if (!alvo.length) return;
  const jaEnviadas = alvo.filter(f => f.enviada_em).length;
  const semDoc = alvo.filter(f => !f.fatura_pdf_path).length;
  if (!confirm(
      `Enviar ${alvo.length} fatura(s) AO CLIENTE por e-mail e WhatsApp?\n\n` +
      (jaEnviadas ? `${jaEnviadas} já foram enviadas antes e serão PULADAS.\n` : "") +
      (semDoc ? `${semDoc} ainda estão sem a fatura em PDF e serão puladas.\n` : "") +
      `\nIsto manda mensagem de verdade para os clientes.`)) return;
  _fatProgAbrir("📤 Enviando faturas", alvo.length);

  const naFila = [];
  for (const f of alvo) {
    if (f.enviada_em) { _fatProgPasso(f.cliente_nome || "", "pulou", "já enviada"); continue; }
    if (!f.fatura_pdf_path) { _fatProgPasso(f.cliente_nome || "", "pulou", "sem fatura em PDF"); continue; }
    const { error } = await sb.from("oct_faturas").update({
      envio_canais: "ambos", envio_tipo: "fatura",
      envio_pedido_em: new Date().toISOString(), envio_erro: null,
    }).eq("id", f.id);
    if (error) { _fatProgPasso(f.cliente_nome || "", "erro", error.message); continue; }
    naFila.push({ id: f.id, nome: f.cliente_nome || "" });
  }
  if (!naFila.length) { _fatProgFim(); return; }

  _fatProgAgora(`Aguardando o posto enviar ${naFila.length}...`);
  const pendentes = new Map(naFila.map(x => [x.id, x.nome]));
  for (let volta = 0; volta < 60 && pendentes.size; volta++) {
    await new Promise(r => setTimeout(r, 3000));
    const { data } = await sb.from("oct_faturas")
      .select("id,enviada_em,enviada_por,envio_pedido_em,envio_erro").in("id", [...pendentes.keys()]);
    (data || []).forEach(f => {
      if (f.enviada_em) {
        _fatProgPasso(pendentes.get(f.id), "ok", "por " + (f.enviada_por || ""));
        pendentes.delete(f.id);
      } else if (!f.envio_pedido_em && f.envio_erro) {
        _fatProgPasso(pendentes.get(f.id), "erro", f.envio_erro);
        pendentes.delete(f.id);
      }
    });
  }
  pendentes.forEach(nome => _fatProgPasso(nome, "erro", "não voltou a tempo (o posto pode estar desligado)"));
  _fatProgFim();
}

// STATUS do ciclo da fatura: gerada -> NF-e -> boleto -> enviada.
// Nao e' um campo guardado: e' lido do que existe. Se o boleto for cancelado no
// banco ou o XML trocado, a etiqueta acompanha sem ninguem ter de "corrigir o
// status" na mao.
function _fatStatusCel(f, bol) {
  const temNf  = !!f.nfe_chave;
  const temBol = !!(bol && ["registrado", "liquidado"].includes(bol.status));
  const env    = !!f.enviada_em;
  const sel = (ok, txt, tit) => `<span title="${tit}" style="display:inline-block;padding:1px 5px;` +
    `border-radius:4px;font-size:9.5px;font-weight:700;margin-right:3px;` +
    (ok ? "background:#14532d;color:#86efac" : "background:#1f2430;color:#5b6474") + `">${txt}</span>`;

  let rot, cor;
  if (env)                   { rot = "Enviada " + _fatData(f.enviada_em); cor = "#4ade80"; }
  else if (temNf && temBol)  { rot = "Pronta p/ enviar";                  cor = "#60a5fa"; }
  else if (temBol)           { rot = "Falta a NF-e";                      cor = "#f0b45c"; }
  else if (temNf)            { rot = "Falta o boleto";                    cor = "#f0b45c"; }
  else                       { rot = "Sem NF-e nem boleto";               cor = "#8b93a3"; }
  const cob = Number(f.cobrancas || 0)
    ? `<div style="font-size:9.5px;color:#f0b45c" title="Última em ${_fatData(f.cobrada_em)}">📣 ${f.cobrancas} cobrança(s)</div>` : "";
  const erro = f.envio_erro
    ? `<div style="font-size:9.5px;color:#f87171" title="${_fatEsc(f.envio_erro)}">⚠ última tentativa falhou</div>` : "";
  // FATURA, NOTA E BOLETO COM O MESMO VALOR (regra do Ronan, 17/11/2026): a divergência aparece na lista
  let difv = "";
  if (f.status === "aberta") {
    const liq = _fatLiquido(f), partes = [];
    if (bol && ["pendente", "registrado"].includes(bol.status) && bol.valor != null && Math.abs(Number(bol.valor) - liq) >= 0.01) partes.push("boleto R$ " + _fatMoney(bol.valor));
    if (f.nfe_chave && f.nfe_valor != null && Math.abs(Number(f.nfe_valor) - liq) >= 0.01) partes.push("NF-e R$ " + _fatMoney(f.nfe_valor));
    if (partes.length) difv = `<div style="font-size:10px;font-weight:700;color:#fecaca;background:#7f1d1d;border-radius:4px;padding:1px 6px;margin-top:3px;display:inline-block" title="Fatura, nota e boleto têm de ter o mesmo valor — o envio é recusado até acertar">⚠ valores diferentes: fatura R$ ${_fatMoney(liq)} · ${partes.join(" · ")}</div>`;
  }
  // ENVIO AUTOMATICO esperando documento (03/10/2026): o nucleo so' manda quando o que
  // foi marcado no cadastro estiver pronto -- a NF-e marcada espera ser anexada
  let auto = "";
  if (f.auto_enviar && !env) {
    const docs = f.envio_docs || [], faltam = [];
    if (docs.includes("nf") && !(f.nfe_xml_path || f.nfe_pdf_path)) faltam.push("NF-e — anexe pelo 📎 NF-e");
    if (docs.includes("boleto") && !temBol) faltam.push("boleto");
    if (docs.includes("fatura") && !f.fatura_pdf_path) faltam.push("PDF da fatura");
    auto = `<div style="font-size:9.5px;color:#93c5fd" title="Envio automático: vai sozinho (${_fatEsc(docs.join(", "))}) assim que tudo estiver pronto">🤖 ${faltam.length ? "aguardando " + faltam.join(", ") : "enviando..."}</div>`;
  }
  return sel(temNf, "NF", "NF-e anexada à fatura") +
         sel(temBol, "BOL", temBol ? "Boleto " + _fatEsc(bol.nosso_numero || "") + " registrado" : "Sem boleto registrado") +
         sel(env, "ENV", env ? "Enviada por " + _fatEsc(f.enviada_por || "—") : "Ainda não enviada ao cliente") +
         `<div style="font-size:10px;color:${cor};margin-top:2px">${rot}</div>` + difv + _fatBolSituacao(f, bol) + auto + cob + erro;
}

// PAGO OU NAO: a situacao que o BANCO confirmou (consulta do Sicoob de hora em
// hora; boleto pago vira recebimento e a fatura fecha sozinha -- gatilho do
// SQL-BOLETO-BAIXA-FATURA). Vencido conta a partir do dia util: vencimento em
// sabado/domingo/feriado so' vence no proximo dia util, sem encargo.
function _fatBolSituacao(f, bol) {
  if (!bol || !bol.situacao) return "";
  const chip = (txt, fundo, cor, tit) => `<div title="${_fatEsc(tit || "")}" style="display:inline-block;margin-top:3px;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;background:${fundo};color:${cor}">${txt}</div>`;
  const conf = bol.consultado_em ? "Conferido no banco em " + new Date(bol.consultado_em).toLocaleString("pt-BR") : "Ainda não conferido no banco";
  const nn = "Boleto " + (bol.nosso_numero || "") + ". ";
  const dias = n => n + " dia" + (Number(n) === 1 ? "" : "s");
  if (bol.status === "liquidado" && f.status === "aberta") {
    // boleto pago, fatura ainda em aberto pela diferença (02/11/2026): "Pago em dia" em verde dizia que estava tudo pago
    return chip("Boleto de " + _fatMoney(bol.valor) + " pago " + _fatData(bol.pago_em || bol.credito_em) + " · falta " + _fatMoney(_fatSaldoAberto(f)),
                "#422006", "#fcd34d", nn + "O boleto foi pago, mas a fatura ficou com saldo em aberto (valor da fatura maior que o do boleto). " + conf);
  }
  if (bol.status === "liquidado") {
    const dif = bol.valor_pago != null ? Number(bol.valor_pago) - Number(bol.valor) : 0;
    const extra = dif > 0.009 ? " · +" + _fatMoney(dif) + " juros" : "";
    if (bol.situacao === "PAGO EM DIA") return chip("✔ Pago em dia " + _fatData(bol.pago_em) + extra, "#14532d", "#86efac", nn + conf);
    if (bol.situacao === "PAGO COM ATRASO") return chip("✔ Pago com " + dias(bol.dias_atraso) + " de atraso · " + _fatData(bol.pago_em) + extra, "#422006", "#fcd34d", nn + conf);
    return chip("✔ Pago · crédito " + _fatData(bol.credito_em), "#14532d", "#86efac", nn + "Data do pagamento ainda não confirmada pelo banco (só o crédito no extrato). " + conf);
  }
  if (bol.status === "cancelado") return chip("Boleto cancelado", "#1f2430", "#8b93a3", nn + conf);
  if (bol.status !== "registrado") return "";
  if (f.status === "liquidada") {
    return chip("⚠ Boleto " + _fatEsc(bol.nosso_numero || "") + " ainda aberto no banco", "#422006", "#fcd34d",
                "A fatura já foi recebida por outro meio, mas o boleto segue em aberto no Sicoob: peça a baixa para o cliente não pagar em dobro. " + conf);
  }
  if (bol.situacao === "VENCIDO") return chip("✖ Vencido há " + dias(bol.dias_vencido), "#450a0a", "#fca5a5", nn + "Venceu em " + _fatData(bol.vence_ate) + ". " + conf);
  if (bol.situacao === "VENCE HOJE") return chip("⏰ Vence hoje", "#422006", "#fcd34d", nn + conf);
  return chip("Vence " + _fatData(bol.vence_ate || bol.vencimento), "#172033", "#93c5fd", nn + conf);
}

function _fatResumoBoletos(faturas, bolPorFat, status) {
  if (status !== "aberta") return "";
  const g = { VENCIDO: [0, 0], "VENCE HOJE": [0, 0], "A VENCER": [0, 0] };
  let semBol = 0;
  faturas.forEach(f => {
    const b = bolPorFat[f.id];
    if (!b || b.status !== "registrado" || !g[b.situacao]) { if (!b || b.status !== "liquidado") semBol++; return; }
    g[b.situacao][0]++; g[b.situacao][1] += Number(b.valor || 0);
  });
  const item = (rot, [n, v], cor) => n ? `<span style="color:${cor};font-weight:700">${n} ${rot}</span> <span style="color:#9aa">(${_fatBRL(v)})</span>` : "";
  const partes = [item("vencido(s)", g.VENCIDO, "#fca5a5"), item("vence(m) hoje", g["VENCE HOJE"], "#fcd34d"),
                  item("a vencer", g["A VENCER"], "#93c5fd")].filter(Boolean);
  if (!partes.length) return "";
  return `<div style="padding:8px 14px;font-size:12px;border-bottom:1px solid #2a2d3e;background:#101420">🏦 Boletos em aberto: ${partes.join(" · ")}
    <span style="color:#6b7688;font-size:11px"> — situação conferida no Sicoob de hora em hora; boleto pago baixa a fatura sozinho</span></div>`;
}

// o numero grande e' o que se cobra; o bruto so' aparece quando ha' abatimento,
// senao a coluna viraria duas linhas em toda fatura sem desconto
// SALDO de fatura em aberto com pagamento parcial (02/11/2026, Ronan viu a Degraus "duplicada": a fatura 6 reaberta só
// pelos R$ 33,53 aparecia com 7.663,85 no Valor e no Total). Em aberto, Valor/Total/seleção/ordenação usam o que FALTA.
window._fatRecebidos = window._fatRecebidos || {};
function _fatSaldoAberto(f) {
  const liq = _fatLiquido(f);
  return f.status === "aberta" ? +(liq - Number(window._fatRecebidos[f.id] || 0)).toFixed(2) : liq;
}
// multa e juros de HOJE da fatura em aberto vencida (cadastro do cliente / Parâmetros › Cobrança)
function _fatEncargosHoje(f) {
  const tl = window._fatTaxasLista;
  if (!tl || f.status !== "aberta") return null;
  const tx = fatTaxasCliente(tl.posto, (tl.cli || {})[f.cliente_id]);
  const e = fatEncargos(_fatSaldoAberto(f), f.vencimento, _fatHojeIso(), tx);
  return e.total > 0 ? { e, tx } : null;
}
function _fatValorCel(f) {
  const liq = _fatLiquido(f);
  const d = Number(f.desconto || 0), a = Number(f.acrescimo || 0);
  const rec = f.status === "aberta" ? Number(window._fatRecebidos[f.id] || 0) : 0;
  if (rec > 0.004) {
    return `<b>${_fatMoney(_fatSaldoAberto(f))}</b><br><span style="font-size:10px;color:#6b7688" title="Valor da fatura ${_fatMoney(liq)} − já recebido ${_fatMoney(rec)}">de ${_fatMoney(liq)}</span>`;
  }
  if (!d && !a) return _fatMoney(liq);
  const det = (d ? `<span style="color:#4ade80">-${_fatMoney(d)}</span>` : "") +
              (a ? `<span style="color:#f0b45c"> +${_fatMoney(a)}</span>` : "");
  return `${_fatMoney(liq)}<br><span style="font-size:10px;color:#6b7688">${_fatMoney(f.valor)} ${det}</span>`;
}

// o que ja' esta' arquivado na nuvem desta fatura. Enquanto o campo estiver
// vazio o documento so' existe no disco do posto -- que e' exatamente o que
// estamos deixando de aceitar.
function _fatDocsCol(f) {
  const ic = [];
  if (f.nfe_xml_path) ic.push(`<span title="XML da NF-e ${_fatEsc(f.nfe_numero || "")}" style="cursor:pointer" onclick="fatVerDoc('${_fatEsc(f.nfe_xml_path)}')">🧾</span>`);
  if (f.nfe_pdf_path) ic.push(`<span title="DANFE em PDF" style="cursor:pointer" onclick="fatVerDoc('${_fatEsc(f.nfe_pdf_path)}')">📄</span>`);
  if (f.boleto_pdf_path) ic.push(`<span title="Boleto" style="cursor:pointer" onclick="fatVerDoc('${_fatEsc(f.boleto_pdf_path)}')">🏦</span>`);
  if (f.fatura_pdf_path) ic.push(`<span title="Fatura detalhada" style="cursor:pointer" onclick="fatVerDoc('${_fatEsc(f.fatura_pdf_path)}')">📑</span>`);
  return ic.length ? ic.join(" ") : '<span style="color:#4a5160">—</span>';
}

// Uma fatura por linha, com boleto e recebido JÁ juntos: antes o recebido/saldo
// era uma ida ao banco por fatura (77 idas) e chegava linha a linha.
async function _fatPorLotes(ids, fn) {
  const out = [];
  for (let i = 0; i < ids.length; i += 150) {          // 150 ids por ida: a URL tem limite
    const r = await fn(ids.slice(i, i + 150));
    if (r.error) return { data: out, error: r.error };
    out.push(...(r.data || []));
  }
  return { data: out, error: null };
}
async function _fatBuscarFaturas(status) {
  const eid = window._fatEid;
  const { data, error } = await _fatTodas(() => sb.from("oct_faturas").select("*")
    .eq("empresa_id", eid).eq("status", status).order("emissao", { ascending: false }).order("id"));
  if (error) return { error };
  const faturas = data || [];
  const ids = faturas.map(x => x.id);
  const bolPorFat = {}, recebidos = {}, recPor = {}, ondePor = {};
  if (ids.length) {
    // um boleto por fatura: lê a VIEW de situação (pago em dia / atraso / vencido),
    // que o banco calcula com a data de hoje. Fatura com mais de um boleto (o 2º
    // emitido para corrigir valor, ex. Bread Life 13) mostra o que interessa:
    // pago > registrado > resto. A view foi criada antes de consultado_em
    // existir (b.* congela as colunas): o horário da conferência vem da tabela.
    const campos = "fatura_id,nosso_numero,status,valor,valor_pago,vencimento,vence_ate,pago_em,credito_em,situacao,dias_vencido,dias_atraso";
    try {
      let r = await _fatPorLotes(ids, l => sb.from("oct_boletos_situacao").select(campos).in("fatura_id", l));
      if (r.error) r = await _fatPorLotes(ids, l => sb.from("oct_boletos").select("fatura_id,nosso_numero,status").in("fatura_id", l));
      else {
        const c = await _fatPorLotes(ids, l => sb.from("oct_boletos").select("nosso_numero,consultado_em").in("fatura_id", l));
        const quando = {};
        (c.data || []).forEach(x => { quando[x.nosso_numero] = x.consultado_em; });
        (r.data || []).forEach(x => { x.consultado_em = quando[x.nosso_numero] || null; });
      }
      const peso = { liquidado: 0, registrado: 1, pendente: 2, erro: 3, cancelado: 4 };
      (r.data || []).forEach(bo => {
        const atual = bolPorFat[bo.fatura_id];
        const pb = peso[bo.status] ?? 5, pa = atual ? (peso[atual.status] ?? 5) : 99;
        if (!atual || pb < pa || (pb === pa && String(bo.vencimento || "") > String(atual.vencimento || ""))) bolPorFat[bo.fatura_id] = bo;
      });
    } catch (e) { /* tabela de boletos pode não existir */ }
    try {
      const rr = await _fatPorLotes(ids, l => _fatTodas(() => sb.from("oct_recebimentos_titulo")
        .select("id,fatura_id,valor,autor,data_recebimento,origem,forma,conta_id,turno_id").in("fatura_id", l).order("id")));
      await _fatOndePreparar(rr.data || []);
      (rr.data || []).forEach(x => {
        recebidos[x.fatura_id] = (recebidos[x.fatura_id] || 0) + Number(x.valor || 0);
        (ondePor[x.fatura_id] = ondePor[x.fatura_id] || []).push(x);
        const u = recPor[x.fatura_id];   // vale o último recebimento (data, depois ordem de lançamento)
        if (!u || String(x.data_recebimento || "") >= u.data) recPor[x.fatura_id] = { data: String(x.data_recebimento || ""), autor: x.autor || "" };
      });
    } catch (e) { /* tabela de recebimentos pode não existir */ }
  }
  // parcela: o número da fatura original aparece junto ("39/2", como o TecnoX)
  const origNum = {};
  const origIds = [...new Set(faturas.map(f => f.parcela_de).filter(Boolean))];
  if (origIds.length) {
    const ro = await _fatPorLotes(origIds, l => sb.from("oct_faturas").select("id,numero").in("id", l));
    (ro.data || []).forEach(o => { origNum[o.id] = o.numero; });
  }
  faturas.forEach(f => { if (f.parcela_de) f._origNum = origNum[f.parcela_de]; });
  const diretos = status === "liquidada" ? await _fatTitulosDiretos(eid) : [];
  // MULTA E JUROS (02/11/2026): taxas do posto + as do cadastro de quem tem fatura vencida (a coluna mostra o de hoje)
  let taxas = null;
  if (status === "aberta") {
    taxas = { posto: await fatTaxasPosto(eid), cli: {} };
    const hoje = _fatHojeIso();
    const cids = [...new Set(faturas.filter(f => f.cliente_id && String(f.vencimento || "9999").slice(0, 10) < hoje).map(f => f.cliente_id))];
    if (cids.length) {
      try {
        const rp = await _fatPorLotes(cids, l => sb.from("oct_pessoas").select("id,multa_atraso_pct,juros_atraso_mes_pct").in("id", l));
        (rp.data || []).forEach(p => { taxas.cli[p.id] = p; });
      } catch (e) { /* colunas novas ainda não criadas: padrão do posto */ }
    }
  }
  return { faturas, bolPorFat, recebidos, recPor, ondePor, diretos, taxas };
}

// TÍTULOS RECEBIDOS DIRETO (23/10/2026, Ronan: "se recebeu ele tem que aparecer em faturas liquidadas"): título quitado
// SEM fatura — recebido no Faturar (💰 no título), no PDV ou no F.Caixa — fica status "pago" e sem fatura_id, e não
// aparecia em lugar nenhum das faturas (caso Fazenda São Sebastião, cupom 1509, 19/10). Agora aparece num quadro próprio
// na aba Faturas Liquidadas, com o valor da nota, o desconto, o que entrou, onde caiu e quem recebeu.
async function _fatTitulosDiretos(eid) {
  try {
    const r = await _fatTodas(() => sb.from("oct_pdv_notas_prazo")
      .select("id,cliente_id,cliente_nome,numero_nfe,valor,valor_original,registrado_em,criado_em,pago_em,forma_nome,status,observacao,vencimento,conferido,conferido_por,conferido_em")
      .eq("empresa_id", eid).eq("status", "pago").is("fatura_id", null)
      .order("pago_em", { ascending: false }).order("id"));
    if (r.error) return [];
    const tits = r.data || [];
    const rec = tits.length ? await _fatPorLotes(tits.map(t => t.id),
      l => sb.from("oct_recebimentos_titulo").select("*").in("nota_prazo_id", l)) : { data: [] };
    const porTit = {};
    (rec.data || []).forEach(b => (porTit[b.nota_prazo_id] = porTit[b.nota_prazo_id] || []).push(b));
    await _fatOndePreparar(rec.data || []);
    tits.forEach(t => {
      const bs = (porTit[t.id] || []).sort((a, b) => String(a.data_recebimento || "").localeCompare(String(b.data_recebimento || "")));
      t._recs = bs;
      t._desc = bs.reduce((s, b) => s + Number(b.desconto || 0), 0);
      t._juros = bs.reduce((s, b) => s + Number(b.juros || 0), 0);
      // o que ENTROU = baixa − desconto + acréscimo (a baixa abate do saldo: recebido + desconto − acréscimo)
      t._entrou = bs.reduce((s, b) => s + Number(b.valor || 0) - Number(b.desconto || 0) + Number(b.juros || 0), 0);
      t._pagoDia = bs.length ? bs[bs.length - 1].data_recebimento : _fatIsoLocal(t.pago_em);
      t._nota = t.valor_original != null ? Number(t.valor_original) : bs.reduce((s, b) => s + Number(b.valor || 0), 0);
    });
    return tits;
  } catch (e) { return []; }
}
function _fatDiretosVisiveis() {
  const F = window._fatF || _fatFVazio();
  const termo = _fatNorm(F.busca || "").trim();
  const entre = (v, de, ate) => (!de || (v && v >= de)) && (!ate || (v && v <= ate));
  const comTecnox = !!window._fatDiretosTecnox;
  return (window._fatDiretos || []).filter(t => {
    if (!comTecnox && !(t._recs || []).length) return false;   // quitado pelo TecnoX (sem baixa no Octano): só no botão
    if (termo && !_fatNorm((t.cliente_nome || "") + " " + (t.numero_nfe || "") + " " + (_fatCod(t.cliente_id) ?? "")).includes(termo)) return false;
    if (F.cli && t.cliente_id !== F.cli) return false;
    if (F.func && !_fatEhFunc(t.cliente_id)) return false;
    if (!entre(_fatIsoLocal(t.registrado_em || t.criado_em), F.de, F.ate)) return false;
    if (!entre(t._pagoDia ? String(t._pagoDia).slice(0, 10) : null, F.lde, F.late)) return false;
    if (window._fatEsconderConf && t.conferido) return false;
    return true;
  });
}
// As linhas entram NA TABELA das faturas liquidadas, no fim, depois de uma faixa própria (v67, 23/10/2026: o quadro
// separado ficava EMBAIXO da tabela e a janela do Faturar tem altura fixa — ele saía cortado e a Fazenda São Sebastião
// "não aparecia"). Mesmas colunas da fatura; mostrar/esconder pelos filtros é o _fatDiretosAplicar (data-tid).
function _fatDiretoLinha(t) {
  const temRec = (t._recs || []).length > 0;
  const quem = [...new Set((t._recs || []).map(b => b.autor).filter(Boolean))].join(", ");
  const formas = [...new Set((t._recs || []).map(b => b.forma).filter(Boolean))].join(" + ");
  const venc = t.vencimento ? String(t.vencimento).slice(0, 10) : "";
  return `<tr data-tid="${t.id}" class="fat-dir${t.conferido ? " fat-conf-ok" : ""}">
    <td class="fat-td" style="text-align:center">${_fatConfCel("t", t)}</td>
    <td class="fat-td"><span class="fat-dir-tag" title="Título recebido direto, sem fatura">título</span></td>
    <td class="fat-td">${_fatCodHtml(t.cliente_id)}${_fatEsc(t.cliente_nome) || "—"}</td>
    <td class="fat-td">${_fatData(t.registrado_em || t.criado_em)}</td>
    <td class="fat-td">${venc ? _fatData(venc) : "—"}</td>
    <td class="fat-td" style="color:#4ade80">${_fatData(t._pagoDia) || "—"}</td>
    <td class="fat-td" style="text-align:center"><span style="color:#4a5160">—</span></td>
    <td class="fat-td fat-r">${_fatMoney(t._nota)}${t._desc > 0.004 ? `<div style="font-size:0.7rem;color:#f59e0b" title="Desconto dado no recebimento">desc. −${_fatMoney(t._desc)}</div>` : ""}</td>
    <td class="fat-td">${temRec ? `<span style="color:#4ade80">${_fatBRL(t._entrou)}</span>${formas ? `<div style="font-size:0.7rem;color:#9aa">${_fatEsc(formas)}</div>` : ""}`
      : `<span style="color:#9aa" title="${_fatEsc(t.observacao || "Quitado sem recebimento lançado no Octano")}">pago no TecnoX</span>`}</td>
    <td class="fat-td">${temRec ? '<span style="color:#4ade80">✔ Recebido direto</span>' : '<span style="color:#9aa">Baixado no TecnoX</span>'}</td>
    <td class="fat-td" style="text-align:center">${_fatEsc(String(t.numero_nfe || "—"))}</td>
    <td class="fat-td" style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${_fatEsc(quem)}">${_fatEsc(quem) || "—"}</td>
    <td class="fat-td" style="font-size:0.78rem;white-space:nowrap">${temRec ? _fatOndeCel(t._recs) : '<span style="color:#4a5160">—</span>'}</td>
    <td class="fat-td"><span style="color:#4a5160">—</span></td>
    <td class="fat-td" style="white-space:nowrap"><button class="fat-abtn" style="background:#1d4ed8" onclick="fatVerTituloDireto('${t.id}')">👁 Ver</button>${temRec
      ? ` <button class="fat-abtn" style="background:#7f1d1d" onclick="fatExcluirTituloDireto('${t.id}')" title="Excluir o recebimento: o título volta para Títulos em Aberto, como estava antes da baixa">🗑 Excluir</button>` : ""}</td>
  </tr>`;
}
// chaves de ordenação do título recebido direto (as mesmas colunas da fatura)
const _FAT_ORD_DIR = {
  numero:     () => null,
  cliente:    t => t.cliente_nome || "",
  emissao:    t => _fatIsoLocal(t.registrado_em || t.criado_em),
  vencimento: t => String(t.vencimento || "").slice(0, 10),
  liquidacao: t => (t._pagoDia ? String(t._pagoDia).slice(0, 10) : ""),
  atraso:     () => null,
  valor:      t => t._nota,
  nf:         t => Number(t.numero_nfe || 0) || null,
  usuario:    t => [...new Set((t._recs || []).map(b => b.autor).filter(Boolean))].join(", "),
};
function fatDiretosTecnox() { window._fatDiretosTecnox = !window._fatDiretosTecnox; _fatAplicarBuscaF(); }

// ---------- CONFERÊNCIA DAS LIQUIDADAS (02/11/2026) ----------
// Ronan: "aqui tem que ter um checkbox, em todos para irmos marcando ao longo da conferência". Cada linha da aba
// Faturas Liquidadas (fatura ou título recebido direto) ganha a caixinha de CONFERIDO, gravada no banco
// (oct_faturas / oct_pdv_notas_prazo: conferido, conferido_por, conferido_em) — vale para todos e no dia seguinte.
// O rodapé conta conferidas × falta conferir; "Esconder conferidas" deixa na tela só o que falta.
function _fatConfCel(tipo, x) {
  const tit = x.conferido
    ? `Conferido${x.conferido_por ? " por " + x.conferido_por : ""}${x.conferido_em ? " em " + new Date(x.conferido_em).toLocaleString("pt-BR") : ""} — clique para desmarcar`
    : "Marcar como conferido";
  return `<input type="checkbox" id="fatc-${tipo}-${x.id}" ${x.conferido ? "checked" : ""} title="${_fatEsc(tit)}"
    onchange="fatConferir('${tipo}','${x.id}',this.checked)" style="width:16px;height:16px;cursor:pointer;accent-color:#16a34a">`;
}
async function fatConferir(tipo, id, marcado) {
  const cx = document.getElementById(`fatc-${tipo}-${id}`);
  if (!podeOuAvisa("faturar.receber_fatura")) { if (cx) cx.checked = !marcado; return; }
  let quem = null;
  try { const s = await getSession(); quem = (s && s.user && (s.user.email || s.user.id)) || null; } catch (e) { /* segue sem autor */ }
  const patch = { conferido: !!marcado, conferido_por: marcado ? quem : null, conferido_em: marcado ? new Date().toISOString() : null };
  const { error } = await sb.from(tipo === "f" ? "oct_faturas" : "oct_pdv_notas_prazo").update(patch).eq("id", id);
  if (error) {
    if (cx) cx.checked = !marcado;
    alert("Não salvou a conferência: " + error.message);
    return;
  }
  const lista = tipo === "f" ? (window._fatFaturas || []) : (window._fatDiretos || []);
  const x = lista.find(r => r.id === id);
  if (x) Object.assign(x, patch);
  const tr = cx && cx.closest("tr");
  if (tr) tr.classList.toggle("fat-conf-ok", !!marcado);
  if (cx && x) cx.outerHTML = _fatConfCel(tipo, x);
  _fatAplicarBuscaF();
}
function fatEsconderConferidas() { window._fatEsconderConf = !window._fatEsconderConf; _fatAplicarBuscaF(); }
// rodapé da aba Liquidadas: quanto já foi conferido do que está na tela
function _fatConfSync(visF, visT) {
  const el = document.getElementById("fatf-confinfo");
  if (!el) return;
  const linhas = visF.map(f => ({ ok: !!f.conferido, v: _fatLiquido(f) })).concat(visT.map(t => ({ ok: !!t.conferido, v: Number(t._nota || 0) })));
  const ok = linhas.filter(l => l.ok), falta = linhas.filter(l => !l.ok);
  const soma = a => a.reduce((s, l) => s + l.v, 0);
  el.innerHTML = `☑ Conferidas: <b style="color:#4ade80">${ok.length}</b> (R$ ${_fatMoney(soma(ok))}) · falta conferir: <b style="color:#f59e0b">${falta.length}</b> (R$ ${_fatMoney(soma(falta))})`
    + ` <button class="fat-abtn" style="background:#334155;margin-left:6px" onclick="fatEsconderConferidas()">${window._fatEsconderConf ? "Mostrar as conferidas" : "Esconder as conferidas"}</button>`;
}
// mostra/esconde os títulos pelos filtros; devolve os visíveis (entram no resumo de cima)
function _fatDiretosAplicar() {
  if (window._fatAba !== "liquidadas") return [];
  const vis = _fatDiretosVisiveis(), ids = new Set(vis.map(t => t.id));
  document.querySelectorAll("tr[data-tid]").forEach(tr => { tr.style.display = ids.has(tr.dataset.tid) ? "" : "none"; });
  return vis;
}
// ---------- EXCLUIR O RECEBIMENTO DE UM TÍTULO RECEBIDO DIRETO (25/10/2026) ----------
// Ronan: "tem que dar opção de excluir em todas e voltar para o estado original antes da baixa". Mesmo caminho do
// "Excluir recebimento" do F.Caixa (fcTitExcluirOk): os recebimentos do título saem, o título volta para Títulos em
// Aberto com o saldo de antes da baixa, o dinheiro lançado no caixa do PDV diminui (ou sai) e o pagamento da
// maquininha/Pix volta a ficar sem par. O Livro financeiro tira sozinho o lançamento (oct_fin_sincronizar).
// TRAVAS: caixa do turno já conferido no F.Caixa, boleto pago no banco, recebimento conciliado com o extrato.
// A exclusão vem PRIMEIRO; se a volta do título falhar, os recebimentos são reinseridos.
// TRAVA DA CONCILIAÇÃO PELO PAGAMENTO (v78) — 01/12/2026, Ronan (Florestal, duas notas do mesmo cliente quitadas num Pix só
// de 161,92): "precisa então ter um único pix tanto no caixa como na conciliação bancária". Os recebimentos gravados na
// MESMA operação (mesmo instante, cliente, forma, data, conta, caixa e origem) são UM pagamento e têm UMA linha no livro, no
// id do primeiro (oct_fin_sincronizar). Para a trava: devolve, por recebimento, os ids de todos os do pagamento dele.
function _fatRecPagChave(x) {
  if (!x || x.boleto_id || x.pix_cobranca_id || x.cartao_cobranca_id || !x.criado_em) return null;
  return [x.criado_em, x.cliente_id || String(x.cliente_nome || "").trim(), x.forma || "", String(x.data_recebimento || "").slice(0, 10),
    x.conta_id != null ? Number(x.conta_id) : 0, x.turno_id || "", x.origem || ""].join("|");
}
async function _fatRecPagamentos(receb) {
  const mapa = {};
  (receb || []).forEach(r => { mapa[String(r.id)] = [String(r.id)]; });
  try {
    const inst = [...new Set((receb || []).filter(r => _fatRecPagChave(r)).map(r => r.criado_em))];
    if (!inst.length) return mapa;
    const q = await sb.from("oct_recebimentos_titulo")
      .select("id,empresa_id,criado_em,cliente_id,cliente_nome,forma,data_recebimento,conta_id,turno_id,origem,boleto_id,pix_cobranca_id,cartao_cobranca_id")
      .in("criado_em", inst);
    const todos = q.error ? [] : (q.data || []);
    (receb || []).forEach(r => {
      const k = _fatRecPagChave(r); if (!k) return;
      const g = todos.filter(x => x.empresa_id === r.empresa_id && _fatRecPagChave(x) === k).map(x => String(x.id));
      if (g.length > 1) mapa[String(r.id)] = g;
    });
  } catch (e) { /* sem a consulta: cada recebimento por si, como antes */ }
  return mapa;
}
async function _fatDirExcDados(id) {
  const n = await sb.from("oct_pdv_notas_prazo").select("*").eq("id", id).maybeSingle();
  if (n.error || !n.data) return { erro: "Título não encontrado. Atualize a tela." };
  const r = await sb.from("oct_recebimentos_titulo").select("*").eq("nota_prazo_id", id).order("data_recebimento");
  if (r.error) return { erro: "Não consegui ler os recebimentos do título: " + r.error.message };
  const receb = r.data || [];
  const conciliados = new Set();
  let turnos = [];
  if (receb.length) {
    try {
      const pags = await _fatRecPagamentos(receb);   // v78: a conciliação é do pagamento
      const q = await sb.from("oct_fin_lancamentos").select("origem_id")
        .eq("origem", "receb_titulo").eq("conciliado", true).in("origem_id", [...new Set([].concat(...Object.values(pags)))]);
      const concL = new Set((q.data || []).map(l => String(l.origem_id)));
      receb.forEach(x => { if ((pags[String(x.id)] || []).some(i => concL.has(i))) conciliados.add(String(x.id)); });
    } catch (e) { /* sem livro financeiro */ }
    const tids = [...new Set(receb.map(x => x.turno_id).filter(Boolean))];
    if (tids.length) {
      try { turnos = (await sb.from("oct_pdv_turnos").select("id,numero,conferido_em").in("id", tids)).data || []; }
      catch (e) { turnos = []; }
    }
  }
  return { nota: n.data, receb, conciliados, turnos };
}
function _fatDirExcTravas(d) {
  const t = [];
  if (!d.receb.length) t.push("Este título não tem recebimento lançado no Octano (foi baixado pelo TecnoX) — não há baixa para excluir aqui.");
  if (d.nota.fatura_id || d.nota.status === "faturado") t.push("O título já entrou numa <b>fatura</b>. Exclua a fatura antes.");
  else if (!["pago", "aberto"].includes(String(d.nota.status || ""))) t.push(`O título está como "${_fatEsc(d.nota.status)}" — não sei voltar daqui.`);
  if (d.receb.some(r => r.boleto_id)) t.push("Um recebimento veio do <b>boleto pago no banco</b> — o dinheiro entrou no banco e isso não se desfaz pelo Octano.");
  const conc = d.receb.filter(r => d.conciliados.has(String(r.id)));
  if (conc.length) t.push(`Recebimento já <b>conciliado com o extrato</b> no Livro financeiro:<br>${conc.map(_fatRecLinha).join("<br>")}<br>Desfaça a conciliação no Livro financeiro antes.`);
  const conf = d.turnos.filter(x => x.conferido_em);
  if (conf.length) t.push(`O caixa ${conf.map(x => "nº " + (x.numero ?? "?")).join(", ")}, onde o título foi recebido, já foi <b>conferido no F.Caixa</b>. Reabra o caixa lá (🔓) antes.`);
  return t;
}
async function fatExcluirTituloDireto(id) {
  if (!podeOuAvisa("faturar.excluir_fatura")) return;
  _fatModal(`<div style="padding:24px;color:#9aa">Conferindo o título...</div>`);
  const d = await _fatDirExcDados(id);
  if (d.erro) { _fatFechaModal(); alert(d.erro); return; }
  window._fatDirExc = { id, n: d.receb.length };
  const n = d.nota, travas = _fatDirExcTravas(d);
  const tot = d.receb.reduce((a, r) => a + _fatRecLiq(r), 0);
  const volta = _fatDirSaldoAntes(n, d.receb);
  const avisos = [];
  if (d.receb.some(r => r.turno_id && /dinheiro/i.test(String(r.forma || "")))) avisos.push("Recebido em <b>dinheiro no caixa do PDV</b>: o lançamento do caixa diminui junto (o esperado da gaveta muda).");
  if (d.receb.some(r => r.recebimento_id)) avisos.push("Um recebimento estava ligado a um pagamento da maquininha/Pix: esse pagamento volta a aparecer sem par na conferência.");
  const caixa = (cor, fundo, borda, html) =>
    `<div style="margin-top:10px;background:${fundo};border:1px solid ${borda};border-radius:8px;padding:10px 12px;font-size:0.8rem;color:${cor};line-height:1.45">${html}</div>`;
  const oQue = `O título <b>${_fatEsc(n.numero_nfe || "")}</b> de <b>${_fatEsc(n.cliente_nome || "")}</b> volta para <b>Títulos em Aberto</b>
    com <b>${_fatBRL(volta)}</b> a receber, como antes da baixa.<br>Recebimento(s) <b>excluído(s)</b> (${_fatBRL(tot)}):<br>${d.receb.map(_fatRecLinha).join("<br>")}`;
  _fatModal(`
    <div style="background:#13151f;color:#f87171;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🗑 Excluir o recebimento — título ${_fatEsc(n.numero_nfe || "")} · ${_fatEsc(n.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:16px 18px;color:#cdd6e0">
      ${travas.length ? `<div style="font-size:0.84rem;color:#fecaca">Este recebimento não pode ser excluído agora:</div>` : caixa("#cdd6e0", "#13151f", "#2a2d3e", oQue)}
      ${travas.map(t => caixa("#fecaca", "#2a1215", "#7f1d1d", "⛔ " + t)).join("")}
      ${travas.length ? "" : avisos.map(a => caixa("#f0c98a", "#2a2010", "#63501f", "⚠ " + a)).join("")}
      ${travas.length ? `<div style="display:flex;gap:8px;margin-top:14px"><button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Fechar</button></div>` : `
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:14px">Motivo <span style="color:#667">(obrigatório — fica no histórico do título)</span></label>
      <input id="fdx-motivo" placeholder="ex.: recebimento lançado no cliente errado / cliente não pagou"
        style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      <div id="fdx-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button id="fdx-ok" class="fat-btn" style="flex:2;background:#991b1b;border-color:#991b1b;color:#fff;font-weight:700"
          onclick="fatExcluirTituloDiretoOk('${id}')">🗑 Excluir — o título volta para Em Aberto</button>
      </div>`}
    </div>`);
  document.getElementById("fdx-motivo")?.focus();
}
// saldo do título ANTES das baixas: cada baixa abate r.valor (recebido + desconto − acréscimo). Título PAGO volta com a soma
// das baixas — o recebimento pelo PDV deixa o valor cheio no título pago (Engecity 2457: pago com valor 101,85), então somar
// em cima dobraria; título ainda em aberto (pago em parte) soma as baixas ao saldo. Mesma regra do F.Caixa (fcTitExcluirOk).
function _fatDirSaldoAntes(n, receb) {
  const baixas = receb.reduce((a, r) => a + Number(r.valor || 0), 0);
  return Math.round((n.status === "pago" ? baixas : Number(n.valor || 0) + baixas) * 100) / 100;
}
// dinheiro recebido no PDV entrou também como receita no caixa do turno (receber_titulo.js): acha esse lançamento
async function _fatDirCaixaDoRec(rec) {
  if (!rec.turno_id || !/dinheiro/i.test(String(rec.forma || ""))) return null;
  try {
    const q = await sb.from("oct_pdv_caixa").select("id,tipo,forma,valor,descricao").eq("turno_id", rec.turno_id);
    const nome = String(rec.cliente_nome || "").trim().toUpperCase();
    const quanto = Math.round(_fatRecLiq(rec) * 100) / 100;
    const cands = (q.data || []).filter(c => /receita/i.test(String(c.tipo || "")) &&
      /^recebimento de (t[ií]tulo|fatura)/i.test(String(c.descricao || "")) &&
      (!nome || String(c.descricao || "").toUpperCase().includes(nome)));
    return cands.find(c => Math.abs(Number(c.valor || 0) - quanto) < 0.005)
      || cands.filter(c => Number(c.valor || 0) >= quanto - 0.005).sort((a, b) => Number(a.valor) - Number(b.valor))[0] || null;
  } catch (e) { return null; }
}
async function fatExcluirTituloDiretoOk(id) {
  if (!podeOuAvisa("faturar.excluir_fatura")) return;
  const msg = document.getElementById("fdx-msg"), btn = document.getElementById("fdx-ok");
  const motivo = (document.getElementById("fdx-motivo")?.value || "").trim();
  const erro = t => { if (msg) { msg.style.color = "#f87171"; msg.textContent = t; } if (btn) btn.disabled = false; };
  if (!motivo) return erro("Escreva o motivo — fica registrado no título.");
  if (btn) btn.disabled = true;
  if (msg) { msg.style.color = "#9aa"; msg.textContent = "Excluindo..."; }
  // confere de novo: entre abrir a janela e confirmar, alguém pode ter conferido o caixa / faturado / recebido mais
  const d = await _fatDirExcDados(id);
  if (d.erro) return erro(d.erro);
  if (_fatDirExcTravas(d).length) return erro("Apareceu uma trava agora. Feche e abra de novo para ver.");
  if (d.receb.length !== (window._fatDirExc || {}).n) return erro("Os recebimentos do título mudaram enquanto a janela estava aberta. Feche e confira.");
  const n = d.nota, ids = d.receb.map(r => r.id);
  const caixas = [];
  for (const r of d.receb) { const c = await _fatDirCaixaDoRec(r); if (c) caixas.push({ c, r }); }
  const quem = await _fatUsuario();
  const quando = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const linha = `[${quando}] Recebimento excluído por ${quem} (Faturar): ${motivo}. ` +
    d.receb.map(r => `${_fatData(r.data_recebimento)} ${r.forma || ""} R$ ${_fatMoney(_fatRecLiq(r))}${r.autor ? " (" + r.autor + ")" : ""}`).join("; ") + ".";
  // 1) os recebimentos saem (confere que saíram: sem permissão o PostgREST não dá erro, só não apaga)
  const d1 = await sb.from("oct_recebimentos_titulo").delete().in("id", ids).select("id");
  const saiu = (d1.data || []).map(x => x.id);
  const devolve = async (txt) => {
    if (saiu.length) await sb.from("oct_recebimentos_titulo").insert(d.receb.filter(r => saiu.includes(r.id)));
    return erro(txt + " Os recebimentos foram mantidos; nada foi alterado.");
  };
  if (d1.error || saiu.length < ids.length) return devolve("Não consegui excluir " + (ids.length > 1 ? "todos os recebimentos" : "o recebimento") + (d1.error ? ": " + d1.error.message : " (sem permissão para apagar)") + ".");
  // 2) o título volta para em aberto com o saldo de antes da baixa
  const valor = _fatDirSaldoAntes(n, d.receb);
  const upd = { status: "aberto", pago_em: null, valor, observacao: (n.observacao ? n.observacao + " | " : "") + linha };
  const u = await sb.from("oct_pdv_notas_prazo").update(upd).eq("id", n.id).eq("status", n.status).select("id");
  if (u.error || !(u.data || []).length) return devolve("Não consegui devolver o título" + (u.error ? ": " + u.error.message : " (ele mudou)") + ".");
  // 3) dinheiro do PDV: o lançamento do caixa diminui (ou sai) — falha aqui só avisa
  const avisos = [];
  for (const { c, r } of caixas) {
    const novo = Math.round((Number(c.valor || 0) - _fatRecLiq(r)) * 100) / 100;
    const x = novo > 0.005
      ? await sb.from("oct_pdv_caixa").update({ valor: novo }).eq("id", c.id).select("id")
      : await sb.from("oct_pdv_caixa").delete().eq("id", c.id).select("id");
    if (x.error || !(x.data || []).length) avisos.push("o lançamento de dinheiro do caixa NÃO foi ajustado (" + (x.error ? x.error.message : "sem permissão") + ") — confira o esperado da gaveta no F.Caixa");
  }
  // 4) pagamento de maquininha/Pix volta a ficar sem par
  for (const r of d.receb) {
    if (r.recebimento_id) { try { await sb.from("oct_recebimentos").update({ conciliado: false }).eq("id", r.recebimento_id); } catch (e) { /* o painel mostra assim mesmo */ } }
  }
  _fatFechaModal();
  alert(`Recebimento excluído. O título ${n.numero_nfe || ""} voltou para Títulos em Aberto com ${_fatBRL(valor)} a receber.` +
    (avisos.length ? "\n\nAtenção: " + avisos.join("; ") + "." : ""));
  _fatRecarregar();
}

// a janela de detalhe do título procura na lista de títulos da tela (antes do 1º await): o recebido direto entra só
// nesse instante e a lista volta como estava (título pago não tem botão que procure de novo)
function fatVerTituloDireto(id) {
  const t = (window._fatDiretos || []).find(x => x.id === id); if (!t) return;
  const antes = window._fatTitulos;
  window._fatTitulos = [t];
  try { fatVerTitulo(id); } finally { window._fatTitulos = antes; }
}

// ---------- ONDE / COMO FOI RECEBIDO (20/10/2026) ----------
// Ronan: "se foi no retaguarda vai aparecer o banco (sicoob, pagbank, brasil....) se foi no pdv aparece recebido no caixa".
// Baixa sem conta (antes de 19/10 a tela não perguntava) mostra a conta PADRÃO PELA FORMA — a mesma regra que o livro
// financeiro usa (oct_fin_sincronizar: dinheiro → Caixa, cartão → PagBank, resto → Sicoob), em itálico.
window._fatTurnosNum = window._fatTurnosNum || {};
async function _fatOndePreparar(recs) {
  try { if (!window._fatContas || window._fatContas.eid !== window._fatEid) await _fatCarregarContas(null); } catch (e) { /* sem contas: mostra a forma */ }
  const falta = [...new Set((recs || []).map(r => r.turno_id).filter(t => t && !window._fatTurnosNum[t]))];
  if (!falta.length) return;
  try {
    const r = await _fatPorLotes(falta, l => sb.from("oct_pdv_turnos").select("id,numero,operador,aberto_em").in("id", l));
    (r.data || []).forEach(t => { window._fatTurnosNum[t.id] = t; });
  } catch (e) { /* sem o número do caixa: mostra só "Caixa (PDV)" */ }
}
function _fatOndeReceb(r) {
  const contas = (window._fatContas && window._fatContas.eid === window._fatEid) ? window._fatContas.lista : [];
  const porTipo = tp => contas.find(c => c.tipo === tp);
  const forma = String(r.forma || "");
  const org = String(r.origem || "").toLowerCase();
  if (r.turno_id || org === "pdv" || org === "fechamento") {
    const t = window._fatTurnosNum[r.turno_id] || null;
    const n = t && t.numero != null ? " nº " + t.numero : "";
    return { txt: "🏪 Caixa" + n, tit: `Recebido no caixa${n}${t && t.operador ? " (" + t.operador + ")" : ""}${org === "fechamento" ? ", lançado no F.Caixa" : ", no PDV"} · ${forma || "—"}` };
  }
  const c = r.conta_id != null ? contas.find(x => String(x.id) === String(r.conta_id)) : null;
  if (c) return { txt: "🏦 " + c.nome + (org === "boleto" ? " (boleto)" : ""), tit: `Conta informada na baixa · ${forma || "—"}${org ? " · " + org : ""}` };
  const f = forma.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const pad = /^dinheiro/.test(f) ? porTipo("caixa") : /^(cart|debito|credito)/.test(f) ? porTipo("pagbank") : porTipo("sicoob");
  if (org === "boleto") return { txt: "🏦 " + ((pad && pad.nome) || "Sicoob") + " (boleto)", tit: "Boleto pago no banco" };
  return { txt: "🏦 " + ((pad && pad.nome) || forma || "—"), pela_forma: true,
           tit: `Conta não informada na baixa — padrão pela forma (${forma || "—"}), a mesma que vai para a conciliação` };
}
function _fatOndeCel(lista) {
  const vistos = new Map();
  (lista || []).forEach(r => { const o = _fatOndeReceb(r); if (!vistos.has(o.txt)) vistos.set(o.txt, o); });
  if (!vistos.size) return '<span style="color:#4a5160">—</span>';
  return [...vistos.values()].map(o => `<span title="${_fatEsc(o.tit)}"${o.pela_forma ? ' style="font-style:italic;color:#9aa"' : ""}>${_fatEsc(o.txt)}</span>`).join("<br>");
}
// a aba que mostra cada status: lista que chega para OUTRA aba só é guardada
function _fatAbaDoStatus(status) { return status === "liquidada" ? "liquidadas" : "faturas"; }
function _fatListaCache(status) {
  const c = window._fatListas;
  return c && c.eid === window._fatEid ? (c[status] || null) : null;
}
function _fatGuardaLista(status, dados) {
  if (!window._fatListas || window._fatListas.eid !== window._fatEid) window._fatListas = { eid: window._fatEid };
  dados.ass = JSON.stringify([dados.faturas, dados.bolPorFat, dados.recebidos, dados.recPor, (dados.diretos || []).map(t => [t.id, t.pago_em, (t._recs || []).length])]);
  window._fatListas[status] = dados;
}
function _fatSaldoCel(f, rec) {
  const enc = _fatEncargosHoje(f);
  const encHtml = enc ? `<div style="font-size:0.72rem;color:#f87171;margin-top:2px" title="${_fatEsc(_fatEncargosTxt(enc.e, enc.tx))}">+ multa e juros hoje ${_fatBRL(enc.e.total)} → <b>${_fatBRL(_fatSaldoAberto(f) + enc.e.total)}</b></div>` : "";
  if (!(rec > 0)) return enc ? `<span style="color:#9aa">—</span>${encHtml}` : "—";
  const saldo = _fatLiquido(f) - rec;
  return `<span style="color:#4ade80">${_fatBRL(rec)}</span>` +
    (saldo > 0.005 ? ` <span style="color:#f59e0b">(falta ${_fatBRL(saldo)})</span>` : "") + encHtml;
}

async function fatListarFaturas(status) {
  const corpo = document.getElementById("fat-corpo");
  if (!corpo) return;
  const aba = _fatAbaDoStatus(status);
  const naAba = () => window._fatAba === aba && !!document.getElementById("fat-corpo");
  const guardada = _fatListaCache(status);
  let apaguei = false;
  if (naAba()) {
    if (guardada) _fatRenderFaturas(status, guardada);   // na hora, sem piscar
    else if (!corpo.querySelector(".fat-gridwrap")) corpo.innerHTML = "<p style='color:#888;padding:20px'>Carregando faturas...</p>";
    else { corpo.style.opacity = ".55"; apaguei = true; }   // a anterior fica, apagada, até a nova chegar
  }
  const eid = window._fatEid;
  const dados = await _fatBuscarFaturas(status);
  if (apaguei) corpo.style.opacity = "";
  if (window._fatEid !== eid) return;
  if (dados.error) {
    if (!guardada && naAba()) corpo.innerHTML = `<div style="padding:26px;text-align:center;color:#9aa">
      <p>A tabela de <strong>faturas</strong> ainda não existe.</p>
      <p style="color:#666;font-size:0.85rem">Rode a migração SQL (oct_faturas) no Supabase para ativar o faturamento. A aba "Títulos em Aberto" já funciona.</p></div>`;
    return;
  }
  const antes = guardada && guardada.ass;
  _fatGuardaLista(status, dados);
  if (!naAba()) return;                                // trocou de aba enquanto lia: só guarda
  if (!guardada || antes !== dados.ass) _fatRenderFaturas(status, dados, true);
}

function _fatRenderFaturas(status, dados, manterRolagem) {
  const corpo = document.getElementById("fat-corpo");
  if (!corpo) return;
  const rolagem = manterRolagem ? (corpo.querySelector(".fat-gridwrap")?.scrollTop || 0) : 0;
  window._fatRecebidos = dados.recebidos || {};          // antes de ordenar: em aberto o Valor é o saldo
  window._fatTaxasLista = status === "aberta" ? (dados.taxas || null) : null;
  dados.faturas.forEach(f => _fatAnotar(f, status, dados.recPor, (dados.bolPorFat || {})[f.id]));
  const faturas = _fatOrdenar(dados.faturas, window._fatOrdF, _FAT_ORD_F);
  window._fatFaturas = faturas;
  // a seleção vale para a lista que está na tela: ids de outra aba viram lixo
  const idsAqui = new Set(faturas.map(x => x.id));
  [..._fatSelF()].forEach(id => { if (!idsAqui.has(id)) _fatSelF().delete(id); });
  const bolPorFat = dados.bolPorFat || {}, rec = dados.recebidos || {}, onde = dados.ondePor || {};
  window._fatBolPorFat = bolPorFat;
  if (status === "liquidada") window._fatDiretos = dados.diretos || [];   // antes das linhas: entram na mesma tabela
  const linhaF = fatr => `<tr data-fid="${fatr.id}" data-busca="${_fatEsc(_fatNorm((fatr.cliente_nome || "") + " " + (fatr.numero ?? "")))}"${status === "liquidada" && fatr.conferido ? ' class="fat-conf-ok"' : ""}>
    <td class="fat-td" style="text-align:center">${status === "liquidada" ? _fatConfCel("f", fatr) : `<input type="checkbox" id="fatf-chk-${fatr.id}"
      ${_fatSelF().has(fatr.id) ? "checked" : ""} onchange="fatToggleF('${fatr.id}')">`}</td>
    <td class="fat-td">${fatr.numero ?? "—"}${fatr.parcela_de ? ` <span class="fat-parc" title="Parcela ${fatr.parcela_num} de ${fatr.parcela_total} da fatura ${fatr._origNum ?? ""}">${fatr._origNum ?? "?"}/${fatr.parcela_num}</span>` : ""}${fatr.auto_gerada ? ` <span title="Gerada pelo fechamento automático" style="font-size:0.85em">🤖</span>` : ""}${fatr.auto_erro ? ` <span title="${_fatEsc(fatr.auto_erro)}" style="color:#f0b45c;cursor:help">⚠</span>` : ""}</td>
    <td class="fat-td">${_fatCodHtml(fatr.cliente_id)}${_fatEsc(fatr.cliente_nome) || "—"}</td>
    <td class="fat-td">${_fatData(fatr.emissao)}</td>
    <td class="fat-td">${_fatData(fatr.vencimento) || "—"}</td>
    ${status === "liquidada" ? `<td class="fat-td" style="color:#4ade80">${_fatData(fatr.liquidado_em) || "—"}</td>` : ""}
    <td class="fat-td" style="text-align:center">${_fatAtrasoCel(fatr, status)}</td>
    <td class="fat-td fat-r" id="fatf-vl-${fatr.id}">${_fatValorCel(fatr)}</td>
    <td class="fat-td" id="fat-saldo-${fatr.id}" style="color:#9aa">${_fatSaldoCel(fatr, rec[fatr.id])}${status !== "liquidada" && (onde[fatr.id] || []).length ? `<div style="font-size:0.7rem;margin-top:2px">em: ${_fatOndeCel(onde[fatr.id])}</div>` : ""}</td>
    <td class="fat-td" id="fatf-st-${fatr.id}">${_fatStatusCel(fatr, bolPorFat[fatr.id])}</td>
    <td class="fat-td" style="text-align:center">${fatr.nfe_numero ? _fatEsc(String(fatr.nfe_numero)) : '<span style="color:#4a5160">—</span>'}</td>
    <td class="fat-td" style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${_fatEsc(fatr._usuario)}">${_fatEsc(fatr._usuario)}</td>
    ${status === "liquidada" ? `<td class="fat-td" style="font-size:0.78rem;white-space:nowrap">${_fatOndeCel(onde[fatr.id])}</td>` : ""}
    <td class="fat-td" id="fatf-dc-${fatr.id}" style="white-space:nowrap">${_fatDocsCol(fatr)}</td>
    <td class="fat-td" style="white-space:nowrap">
      ${status === "aberta" ? `<button class="fat-abtn" style="background:#166534" onclick="fatLiquidar('${fatr.id}')">💰 Receber</button>` : ""}
      <button class="fat-abtn" style="background:#b45309" onclick="fatVerFatura('${fatr.id}')">📄 Fatura</button>
      <button class="fat-abtn" style="background:#1e6b43" onclick="fatExcelFatura('${fatr.id}')" title="Baixar a fatura em planilha (abre no Excel): as mesmas linhas e totais do PDF">⬇ Excel</button>
      <button class="fat-abtn" style="background:#1d4ed8" onclick="fatFaturaDetalhes('${fatr.id}')">👁 Detalhes</button>
      ${status !== "aberta" || rec[fatr.id] > 0 ? `<button class="fat-abtn" style="background:#475569" onclick="fatRecibo('${fatr.id}')" title="Recibo do que foi pago">📃 Recibo</button>` : ""}
      ${status === "aberta" ? `${fatr.parcela_de ? "" : `<button class="fat-abtn" style="background:#0e7490" onclick="fatGerarNfFatura('${fatr.id}')">🧾 Gerar NF</button>
      <button class="fat-abtn" style="background:#6d28d9" onclick="fatParcelarFatura('${fatr.id}')" title="Dividir em parcelas: cada uma vira uma fatura com vencimento próprio">🔀 Parcelar</button>`}
      <button class="fat-abtn" style="background:#334155" onclick="fatBoleto('${fatr.id}')">🏦 Boleto</button>
      <button class="fat-abtn" style="background:#4c1d95" onclick="fatAnexarNfe('${fatr.id}')">📎 NF-e</button>
      <button class="fat-abtn" style="background:#7c2d12" onclick="fatEditarFatura('${fatr.id}')">✏ Editar</button>
      <button class="fat-abtn" style="background:#15803d" onclick="fatEnviar('${fatr.id}')">📤 Enviar</button>` : ""}
      <button class="fat-abtn" style="background:#7f1d1d" onclick="fatExcluirFatura('${fatr.id}')"
        title="${status !== "aberta" ? "Excluir a liquidação: a fatura volta para Faturas em Aberto" : fatr.parcela_de ? "Desfazer o parcelamento: a fatura original volta inteira" : "Excluir a fatura: os títulos voltam para Títulos em Aberto"}">🗑 Excluir</button>
    </td>
  </tr>`;
  // Faturas Liquidadas = UMA lista (25/10/2026, Ronan: "não precisa ter essa divisão, a coluna Recebido em já mostra onde o
  // título foi recebido"): fatura e título recebido direto na MESMA ordenação do cabeçalho; o título leva a etiqueta "título"
  let linhas;
  if (status === "liquidada" && (window._fatDiretos || []).length) {
    const ord = window._fatOrdF && window._fatOrdF.campo ? window._fatOrdF : { campo: "emissao", dir: "desc" };
    const campos = {};
    Object.keys(_FAT_ORD_F).forEach(k => { campos[k] = x => x.f ? _FAT_ORD_F[k](x.f) : (_FAT_ORD_DIR[k] ? _FAT_ORD_DIR[k](x.t) : null); });
    const mix = faturas.map(f => ({ f })).concat(window._fatDiretos.map(t => ({ t })));
    linhas = _fatOrdenar(mix, ord, campos).map(x => x.f ? linhaF(x.f) : _fatDiretoLinha(x.t)).join("");
  } else {
    linhas = faturas.map(linhaF).join("");
  }
  corpo.innerHTML = `
    <div class="fat-gridwrap"><table class="fat-grid">
      <thead><tr><th style="width:34px;text-align:center">${status === "liquidada" ? '<span title="Conferido: marque cada linha ao conferir (fica gravado, com quem e quando)" style="font-size:11px;cursor:help">Conf.</span>' : '<input type="checkbox" id="fatf-chk-todas" title="Marcar/desmarcar todas as faturas da lista" onchange="fatSelTodasF(this.checked)">'}</th>${_fatTh("Nº","numero",window._fatOrdF,"fatOrdenarF")}${_fatTh("Cliente","cliente",window._fatOrdF,"fatOrdenarF")}${_fatTh("Emissão","emissao",window._fatOrdF,"fatOrdenarF")}${_fatTh("Vencimento","vencimento",window._fatOrdF,"fatOrdenarF")}${status === "liquidada" ? _fatTh("Liquidação","liquidacao",window._fatOrdF,"fatOrdenarF") : ""}${_fatTh("Atraso","atraso",window._fatOrdF,"fatOrdenarF",'style="text-align:center"')}${_fatTh("Valor","valor",window._fatOrdF,"fatOrdenarF",'class="fat-r"')}<th>Recebido/Saldo</th><th>Status</th>${_fatTh("Nº NF","nf",window._fatOrdF,"fatOrdenarF",'style="text-align:center"')}${_fatTh(status === "liquidada" ? "Recebido por" : "Usuário","usuario",window._fatOrdF,"fatOrdenarF")}${status === "liquidada" ? '<th title="Conta onde caiu (Sicoob, PagBank, Banco do Brasil…) ou o caixa do PDV">Recebido em</th>' : ""}<th>Docs</th><th>Ações</th></tr></thead>
      <tbody>${linhas || `<tr><td colspan="${status === "liquidada" ? 15 : 13}" style="padding:22px;text-align:center;color:#666">Nenhuma fatura ${status === "aberta" ? "em aberto" : "liquidada"}.</td></tr>`}</tbody>
    </table></div>
    ${_fatResumoBoletos(faturas, bolPorFat, status)}
    ${_fatRodapeF(faturas, status)}`;
  if (rolagem) { const gw = corpo.querySelector(".fat-gridwrap"); if (gw) gw.scrollTop = rolagem; }
  _fatAplicarBuscaF();

  // algo ainda em andamento no gateway? então a tela se reconfere sozinha
  const emAndamento = faturas.some(fr => fr.fatura_pdf_pedido_em || fr.envio_pedido_em) ||
    Object.values(bolPorFat).some(bo => bo && bo.status === "pendente");
  _fatAutoAtualizar(emAndamento, status);
}

// ---------- RECEBIMENTO DE TÍTULO (baixa parcial, juros/multa, forma) ----------
// Antes a baixa era um sim/não: "liquidada" e pronto — sem quanto, sem como, sem
// quando, e sem aceitar pagamento parcial (o cliente que paga metade hoje e
// metade sexta não cabia no sistema). Agora cada recebimento é um lançamento em
// oct_recebimentos_titulo, e a fatura só fecha quando a soma quita o saldo.
async function fatLiquidar(id) {
  const { data: f } = await sb.from("oct_faturas").select("*").eq("id", id).single();
  if (!f) { alert("Fatura não encontrada."); return; }
  const jaRecebido = await _fatRecebidoDa(id);
  const saldo = +(_fatLiquido(f) - jaRecebido).toFixed(2);
  const hoje = _fatHojeIso();   // data LOCAL: toISOString e' UTC e depois das 21h ja' marcava amanha
  const venc = f.vencimento ? String(f.vencimento).slice(0, 10) : null;
  const diasAtraso = venc && hoje > venc
    ? Math.round((new Date(hoje) - new Date(venc)) / 86400000) : 0;
  // multa e juros do atraso (02/11/2026): já vêm no "Valor recebido" e no "Juros/multa"; quem recebe pode tirar
  const tx = await fatTaxasDaFatura(f);
  const enc = fatEncargos(saldo, venc, hoje, tx);
  window._frEnc = { saldo, venc, tx };

  const box = document.getElementById("conteudo");
  const div = document.createElement("div");
  div.id = "fat-receber-modal";
  div.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:9999";
  div.innerHTML = `
    <div style="background:#0f1119;border:1px solid #2a2d3e;border-radius:12px;padding:22px;max-width:480px;width:92%;color:#dbe2ea">
      <h2 style="color:#f97316;margin:0 0 4px">Receber título</h2>
      <p style="color:#9aa;font-size:0.84rem;margin:0 0 14px">
        ${f.cliente_nome || "cliente"} · fatura de ${_fatBRL(_fatLiquido(f))}${Number(f.desconto || 0) ? ` <span style="color:#4ade80">(bruto ${_fatBRL(f.valor)} − desconto ${_fatBRL(f.desconto)})</span>` : ""}
        ${jaRecebido > 0 ? `· já recebido ${_fatBRL(jaRecebido)}` : ""}
        ${diasAtraso > 0 ? `<br><span style="color:#f59e0b">⚠ ${diasAtraso} dia(s) em atraso</span>` : ""}
      </p>
      <div id="fr-enc" style="font-size:0.78rem;color:#f87171;margin:-8px 0 12px">${enc.total > 0 ? "Multa e juros do atraso: " + _fatEncargosTxt(enc, tx) + " = <b>" + _fatBRL(enc.total) + "</b> (já no valor; para não cobrar, digite o saldo)" : ""}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div><label style="color:#9aa;font-size:0.74rem">Saldo devedor</label>
          <div style="padding:9px;background:#13151f;border-radius:6px;color:#f59e0b;font-weight:700">${_fatBRL(saldo)}</div></div>
        <div><label style="color:#9aa;font-size:0.74rem">Valor recebido</label>
          <input id="fr-valor" type="number" step="0.01" min="0" value="${(saldo + enc.total).toFixed(2)}" oninput="_fatDifCalc('fr-', ${saldo})"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#4ade80;font-weight:700"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Juros/multa (R$)</label>
          <input id="fr-juros" type="number" step="0.01" min="0" value="${enc.total.toFixed(2)}" oninput="_fatDifResumo('fr-', ${saldo})"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Desconto (R$)</label>
          <input id="fr-desc" type="number" step="0.01" min="0" value="0" oninput="_fatDifResumo('fr-', ${saldo})"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Forma</label>
          <select id="fr-forma" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
            <option>Dinheiro</option><option>Pix</option><option>Transferência</option>
            <option>Cartão de débito</option><option>Cartão de crédito</option>
            <option>Cheque</option><option>Boleto</option><option>Outro</option>
          </select></div>
        <div><label style="color:#9aa;font-size:0.74rem">Data do pagamento</label>
          <input id="fr-data" type="date" value="${hoje}" max="${hoje}" onchange="_fatRecalcEncargos()"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></div>
      </div>
      <label id="fr-parcial-box" style="display:none;gap:8px;align-items:center;margin-top:8px;font-size:0.8rem;color:#cbd5e1;cursor:pointer">
        <input type="checkbox" id="fr-parcial" onchange="_fatDifCalc('fr-', ${saldo})"> Pagamento parcial — o restante continua em aberto (sem desconto)</label>
      <div id="fr-resumo" style="font-size:0.8rem;margin-top:6px"></div>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Conta onde o dinheiro caiu <b style="color:#f87171">*</b> — já entra na conciliação bancária</label>
      <select id="fr-conta" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
        <option value="">— escolha a conta —</option>
      </select>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Quem recebeu</label>
      <input id="fr-autor" placeholder="seu nome (fica registrado)"
        style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      <div id="fr-msg" style="color:#f87171;font-size:0.78rem;min-height:18px;margin-top:6px"></div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button onclick="document.getElementById('fat-receber-modal').remove()"
          style="flex:1;padding:11px;border-radius:6px;border:1px solid #2a2d3e;background:#13151f;color:#aaa;cursor:pointer">Cancelar</button>
        <button onclick="fatConfirmarRecebimento('${id}')"
          style="flex:2;padding:11px;border-radius:6px;border:none;background:#16a34a;color:#fff;font-weight:700;cursor:pointer">Confirmar recebimento</button>
      </div>
    </div>`;
  (box || document.body).appendChild(div);
  document.getElementById("fr-valor").focus();
  document.getElementById("fr-valor").select();
  if (enc.total > 0) _fatDifResumo("fr-", saldo);
  // carrega as contas do posto para escolher onde o dinheiro caiu (conciliação) — obrigatório desde 19/10/2026
  _fatCarregarContas("fr-conta");
}
// data do pagamento mudou: multa e juros recalculados para aquele dia (pago em dia = sem encargo)
function _fatRecalcEncargos() {
  const c = window._frEnc; if (!c) return;
  const dia = (document.getElementById("fr-data") || {}).value || _fatHojeIso();
  const enc = fatEncargos(c.saldo, c.venc, dia, c.tx);
  const v = document.getElementById("fr-valor"), info = document.getElementById("fr-enc");
  if (v) v.value = (c.saldo + enc.total).toFixed(2);
  if (info) info.innerHTML = enc.total > 0 ? "Multa e juros do atraso: " + _fatEncargosTxt(enc, c.tx) + " = <b>" + _fatBRL(enc.total) + "</b> (já no valor; para não cobrar, digite o saldo)" : "";
  _fatDifCalc("fr-", c.saldo);
}

function _fatBRL(v) { return "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

async function _fatRecebidoDa(faturaId) {
  try {
    const { data } = await sb.from("oct_recebimentos_titulo").select("valor").eq("fatura_id", faturaId);
    return (data || []).reduce((s, x) => s + Number(x.valor || 0), 0);
  } catch (e) { return 0; }   // tabela ainda não criada
}

async function fatConfirmarRecebimento(faturaId) {
  if (!podeOuAvisa('faturar.receber_fatura')) return;
  const msg = document.getElementById("fr-msg");
  // o campo é o que ENTROU; o que abate do saldo = recebido + desconto − acréscimo (19/10/2026)
  const recebidoCx = _fatNum("fr-valor");
  const juros = _fatNum("fr-juros");
  const desconto = _fatNum("fr-desc");
  const valor = +(recebidoCx + desconto - juros).toFixed(2);
  const forma = document.getElementById("fr-forma").value;
  const dataRec = document.getElementById("fr-data").value;
  const autor = (document.getElementById("fr-autor").value || "").trim();
  const contaSel = document.getElementById("fr-conta");
  const contaId = contaSel && contaSel.value ? Number(contaSel.value) : null;
  if (!(recebidoCx > 0) || !(valor > 0)) { msg.textContent = "Informe o valor recebido."; return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dataRec || "")) || dataRec > _fatHojeIso()) { msg.textContent = "Data do pagamento inválida (não pode ser no futuro)."; return; }
  if (!contaId) { msg.textContent = "Escolha a conta onde o dinheiro caiu (vai para a conciliação bancária)."; return; }
  if (!autor) { msg.textContent = "Informe quem recebeu (fica registrado)."; return; }
  {
    const { data: fx } = await sb.from("oct_faturas").select("*").eq("id", faturaId).single();
    const saldoF = +(_fatLiquido(fx) - await _fatRecebidoDa(faturaId)).toFixed(2);
    if (valor > saldoF + 0.005) { msg.textContent = "Recebido + desconto − acréscimo passa do saldo da fatura. Ajuste os valores."; return; }
  }
  msg.style.color = "#9aa"; msg.textContent = "Registrando...";

  const { error } = await sb.from("oct_recebimentos_titulo").insert({
    empresa_id: window._fatEid, fatura_id: faturaId,
    valor, juros, desconto, forma, data_recebimento: dataRec, autor,
    conta_id: contaId,   // onde caiu (null = padrão pela forma, resolvido no oct_fin_sincronizar)
  });
  if (error) {
    msg.style.color = "#f87171";
    msg.textContent = /oct_recebimentos_titulo|does not exist|relation/i.test(error.message || "")
      ? "Falta a tabela oct_recebimentos_titulo (rode a migração SQL)."
      : "Erro: " + error.message;
    return;
  }
  // a fatura só fecha quando a soma dos recebimentos quita o valor
  const { data: f } = await sb.from("oct_faturas").select("*").eq("id", faturaId).single();
  const recebido = await _fatRecebidoDa(faturaId);
  const quitou = recebido + 0.005 >= _fatLiquido(f);
  if (quitou) {
    // quitada na DATA DO PAGAMENTO informada (19/10/2026); hoje leva a hora de agora
    const liqEm = (!dataRec || dataRec === _fatHojeIso()) ? new Date().toISOString() : dataRec + "T12:00:00-03:00";
    await sb.from("oct_faturas").update({ status: "liquidada", liquidado_em: liqEm }).eq("id", faturaId);
  }
  document.getElementById("fat-receber-modal")?.remove();
  alert(quitou
    ? `Título quitado! Recebido ${_fatBRL(recebido)}.`
    : `Recebimento parcial registrado. Saldo: ${_fatBRL(_fatLiquido(f) - recebido)}.`);
  _fatInvalidar();
  fatListarFaturas("aberta");
}

// ---------- EXCLUIR FATURA = VOLTAR UM PASSO (03/10/2026) ----------
// Pedido do Ronan. A fatura anda: Títulos em aberto > Faturas em aberto > Faturas
// liquidadas. Excluir volta UM passo (título em aberto não se exclui por aqui):
//  - liquidada -> aberta: saem os recebimentos lançados nela (o livro financeiro
//    tira o lançamento na próxima sincronização) e a fatura reabre com o saldo;
//  - aberta -> títulos: a fatura vira 'cancelada' (não some do banco, sai das
//    abas) e os títulos voltam para "em aberto", prontos para outra fatura ou
//    para o próximo fechamento automático do cliente.
// Dinheiro de verdade não se desfaz pela tela -- TRAVAS:
//  - boleto vivo no Sicoob (pendente/registrado): o cliente ainda pode pagar, e
//    o gatilho da baixa (SQL-BOLETO-BAIXA-FATURA) liquidaria a fatura excluída
//    com os títulos já de volta -> cobrança em dobro. Baixar no banco antes;
//  - boleto que o banco confirmou como pago;
//  - recebimento já conciliado com o extrato no livro financeiro.
// Quem, quando e por quê ficam em oct_faturas.observacoes (o histórico; a
// "observacao" é o motivo do desconto e não se mistura).
async function _fatExcluirDados(id) {
  const { data: f, error } = await sb.from("oct_faturas").select("*").eq("id", id).maybeSingle();
  if (error || !f) return { erro: "Fatura não encontrada." };
  let boletos = [], receb = [], titulos = [];
  const conciliados = new Set();
  try {
    const r = await sb.from("oct_boletos").select("id,nosso_numero,status,valor,vencimento,pago_em").eq("fatura_id", id);
    boletos = r.data || [];
  } catch (e) { /* sem tabela de boletos */ }
  try {
    const r = await sb.from("oct_recebimentos_titulo")
      .select("id,valor,juros,desconto,forma,data_recebimento,autor,boleto_id,recebimento_id,origem,empresa_id,criado_em,cliente_id,cliente_nome,conta_id,turno_id,pix_cobranca_id,cartao_cobranca_id")
      .eq("fatura_id", id).order("data_recebimento");
    receb = r.data || [];
  } catch (e) { /* sem tabela de recebimentos */ }
  if (receb.length) {
    try {
      const pags = await _fatRecPagamentos(receb);   // v78: a conciliação é do pagamento
      const r = await sb.from("oct_fin_lancamentos").select("origem_id")
        .eq("origem", "receb_titulo").eq("conciliado", true).in("origem_id", [...new Set([].concat(...Object.values(pags)))]);
      const concL = new Set((r.data || []).map(l => String(l.origem_id)));
      receb.forEach(x => { if ((pags[String(x.id)] || []).some(i => concL.has(i))) conciliados.add(String(x.id)); });
    } catch (e) { /* sem livro financeiro */ }
  }
  if (f.status === "aberta") {
    const r = await sb.from("oct_pdv_notas_prazo").select("id,valor,status").eq("fatura_id", id).in("status", ["faturado", "aberto"]);
    titulos = r.data || [];
  }
  return { f, boletos, receb, conciliados, titulos };
}

function _fatRecLiq(r) { return Number(r.valor || 0) + Number(r.juros || 0) - Number(r.desconto || 0); }
function _fatRecLinha(r) {
  return `${_fatData(r.data_recebimento)} · ${_fatEsc(r.forma || "—")} · <b>${_fatBRL(_fatRecLiq(r))}</b>` +
    (r.autor ? ` · <span style="color:#889">${_fatEsc(r.autor)}</span>` : "");
}

function _fatExcluirTravas(d) {
  const t = [];
  const vivos = d.boletos.filter(b => b.status === "registrado" || b.status === "pendente");
  const pagos = d.boletos.filter(b => b.status === "liquidado");
  const doBanco = d.receb.filter(r => r.boleto_id);
  const conc = d.receb.filter(r => d.conciliados.has(String(r.id)));
  if (d.f.status === "aberta" && vivos.length) {
    t.push(vivos.map(b => b.status === "pendente"
      ? `O boleto desta fatura está sendo registrado no Sicoob agora. Espere o registro e baixe o boleto no banco antes de excluir.`
      : `O boleto <b>${_fatEsc(b.nosso_numero || "")}</b> (${_fatBRL(b.valor)}, vence ${_fatData(b.vencimento)}) está <b>registrado no Sicoob</b>.
         Se a fatura sair e o cliente pagar esse boleto, o pagamento cairia numa fatura excluída e os títulos seriam cobrados de novo.
         <b>Baixe o boleto no Sicoob primeiro</b> — o Octano confere o banco de hora em hora e libera a exclusão quando ele aparecer como baixado.`).join("<br><br>"));
  }
  if (pagos.length || doBanco.length) {
    const b = pagos[0];
    t.push(`O Sicoob confirmou o pagamento ${b ? `do boleto <b>${_fatEsc(b.nosso_numero || "")}</b>${b.pago_em ? ` em ${_fatData(String(b.pago_em).slice(0, 10))}` : ""}` : "do boleto desta fatura"}.
      O dinheiro entrou no banco — isso não se desfaz pelo Octano.`);
  }
  if (conc.length) {
    t.push(`Recebimento já <b>conciliado com o extrato</b> no Livro financeiro:<br>${conc.map(_fatRecLinha).join("<br>")}<br>
      Desfaça a conciliação no Livro financeiro antes de excluir.`);
  }
  return t;
}

async function fatExcluirFatura(id) {
  if (!podeOuAvisa('faturar.excluir_fatura')) return;
  _fatModal(`<div style="padding:24px;color:#9aa">Conferindo a fatura...</div>`);
  const d = await _fatExcluirDados(id);
  if (d.erro) { _fatFechaModal(); alert(d.erro); return; }
  const f = d.f;
  if (f.status !== "aberta" && f.status !== "liquidada") {
    _fatFechaModal();
    alert(`Esta fatura já não está em aberto nem liquidada (está "${f.status}"). A lista vai ser atualizada.`);
    _fatRecarregar();
    return;
  }
  // parcela em aberto: voltar um passo é desfazer o parcelamento inteiro
  if (f.parcela_de && f.status === "aberta") { fatDesfazerParcelas(f.parcela_de); return; }
  const liquidada = f.status === "liquidada";
  window._fatExc = { id, status: f.status };
  const travas = _fatExcluirTravas(d);
  const avisos = [];
  const recTot = d.receb.reduce((a, r) => a + _fatRecLiq(r), 0);
  const titTot = d.titulos.reduce((a, t) => a + Number(t.valor || 0), 0);

  let oQue;
  if (liquidada) {
    oQue = `A fatura volta para <b>Faturas em Aberto</b>, com ${_fatBRL(_fatLiquido(f))} a receber.` +
      (d.receb.length
        ? `<br>Os recebimentos lançados nela são <b>excluídos</b> (${_fatBRL(recTot)}):<br>${d.receb.map(_fatRecLinha).join("<br>")}`
        : `<br><span style="color:#889">Não há recebimento lançado nesta fatura — só o status muda.</span>`);
    if (d.receb.some(r => r.recebimento_id)) {
      avisos.push("Um dos recebimentos estava ligado a um pagamento da maquininha/Pix: esse pagamento volta a aparecer sem par na conferência do caixa.");
    }
  } else {
    oQue = `A fatura sai de Faturas em Aberto (fica guardada como <b>cancelada</b>) e
      <b>${d.titulos.length} título(s)</b> — ${_fatBRL(titTot)} — voltam para <b>Títulos em Aberto</b>, prontos para outra fatura.`;
    if (d.receb.length) {
      avisos.push(`Esta fatura tem recebimento parcial de <b>${_fatBRL(recTot)}</b>, que será <b>excluído junto</b>
        (os títulos voltam com o valor cheio):<br>${d.receb.map(_fatRecLinha).join("<br>")}`);
    }
    if (f.nfe_chave) {
      avisos.push(`A NF-e ${_fatEsc(f.nfe_numero || "")} anexada continua <b>autorizada na SEFAZ</b>. Ao faturar estes títulos de novo,
        não emita outra NF-e para os mesmos cupons — ou cancele esta.`);
    }
    if (f.enviada_em) avisos.push(`A fatura já foi enviada ao cliente em ${_fatData(f.enviada_em)} — avise que ela foi cancelada.`);
    if (f.auto_gerada) avisos.push("Gerada pelo fechamento automático: se ninguém faturar antes, os títulos entram de novo no próximo fechamento do cliente.");
  }

  const caixa = (cor, fundo, borda, html) =>
    `<div style="margin-top:10px;background:${fundo};border:1px solid ${borda};border-radius:8px;padding:10px 12px;font-size:0.8rem;color:${cor};line-height:1.45">${html}</div>`;
  _fatModal(`
    <div style="background:#13151f;color:#f87171;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🗑 ${liquidada ? "Excluir a liquidação" : "Excluir a fatura"} — Nº ${f.numero ?? ""} · ${_fatEsc(f.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:16px 18px;color:#cdd6e0">
      ${travas.length
        ? `<div style="font-size:0.84rem;color:#fecaca">Esta fatura não pode ser excluída agora:</div>`
        : caixa("#cdd6e0", "#13151f", "#2a2d3e", oQue)}
      ${travas.map(t => caixa("#fecaca", "#2a1215", "#7f1d1d", "⛔ " + t)).join("")}
      ${travas.length ? "" : avisos.map(a => caixa("#f0c98a", "#2a2010", "#63501f", "⚠ " + a)).join("")}
      ${travas.length ? `
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Fechar</button></div>` : `
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:14px">Motivo <span style="color:#667">(obrigatório — fica no histórico da fatura)</span></label>
      <input id="fex-motivo" placeholder="${liquidada ? "ex.: recebimento lançado na fatura errada" : "ex.: faltou um título / cliente pediu para separar"}"
        style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      <div id="fex-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button id="fex-ok" class="fat-btn" style="flex:2;background:#991b1b;border-color:#991b1b;color:#fff;font-weight:700"
          onclick="fatExcluirFaturaOk('${id}')">🗑 ${liquidada ? "Excluir liquidação — volta para Em Aberto" : "Excluir fatura — títulos voltam para Em Aberto"}</button>
      </div>`}
    </div>`);
  document.getElementById("fex-motivo")?.focus();
}

async function fatExcluirFaturaOk(id) {
  if (!podeOuAvisa('faturar.excluir_fatura')) return;
  const msg = document.getElementById("fex-msg"), btn = document.getElementById("fex-ok");
  const motivo = (document.getElementById("fex-motivo")?.value || "").trim();
  if (!motivo) { msg.textContent = "Escreva o motivo — fica registrado na fatura."; return; }
  const erro = t => { msg.style.color = "#f87171"; msg.textContent = t; btn.disabled = false; };
  btn.disabled = true;
  msg.style.color = "#9aa"; msg.textContent = "Excluindo...";

  // confere de novo: entre abrir a janela e confirmar, o banco pode ter pago o
  // boleto ou alguém pode ter recebido a fatura
  const d = await _fatExcluirDados(id);
  if (d.erro) return erro(d.erro);
  const f = d.f;
  if (f.status !== (window._fatExc || {}).status) return erro(`A fatura mudou enquanto a janela estava aberta (agora está "${f.status}"). Feche e confira.`);
  const travas = _fatExcluirTravas(d);
  if (travas.length) return erro("Apareceu uma trava agora (ex.: o banco confirmou o boleto). Feche e abra de novo para ver.");

  const quem = await _fatUsuario();
  const agora = new Date();
  const quando = agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const recTxt = d.receb.map(r => `${_fatData(r.data_recebimento)} ${r.forma || ""} R$ ${_fatMoney(_fatRecLiq(r))}${r.autor ? " (" + r.autor + ")" : ""}`).join("; ");
  const liquidada = f.status === "liquidada";
  const linha = liquidada
    ? `[${quando}] Liquidação excluída por ${quem}: ${motivo}.` + (recTxt ? ` Recebimentos excluídos: ${recTxt}.` : "")
    : `[${quando}] Fatura excluída por ${quem}: ${motivo}. ${d.titulos.length} título(s) voltaram para em aberto.` +
      (recTxt ? ` Recebimentos excluídos: ${recTxt}.` : "");
  const hist = (f.observacoes ? f.observacoes + "\n" : "") + linha;
  const marca = { observacoes: hist, alterado_por: quem, alterado_em: agora.toISOString() };
  const idsRec = d.receb.map(r => r.id);

  if (liquidada) {
    // 1) reabre -- só se ainda liquidada (o .eq do status impede corrida)
    const r1 = await sb.from("oct_faturas").update({ status: "aberta", liquidado_em: null, forma_liquidacao: null, ...marca })
      .eq("id", id).eq("status", "liquidada").select("id");
    if (r1.error || !(r1.data || []).length) return erro("Não consegui reabrir a fatura: " + (r1.error?.message || "ela mudou de status"));
    // 2) tira os recebimentos; se não sair NENHUM, desfaz o passo 1 -- fatura
    //    "aberta" com tudo recebido seria pior que nada
    if (idsRec.length) {
      const r2 = await sb.from("oct_recebimentos_titulo").delete().in("id", idsRec).select("id");
      const saiu = (r2.data || []).length;
      if (r2.error || saiu < idsRec.length) {
        if (!saiu) {
          await sb.from("oct_faturas").update({ status: "liquidada", liquidado_em: f.liquidado_em,
            forma_liquidacao: f.forma_liquidacao, observacoes: f.observacoes }).eq("id", id);
          return erro("Não consegui excluir os recebimentos" + (r2.error ? ": " + r2.error.message : " (sem permissão para apagar)") + ". Nada foi alterado.");
        }
        _fatFechaModal();
        alert(`A fatura voltou para Em Aberto, mas só ${saiu} de ${idsRec.length} recebimento(s) saiu. Confira em 👁 Detalhes.`);
        _fatRecarregar();
        return;
      }
    }
    _fatFechaModal();
    alert(`Liquidação excluída. A fatura ${f.numero ?? ""} voltou para Faturas em Aberto` +
      (idsRec.length ? ` (${idsRec.length} recebimento(s) excluído(s)).` : "."));
    _fatRecarregar();
    return;
  }

  // ABERTA -> TÍTULOS
  // 1) a fatura sai (cancelada) e para o que estava em andamento: envio, PDF
  const r1 = await sb.from("oct_faturas").update({ status: "cancelada", auto_enviar: false,
    envio_pedido_em: null, fatura_pdf_pedido_em: null, ...marca })
    .eq("id", id).eq("status", "aberta").select("id");
  if (r1.error || !(r1.data || []).length) return erro("Não consegui excluir a fatura: " + (r1.error?.message || "ela mudou de status"));
  // 2) títulos de volta para em aberto; falhou = a fatura volta como estava
  const r2 = await sb.from("oct_pdv_notas_prazo").update({ fatura_id: null, status: "aberto" })
    .eq("fatura_id", id).in("status", ["faturado", "aberto"]).select("id");
  if (r2.error) {
    await sb.from("oct_faturas").update({ status: "aberta", auto_enviar: f.auto_enviar, envio_pedido_em: f.envio_pedido_em,
      observacoes: f.observacoes }).eq("id", id);
    return erro("Não consegui devolver os títulos: " + r2.error.message + ". A fatura continua em aberto.");
  }
  const voltaram = (r2.data || []).length;
  // 3) recebimento parcial (raro) sai por último
  let avisoRec = "";
  if (idsRec.length) {
    const r3 = await sb.from("oct_recebimentos_titulo").delete().in("id", idsRec).select("id");
    if (r3.error || (r3.data || []).length < idsRec.length) {
      avisoRec = `\n\n⚠ O recebimento parcial NÃO saiu (${r3.error ? r3.error.message : "sem permissão para apagar"}) — ele continua ligado à fatura excluída.`;
    }
  }
  _fatFechaModal();
  alert(`Fatura ${f.numero ?? ""} excluída. ${voltaram} título(s) voltaram para Títulos em Aberto.` + avisoRec);
  _fatRecarregar();
}

// ---------- UNIFICAR FATURAS (07/11/2026) ----------
// Ronan: "às vezes o mesmo cliente tem duas faturas separadas; em vez de excluir e criar novamente, quero que o sistema
// consiga unificar". Uma das faturas FICA (número, emissão e NF-e anexada); os títulos das outras passam para ela, bruto,
// desconto e acréscimo somam, e as outras saem como CANCELADAS com o histórico "unificada na Nº X" (nada é apagado).
// O PDF da que fica é refeito. Travas como as do Excluir (boleto vivo ou pago no Sicoob, recebimento lançado) + parcela,
// mais de uma NF-e e títulos que não somam o valor da fatura.
function _fatUniTravas(ds) {
  const t = [];
  const clis = new Set(ds.map(d => d.f.cliente_id || ""));
  if (clis.size > 1 || clis.has("")) t.push("As faturas são de clientes diferentes (ou sem cliente). Só dá para unificar faturas do mesmo cliente.");
  ds.forEach(d => {
    const f = d.f, n = `Nº <b>${f.numero ?? "?"}</b>`;
    if (f.status !== "aberta") t.push(`A fatura ${n} não está mais em aberto (está "${_fatEsc(f.status)}").`);
    if (f.parcela_de) t.push(`A fatura ${n} é parcela de outra fatura. Desfaça o parcelamento antes de unificar.`);
    const vivo = d.boletos.find(b => b.status === "registrado" || b.status === "pendente");
    if (vivo) t.push(`A fatura ${n} tem o boleto <b>${_fatEsc(vivo.nosso_numero || "")}</b> (${_fatBRL(vivo.valor)}) ${vivo.status === "pendente" ? "sendo registrado" : "registrado"} no Sicoob.
      Depois de unificar ele continuaria valendo o valor antigo: <b>baixe o boleto no Sicoob primeiro</b> e gere um novo na fatura unificada.`);
    if (d.boletos.some(b => b.status === "liquidado") || d.receb.some(r => r.boleto_id)) {
      t.push(`O boleto da fatura ${n} já foi pago no Sicoob.`);
    } else if (d.receb.length) {
      t.push(`A fatura ${n} já tem recebimento lançado (${_fatBRL(d.receb.reduce((a, r) => a + _fatRecLiq(r), 0))}).
        Unifique antes de receber, ou exclua o recebimento e lance de novo na fatura unificada.`);
    }
    const soma = d.titulos.reduce((a, x) => a + Number(x.valor || 0), 0);
    if (Math.abs(soma - Number(f.valor || 0)) > 0.009) {
      t.push(`Os títulos da fatura ${n} somam ${_fatBRL(soma)}, mas a fatura vale ${_fatBRL(f.valor)}. Confira em 👁 Detalhes antes de unificar.`);
    }
  });
  if (ds.filter(d => d.f.nfe_chave).length > 1) t.push("Mais de uma fatura tem NF-e anexada, e a fatura unificada guarda uma NF-e só.");
  return t;
}
// regra do desconto da unificada: a mesma, se todas têm desconto com a MESMA regra (por litro fecha: as linhas somam);
// senão "valor total" — o valor do desconto não muda, só o PDF reparte pelo valor de cada abastecimento
function _fatUniRegra(ds) {
  const comDesc = ds.filter(d => Number(d.f.desconto || 0) > 0);
  if (!comDesc.length) return { regra: null, muda: false };
  const chave = d => JSON.stringify(d.f.desconto_regra || { modo: "total" });
  if (comDesc.length === ds.length && comDesc.every(d => chave(d) === chave(comDesc[0]))) return { regra: comDesc[0].f.desconto_regra || { modo: "total" }, muda: false };
  return { regra: { modo: "total" }, muda: comDesc.some(d => (d.f.desconto_regra || {}).modo && d.f.desconto_regra.modo !== "total") };
}
function _fatUniAvisos() {
  const st = window._fatUni; if (!st) return;
  const el = document.getElementById("fun-avisos"); if (!el) return;
  const fica = (document.querySelector('input[name="fun-fica"]:checked') || {}).value || st.fica;
  const venc = (document.getElementById("fun-venc") || {}).value || "";
  const dF = st.ds.find(d => d.f.id === fica);
  const sai = st.ds.filter(d => d.f.id !== fica);
  const av = [];
  if (venc && venc < _fatHojeIso()) av.push("O vencimento é anterior a hoje: a fatura unificada já nasce vencida.");
  sai.filter(d => d.f.vencimento && d.f.vencimento < _fatHojeIso() && venc > d.f.vencimento).forEach(d =>
    av.push(`A fatura Nº ${d.f.numero ?? "?"} está vencida desde ${_fatData(d.f.vencimento)}. Com o vencimento ${_fatData(venc)}, multa e juros dela só contam a partir da data nova.`));
  if (dF && dF.f.nfe_chave) av.push(`A NF-e ${_fatEsc(dF.f.nfe_numero || "")} anexada na Nº ${dF.f.numero ?? "?"} cobre só os cupons dela (${_fatBRL(dF.f.nfe_valor || dF.f.valor)}). Os cupons das outras faturas não estão nessa NF-e.`);
  const env = st.ds.filter(d => d.f.enviada_em);
  if (env.length) av.push(`Já foi enviada ao cliente: ${env.map(d => "Nº " + (d.f.numero ?? "?") + " em " + _fatData(d.f.enviada_em)).join(", ")}. Depois de unificar, mande a fatura nova (📤 Enviar).`);
  if (_fatUniRegra(st.ds).muda) av.push("Os descontos têm regras diferentes (por litro × valor total). O valor do desconto continua igual, mas no PDF ele passa a ser repartido pelo valor de cada abastecimento.");
  el.innerHTML = av.map(a => `<div style="margin-top:8px;background:#2a2010;border:1px solid #63501f;border-radius:8px;padding:8px 11px;font-size:0.78rem;color:#f0c98a;line-height:1.45">⚠ ${a}</div>`).join("");
}
function fatUniFica(id) {
  const st = window._fatUni; if (!st) return;
  const d = st.ds.find(x => x.f.id === id);
  const v = document.getElementById("fun-venc");
  if (d && v && !st.vencMexido) v.value = d.f.vencimento || "";   // a data acompanha a fatura que fica, até alguém mexer nela
  _fatUniAvisos();
}

async function fatUnificar() {
  if (!podeOuAvisa('faturar.alterar_fatura') || !podeOuAvisa('faturar.excluir_fatura')) return;
  const sel = _fatSelecionadas();
  if (sel.length < 2) { alert("Marque 2 ou mais faturas do mesmo cliente."); return; }
  _fatModal(`<div style="padding:24px;color:#9aa">Conferindo as ${sel.length} faturas...</div>`);
  const ds = await Promise.all(sel.map(f => _fatExcluirDados(f.id)));
  const falhou = ds.find(d => d.erro);
  if (falhou) { _fatFechaModal(); alert(falhou.erro); return; }
  ds.sort((a, b) => (Number(a.f.numero) || 0) - (Number(b.f.numero) || 0));
  const travas = _fatUniTravas(ds);
  const comNf = ds.find(d => d.f.nfe_chave);
  const fica = (comNf || ds[0]).f.id;   // fica a que tem NF-e; sem NF-e, a mais antiga (menor número)
  window._fatUni = { ds, fica, vencMexido: false };
  const soma = k => ds.reduce((a, d) => a + Number(d.f[k] || 0), 0);
  const liq = ds.reduce((a, d) => a + _fatLiquido(d.f), 0);
  const nTit = ds.reduce((a, d) => a + d.titulos.length, 0);
  const th = (r, al) => `<th style="padding:6px 7px;color:#8a93a3;font-weight:500;font-size:0.72rem;text-align:${al || "left"};border-bottom:1px solid #2a2d3e">${r}</th>`;
  const td = (v, al, cor) => `<td style="padding:6px 7px;text-align:${al || "left"};${cor ? "color:" + cor + ";" : ""}font-variant-numeric:tabular-nums">${v}</td>`;
  const linhas = ds.map(d => {
    const f = d.f, travaNf = comNf && f.id !== comNf.f.id;
    return `<tr style="border-bottom:1px solid #1d2030">
      <td style="padding:6px 7px;text-align:center"><input type="radio" name="fun-fica" value="${f.id}" ${f.id === fica ? "checked" : ""} ${travaNf ? "disabled" : ""}
        onchange="fatUniFica('${f.id}')" title="${travaNf ? "A fatura com NF-e anexada é a que fica" : "Esta fatura fica (com o número dela)"}"></td>
      ${td("<b>" + (f.numero ?? "—") + "</b>")}${td(_fatData(f.emissao))}${td(_fatData(f.vencimento) || "—", "left", f.vencimento && f.vencimento < _fatHojeIso() ? "#f87171" : "")}
      ${td(d.titulos.length, "center")}${td(_fatMoney(f.valor), "right")}
      ${td(Number(f.desconto || 0) ? "− " + _fatMoney(f.desconto) : "—", "right", Number(f.desconto || 0) ? "#fca5a5" : "#4a5160")}
      ${td(Number(f.acrescimo || 0) ? "+ " + _fatMoney(f.acrescimo) : "—", "right", Number(f.acrescimo || 0) ? "#86efac" : "#4a5160")}
      ${td("<b>" + _fatMoney(_fatLiquido(f)) + "</b>", "right")}${td(f.nfe_numero ? "NF " + _fatEsc(String(f.nfe_numero)) : "—", "center", f.nfe_numero ? "" : "#4a5160")}
    </tr>`;
  }).join("");
  const caixa = (cor, fundo, borda, html) =>
    `<div style="margin-top:10px;background:${fundo};border:1px solid ${borda};border-radius:8px;padding:10px 12px;font-size:0.8rem;color:${cor};line-height:1.45">${html}</div>`;
  const m = _fatModal(`
    <div style="background:#13151f;color:#c4b5fd;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🔗 Unificar ${ds.length} faturas · ${_fatEsc(ds[0].f.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:14px 18px;color:#cdd6e0">
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:0.8rem">
        <thead><tr>${th("Fica", "center")}${th("Nº")}${th("Emissão")}${th("Vencimento")}${th("Títulos", "center")}${th("Bruto", "right")}${th("Desconto", "right")}${th("Acréscimo", "right")}${th("Líquido", "right")}${th("NF-e", "center")}</tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr style="color:#f59e0b;font-weight:700">
          <td colspan="4" style="padding:8px 7px">Fatura unificada</td>${td(nTit, "center")}${td(_fatMoney(soma("valor")), "right")}
          ${td(soma("desconto") ? "− " + _fatMoney(soma("desconto")) : "—", "right")}${td(soma("acrescimo") ? "+ " + _fatMoney(soma("acrescimo")) : "—", "right")}
          ${td("R$ " + _fatMoney(liq), "right")}<td></td></tr></tfoot>
      </table></div>
      ${travas.length
        ? `<div style="font-size:0.84rem;color:#fecaca;margin-top:12px">Estas faturas não podem ser unificadas agora:</div>` +
          travas.map(t => caixa("#fecaca", "#2a1215", "#7f1d1d", "⛔ " + t)).join("") +
          `<div style="display:flex;gap:8px;margin-top:14px"><button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Fechar</button></div>`
        : caixa("#cdd6e0", "#13151f", "#2a2d3e", `A fatura marcada em <b>Fica</b> continua com o número dela e recebe os <b>${nTit} título(s)</b>.
            As outras saem de Faturas em Aberto (ficam guardadas como <b>canceladas</b>, com o histórico). O PDF da fatura é refeito.`) + `
      <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:12px;align-items:flex-end">
        <label style="color:#9aa;font-size:0.74rem">Vencimento da fatura unificada<br>
          <input id="fun-venc" type="date" value="${_fatEsc(ds.find(d => d.f.id === fica).f.vencimento || "")}" oninput="window._fatUni.vencMexido=true;_fatUniAvisos()"
            style="margin-top:4px;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></label>
        <label style="color:#9aa;font-size:0.74rem;flex:1;min-width:220px">Motivo <span style="color:#667">(opcional — fica no histórico)</span><br>
          <input id="fun-motivo" placeholder="ex.: fechamento do mês saiu em duas faturas"
            style="margin-top:4px;width:100%;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee"></label>
      </div>
      <div id="fun-avisos"></div>
      <div id="fun-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button id="fun-ok" class="fat-btn" style="flex:2;background:#6d28d9;border-color:#6d28d9;color:#fff;font-weight:700"
          onclick="fatUnificarOk()">🔗 Unificar em uma fatura de R$ ${_fatMoney(liq)}</button>
      </div>`}
    </div>`);
  const caixaModal = m.lastElementChild;
  if (caixaModal) caixaModal.style.width = "min(780px,96vw)";
  if (!travas.length) _fatUniAvisos();
}

async function fatUnificarOk() {
  if (!podeOuAvisa('faturar.alterar_fatura') || !podeOuAvisa('faturar.excluir_fatura')) return;
  const st = window._fatUni; if (!st) return;
  const msg = document.getElementById("fun-msg"), btn = document.getElementById("fun-ok");
  const erro = t => { msg.style.color = "#f87171"; msg.innerHTML = t; btn.disabled = false; };
  const fica = (document.querySelector('input[name="fun-fica"]:checked') || {}).value || st.fica;
  const venc = (document.getElementById("fun-venc") || {}).value || "";
  const motivo = (document.getElementById("fun-motivo")?.value || "").trim();
  if (!venc) return erro("Informe o vencimento da fatura unificada.");
  if (venc < _fatHojeIso() && !confirm("O vencimento é anterior a hoje: a fatura unificada nasce vencida. Unificar assim mesmo?")) return;
  btn.disabled = true;
  msg.style.color = "#9aa"; msg.textContent = "Conferindo de novo...";

  // confere de novo: entre abrir a janela e confirmar alguém pode ter recebido, gerado boleto ou mexido nos títulos
  const ds = await Promise.all(st.ds.map(d => _fatExcluirDados(d.f.id)));
  if (ds.some(d => d.erro)) return erro(ds.find(d => d.erro).erro);
  if (_fatUniTravas(ds).length) return erro("Apareceu uma trava agora (ex.: alguém recebeu ou gerou boleto). Feche e abra de novo para ver.");
  const dF = ds.find(d => d.f.id === fica);
  if (!dF) return erro("Escolha a fatura que fica.");
  const comNf = ds.find(d => d.f.nfe_chave);
  if (comNf && comNf.f.id !== fica) return erro(`A fatura Nº ${comNf.f.numero ?? "?"} tem NF-e anexada: ela é a que fica.`);
  const sai = ds.filter(d => d.f.id !== fica);
  const f0 = dF.f;
  // os números da unificada saem ANTES de gravar qualquer coisa (depois, a linha lida já não é a de antes)
  const soma = k => +ds.reduce((a, d) => a + Number(d.f[k] || 0), 0).toFixed(2);
  const novo = { valor: soma("valor"), desconto: soma("desconto"), acrescimo: soma("acrescimo"), regra: _fatUniRegra(ds).regra };
  novo.liq = +(novo.valor - novo.desconto + novo.acrescimo).toFixed(2);
  const nTit = ds.reduce((a, d) => a + d.titulos.length, 0);
  const enviada = ds.some(d => d.f.enviada_em);
  const quem = await _fatUsuario();
  const agora = new Date();
  const quando = agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const mot = motivo ? ` Motivo: ${motivo}.` : "";
  const obsDesc = Array.from(new Set(ds.map(d => (d.f.observacao || "").trim()).filter(Boolean))).join(" | ") || null;

  // 1) os títulos das que saem passam para a que fica (só o fatura_id muda; status de cada um fica como estava)
  const movidos = [];
  const desfazTitulos = async () => {
    for (const mv of movidos) await sb.from("oct_pdv_notas_prazo").update({ fatura_id: mv.de }).in("id", mv.ids).eq("fatura_id", fica);
  };
  msg.textContent = "Passando os títulos...";
  for (const d of sai) {
    const ids = d.titulos.map(x => x.id);
    if (!ids.length) continue;
    const r = await sb.from("oct_pdv_notas_prazo").update({ fatura_id: fica })
      .in("id", ids).eq("fatura_id", d.f.id).select("id");
    if ((r.data || []).length) movidos.push({ de: d.f.id, ids: r.data.map(x => x.id) });
    if (r.error || (r.data || []).length !== ids.length) {
      await desfazTitulos();
      return erro("Não consegui passar os títulos da fatura Nº " + (d.f.numero ?? "?") + (r.error ? ": " + _fatEsc(r.error.message) : " (algum título mudou)") + ". Nada foi alterado.");
    }
  }

  // 2) a que fica soma os valores, pega o vencimento novo e pede o PDF de novo
  msg.textContent = "Somando a fatura...";
  const antes = { valor: f0.valor, desconto: f0.desconto, acrescimo: f0.acrescimo, desconto_regra: f0.desconto_regra, observacao: f0.observacao,
    vencimento: f0.vencimento, observacoes: f0.observacoes, alterado_por: f0.alterado_por, alterado_em: f0.alterado_em,
    fatura_pdf_path: f0.fatura_pdf_path, fatura_pdf_pedido_em: f0.fatura_pdf_pedido_em };
  const listaSai = sai.map(d => `Nº ${d.f.numero ?? "?"} (${_fatBRL(_fatLiquido(d.f))}, ${d.titulos.length} título(s), venc. ${_fatData(d.f.vencimento)})`).join(", ");
  const r2 = await sb.from("oct_faturas").update({
    valor: novo.valor, desconto: novo.desconto, acrescimo: novo.acrescimo, desconto_regra: novo.regra,
    observacao: obsDesc, vencimento: venc,
    observacoes: (f0.observacoes ? f0.observacoes + "\n" : "") +
      `[${quando}] Unificada por ${quem}: recebeu a(s) fatura(s) ${listaSai}. Antes: ${_fatBRL(_fatLiquido(f0))}, venc. ${_fatData(f0.vencimento)}.${mot}`,
    alterado_por: quem, alterado_em: agora.toISOString(),
    fatura_pdf_path: null, fatura_pdf_pedido_em: agora.toISOString(),   // o PDF guardado virou mentira
  }).eq("id", fica).eq("status", "aberta").select("id");
  if (r2.error || !(r2.data || []).length) {
    await desfazTitulos();
    return erro("Não consegui atualizar a fatura Nº " + (f0.numero ?? "?") + (r2.error ? ": " + _fatEsc(r2.error.message) : " (ela mudou de status)") + ". Nada foi alterado.");
  }

  // 3) as outras saem (canceladas, com o histórico); falhou = tudo volta como estava
  msg.textContent = "Cancelando as faturas que entraram na unificada...";
  const cancelei = [];
  for (const d of sai) {
    const r3 = await sb.from("oct_faturas").update({
      status: "cancelada", auto_enviar: false, envio_pedido_em: null, fatura_pdf_pedido_em: null,
      observacoes: (d.f.observacoes ? d.f.observacoes + "\n" : "") +
        `[${quando}] Unificada na fatura Nº ${f0.numero ?? "?"} por ${quem}: ${d.titulos.length} título(s) passaram para ela.${mot}`,
      alterado_por: quem, alterado_em: agora.toISOString(),
    }).eq("id", d.f.id).eq("status", "aberta").select("id");
    if (r3.error || !(r3.data || []).length) {
      for (const c of cancelei) {
        await sb.from("oct_faturas").update({ status: "aberta", auto_enviar: c.f.auto_enviar, envio_pedido_em: c.f.envio_pedido_em,
          fatura_pdf_pedido_em: c.f.fatura_pdf_pedido_em, observacoes: c.f.observacoes, alterado_por: c.f.alterado_por, alterado_em: c.f.alterado_em }).eq("id", c.f.id);
      }
      await sb.from("oct_faturas").update(antes).eq("id", fica);
      await desfazTitulos();
      return erro("Não consegui cancelar a fatura Nº " + (d.f.numero ?? "?") + (r3.error ? ": " + _fatEsc(r3.error.message) : " (ela mudou de status)") + ". Desfiz a unificação: as faturas voltaram como estavam.");
    }
    cancelei.push(d);
  }

  _fatSelF().clear();
  _fatFechaModal();
  window._fatUni = null;
  alert(`Pronto: a fatura Nº ${f0.numero ?? ""} agora tem ${nTit} título(s) e vale R$ ${_fatMoney(novo.liq)}, vence em ${_fatData(venc)}.\n` +
    `Saíram (canceladas): ${sai.map(d => "Nº " + (d.f.numero ?? "?")).join(", ")}.\n\nO PDF da fatura está sendo refeito.` +
    (enviada ? " Como uma delas já tinha sido enviada, mande a fatura nova ao cliente (📤 Enviar)." : ""));
  _fatInvalidar();
  _fatRecarregar();
}

// ---------- PARCELAR FATURA (03/10/2026) — o "Parcelar" do TecnoX ----------
// Cada parcela vira uma fatura PRÓPRIA (número novo da série, boleto, envio e
// recebimento próprios) que aponta para a original em parcela_de -- como o
// TecnoX, que transforma a 258741 em "258741/1", "258741/2". A original fica
// 'parcelada': sai das abas e continua dona dos títulos (o extrato/PDF e os
// Detalhes da parcela mostram os títulos dela). Parcela o SALDO (líquido menos
// o que já foi recebido). Travas iguais às do Excluir: boleto vivo ou pago no
// Sicoob -- o boleto do valor inteiro continuaria valendo ao lado das parcelas.
function _fatSomaMeses(iso, meses) {
  const [a, m, d] = String(iso).split("-").map(Number);
  const alvo = new Date(a, m - 1 + meses, 1);
  const ult = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();   // 31/01 + 1 mês = 28 ou 29/02
  alvo.setDate(Math.min(d, ult));
  return _fatIsoLocal(alvo);
}

async function fatParcelarFatura(id) {
  if (!podeOuAvisa('faturar.parcelar')) return;
  _fatModal(`<div style="padding:24px;color:#9aa">Conferindo a fatura...</div>`);
  const d = await _fatExcluirDados(id);           // fatura + boletos + recebimentos
  if (d.erro) { _fatFechaModal(); alert(d.erro); return; }
  const f = d.f;
  if (!("parcela_de" in f)) { _fatFechaModal(); alert("Falta rodar repo/sql/SQL-FATURA-PARCELAS.sql no Supabase."); return; }
  if (f.status !== "aberta") { _fatFechaModal(); alert(`Só fatura em aberto se parcela (esta está "${f.status}").`); _fatRecarregar(); return; }
  if (f.parcela_de) {
    _fatFechaModal();
    alert("Esta fatura já é uma parcela. Para parcelar de outro jeito, desfaça o parcelamento (🗑 Excluir na parcela) e parcele a original de novo.");
    return;
  }
  const recebido = d.receb.reduce((a, r) => a + Number(r.valor || 0), 0);
  const saldo = +(_fatLiquido(f) - recebido).toFixed(2);
  const travas = [];
  d.boletos.filter(b => b.status === "registrado" || b.status === "pendente").forEach(b => travas.push(b.status === "pendente"
    ? "O boleto desta fatura está sendo registrado no Sicoob agora. Espere o registro, baixe o boleto no banco e parcele depois."
    : `O boleto <b>${_fatEsc(b.nosso_numero || "")}</b> (${_fatBRL(b.valor)}) está <b>registrado no Sicoob</b> com o valor inteiro.
       Baixe esse boleto no Sicoob antes de parcelar — cada parcela terá o seu. O Octano confere o banco de hora em hora.`));
  if (d.boletos.some(b => b.status === "liquidado") || d.receb.some(r => r.boleto_id)) {
    travas.push("O Sicoob já confirmou pagamento de boleto desta fatura.");
  }
  if (saldo <= 0.005) travas.push("Esta fatura não tem saldo a parcelar.");
  window._fatParc = { id, f, saldo };
  const venc0 = f.vencimento ? String(f.vencimento).slice(0, 10) : _fatHojeIso();
  const sel = (id2, ops, fn) => `<select id="${id2}" onchange="${fn}" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">${ops}</select>`;
  _fatModal(`
    <div style="background:#13151f;color:#c4b5fd;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🔀 Parcelar a fatura Nº ${f.numero ?? ""} — ${_fatEsc(f.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:16px 18px;color:#cdd6e0">
      <div style="background:#13151f;border-radius:8px;padding:10px 12px;font-size:0.84rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span>Saldo a parcelar: <b style="color:#f59e0b;font-size:1.05rem">${_fatBRL(saldo)}</b></span>
        ${recebido > 0 ? `<span style="color:#9aa">já recebido ${_fatBRL(recebido)} de ${_fatBRL(_fatLiquido(f))}</span>` : ""}</div>
      ${travas.map(t => `<div style="margin-top:10px;background:#2a1215;border:1px solid #7f1d1d;border-radius:8px;padding:10px 12px;font-size:0.8rem;color:#fecaca;line-height:1.45">⛔ ${t}</div>`).join("")}
      ${travas.length ? `<div style="display:flex;gap:8px;margin-top:14px"><button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Fechar</button></div>` : `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:12px">
        <div><label style="color:#9aa;font-size:0.74rem">Parcelas</label>
          ${sel("fpa-n", [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => `<option value="${n}">${n}x</option>`).join(""), "_fatParcMontar()")}</div>
        <div><label style="color:#9aa;font-size:0.74rem">1º vencimento</label>
          <input type="date" id="fpa-venc1" value="${venc0}" onchange="_fatParcMontar()"
            style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></div>
        <div><label style="color:#9aa;font-size:0.74rem">Intervalo</label>
          ${sel("fpa-int", `<option value="m">mensal (mesmo dia)</option><option value="7">a cada 7 dias</option><option value="10">a cada 10 dias</option>
            <option value="15">a cada 15 dias</option><option value="30">a cada 30 dias</option>`, "_fatParcMontar()")}</div>
      </div>
      <div id="fpa-tab" style="margin-top:12px"></div>
      <div id="fpa-soma" style="font-size:0.8rem;margin-top:6px"></div>
      <p style="color:#889;font-size:0.76rem;margin:10px 0 0;line-height:1.45">Cada parcela vira uma fatura (número novo) em Faturas em Aberto, com o
        PDF já pedido. A fatura Nº ${f.numero ?? ""} sai da lista e continua dona dos títulos. Para os boletos, marque as parcelas
        e use <b>🏦 Gerar boletos</b> no rodapé.</p>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:10px">Observação <span style="color:#667">(opcional — fica no histórico)</span></label>
      <input id="fpa-obs" placeholder="ex.: cliente pediu em 3x" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      <div id="fpa-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">Cancelar</button>
        <button id="fpa-ok" class="fat-btn" style="flex:2;background:#6d28d9;border-color:#6d28d9;color:#fff;font-weight:700"
          onclick="fatParcelarFaturaOk('${id}')">🔀 Parcelar</button></div>`}
    </div>`);
  if (!travas.length) _fatParcMontar();
}

// recalcula a tabela (valores iguais; o último absorve o centavo que sobra)
function _fatParcMontar() {
  const st = window._fatParc; if (!st) return;
  const n = Number(document.getElementById("fpa-n")?.value || 2);
  const v1 = document.getElementById("fpa-venc1")?.value || _fatHojeIso();
  const int = document.getElementById("fpa-int")?.value || "m";
  const cent = Math.round(st.saldo * 100), base = Math.floor(cent / n);
  const linhas = [];
  for (let k = 1; k <= n; k++) {
    const venc = int === "m" ? _fatSomaMeses(v1, k - 1) : _fatSomaDias(v1, Number(int) * (k - 1));
    const v = (k < n ? base : cent - base * (n - 1)) / 100;
    linhas.push(`<tr><td style="padding:4px 6px;color:#9aa">${k}/${n}</td>
      <td style="padding:4px 6px"><input type="date" id="fpa-dt${k}" value="${venc}"
        style="padding:6px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"></td>
      <td style="padding:4px 6px;text-align:right"><input type="number" step="0.01" min="0" id="fpa-val${k}" value="${v.toFixed(2)}" oninput="_fatParcSoma()"
        style="width:120px;padding:6px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#4ade80;font-weight:700;text-align:right"></td></tr>`);
  }
  document.getElementById("fpa-tab").innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:0.82rem">
    <thead><tr style="color:#9fb0c4;text-align:left"><th style="padding:4px 6px">Parcela</th><th style="padding:4px 6px">Vencimento</th>
      <th style="padding:4px 6px;text-align:right">Valor (R$)</th></tr></thead><tbody>${linhas.join("")}</tbody></table>`;
  _fatParcSoma();
}
function _fatParcLer() {
  const n = Number(document.getElementById("fpa-n")?.value || 0), out = [];
  for (let k = 1; k <= n; k++) {
    out.push({ k, venc: document.getElementById("fpa-dt" + k)?.value || "",
               valor: +Number(document.getElementById("fpa-val" + k)?.value || 0).toFixed(2) });
  }
  return out;
}
function _fatParcSoma() {
  const st = window._fatParc, el = document.getElementById("fpa-soma");
  if (!st || !el) return;
  const soma = _fatParcLer().reduce((a, x) => a + x.valor, 0);
  const dif = +(st.saldo - soma).toFixed(2);
  el.innerHTML = Math.abs(dif) < 0.005
    ? `<span style="color:#4ade80">Soma das parcelas: ${_fatBRL(soma)} ✓</span>`
    : `<span style="color:#f87171">Soma das parcelas: ${_fatBRL(soma)} — ${dif > 0 ? "faltam" : "sobram"} ${_fatBRL(Math.abs(dif))}</span>`;
}

async function fatParcelarFaturaOk(id) {
  if (!podeOuAvisa('faturar.parcelar')) return;
  const st = window._fatParc; if (!st || st.id !== id) return;
  const msg = document.getElementById("fpa-msg"), btn = document.getElementById("fpa-ok");
  const erro = t => { msg.style.color = "#f87171"; msg.textContent = t; btn.disabled = false; };
  const parcelas = _fatParcLer();
  if (parcelas.some(p => !p.venc)) return erro("Informe o vencimento de todas as parcelas.");
  if (parcelas.some(p => !(p.valor > 0))) return erro("Toda parcela precisa ter valor.");
  const soma = parcelas.reduce((a, x) => a + x.valor, 0);
  if (Math.abs(st.saldo - soma) >= 0.005) return erro(`A soma das parcelas (${_fatBRL(soma)}) tem de ser o saldo (${_fatBRL(st.saldo)}).`);
  if (parcelas.some(p => p.venc < _fatHojeIso()) && !confirm("Há parcela com vencimento anterior a hoje — ela nasce vencida. Parcelar assim mesmo?")) return;
  btn.disabled = true; msg.style.color = "#9aa"; msg.textContent = "Parcelando...";

  // confere de novo: entre abrir e confirmar, o banco pode ter pago o boleto
  const d = await _fatExcluirDados(id);
  if (d.erro) return erro(d.erro);
  const f = d.f;
  if (f.status !== "aberta" || f.parcela_de) return erro("A fatura mudou enquanto a janela estava aberta. Feche e confira.");
  if (d.boletos.some(b => ["registrado", "pendente", "liquidado"].includes(b.status))) return erro("Apareceu boleto vivo/pago nesta fatura. Feche e confira.");
  const rec = d.receb.reduce((a, r) => a + Number(r.valor || 0), 0);
  if (Math.abs(+(_fatLiquido(f) - rec).toFixed(2) - st.saldo) >= 0.005) return erro("O saldo mudou (entrou recebimento). Feche e abra de novo.");

  const quem = await _fatUsuario(), agora = new Date();
  const obs = (document.getElementById("fpa-obs")?.value || "").trim();
  // a NF-e anexada vale para o todo: as parcelas levam a mesma (o envio anexa)
  const nfe = {};
  ["nfe_chave", "nfe_numero", "nfe_serie", "nfe_emissao", "nfe_valor", "nfe_origem", "nfe_xml_path", "nfe_pdf_path"]
    .forEach(c => { if (f[c] != null) nfe[c] = f[c]; });
  const criadas = [];
  const desfaz = async () => {
    if (!criadas.length) return;
    const ids = criadas.map(c => c.id);
    const r = await sb.from("oct_faturas").delete().in("id", ids).select("id");
    if (r.error || (r.data || []).length < ids.length) {
      await sb.from("oct_faturas").update({ status: "cancelada", observacoes: "Parcela desfeita: o parcelamento falhou no meio" }).in("id", ids);
    }
  };
  for (const p of parcelas) {
    const base = {
      empresa_id: f.empresa_id, cliente_id: f.cliente_id, cliente_nome: f.cliente_nome || null,
      valor: p.valor, vencimento: p.venc, status: "aberta",
      parcela_de: f.id, parcela_num: p.k, parcela_total: parcelas.length,
      observacao: `Parcela ${p.k}/${parcelas.length} da fatura ${f.numero ?? ""}`,
      alterado_por: quem, alterado_em: agora.toISOString(),
      fatura_pdf_pedido_em: agora.toISOString(),          // o PDF da parcela já nasce pedido
      criado_por: quem,
      ...nfe,
    };
    let nova = null, ultimoErro = null;
    for (let tent = 0; tent < 4 && !nova; tent++) {
      const numero = await _fatProximoNumero();
      const r = await sb.from("oct_faturas").insert({ ...base, numero }).select("id,numero").single();
      if (!r.error) { nova = r.data; break; }
      ultimoErro = r.error;
      if (/criado_por/.test(r.error.message || "") && base.criado_por !== undefined) { delete base.criado_por; tent--; continue; }
      if (String(r.error.code) !== "23505") break;          // 23505 = número pego por outro; tenta o próximo
    }
    if (!nova) {
      await desfaz();
      return erro("Não consegui criar a parcela " + p.k + ": " + (ultimoErro?.message || "erro") + ". Nada foi alterado.");
    }
    criadas.push(nova);
  }
  const quando = agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const linha = `[${quando}] Parcelada em ${parcelas.length}x por ${quem}` + (obs ? ` (${obs})` : "") + ": faturas " +
    criadas.map((c, i) => `${c.numero} (${_fatData(parcelas[i].venc)} R$ ${_fatMoney(parcelas[i].valor)})`).join(", ") + ".";
  const r2 = await sb.from("oct_faturas").update({
    status: "parcelada", auto_enviar: false, envio_pedido_em: null,
    observacoes: (f.observacoes ? f.observacoes + "\n" : "") + linha, alterado_por: quem, alterado_em: agora.toISOString(),
  }).eq("id", f.id).eq("status", "aberta").select("id");
  if (r2.error || !(r2.data || []).length) {
    await desfaz();
    return erro("Não consegui marcar a fatura como parcelada" + (r2.error ? ": " + r2.error.message : "") +
      (/parcelada|check|violates/i.test(r2.error?.message || "") ? " — rode repo/sql/SQL-FATURA-PARCELAS.sql." : ". Nada foi alterado."));
  }
  _fatFechaModal();
  alert(`Fatura ${f.numero ?? ""} parcelada em ${parcelas.length}x: faturas ${criadas.map(c => c.numero).join(", ")}.\n\n` +
        "Para os boletos: marque as parcelas e use 🏦 Gerar boletos no rodapé.");
  _fatRecarregar();
}

// ---------- DESFAZER O PARCELAMENTO (🗑 Excluir numa parcela em aberto) ----------
// Voltar um passo de uma parcela é voltar a fatura original inteira. Só antes de
// qualquer dinheiro: parcela liquidada, recebimento ou boleto vivo/pago travam.
async function _fatParcDados(origId) {
  const { data: orig } = await sb.from("oct_faturas").select("*").eq("id", origId).maybeSingle();
  const { data: todas } = await sb.from("oct_faturas").select("*").eq("parcela_de", origId).order("parcela_num");
  const parcelas = (todas || []).filter(x => x.status !== "cancelada");
  const ids = parcelas.map(x => x.id);
  const bol = ids.length ? await _fatPorLotes(ids, l => sb.from("oct_boletos").select("fatura_id,nosso_numero,status,valor").in("fatura_id", l)) : { data: [] };
  const rec = ids.length ? await _fatPorLotes(ids, l => sb.from("oct_recebimentos_titulo").select("id,fatura_id,valor").in("fatura_id", l)) : { data: [] };
  const travas = [];
  parcelas.forEach(x => {
    const tag = `parcela ${x.parcela_num}/${x.parcela_total} (fatura ${x.numero ?? ""})`;
    if (x.status === "liquidada") travas.push(`A ${tag} já foi liquidada — exclua a liquidação dela antes.`);
    else if ((rec.data || []).some(r => r.fatura_id === x.id)) travas.push(`A ${tag} tem recebimento lançado — exclua-o antes.`);
    (bol.data || []).filter(b => b.fatura_id === x.id).forEach(b => {
      if (b.status === "registrado" || b.status === "pendente") travas.push(`O boleto ${_fatEsc(b.nosso_numero || "")} da ${tag} está no Sicoob — baixe-o no banco antes.`);
      if (b.status === "liquidado") travas.push(`O boleto ${_fatEsc(b.nosso_numero || "")} da ${tag} já foi pago no banco.`);
    });
  });
  return { orig, parcelas, travas };
}

async function fatDesfazerParcelas(origId) {
  if (!podeOuAvisa('faturar.excluir_fatura')) return;
  _fatModal(`<div style="padding:24px;color:#9aa">Conferindo as parcelas...</div>`);
  const d = await _fatParcDados(origId);
  if (!d.orig) { _fatFechaModal(); alert("Fatura original não encontrada."); return; }
  const o = d.orig;
  _fatModal(`
    <div style="background:#13151f;color:#f87171;padding:12px 18px;font-weight:600;border-radius:12px 12px 0 0;display:flex;justify-content:space-between">
      <span>🗑 Desfazer o parcelamento — fatura Nº ${o.numero ?? ""} · ${_fatEsc(o.cliente_nome || "")}</span>
      <span onclick="_fatFechaModal()" style="cursor:pointer">✕</span></div>
    <div style="padding:16px 18px;color:#cdd6e0">
      ${d.travas.length ? `<div style="font-size:0.84rem;color:#fecaca">O parcelamento não pode ser desfeito agora:</div>` + d.travas.map(t =>
        `<div style="margin-top:10px;background:#2a1215;border:1px solid #7f1d1d;border-radius:8px;padding:10px 12px;font-size:0.8rem;color:#fecaca">⛔ ${t}</div>`).join("") : `
      <div style="background:#13151f;border:1px solid #2a2d3e;border-radius:8px;padding:10px 12px;font-size:0.8rem;line-height:1.5">
        As ${d.parcelas.length} parcelas abaixo são <b>canceladas</b> e a fatura <b>Nº ${o.numero ?? ""}</b> volta inteira para
        Faturas em Aberto (${_fatBRL(_fatLiquido(o))}, vencimento ${_fatData(o.vencimento)}).<br>
        ${d.parcelas.map(x => `Nº ${x.numero ?? ""} · ${x.parcela_num}/${x.parcela_total} · vence ${_fatData(x.vencimento)} · <b>${_fatBRL(_fatLiquido(x))}</b>`).join("<br>")}</div>
      <label style="color:#9aa;font-size:0.74rem;display:block;margin-top:14px">Motivo <span style="color:#667">(obrigatório — fica no histórico)</span></label>
      <input id="fdp-motivo" placeholder="ex.: cliente vai pagar à vista" style="width:100%;padding:9px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
      <div id="fdp-msg" style="font-size:0.8rem;min-height:18px;margin-top:8px;color:#f87171"></div>`}
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="fat-btn" style="flex:1" onclick="_fatFechaModal()">${d.travas.length ? "Fechar" : "Cancelar"}</button>
        ${d.travas.length ? "" : `<button id="fdp-ok" class="fat-btn" style="flex:2;background:#991b1b;border-color:#991b1b;color:#fff;font-weight:700"
          onclick="fatDesfazerParcelasOk('${origId}')">🗑 Desfazer parcelamento</button>`}</div>
    </div>`);
  document.getElementById("fdp-motivo")?.focus();
}

async function fatDesfazerParcelasOk(origId) {
  if (!podeOuAvisa('faturar.excluir_fatura')) return;
  const msg = document.getElementById("fdp-msg"), btn = document.getElementById("fdp-ok");
  const erro = t => { msg.style.color = "#f87171"; msg.textContent = t; btn.disabled = false; };
  const motivo = (document.getElementById("fdp-motivo")?.value || "").trim();
  if (!motivo) return erro("Escreva o motivo — fica registrado.");
  btn.disabled = true; msg.style.color = "#9aa"; msg.textContent = "Desfazendo...";
  const d = await _fatParcDados(origId);
  if (!d.orig || d.orig.status !== "parcelada") return erro("A fatura original mudou. Feche e confira.");
  if (d.travas.length) return erro("Apareceu uma trava agora (ex.: recebimento ou boleto). Feche e abra de novo.");
  const quem = await _fatUsuario(), agora = new Date();
  const quando = agora.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const ids = d.parcelas.map(x => x.id);
  const o = d.orig;
  // 1) a original volta (só se ainda parcelada)
  const r1 = await sb.from("oct_faturas").update({
    status: "aberta", alterado_por: quem, alterado_em: agora.toISOString(),
    observacoes: (o.observacoes ? o.observacoes + "\n" : "") + `[${quando}] Parcelamento desfeito por ${quem}: ${motivo}. Parcelas canceladas: ${d.parcelas.map(x => x.numero).join(", ")}.`,
  }).eq("id", o.id).eq("status", "parcelada").select("id");
  if (r1.error || !(r1.data || []).length) return erro("Não consegui reabrir a fatura original: " + (r1.error?.message || "ela mudou de status"));
  // 2) as parcelas saem; falhou = a original volta a parcelada
  if (ids.length) {
    const r2 = await sb.from("oct_faturas").update({
      status: "cancelada", auto_enviar: false, envio_pedido_em: null, fatura_pdf_pedido_em: null,
      alterado_por: quem, alterado_em: agora.toISOString(),
      observacoes: `[${quando}] Cancelada: parcelamento da fatura ${o.numero ?? ""} desfeito por ${quem} (${motivo}).`,
    }).in("id", ids).eq("status", "aberta").select("id");
    if (r2.error || (r2.data || []).length < ids.length) {
      if (!(r2.data || []).length) {
        await sb.from("oct_faturas").update({ status: "parcelada", observacoes: o.observacoes }).eq("id", o.id);
        return erro("Não consegui cancelar as parcelas" + (r2.error ? ": " + r2.error.message : "") + ". Nada foi alterado.");
      }
    }
  }
  _fatFechaModal();
  alert(`Parcelamento desfeito. A fatura ${o.numero ?? ""} voltou inteira para Faturas em Aberto.`);
  _fatRecarregar();
}

// ---------- RECIBO (03/10/2026) — o "Recibo" do TecnoX ----------
// Recibo de pagamento da fatura para imprimir/entregar ao cliente: emitente,
// pagador, valor por extenso, o que foi pago (data/forma) e as notas a que se
// refere. Abre numa janela própria (a janela abre NO CLIQUE -- depois de esperar
// o banco o navegador bloquearia como pop-up) e se imprime pelo navegador.
const _FAT_UNI = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
  "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const _FAT_DEZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const _FAT_CEM = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
function _fatAte999(n) {
  if (!n) return "";
  if (n === 100) return "cem";
  const c = Math.floor(n / 100), r = n % 100, d = Math.floor(r / 10), u = r % 10, p = [];
  if (c) p.push(_FAT_CEM[c]);
  if (r > 0 && r < 20) p.push(_FAT_UNI[r]);
  else { if (d) p.push(_FAT_DEZ[d]); if (u) p.push(_FAT_UNI[u]); }
  return p.join(" e ");
}
function _fatExtenso(valor) {
  const tot = Math.round(Number(valor || 0) * 100), inteiro = Math.floor(tot / 100), cent = tot % 100;
  const mi = Math.floor(inteiro / 1e6), mil = Math.floor((inteiro % 1e6) / 1000), res = inteiro % 1000, g = [];
  if (mi) g.push([mi, `${_fatAte999(mi)} ${mi === 1 ? "milhão" : "milhões"}`]);
  if (mil) g.push([mil, mil === 1 ? "mil" : `${_fatAte999(mil)} mil`]);
  if (res) g.push([res, _fatAte999(res)]);
  // "treze mil seiscentos e cinquenta" -- o "e" entre os grupos só entra antes do
  // último quando ele é menor que cem ou centena redonda ("mil e cem", "mil e vinte")
  const ext = g.map(([n, txt], i) => (i === 0 ? "" : (i === g.length - 1 && (n < 100 || n % 100 === 0)) ? " e " : " ") + txt).join("");
  let t = inteiro ? ext + (inteiro === 1 ? " real" : (!res && !mil && mi ? " de reais" : " reais")) : "";
  if (cent) t += (t ? " e " : "") + _fatAte999(cent) + (cent === 1 ? " centavo" : " centavos");
  return t || "zero real";
}
function _fatDataExtenso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(_fatIsoLocal(iso) || "");
  if (!m) return "";
  const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  return `${Number(m[3])} de ${meses[Number(m[2]) - 1]} de ${m[1]}`;
}

async function fatRecibo(id) {
  if (!podeOuAvisa('faturar.imprimir')) return;
  const w = window.open("", "_blank", "width=860,height=940");
  if (!w) { alert("O navegador bloqueou a janela do recibo. Libere pop-ups para o Octano e tente de novo."); return; }
  w.document.write("<p style='font-family:Arial,sans-serif;padding:24px;color:#555'>Montando o recibo...</p>");
  try {
    const { data: f } = await sb.from("oct_faturas").select("*").eq("id", id).maybeSingle();
    if (!f) throw new Error("fatura não encontrada");
    const dona = f.parcela_de || f.id;
    const [emp, cli, rec, tit, orig] = await Promise.all([
      sb.from("oct_empresas").select("*").eq("id", f.empresa_id).maybeSingle(),
      f.cliente_id ? sb.from("oct_pessoas").select("*").eq("id", f.cliente_id).maybeSingle() : Promise.resolve({ data: null }),
      sb.from("oct_recebimentos_titulo").select("*").eq("fatura_id", id).order("data_recebimento").order("id"),
      _fatTodas(() => sb.from("oct_pdv_notas_prazo").select("id,numero_nfe,registrado_em,valor")
        .eq("fatura_id", dona).order("registrado_em").order("id")),
      f.parcela_de ? sb.from("oct_faturas").select("numero").eq("id", f.parcela_de).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const html = _fatReciboHtml(f, emp.data || {}, cli.data || {}, rec.data || [], tit.data || [], orig.data);
    w.document.open(); w.document.write(html); w.document.close();
  } catch (e) {
    w.document.body.innerHTML = `<p style="font-family:Arial,sans-serif;padding:24px;color:#b00">Erro ao montar o recibo: ${_fatEsc(e.message || e)}</p>`;
  }
}

function _fatReciboHtml(f, emp, cli, recs, titulos, orig) {
  const e = _fatEsc, liq = _fatLiquido(f);
  const pago = recs.length ? +recs.reduce((a, r) => a + Number(r.valor || 0) + Number(r.juros || 0) - Number(r.desconto || 0), 0).toFixed(2) : liq;
  const principal = recs.length ? recs.reduce((a, r) => a + Number(r.valor || 0), 0) : liq;
  const saldo = +(liq - principal).toFixed(2);
  const ultData = recs.length ? recs[recs.length - 1].data_recebimento : (f.liquidado_em || _fatHojeIso());
  const num = `${f.numero ?? ""}${f.parcela_de ? ` (parcela ${f.parcela_num}/${f.parcela_total} da fatura ${orig?.numero ?? ""})` : ""}`;
  const datas = titulos.map(t => _fatIsoLocal(t.registrado_em)).filter(Boolean).sort();
  const periodo = datas.length ? (datas[0] === datas[datas.length - 1] ? `de ${_fatData(datas[0])}` : `de ${_fatData(datas[0])} a ${_fatData(datas[datas.length - 1])}`) : "";
  const doc = cli.documento || cli.cnpj || cli.cpf || "";
  const end = [emp.endereco, emp.numero].filter(Boolean).join(", ");
  const cid = [emp.cidade, emp.uf].filter(Boolean).join("/");
  const pagLinhas = recs.map(r => `<tr><td>${_fatData(r.data_recebimento)}</td><td>${e(r.forma || "—")}</td>
      <td class="r">${_fatMoney(r.valor)}</td><td class="r">${Number(r.juros || 0) ? _fatMoney(r.juros) : "—"}</td>
      <td class="r">${Number(r.desconto || 0) ? _fatMoney(r.desconto) : "—"}</td>
      <td class="r"><b>${_fatMoney(Number(r.valor || 0) + Number(r.juros || 0) - Number(r.desconto || 0))}</b></td></tr>`).join("");
  const notas = titulos.map(t => `${t.numero_nfe ? "Cupom " + e(t.numero_nfe) : "Nota"} (${_fatData(t.registrado_em)}) R$ ${_fatMoney(t.valor)}`).join(" · ");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Recibo — Fatura ${e(String(f.numero ?? ""))}</title>
<style>
  @page { size: A4; margin: 12mm }
  :root { color-scheme: light }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff; margin: 0 }
  .barra { padding: 10px 16px; background: #f1f1f1; border-bottom: 1px solid #ccc; display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #555 }
  .barra button { font-size: 14px; padding: 7px 16px; cursor: pointer }
  .rec { border: 1.5px solid #111; padding: 18px 22px; max-width: 178mm; margin: 14px auto }
  h1 { font-size: 22px; letter-spacing: 8px; text-align: center; margin: 0 0 12px }
  .topo { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; border-bottom: 1px solid #111; padding-bottom: 10px; margin-bottom: 12px }
  .emit { font-size: 11.5px; line-height: 1.45 } .emit b { font-size: 14px }
  .caixa { text-align: right } .valor { border: 1.5px solid #111; padding: 6px 14px; font-size: 19px; font-weight: bold; white-space: nowrap; display: inline-block }
  .num { font-size: 11px; margin-top: 5px }
  p.corpo { font-size: 13.5px; line-height: 1.85; text-align: justify; margin: 10px 0 }
  table { width: 100%; border-collapse: collapse; font-size: 11.5px; margin: 6px 0 10px }
  th, td { border: 1px solid #999; padding: 4px 7px } th { background: #eee; text-align: left } .r { text-align: right }
  .notas { font-size: 10.5px; color: #333; line-height: 1.5; margin: 4px 0 10px }
  .local { margin-top: 16px; font-size: 13.5px; text-align: right }
  .ass { margin: 48px auto 0; width: 68%; border-top: 1px solid #111; text-align: center; font-size: 12px; padding-top: 5px; line-height: 1.4 }
  .rodape { font-size: 9px; color: #777; text-align: center; margin-top: 16px }
  @media print { .barra { display: none } .rec { margin: 0 auto } }
</style></head><body>
<div class="barra"><span>Recibo da fatura ${e(String(f.numero ?? ""))} — confira e imprima</span><button onclick="window.print()">🖨 Imprimir</button></div>
<div class="rec">
  <h1>RECIBO</h1>
  <div class="topo">
    <div class="emit"><b>${e(emp.nome || emp.razao_social || "")}</b><br>${emp.cnpj ? "CNPJ " + e(emp.cnpj) + "<br>" : ""}${e(end)}${cid ? " — " + e(cid) : ""}${emp.cep ? " · CEP " + e(emp.cep) : ""}</div>
    <div class="caixa"><div class="valor">R$ ${_fatMoney(pago)}</div><div class="num">Fatura nº ${e(num)}</div></div>
  </div>
  <p class="corpo">Recebemos de <b>${e(cli.nome || f.cliente_nome || "")}</b>${doc ? ", CPF/CNPJ " + e(doc) : ""}, a importância de
    <b>R$ ${_fatMoney(pago)}</b> (${e(_fatExtenso(pago))}), referente ${saldo > 0.005 ? "a pagamento parcial" : "ao pagamento"} da
    <b>fatura nº ${e(num)}</b>, emitida em ${_fatData(f.emissao || f.criado_em)} com vencimento em ${_fatData(f.vencimento)},
    correspondente a ${titulos.length} nota(s) de venda a prazo ${periodo}.</p>
  ${recs.length ? `<table><thead><tr><th>Data</th><th>Forma</th><th class="r">Valor</th><th class="r">Juros/multa</th><th class="r">Desconto</th><th class="r">Total pago</th></tr></thead>
    <tbody>${pagLinhas}</tbody></table>` : `<p class="corpo">Forma: ${e(f.forma_liquidacao || "—")} · liquidada em ${_fatData(f.liquidado_em)}.</p>`}
  ${notas ? `<div class="notas"><b>Notas:</b> ${notas}</div>` : ""}
  <p class="corpo">${saldo > 0.005
    ? `Fica em aberto o saldo de <b>R$ ${_fatMoney(saldo)}</b> desta fatura.`
    : `Para clareza, firmamos o presente, dando plena quitação ${f.parcela_de ? "desta parcela" : "desta fatura"}.`}</p>
  <div class="local">${e(emp.cidade || "")}${emp.cidade ? ", " : ""}${_fatDataExtenso(ultData)}.</div>
  <div class="ass">${e(emp.nome || emp.razao_social || "")}${emp.cnpj ? "<br>CNPJ " + e(emp.cnpj) : ""}</div>
  <div class="rodape">Documento gerado pelo Octano Sistemas em ${new Date().toLocaleString("pt-BR")}</div>
</div>
<script>setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 400);<\/script>
</body></html>`;
}

function _fatEstilo() {
  return `<style>
  .fat-janela{background:#0f1119;border:1px solid #2a2d3e;border-radius:12px;margin:16px;color:#dbe2ea;font-size:12px;overflow:hidden}
  .fat-titbar{background:#13151f;color:#f97316;padding:11px 16px;font-weight:600;font-size:15px;border-bottom:1px solid #2a2d3e}
  .fat-abas{display:flex;gap:2px;background:#13151f;border-bottom:1px solid #2a2d3e;padding:0 10px}
  .fat-aba{background:transparent;border:none;border-bottom:2px solid transparent;color:#9aa;padding:10px 16px;cursor:pointer;font-size:12px}
  .fat-aba:hover{color:#fff}.fat-aba.ativa{color:#f97316;border-bottom-color:#f97316}
  .fat-filtros{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid #2a2d3e;color:#9aa}
  .fat-sel,.fat-inp{border:1px solid #2a2d3e;border-radius:6px;padding:6px 9px;font-size:12px;background:#0b0d14;color:#e5e7eb}
  .fat-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;padding:12px 14px}
  .fat-card{background:#13151f;border:1px solid #2a2d3e;border-radius:10px;padding:12px}
  .fat-card-nome{color:#cdd6e0;font-weight:600;font-size:0.86rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .fat-card-val{color:#f59e0b;font-weight:700;font-size:1.05rem;margin-top:3px}
  .fat-card-qtd{color:#6b7688;font-size:0.72rem;margin-top:2px}
  .fat-gridwrap{overflow:auto;max-height:52vh;background:#0f1119}
  /* 03/10/2026, pedido do Ronan: título, abas, filtros e os cartões/resumo ficam
     parados e SÓ A TABELA ROLA. A janela do Faturar ocupa a área de conteúdo
     inteira (coluna flex) e a tabela fica com o que sobra -- antes a página
     rolava inteira e a tabela rolava de novo por dentro (duas barras). Tela
     baixa demais (< 460 px) volta a rolar a página, para nada sumir. */
  #conteudo:has(> #fat-janela){display:flex;flex-direction:column}
  #fat-janela{flex:1 1 auto;min-height:460px;display:flex;flex-direction:column;box-sizing:border-box}
  #fat-janela > .fat-titbar, #fat-janela > .fat-abas, #fat-janela > #fat-filtros-c{flex:0 0 auto}
  #fat-filtros-c{background:#11141d}
  .fat-c-g{display:inline-flex;align-items:center;gap:6px}
  .fat-c-off{opacity:.35}
  .fat-sa{display:inline-block;margin-left:6px;padding:0 7px;border-radius:9px;background:#2a2010;color:#f0c98a;font-size:10px;border:1px solid #63501f;cursor:help;white-space:nowrap}
  .fat-dir-tag{display:inline-block;padding:0 7px;border-radius:9px;background:#2a1a0c;color:#fdba74;font-size:10px;border:1px solid #7c2d12;cursor:help}
  tr.fat-conf-ok > td{background:rgba(22,163,74,.08)}
  .fat-parc{display:inline-block;margin-left:4px;padding:0 6px;border-radius:9px;background:#2b2140;color:#c4b5fd;font-size:10px;border:1px solid #4c3b78;cursor:help}
  .fat-devs{display:flex;align-items:center;gap:10px;padding:6px 14px;border-bottom:1px solid #2a2d3e;background:#11141d;min-width:0}
  .fat-devs-bt{background:transparent;border:none;color:#9aa;font-size:11.5px;cursor:pointer;white-space:nowrap;padding:3px 0}
  .fat-devs-bt:hover{color:#fff}
  .fat-devs-lista{display:flex;gap:6px;overflow-x:auto;white-space:nowrap;min-width:0;flex:1;scrollbar-width:thin}
  .fat-dev{background:#13151f;border:1px solid #2a2d3e;border-radius:14px;padding:3px 10px;font-size:11.5px;color:#cdd6e0;flex:0 0 auto}
  .fat-dev b{color:#f59e0b}
  .fat-dev-nome{display:inline-block;max-width:210px;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
  .fat-dev-nome[onclick]{cursor:pointer}.fat-dev-nome[onclick]:hover{color:#f97316;text-decoration:underline}
  .fat-dev-q{color:#6b7688;font-size:10.5px}
  .fat-dev-cob{cursor:pointer}
  #fat-janela > #fat-corpo{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
  #fat-corpo > *{flex:0 0 auto}
  #fat-corpo > .fat-gridwrap{flex:1 1 auto;min-height:140px;max-height:none}
  .fat-grid{width:100%;border-collapse:collapse;font-size:12px;color:#cdd6e0}
  .fat-grid th{background:#1a1d2e;color:#9fb0c4;text-align:left;padding:8px;border-bottom:1px solid #2a2d3e;position:sticky;top:0}
  .fat-grid th[onclick]:hover{background:#232840;color:#fff}
  .fat-td{padding:6px 8px;border-bottom:1px solid #1c2130}
  .fat-r{text-align:right;font-variant-numeric:tabular-nums}
  .fat-grid tbody tr:nth-child(even){background:#141824}
  .fat-grid tbody tr.fat-cursor{background:#1f2a3d !important;box-shadow:inset 3px 0 0 #f97316}
  .fat-grid tbody tr:hover{background:#1a2130}
  .fat-rodape{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding:11px 14px;background:#13151f;border-top:2px solid #f97316;position:sticky;bottom:0;z-index:6}
  .fat-btn{background:#1b2130;border:1px solid #2f3446;border-radius:6px;padding:7px 12px;font-size:12px;color:#c7d0dc;cursor:pointer}
  .fat-btn:hover{background:#242c3e;color:#fff}
  .fat-btn.azul{background:#f97316;color:#fff;border-color:#f97316}.fat-btn.azul:hover{background:#ea6a0c}
  .fat-btn.mini{padding:4px 9px;font-size:11px}
  .fat-btn.fat-func-on{background:#0e7490;border-color:#22d3ee;color:#fff;font-weight:600}
  .fat-btn:disabled,.fat-grid button:disabled{opacity:.35;cursor:not-allowed;filter:grayscale(.6)}
  .fat-lote:disabled{opacity:.35;cursor:not-allowed;filter:grayscale(.6)}
  .fat-grid thead th:first-child input,.fat-td input[type=checkbox]{cursor:pointer}
  .fat-abtn{border:none;border-radius:5px;padding:5px 8px;font-size:10.5px;color:#fff;cursor:pointer;margin:1px 2px;white-space:nowrap;font-weight:600}
  .fat-abtn:hover{filter:brightness(1.15)}
  </style>`;
}

// build faturar-actions-v2

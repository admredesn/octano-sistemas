// ============================================================
// MÓDULO FECHAMENTO DE CAIXA (retaguarda) — RÉPLICA FIEL do TecnoX
// Lista de turnos + detalhe idêntico (cabeçalho, árvore de módulos, colunas
// Recebimentos × Vendas/Saídas, painel Observação/botões/Acréscimo-Desconto).
// Lê os dados próprios do octano: oct_pdv_turnos, oct_pdv_vendas (itens/pagamentos),
// oct_pdv_caixa. Combustível×produto pelos ITENS do cupom (item tipo 'abastecimento'
// = combustível), espelhando a vw_log_valores_turno do TecnoX.
// ============================================================

function _fcGrupoForma(cod) {
  const c = String(cod || '').padStart(2, '0');
  if (c === '01') return 'dinheiro';
  if (c === '02') return 'cheque';
  if (['03', '04', '10', '11', '12', '13'].includes(c)) return 'cartao';
  if (['17', '18', '19'].includes(c)) return 'pix';
  if (['15', '31'].includes(c)) return 'boleto';
  if (['05', '99', '90'].includes(c)) return 'prazo';   // 05 = crédito loja = nota a prazo
  return 'outros';
}
// A fila grava o código `forma` genérico (99) mas o `forma_nome` tem o real
// ("Cartão", "Crédito", "Pix"…). Prefere o NOME; sem nome, cai no código.
function _fcGrupoNome(nome, cod) {
  const n = String(nome || '').toLowerCase();
  if (n) {
    // CRÉDITO DO CLIENTE (haver) antes de tudo (20/10/2026, Florestal caixa 1207): "Crédito do cliente" tem "créd"
    // e virava CARTÃO — e a troca pelo extrato da maquininha TIRAVA o cupom do caixa (não está no extrato): os
    // R$ 1.759,12 do Marcus viraram falta. É o crédito já pago antes, gasto agora: linha própria "Vale Haver".
    if (n.indexOf('crédito do cliente') >= 0 || n.indexOf('credito do cliente') >= 0 || /\bhaver\b/.test(n)) return 'haver';
    // FROTA antes de cartão (18/08): "cartão frota"/Prime/Fit/TicketLog/GoodCard
    // é outra natureza — liquida pela administradora, não pela adquirente.
    // mesma lista do sync_pagamentos_tecnox.py (FROTA)
    if (n.indexOf('frota') >= 0 || n.indexOf('prime') >= 0 || n.indexOf('fit') >= 0
        || n.indexOf('ticket') >= 0 || n.indexOf('good') >= 0 || n.indexOf('ecx') >= 0
        || n.indexOf('valecard') >= 0 || n.indexOf('vale card') >= 0
        || n.indexOf('agilli') >= 0 || n.indexOf('neo') >= 0
        || n.indexOf('sem parar') >= 0 || n.indexOf('abastece') >= 0
        || n.indexOf('wex') >= 0) return 'frota';
    if (n.indexOf('dinheiro') >= 0) return 'dinheiro';
    // PIX CNPJ (16/10/2026): cai direto no banco, não na maquininha — grupo próprio (o extrato do PagBank não o repõe)
    if (n.indexOf('pix') >= 0) return n.indexOf('cnpj') >= 0 ? 'pix_cnpj' : 'pix';
    if (n.indexOf('créd') >= 0 || n.indexOf('cred') >= 0 || n === 'cartão' || n === 'cartao'
        || n.indexOf('déb') >= 0 || n.indexOf('deb') >= 0) return 'cartao';
    if (n.indexOf('prazo') >= 0) return 'prazo';
    if (n.indexOf('cheque') >= 0) return 'cheque';
  }
  return _fcGrupoForma(cod);
}
// LANÇAMENTO DE CAIXA DO PDV (oct_pdv_caixa: receita/despesa) EM PIX, CARTÃO, CHEQUE OU FROTA (28/11/2026, SEVEN turno 90:
// o "saque cartão" = receita de R$ 150 em Pix + despesa de R$ 125 em dinheiro; a receita contava como dinheiro na gaveta).
// Devolve o grupo da forma (cartao/pix/pix_cnpj/cheque/frota) ou null (dinheiro, sem forma, "Outros": gaveta, como antes).
function _fcCaixaBanco(forma) {
  const g = String(forma || '').trim() ? _fcGrupoNome(String(forma), '') : null;
  return ['cartao', 'pix', 'pix_cnpj', 'cheque', 'frota'].includes(g) ? g : null;
}
function fcEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fcMoney(v) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fcNum(v, casas) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas || 0, maximumFractionDigits: casas || 0 }); }
// data PURA 'AAAA-MM-DD' (data_recebimento do título) vira meia-noite UTC no new Date → 21h do dia anterior em Brasília
// (29/10/2026, Ronan: recebimento de 29/10 aparecia 28/10 em Títulos Recebidos) — formata direto, sem fuso
function _fcData(v) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  return m ? m[3] + '/' + m[2] + '/' + m[1] : new Date(v).toLocaleDateString('pt-BR');
}
function _fcHora(v) { return v ? new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
// hora p/ campos do NÚCLEO (fila/receb/pista/vales/cancelamentos): gravados em
// hora LOCAL com +00:00 falso — exibir direto pelo _fcHora deslocava 3h (20/08).
function _fcHoraLocal(v) { return v ? new Date(_fcTsLocal(v)).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
// DATA + HORA nos balões de lançamento (20/10/2026, Ronan: "preciso que apareça a data do recebimento"): dd/mm hh:mm:ss
function _fcDataHora(v) {
  if (!v) return '';
  const d = new Date(v);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function _fcDataHoraLocal(v) { return v ? _fcDataHora(_fcTsLocal(v)) : ''; }

async function moduloFCaixa() {
  const conteudo = document.getElementById('conteudo');
  conteudo.innerHTML = '<p style="color:#888;padding:20px">Carregando...</p>';
  const session = await getSession();
  const { data: perfil } = await sb.from('oct_perfis').select('empresa_id').eq('id', session.user.id).single();
  const eid = ((typeof empresaAtiva === 'function') ? empresaAtiva() : perfil?.empresa_id);
  if (!eid) { conteudo.innerHTML = '<p style="color:#f44;padding:20px">Configure sua empresa.</p>'; return; }
  window._fcEmpresaId = eid;
  if (!window._fcDe || !window._fcAte) {
    const hoje = new Date();
    const de = new Date(hoje.getTime() - 30 * 86400000);
    window._fcAte = hoje.toISOString().slice(0, 10);
    window._fcDe = de.toISOString().slice(0, 10);
  }
  await fcListar();
}

// ---- FUSO: os dois relógios do sistema (ver comentário nas janelas) ----
// turno (aberto_em/fechado_em): UTC verdadeiro → parseia direto.
function _fcTsUtc(s) { return s ? new Date(s).getTime() : 0; }
// troco inicial copiado do TecnoX (sync_caixa_tecnox.py grava assim a 1ª linha de tab_suprimento)
function _fcEhTrocoInicialTecnox(m) {
  const d = String((m && m.descricao) || '').toUpperCase();
  return d.includes('TROCO INICIAL') && d.includes('TECNOX');
}
// sangria que o TecnoX lança sozinho a cada depósito no cofre ("SANGRIA AUTOMATICA BRINKS (TecnoX)")
function _fcEhSangriaCofreTecnox(m) {
  const d = String((m && m.descricao) || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return d.includes('SANGRIA AUTOMATICA') && d.includes('TECNOX');
}
// fila/recebimentos: hora LOCAL com +00:00 falso carimbado pelo Postgres →
// tira o sufixo e parseia como hora local do navegador.
function _fcTsLocal(s) {
  if (!s) return 0;
  const semTz = String(s).replace(/(\+00:?00|Z)$/, '');
  const t = new Date(semTz).getTime();
  return isNaN(t) ? 0 : t;
}

// Busca TODAS as páginas de uma consulta (o PostgREST corta em 1000 linhas por
// request — era isso que zerava os turnos a partir de 10/08: a fila do período
// passava de 1000 itens e os últimos dias ficavam de fora). fazQuery é uma
// função que MONTA a query (não dá p/ reusar o mesmo builder duas vezes).
async function _fcTudo(fazQuery) {
  const tudo = [];
  for (let p = 0; p < 20; p++) {               // teto de segurança: 20.000 linhas
    let lote = [];
    try {
      const { data } = await fazQuery().range(p * 1000, p * 1000 + 999);
      lote = data || [];
    } catch (e) { break; }
    tudo.push(...lote);
    if (lote.length < 1000) break;
  }
  return { data: tudo };
}

async function fcCarregarDados() {
  const eid = window._fcEmpresaId;
  const de = window._fcDe + 'T00:00:00';
  const ate = window._fcAte + 'T23:59:59';
  // 'mesclado' (05/10/2026): turno aberto em DOBRO no PDV por cima do turno real do
  // TecnoX -- o que apontava para ele foi para o real e ele ficou com janela zero.
  const { data: turnos } = await sb.from('oct_pdv_turnos').select('*')
    .eq('empresa_id', eid).gte('aberto_em', de).lte('aberto_em', ate)
    .or('status.is.null,status.neq.mesclado')
    .order('aberto_em', { ascending: false });
  const lista = turnos || [];
  if (!lista.length) return { turnos: [], porTurno: {} };
  // PISO DO VÃO (20/08): o turno imediatamente ANTERIOR ao período filtrado
  // (fora da lista) define até onde o passado pertence a ele. Sem esse piso, a
  // regra do vão fazia o 1º turno da lista engolir tudo que a consulta trouxesse
  // de antes — filtrando 1 dia, o turno 43 saltava de 5.150 para 13.090.
  let pisoVao = 0, tetoVao = 0;
  try {
    const { data: ant } = await sb.from('oct_pdv_turnos')
      .select('aberto_em,fechado_em').eq('empresa_id', eid)
      .lt('aberto_em', de).order('aberto_em', { ascending: false }).limit(1);
    if (ant && ant.length) pisoVao = _fcTsUtc(ant[0].fechado_em || ant[0].aberto_em);
    // TETO simétrico: o turno seguinte ao período (fora da lista) reivindica o
    // que vier depois da abertura dele — senão o ÚLTIMO turno da lista engolia
    // o futuro pela regra "sem próximo → último" (44 saltava p/ 7.245).
    const { data: dep } = await sb.from('oct_pdv_turnos')
      .select('aberto_em').eq('empresa_id', eid)
      .gt('aberto_em', ate).order('aberto_em', { ascending: true }).limit(1);
    if (dep && dep.length) tetoVao = _fcTsUtc(dep[0].aberto_em);
  } catch (e) { /* sem vizinhos: piso/teto 0 (pega tudo, como antes) */ }
  const ids = lista.map(t => t.id);
  // janela total do período p/ o que NÃO tem turno_id (recebimentos por horário)
  const janIni0 = lista.reduce((m, t) => t.aberto_em && t.aberto_em < m ? t.aberto_em : m, ate);
  const janFim0 = lista.reduce((m, t) => {
    const f = t.fechado_em || new Date().toISOString();
    return f > m ? f : m;
  }, de);
  // FOLGA na CONSULTA (20/08 — era ±6h e ficou curta): fila/receb/pista têm
  // +00:00 FALSO (hora local gravada como UTC) e o turno é UTC real — só o
  // deslocamento já come 3h. Somando a REGRA DO VÃO (abastecimento de horas
  // antes da abertura entra no turno seguinte: madrugada → 1º turno), a borda
  // sumia quando o período filtrado era curto. Sintoma real: filtrando só
  // 19/08, o turno 43 perdia o abastecimento das 05:58 (−59,80) e a venda de
  // combustível não batia com o TecnoX. Folga de 36h cobre madrugada + fuso.
  const janIni = new Date(_fcTsUtc(janIni0) - 36 * 3600e3).toISOString();
  const janFim = new Date(_fcTsUtc(janFim0) + 12 * 3600e3).toISOString();
  // A ORDEM AQUI TEM DE SEGUIR A ORDEM DAS CONSULTAS ABAIXO, uma a uma.
  // Em 25/08 a consulta de notas a prazo entrou ANTES da pista e o destructuring
  // não acompanhou: `pRes` passou a receber as notas e a VENDA DE COMBUSTÍVEL do
  // Florestal foi a zero. Ao mexer nesta lista, conferir os dois lados.
  const [vRes, cRes, aggRes, fRes, rRes, vlRes, tRes, npRes, pRes, afRes] = await Promise.all([
    // PAGINADO: o PostgREST corta em 1000 linhas. Um mes do Florestal tem 3.851
    // vendas espelhadas do TecnoX -- sem paginar, os turnos do meio da lista
    // sumiam e a tela mostrava RECEBIMENTO ZERO num turno que tinha tudo
    // registrado (caso 02/08). As outras consultas grandes ja' usavam _fcTudo.
    // SEM os itens: eles pesam 1,3 MB no mes e a tela travava em "Carregando
    // turnos...". O total por turno (combustivel x produto) vem agregado da
    // view oct_v_turno_venda; o JSON so' e' aberto no turno que o operador
    // abre. ORDER obrigatorio ao paginar -- sem ordem estavel as paginas nao
    // se encaixam e linhas somem (das 80 vendas do turno vinham 2).
    _fcTudo(() => sb.from('oct_pdv_vendas').select('id,turno_id,valor_total,pagamentos,status')
      .eq('empresa_id', eid).in('turno_id', ids).order('id')),
    sb.from('oct_pdv_caixa').select('id,turno_id,tipo,forma,valor,descricao').eq('empresa_id', eid).in('turno_id', ids),
    // venda por turno ja' somada no banco (59 linhas em vez de 3.808 vendas). Colunas do valor COBRADO (19/10/2026,
    // SQL-VIEW-VENDA-TURNO-COBRADO.sql): sem o SQL rodado, cai na leitura antiga e a tela segue como antes.
    // + loja_bruto/desconto/acrescimo (05/11/2026, SQL-VIEW-VENDA-TURNO-DESC-ACR.sql): descontos e acréscimos à parte.
    // + desconto_tecnox/acrescimo_tecnox (05/11/2026): os mesmos, nos cupons espelhados do TecnoX (bomba casada no item).
    sb.from('oct_v_turno_venda').select('turno_id,cupons,venda_comb,litros_comb,venda_prod,comb_cobrado,comb_bomba,loja_cupom,loja_bruto,desconto,acrescimo,desconto_tecnox,acrescimo_tecnox')
      .eq('empresa_id', eid).in('turno_id', ids)
      .then(r => (r && r.error) ? sb.from('oct_v_turno_venda').select('turno_id,cupons,venda_comb,litros_comb,venda_prod,comb_cobrado,comb_bomba,loja_cupom,loja_bruto,desconto,acrescimo')
        .eq('empresa_id', eid).in('turno_id', ids) : r)
      .then(r => (r && r.error) ? sb.from('oct_v_turno_venda').select('turno_id,cupons,venda_comb,litros_comb,venda_prod,comb_cobrado,comb_bomba,loja_cupom')
        .eq('empresa_id', eid).in('turno_id', ids) : r)
      .then(r => (r && r.error) ? sb.from('oct_v_turno_venda').select('turno_id,cupons,venda_comb,litros_comb,venda_prod')
        .eq('empresa_id', eid).in('turno_id', ids) : r),
    // FILA DE TRANSMISSÃO do PDV: abastecimento baixado mas ainda sem cupom.
    // CASA POR JANELA DE HORÁRIO (12/08): o turno_id da fila é nulo em ~70% dos
    // itens (a bomba/casamento no núcleo não conhece o turno). Então buscamos por
    // ocorrido_em dentro do período e atribuímos ao turno pela hora de abertura/
    // fechamento — o horário é sempre gravado, o turno_id não.
    _fcTudo(() => sb.from('oct_fila_transmissao').select('id,bico,descricao,litros,valor,forma,forma_nome,bandeira,desconto,acrescimo,ocorrido_em,recebido_em,vendedor,marca')
      .eq('empresa_id', eid).eq('status', 'fila')
      .gte('ocorrido_em', janIni).lte('ocorrido_em', janFim).order('ocorrido_em')),
    // RECEBIMENTOS (maquininha/cofre/sangria): sem turno_id — casa por horário.
    // Inclui a SANGRIA (origem='sangria') que o PDV espelha aqui.
    _fcTudo(() => sb.from('oct_recebimentos').select('id,origem,forma,bandeira,valor,parcelas,recebido_em,conciliado,cliente')
      .eq('empresa_id', eid).gte('recebido_em', janIni).lte('recebido_em', janFim).order('recebido_em')),
    // VALES / HAVER — tem turno_id, liga direto
    sb.from('oct_vales').select('*')   // '*' (20/10/2026): traz a forma do crédito quando a coluna existir
      .eq('empresa_id', eid).in('turno_id', ids)
      .then(r => r, () => ({ data: [] })),
    // TÍTULOS RECEBIDOS — baixa de nota a prazo antiga; no TecnoX entra no lado
    // Vendas/Saídas. Tem turno_id.
    sb.from('oct_recebimentos_titulo').select('id,turno_id,cliente_nome,valor,forma,juros,desconto,data_recebimento,fatura_id,nota_prazo_id,recebimento_id,boleto_id,autor,origem')
      .eq('empresa_id', eid).in('turno_id', ids)
      .then(r => r, () => ({ data: [] })),
    // NOTAS A PRAZO EMITIDAS no turno. Nos postos que ainda operam no TecnoX
    // (Florestal, Antônio Carlos) a venda a prazo não passa pelo PDV do Octano:
    // não há cupom com tpag 05, então o campo "Nota a prazo" ficava zerado
    // mesmo com centenas de notas replicadas. Aqui elas entram pela emissão.
    sb.from('oct_pdv_notas_prazo').select('turno_id,valor,valor_original,cliente_nome,observacao,registrado_em')
      .eq('empresa_id', eid).in('turno_id', ids)
      .then(r => r, () => ({ data: [] })),
    // PISTA — fonte IMUTÁVEL da venda de combustível (regra Ronan 19/08): todo
    // litro que saiu da bomba é venda; excluir lançamento afeta só o RECEBIMENTO.
    _fcTudo(() => sb.from('oct_pdv_abastecimentos').select('id,data_abast,litros,valor_total,tipo,status')
      .eq('empresa_id', eid).or('tipo.is.null,tipo.neq.afericao')
      .gte('data_abast', janIni).lte('data_abast', janFim).order('data_abast')),
    // AFERIÇÃO (05/11/2026, Ronan: "temos que adicionar um campo de aferição também"): o que a automação registrou
    // como aferição (tipo 'afericao' ou status 'afericao_autorizada' — as duas que a pista acima deixa de fora).
    // Entra em "Venda combustíveis" (tudo que a bomba registrou) e sai na linha "Aferição": o total não muda.
    _fcTudo(() => sb.from('oct_pdv_abastecimentos').select('id,data_abast,litros,valor_total,tipo,status,bico,combustivel,vendedor')
      .eq('empresa_id', eid).or('tipo.eq.afericao,status.eq.afericao_autorizada')
      .gte('data_abast', janIni).lte('data_abast', janFim).order('data_abast')),
  ]);
  // CONFERÊNCIA/AJUSTES do gerente (15/08 — modelo TecnoX): overlay por cima
  // dos lançamentos, guardado em oct_fc_lancamentos. O dado original (fila/
  // caixa/receb, que o NÚCLEO sincroniza) nunca é alterado — o ajuste vive
  // aqui e é aplicado ANTES das somas.
  // RECEBIMENTO DO PAGBANK PAUSADO (16/10/2026): sem ele nada mais entra em oct_recebimentos e o "lado
  // maquininha" do turno fica incompleto — ver _fcPausaPagbank (trava do Substituir pelo extrato)
  window._fcPagbankPausa = null;
  try {
    const rPausa = await sb.from('oct_parametros').select('valor,atualizado_em')
      .eq('empresa_id', eid).eq('chave', 'pagbank_recebimento_ativo').maybeSingle();
    const vP = rPausa && rPausa.data ? rPausa.data.valor : null;
    if (vP === false || /^(false|0|n|no|nao|não|off|desligado|pausado)$/i.test(String(vP == null ? '' : vP).trim()))
      window._fcPagbankPausa = { desde: rPausa.data.atualizado_em };
  } catch (e) { /* sem parâmetro: segue como sempre */ }
  window._fcConf = {};
  let confRows = [];
  try {
    // TODAS AS PÁGINAS (19/10/2026, Florestal caixa 1208: "a substituição do cartão não está funcionando"): o Florestal
    // passou de 1.000 ajustes no período e o PostgREST corta em 1.000 — as linhas novas (a substituição pelo extrato)
    // ficavam de fora: a tela seguia mostrando os cupons, e o botão dizia "Sai do caixa 0,00" (lote invisível).
    const rConf = await _fcTudo(() => sb.from('oct_fc_lancamentos')
      .select('turno_id,ref_tipo,ref_id,conferido,ajuste').in('turno_id', ids)
      .order('turno_id').order('ref_tipo').order('ref_id'));
    confRows = rConf.data || [];
    confRows.forEach(c => {
      window._fcConf[c.ref_tipo + ':' + c.ref_id] = { conferido: !!c.conferido, ajuste: c.ajuste || null };
    });
  } catch (e) { /* tabela ainda não criada: tela segue sem conferência */ }
  const _aj = (tipo, id) => (window._fcConf[tipo + ':' + id] || {}).ajuste || null;
  ((fRes && fRes.data) || []).forEach(f => {
    const a = _aj('fila', f.id); if (!a) return;
    if (a.excluido) { f._excluido = true; return; }
    if (a.valor != null) f.valor = a.valor;
    if (a.forma_nome) f.forma_nome = a.forma_nome;
    if (a.bandeira) f.bandeira = a.bandeira;
    if (a.conta_id) f._conta_id = a.conta_id;   // Pix: conta escolhida no ✎ (23/10/2026)
  });
  ((cRes && cRes.data) || []).forEach(m => {
    const a = _aj('caixa', m.id); if (!a) return;
    if (a.excluido) { m._excluido = true; return; }
    if (a.valor != null) m.valor = a.valor;
    if (a.descricao) m.descricao = a.descricao;
  });
  ((rRes && rRes.data) || []).forEach(x => {
    const a = _aj('receb', x.id); if (!a) return;
    if (a.excluido) { x._excluido = true; return; }
    if (a.valor != null) x.valor = a.valor;
    if (a.forma) x.forma = a.forma;
    if (a.bandeira) x.bandeira = a.bandeira;
  });

  const porTurno = {};
  ids.forEach(id => porTurno[id] = {
    venda_total: 0, venda_comb: 0, litros_comb: 0, venda_prod: 0, ajuste_tabela: 0,
    desconto: 0, acrescimo: 0,   // 05/11/2026: à parte (venda_comb = só a bomba; venda_prod = preço cheio)
    afericao: 0, afericao_litros: 0, afericao_itens: [],   // 05/11/2026: dentro de venda_comb e subtraída à parte
    litros_pista: 0,   // litros da bomba no turno espelhado (só conferência)
    rec: { dinheiro: 0, cartao: 0, pix: 0, pix_cnpj: 0, frota: 0, prazo: 0, cheque: 0, boleto: 0, outros: 0, haver: 0 },
    sangria: 0, suprimento: 0, despesa: 0, deposito: 0, receita: 0, receita_banco: 0, despesa_banco: 0, outrosCaixa: 0, qtd_vendas: 0,
    sangria_depositada: 0, sangrias_dep: [],   // sangria que virou depósito em conta (🏦 Gerar depósito)
    fila_total: 0, fila_litros: 0, fila_itens: [],
    fila_sem_pgto: 0, fila_sem_pgto_itens: [],   // abastecido SEM pagamento confirmado (não entra no caixa)
    // v2 — movimentação completa
    sangria_f7: 0, sangrias_lst: [], np_itens: [],
    vale_haver: 0, vale_desconto: 0, vales_lst: [], haver_gerado: 0, haver_din: 0, haver_sem_forma: 0, receita_haver: 0,
    receb_ext: [], receb_ext_cartao: 0, receb_ext_pix: 0, receb_ext_cofre: 0,
    titulos: 0, titulos_lst: [],
  });
  // janela de cada turno, p/ atribuir recebimentos e fila por horário.
  // FUSO (15/08): o turno grava em UTC verdadeiro (+00:00 correto), mas fila/
  // recebimentos vêm do núcleo SEM fuso (hora local) e o Postgres carimba um
  // +00:00 FALSO neles. Comparar string com string deslocava tudo em 3h (a
  // "madrugada sumida" do dia 13 e depósito caindo no turno errado). Régua nova:
  // época real — turno parseia como UTC; fila/receb tiram o +00:00 mentiroso e
  // parseiam como hora LOCAL do navegador (postos todos em UTC-3, sem DST).
  const janelas = lista.map(t => ({ id: t.id, ini: _fcTsUtc(t.aberto_em), fim: t.fechado_em ? _fcTsUtc(t.fechado_em) : Date.now() }));
  const janOrd = janelas.slice().sort((a, b) => a.ini - b.ini);
  // TURNO ABERTO ESQUECIDO (20/08): se um turno ficou aberto e outro abriu
  // depois, a janela dele ia até AGORA e engolia as vendas do turno novo
  // (caso turno 44×45). Teto: a janela de um turno termina, no máximo, na
  // abertura do turno seguinte.
  for (let i = 0; i < janOrd.length - 1; i++) {
    if (janOrd[i].fim > janOrd[i + 1].ini) janOrd[i].fim = janOrd[i + 1].ini;
  }   // (janOrd compartilha os objetos de `janelas` — o teto vale nos dois)
  const _turnoDe = (iso) => {
    const ts = _fcTsLocal(iso);
    if (!ts) return null;
    const j = janelas.find(x => x.ini && ts >= x.ini && ts <= x.fim);
    return j ? j.id : null;
  };
  // FILA: janela exata; se cair num vão (bomba liberada com caixa fechado), joga
  // no PRÓXIMO turno que abrir (decisão do Ronan 12/08). Sem próximo → último.
  const _turnoFila = (iso) => {
    const ts = _fcTsLocal(iso);
    if (!ts) return janOrd.length ? janOrd[janOrd.length - 1].id : null;
    const dentro = janOrd.find(x => x.ini && ts >= x.ini && ts <= x.fim);
    if (dentro) return dentro.id;
    // antes do fechamento do turno ANTERIOR ao período: pertence a ele, que
    // está fora da lista filtrada — não pode cair no 1º turno do período.
    if (pisoVao && ts < pisoVao) return null;
    const prox = janOrd.find(x => x.ini && x.ini > ts);
    if (prox) return prox.id;
    // não coube em nenhuma janela e não há próximo NA LISTA: se existe turno
    // posterior ao período (fora do filtro), o movimento é DELE — o fallback
    // "sem próximo → último" só vale quando não há turno seguinte nenhum
    // (senão, filtrando 18/08 o turno 42 engolia a madrugada do dia 19).
    if (tetoVao) return null;
    return janOrd.length ? janOrd[janOrd.length - 1].id : null;
  };
  // DEPÓSITO NO VÃO ENTRE TURNOS (06/10/2026 — Tijuco). O depósito do cofre que
  // caía entre o fechamento de um turno e a abertura do seguinte não entrava em
  // nenhum dos dois (_turnoDe exige estar DENTRO da janela), e o caixa acusava
  // falta do valor exato do depósito. Dois casos reais:
  //   - depósito às 07:06 com o turno aberto só às 09:00 (posto vendendo desde
  //     06:23): é dinheiro das vendas que o turno que ABRE recebe → vai para ele;
  //   - turno fechado pela vigília às 21:46 (último abastecimento + 60 s) e
  //     depósito de fechamento às 21:49, sem venda nenhuma no meio: é do turno
  //     que FECHOU → fica nele.
  // Régua: houve venda na bomba entre o fechamento anterior e o depósito?
  const _fcPistaTs = ((pRes && pRes.data) || [])
    .filter(a => Number(a.valor_total || 0) > 0 && String(a.status || '') !== 'afericao_autorizada')
    .map(a => _fcTsLocal(a.data_abast)).filter(Boolean).sort((a, b) => a - b);
  const _vendeuEntre = (ini, fim) => _fcPistaTs.some(ts => ts > ini && ts <= fim);
  const _turnoDeposito = (iso) => {
    const ts = _fcTsLocal(iso);
    if (!ts) return null;
    const dentro = janelas.find(x => x.ini && ts >= x.ini && ts <= x.fim);
    if (dentro) return dentro.id;
    let ant = null, prox = null;
    janOrd.forEach(j => { if (j.fim <= ts) ant = j; else if (j.ini > ts && !prox) prox = j; });
    // fechamento de referência: o do turno anterior na lista ou, fora dela, o piso
    const fechAnt = ant ? ant.fim : (pisoVao || 0);
    if (fechAnt && ts < fechAnt) return null;        // anterior ao turno de fora da lista: é dele
    const vendeu = fechAnt ? _vendeuEntre(fechAnt, ts) : true;
    if (vendeu) return prox ? prox.id : null;        // posto já vendia: turno que abre (se ainda não abriu, espera)
    return ant ? ant.id : null;                      // sem venda no meio: depósito de fechamento do turno anterior
  };
  // TURNO ESPELHADO DO TECNOX: precisa ser sabido ANTES da pista, porque nele a
  // venda vem do CUPOM, não da bomba.
  const turnosTecnox = new Set();
  (vRes.data || []).forEach(v => {
    if (v && v.turno_id && String(v.status || '').toLowerCase() === 'tecnox') {
      turnosTecnox.add(v.turno_id);
    }
  });
  // o balão precisa saber (06/11/2026, AC caixa 829): no espelhado a fila do PDV do Octano não conta no recebimento
  turnosTecnox.forEach(tid => { if (porTurno[tid]) porTurno[tid].espelho_tecnox = true; });
  // VENDA DE COMBUSTÍVEL = PISTA, imutável (regra Ronan 19/08): todo litro que
  // saiu da bomba conta como venda, pago ou não, excluído ou não. Exclusão de
  // lançamento (fila/cupom) tira apenas o RECEBIMENTO.
  //
  // EXCEÇÃO — turno espelhado do TecnoX: a pista guarda o preço DA BOMBA (à
  // vista) e o cupom cobra o preço cheio no crédito/prazo. No turno 1068 do
  // Florestal a pista dava R$ 7.303,21 contra R$ 7.382,30 faturados, e o
  // produto de loja (R$ 264,23) não existia na pista. Onde o TecnoX é a fonte
  // do recebimento, ele também é a fonte da VENDA — senão os dois lados do
  // caixa saem de réguas diferentes e a diferença é estrutural.
  //
  // 05/10/2026 — A BOMBA VALE EM TODO TURNO, inclusive no espelhado do TecnoX (decisão do
  // Ronan: "a automação é a fonte da verdade"; o TecnoX para em novembro). Com o cupom como
  // venda, o caixa errava junto com o espelho: venda em dobro (NFC-e do PDV Octano de
  // abastecimento já vendido no TecnoX), cupom no turno errado (fuso) e cupom que nem chegava.
  // A diferença de preço da tabela do cliente (cupom > bomba) aparece no Resultado; o total
  // dos cupons do TecnoX fica numa linha de comparação.
  ((pRes && pRes.data) || []).forEach(a => {
    if (String(a.status || '') === 'afericao_autorizada') return;   // aferição que só o status marcava
    const tid = _turnoFila(a.data_abast); const t = tid && porTurno[tid]; if (!t) return;
    const va = Number(a.valor_total || 0);
    if (turnosTecnox.has(tid)) t.litros_pista += Number(a.litros || 0);
    t.venda_comb += va; t.litros_comb += Number(a.litros || 0); t.venda_total += va;
  });
  // AFERIÇÃO (05/11/2026): soma em venda_comb (o que a automação registrou) e na linha Aferição, que subtrai. NÃO entra
  // em venda_total nem em litros vendidos — o combustível volta para o tanque, não houve venda.
  ((afRes && afRes.data) || []).forEach(a => {
    const tid = _turnoFila(a.data_abast); const t = tid && porTurno[tid]; if (!t) return;
    const va = Number(a.valor_total || 0);
    t.venda_comb += va; t.afericao += va; t.afericao_litros += Number(a.litros || 0); t.afericao_itens.push(a);
  });
  // TURNOS COM RECEBIMENTO ESPELHADO DO TECNOX. Nos postos que ainda operam por
  // lá (Florestal, Antônio Carlos) o pagamento real está no cupom do TecnoX, e o
  // sync grava essa venda com status 'tecnox'. A FILA do núcleo também alimenta
  // os recebimentos — somar os dois contaria o mesmo cartão duas vezes. Então,
  // onde o TecnoX é a fonte, a fila entra só como captura (fila_total, para a
  // conferência de quanto o núcleo conseguiu casar) e NÃO soma em rec.
  ((fRes && fRes.data) || []).forEach(f => {
    if (f._excluido) return;
    const tid = _turnoFila(f.ocorrido_em || f.recebido_em); const t = tid && porTurno[tid]; if (!t) return;
    const vf = Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
    const litros = Number(f.litros || 0);
    // combustível TEM BICO; produto de loja não (o campo litros carrega a QTD
    // do produto — ex.: 1 óleo Mobil "1.0 L" — e enganava a régua até 18/08)
    const ehComb = (f.bico !== null && f.bico !== undefined && f.bico !== '') && litros > 0;
    // PRODUTO de loja: a fila é o único registro da venda → soma aqui (pago ou
    // não). COMBUSTÍVEL não soma venda: já veio da pista (fonte imutável).
    // produto: venda pelo preço cheio; o desconto/acréscimo lançado na fila vai para as linhas próprias (05/11/2026)
    if (!ehComb) {
      t.venda_total += vf; t.venda_prod += Number(f.valor || 0);
      t.desconto += Number(f.desconto || 0); t.acrescimo += Number(f.acrescimo || 0);
    }
    if (!f.recebido_em) {
      t.fila_sem_pgto += vf; t.fila_sem_pgto_itens.push(f);
      return;
    }
    // ACRÉSCIMO/DESCONTO DE TABELA do combustível ainda na fila (19/10/2026): o recebimento conta o valor cobrado
    // (vf); a venda tem de contar o mesmo valor — a pista dá só o preço da bomba
    if (ehComb && !turnosTecnox.has(tid)) {
      const ajF = Number(f.acrescimo || 0) - Number(f.desconto || 0);
      // 05/11/2026 (Ronan: "venda de combustível sempre vai registrar apenas o que foi registrado na automação/bomba"):
      // o ajuste não entra mais em venda_comb; vai para Descontos/Acréscimos. O total do caixa é o mesmo.
      if (Math.abs(ajF) > 0.004) {
        t.venda_total += ajF; t.ajuste_tabela = (t.ajuste_tabela || 0) + ajF;
        t.desconto += Number(f.desconto || 0); t.acrescimo += Number(f.acrescimo || 0);
      }
    }
    t.fila_total += vf; t.fila_litros += litros; t.fila_itens.push(f);
    if (turnosTecnox.has(tid)) return;               // recebimento vem do TecnoX
    const g = _fcGrupoNome(f.forma_nome, f.forma);   // fila: prefere o nome (código vem 99)
    t.rec[g] = (t.rec[g] || 0) + vf;
    _fcRecConta(t, g, f._conta_id, vf);
  });
  (vRes.data || []).forEach(v => {
    const t = porTurno[v.turno_id]; if (!t) return;
    if (String(v.status || '').toLowerCase() === 'cancelada') return;
    // cupom EXCLUÍDO no fechamento (✖): sai das somas — o documento fiscal
    // continua existindo, só não conta neste caixa (pedido Ronan 19/08)
    const ajX = _aj('venda', v.id);
    // CUPOM COM DUAS FORMAS × SUBSTITUIÇÃO PELO EXTRATO (06/11/2026, Ronan — Florestal caixa 1226, cupom 4403: 20 Pix +
    // 10 dinheiro; "Vendas em dinheiro" 2.836,94, recebidos 2.846,94). A substituição marcava o cupom inteiro como excluído
    // e o DINHEIRO (ou prazo/frota/cheque) ia embora junto com o cartão/Pix que o extrato repôs — 99 caixas na rede. O cupom
    // substituído só perde a parte de cartão/Pix; o resto continua contando. O ✖ do gerente (sem extrato_lote) segue
    // excluindo o cupom inteiro.
    if (ajX && ajX.excluido && !ajX.extrato_lote) { v._excluido = true; return; }
    const _soForaExtrato = !!(ajX && ajX.excluido && ajX.extrato_lote);
    let _contaCupom = !_soForaExtrato;   // substituído inteiro pelo extrato: não conta como cupom (como antes)
    // os ITENS não vêm mais nesta consulta (pesavam 1,3 MB); o total por turno
    // entra pela view, logo abaixo deste laço.
    const _pgsV = Array.isArray(v.pagamentos) ? v.pagamentos : [];
    _pgsV.forEach((p, i) => {
      // RECLASSIFICAÇÃO pelo ✎ (18/08): o ajuste de forma numa venda TRANSMITIDA
      // não muda a nota (fiscal já emitido), mas MUDA o grupo no fechamento —
      // caso real: cupom de cartão FROTA que sai com tpag 03 genérico.
      const ajV = _aj('venda', v.id);
      // prioridade: ajuste do gerente > NOME gravado pelo PDV (18/08) > código
      const g = p.haver ? 'haver'   // crédito do cliente (o PDV marca haver:true; o tPag 05 é o mesmo da nota a prazo)
        : (ajV && ajV.forma_nome) ? _fcGrupoNome(ajV.forma_nome, p.forma)
        : (p.nome ? _fcGrupoNome(p.nome, p.forma) : _fcGrupoForma(p.forma));
      if (_soForaExtrato && (g === 'cartao' || g === 'pix')) return;   // esta parte está no extrato (linha ext-)
      _contaCupom = true;
      const _vp = _fcPagValor(_pgsV, p, i, ajV);   // valor editado pelo ✎ (22/10/2026)
      t.rec[g] = (t.rec[g] || 0) + _vp;
      _fcRecConta(t, g, ajV && ajV.conta_id, _vp);
    });
    // venda espelhada do TecnoX não é cupom emitido pelo Octano: entra pelos
    // pagamentos (acima), mas não conta como cupom nem soma itens (vazios).
    if (_contaCupom && String(v.status || '').toLowerCase() !== 'tecnox') t.qtd_vendas++;
  });
  // VENDA DO TURNO ESPELHADO vem da view (soma dos itens do cupom, feita no
  // banco). Nos turnos onde o PDV do Octano opera, a venda continua vindo da
  // PISTA -- por isso só se aplica onde há venda 'tecnox'.
  // 05/10/2026: do cupom só vem a LOJA (a bomba não vê produto); o combustível do cupom fica
  // só como comparação (cupom_comb), porque a venda de combustível é a bomba.
  ((aggRes && aggRes.data) || []).forEach(g => {
    const t = porTurno[g.turno_id]; if (!t) return;
    // VENDA = O QUE FOI TRANSMITIDO (19/10/2026, Ronan: "o acréscimo da venda a prazo não está somando na venda de
    // combustível, desse jeito o recebimento sempre fica sobrando e essa sobra pode maquiar a falta em outra forma").
    // A bomba continua a régua do VOLUME (todo litro que saiu conta, vendido ou não — regra de 19/08); por cima dela
    // entra o que o cupom cobrou a mais ou a menos (acréscimo/desconto de tabela). E o produto de loja dos cupons
    // entra em "Venda produtos" — inclusive o vendido como linha 'prod-' de abastecimento. Antes só o produto ainda
    // na fila somava: o já transmitido virava sobra (Florestal, caixa 1208: R$ 313,39 = 30,12 + 214,84 + 38,85 + 29,58).
    // 05/11/2026 (Ronan: "o que for venda de combustível sempre vai registrar apenas o que foi registrado na
    // automação/bomba e quero adicionar dois novos campos 'descontos' 'acréscimos'"): Venda combustíveis = só a bomba;
    // Venda produtos = preço cheio; o que o cupom cobrou a menos/a mais vai para Descontos/Acréscimos, item a item.
    // A venda TOTAL do caixa continua exatamente a mesma (bomba + cobrado − cheio + loja cobrada).
    if (!turnosTecnox.has(g.turno_id) && g.comb_cobrado != null && g.comb_bomba != null) {
      const ajT = Math.round((Number(g.comb_cobrado || 0) - Number(g.comb_bomba || 0)) * 100) / 100;
      const loja = Number(g.loja_cupom || 0);
      t.venda_total += ajT; t.ajuste_tabela = (t.ajuste_tabela || 0) + ajT;
      t.venda_total += loja;
      if (g.loja_bruto != null && g.desconto != null && g.acrescimo != null) {
        t.venda_prod += Number(g.loja_bruto || 0);
        t.desconto += Number(g.desconto || 0); t.acrescimo += Number(g.acrescimo || 0);
      } else {   // view sem as colunas de 05/11: só o líquido do turno
        t.venda_prod += loja;
        if (ajT < 0) t.desconto += -ajT; else t.acrescimo += ajT;
      }
      return;
    }
    if (!turnosTecnox.has(g.turno_id)) return;
    const prod = Number(g.venda_prod || 0);
    t.cupom_comb = Number(g.venda_comb || 0);
    t.venda_prod += prod;
    t.venda_total += prod;
    // 05/11/2026 (Ronan escolheu "recalculando"): o desconto/acréscimo dos cupons do TecnoX — cupom × bomba casada item a
    // item (_bombaTecnox) — entra em Descontos/Acréscimos, como no caixa do Octano. Saíram as receitas manuais
    // "Venda pelo cupom do TecnoX (cupom − bomba)" que faziam esse papel no total do turno.
    if (g.desconto_tecnox != null && g.acrescimo_tecnox != null) {
      const dT = Number(g.desconto_tecnox || 0), aT = Number(g.acrescimo_tecnox || 0);
      t.desconto += dT; t.acrescimo += aT; t.venda_total += aT - dT;
    }
  });
  // FUNDO DE ABERTURA EM DOBRO (06/10/2026 — Florestal, turno 1188: Remessas R$ 679,50
  // = 339,75 + 339,75). O turno aberto no PDV do Octano já traz o fundo em
  // valor_abertura; o espelho do TecnoX grava o MESMO troco de novo, como suprimento
  // "TROCO INICIAL DE CAIXA (TecnoX)". É o mesmo dinheiro: com fundo no turno, o
  // troco inicial do TecnoX não soma (fica guardado só para o balão explicar).
  // Turno espelhado, sem valor_abertura, continua vivendo do suprimento.
  const _fcFundoTurno = {};
  lista.forEach(x => { _fcFundoTurno[x.id] = Number(x.valor_abertura || 0); });
  (cRes.data || []).forEach(m => {
    if (m._excluido) return;
    const t = porTurno[m.turno_id]; if (!t) return;
    const tipo = String(m.tipo || '').toLowerCase(); const val = Number(m.valor || 0);
    // SANGRIA DEPOSITADA (10/10/2026 — pedido Ronan, SEVEN): o gerente apertou "🏦 Gerar
    // depósito" nessa sangria → o dinheiro saiu da gaveta E já está no banco. Entra como
    // Depósito em Conta (linha própria) e não mais como sangria; a régua da gaveta não muda
    // (sai = sangria + despesa + depósito).
    const depM = (_aj('caixa', m.id) || {}).deposito;
    if (tipo.includes('sangria') && depM) {
      t.deposito += val; t.sangria_depositada += val;
      t.sangrias_dep.push({ ref: 'caixa:' + m.id, valor: val, hora: m.data_mov || m.criado_em, deposito: depM });
    }
    else if (tipo.includes('sangria')) {
      t.sangria += val;
      // guardada à parte: é o MESMO depósito que o Octano lê do cofre (ver dinheiro_esperado)
      if (_fcEhSangriaCofreTecnox(m)) t.sangria_cofre_tecnox = (t.sangria_cofre_tecnox || 0) + val;
    }
    else if (tipo.includes('suprim') && _fcEhTrocoInicialTecnox(m) && _fcFundoTurno[m.turno_id] > 0.009) {
      t.troco_tecnox_dup = (t.troco_tecnox_dup || 0) + val;
    }
    else if (tipo.includes('suprim')) t.suprimento += val;
    // DESPESA DO PDV PAGA EM PIX/CARTÃO (28/11/2026): não saiu da gaveta — fora do esperado e da linha Despesas (à parte)
    else if (tipo.includes('desp') && _fcCaixaBanco(m.forma)) t.despesa_banco = (t.despesa_banco || 0) + val;
    else if (tipo.includes('desp')) t.despesa += val;
    else if (tipo.includes('depos')) t.deposito += val;
    else if (tipo.includes('receita')) {
      t.receita += val;
      // RECEITA DO PDV EM PIX/CARTÃO (28/11/2026, SEVEN turno 90): mesma regra da receita do balão (11/10/2026) — fica na
      // origem, sai do esperado na gaveta (receita_banco) e soma no recebido da forma (logo depois dos títulos, abaixo)
      const _gB = _fcCaixaBanco(m.forma);
      if (_gB) {
        t.receita_banco = (t.receita_banco || 0) + val;
        (t._recPdvBanco = t._recPdvBanco || []).push({ g: _gB, valor: val });
      }
      // recebimento de título/fatura em DINHEIRO no PDV também vira receita no caixa (receber_titulo.js) — ver receita_titulo
      if (/^recebimento de (t[ií]tulo|fatura)/i.test(String(m.descricao || ''))) t.receita_receb_tit = (t.receita_receb_tit || 0) + val;
      // crédito do cliente pago em dinheiro (vales.js, 20/10/2026): a origem é Vendas › Haver, não Receitas
      if (/^cr[eé]dito do cliente/i.test(String(m.descricao || ''))) t.receita_haver += val;
    }
    else t.outrosCaixa += val;
  });
  // RECEBIMENTOS externos (maquininha/cofre/sangria) — casa por horário no turno.
  // NÃO entram no total de recebimentos do resultado (isso viria em dobro com os
  // cupons/fila); ficam como movimentação visível e conferência.
  ((rRes && rRes.data) || []).forEach(r => {
    if (r._excluido) return;
    const origem = String(r.origem || '').toLowerCase();
    const forma = String(r.forma || '').toLowerCase();
    // depósito do cofre: vale a régua do vão (ver _turnoDeposito); sangria continua pela janela.
    // MAQUININHA NO VÃO (22/10/2026, Ronan — AC 15/10, turno 826 aberto às 06:28): 4 vendas de 06:13–06:23
    // (R$ 579,43) passaram na maquininha com o caixa ainda fechado e não caíam em turno nenhum — o
    // "Substituir pelo extrato" puxava 131 de 135 transações. Recebimento da maquininha segue a régua da
    // FILA: no vão entre turnos, vai para o turno que ABRE em seguida (é a venda que ele recebe).
    const tid = origem.includes('cofre') ? _turnoDeposito(r.recebido_em)
      : origem.includes('sangria') ? _turnoDe(r.recebido_em) : _turnoFila(r.recebido_em);
    const t = tid && porTurno[tid]; if (!t) return;
    const val = Number(r.valor || 0);
    const depR = (_aj('receb', r.id) || {}).deposito;
    if (origem.includes('sangria') && depR) {
      t.deposito += val; t.sangria_depositada += val;
      t.sangrias_dep.push({ ref: 'receb:' + r.id, valor: val, hora: r.recebido_em, deposito: depR });
    } else if (origem.includes('sangria')) {
      t.sangria_f7 += val; t.sangria += val; t.sangrias_lst.push(r);
    } else {
      t.receb_ext.push(r);
      if (forma.includes('pix')) t.receb_ext_pix += val;
      else if (origem.includes('cofre') || forma.includes('dinheiro')) t.receb_ext_cofre += val;
      else t.receb_ext_cartao += val;
    }
  });
  // VALES / HAVER — por turno_id. Sinal +: posto DEVE (haver do cliente); sinal -:
  // pessoa deve (vale de funcionário/consumo). Guarda os dois lados separados.
  ((vlRes && vlRes.data) || []).forEach(v => {
    const t = porTurno[v.turno_id]; if (!t) return;
    const val = Number(v.valor || 0);
    if (val >= 0) t.vale_haver += val; else t.vale_desconto += Math.abs(val);
    // CRÉDITO GERADO COM A FORMA (20/10/2026, Ronan: "o valor de crédito tem que ter a forma de pagamento que entrou na
    // conta"): é origem do dinheiro (Vendas › Haver, como Títulos Recebidos) e o dinheiro entra na linha da forma — pela
    // MESMA fila dos títulos pagos fora do dinheiro (_titFora), que já não conta em dobro no caixa trocado pelo extrato.
    // Em DINHEIRO o PDV também lança a receita no caixa (esperado da gaveta): ela sai de Receitas (receita_haver).
    // Crédito antigo, sem forma: fica (mov.) — somar acusaria falta do valor inteiro.
    if (val > 0 && v.tipo === 'credito_adiantado' && v.forma) {
      t.haver_gerado += val;
      const gH = _fcGrupoNome(String(v.forma), '');
      if (gH === 'dinheiro') t.haver_din += val;
      else (t._titFora = t._titFora || []).push({ g: ['cartao', 'pix', 'pix_cnpj', 'cheque', 'frota'].includes(gH) ? gH : 'deposito',
        valor: val, dinheiro: val, x: v, haver: true });
    } else if (val > 0 && _fcHaverIndep(v)) {
      // haver independente (v183) — 17/11/2026, Ronan (Florestal caixa 1233): "sempre que lançar haver crédito, lance de
      // forma independente, sem lançar na forma de pagamento" — o dinheiro já está na forma em que o cliente pagou (o cheque
      // editado para o valor cheio); somar de novo na linha dela dobrava (Cheque 4.136,80 em vez de 3.300,00). Só sai do
      // total, na linha Haver crédito. Não entra em _titFora nem no esperado da gaveta.
      t.haver_gerado += val;
    } else if (val > 0) t.haver_sem_forma += val;
    // VALE HAVER LANÇADO NO RETAGUARDA (09/11/2026, Ronan — Florestal caixa 1200: "o sistema não está deixando lançar o
    // vale haver no retaguarda, tem que deixar criar, editar, excluir"): o cliente abasteceu com o crédito e o cupom não
    // saiu na forma "Crédito do cliente" (ex.: espelho do TecnoX — o cupom 932 do Marcus saiu em cheque e foi tirado).
    // SOMA em Vale Haver como o pagamento daquela venda. O consumo do PDV (origem 'pdv') NÃO soma aqui: ele já está em
    // rec.haver pelo pagamento do cupom (p.haver) — somar de novo dobraria.
    if (val < 0 && v.tipo === 'consumo' && v.origem !== 'pdv') {
      t.rec.haver = (t.rec.haver || 0) + Math.abs(val);
      t.haver_manual = (t.haver_manual || 0) + Math.abs(val);
    }
    t.vales_lst.push(v);
  });
  // NOTA A PRAZO EMITIDA (TecnoX) -> entra em rec.prazo.
  // SÓ as replicadas do TecnoX: no Tijuco a nota a prazo já vem do cupom
  // (tpag 05) e TAMBÉM gera título — somar as duas contaria a mesma venda duas
  // vezes. A marca é a observação que o sync grava.
  ((npRes && npRes.data) || []).forEach(n => {
    if (!/do TecnoX/i.test(String(n.observacao || ''))) return;
    const t = porTurno[n.turno_id]; if (!t) return;
    // OVERLAY do gerente (✎ / ✖) por cima da nota espelhada — o registro em
    // oct_pdv_notas_prazo não é tocado, igual ao resto da tela.
    const ajN = _aj('np', n.id);
    if (ajN) {
      if (ajN.excluido) return;
      if (ajN.valor != null) { n.valor = ajN.valor; n.valor_original = ajN.valor; }
      if (ajN.cliente_nome) n.cliente_nome = ajN.cliente_nome;
    }
    // valor_original: `valor` vira saldo quando o título é baixado parcialmente,
    // e o que a venda do turno gerou é o valor cheio da emissão.
    const v = Number(n.valor_original != null ? n.valor_original : n.valor || 0);
    if (v > 0) {
      t.rec.prazo += v;
      t.np_tecnox = (t.np_tecnox || 0) + v;
      // guarda a LISTA, não só o total: o balão 📄 Nota a Prazo abre a partir
      // daqui. Sem isto ele mostrava "Nenhum lançamento nesta forma neste
      // caixa" com o resumo marcando 1.631,17 — o valor vinha do total e não
      // tinha de onde tirar as linhas (25/08).
      (t.np_itens = t.np_itens || []).push(n);
    }
  });
  // TÍTULOS RECEBIDOS JUNTOS (v196) — 01/12/2026, Ronan (Florestal 1245, Pix CNPJ: duas notas do BRUNO DE SOUZA, 107,95 +
  // 53,97, quitadas num Pix só): "caiu um único pix de 161,92, precisa então ter um único pix tanto no caixa como na
  // conciliação bancária". Recebimentos gravados na MESMA operação são UM pagamento: x._pag = id do primeiro, x._pagIds =
  // todos. A consulta do instante é à parte (só com 2+ títulos que podem ser do mesmo pagamento); se falhar, um por linha.
  await _fcTitMarcarPagamentos((tRes && tRes.data) || []);
  // TÍTULOS RECEBIDOS (baixa de a-prazo antigo) — por turno_id
  ((tRes && tRes.data) || []).forEach(x => {
    const t = porTurno[x.turno_id]; if (!t) return;
    // LÍQUIDO (10/11/2026, Ronan — Florestal caixa 1230, 09/11: título da UFV de 7.459,49 pago no Cartão Frota com desconto de
    // 298,79; "o desconto não está sendo subtraído no valor final"). O título entra no caixa pelo que o cliente PAGOU
    // (valor + juros − desconto). O bruto é o que baixou do título no Faturar; no caixa ele inflava Títulos Recebidos e a
    // linha da forma (frota/cartão/Pix) no valor do desconto, e no dinheiro acusava falta falsa (a gaveta só tem o líquido).
    t.titulos += _fcTitLiq(x);
    t.titulos_lst.push(x);
    if (x.origem === 'pdv' && /dinheiro/i.test(String(x.forma || '')))
      t.titulos_din_pdv = (t.titulos_din_pdv || 0) + Number(x.valor || 0) + Number(x.juros || 0) - Number(x.desconto || 0);
    // TÍTULO PAGO FORA DO DINHEIRO (16/10/2026, decisão do Ronan): entrava só no Vendido e em nenhuma linha do Recebido —
    // falta falsa no valor do título. Cartão/Pix/cheque/frota entram na linha da forma; "Outro" (boleto, transferência…)
    // em Depósito em Conta. Campo próprio: d.rec é o que o livro financeiro lança por forma, e d.deposito desconta da gaveta.
    const _ft = String(x.forma || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!/dinheiro/.test(_ft)) {
      const _g = /pix/.test(_ft) ? (/cnpj/.test(_ft) ? 'pix_cnpj' : 'pix') : /frota/.test(_ft) ? 'frota' : /cheque/.test(_ft) ? 'cheque'
               : /cart|credito|debito/.test(_ft) ? 'cartao' : 'deposito';
      // TIRADO DO RECEBIDO (16/11/2026, Ronan — Florestal caixa 1228, Pix CNPJ com 2 faturas do Patrick de 107,95 + 107,94:
      // "o sistema só deixa excluir se o recebimento da fatura for excluído, mas ele não pode gerar esse vínculo, até porque
      // o título pode ter sido recebido de outra forma; tem que deixar excluir e gerar apenas a quebra de caixa para que aí
      // sim possamos descobrir onde está o pagamento"). O ✖ da linha grava o overlay 'titulo:<id>' com `excluido`: o título
      // CONTINUA baixado e em Títulos Recebidos (Vendas), mas deixa de somar na linha da forma — a diferença é a falta do
      // caixa. ↩ devolve; ✎ trocando a forma (achou o pagamento) também devolve, já na forma certa.
      const _ajT = _aj('titulo', x.id);
      if (_ajT && _ajT.excluido) {
        const _liqT = _fcTitLiq(x);
        x._fora_caixa = _g;
        t.titulos_fora = Math.round((Number(t.titulos_fora || 0) + _liqT) * 100) / 100;
        (t.titulos_fora_lst = t.titulos_fora_lst || []).push({ g: _g, valor: Number(x.valor || 0), dinheiro: _liqT, x });
      } else {
        // a soma na forma fica para depois dos lançamentos manuais: no caixa substituído pelo extrato, o título pago na
        // maquininha já está no extrato (ver "TÍTULO PAGO NA MAQUININHA" abaixo)
        (t._titFora = t._titFora || []).push({ g: _g, valor: Number(x.valor || 0),
          dinheiro: Number(x.valor || 0) + Number(x.juros || 0) - Number(x.desconto || 0), x });
      }
    }
  });
  // LANÇAMENTOS MANUAIS (botão ➕ Incluir do balão): entram nas somas do lado
  // dos RECEBIMENTOS (revelam diferença contra as vendas — é essa a função) ou
  // no movimento de caixa (despesa/suprimento/depósito/receita).
  confRows.filter(c => c.ref_tipo === 'manual' && c.ajuste && !c.ajuste.excluido).forEach(c => {
    const t = porTurno[c.turno_id]; if (!t) return;
    const a = c.ajuste; const v = Number(a.valor || 0);
    t.manuais = t.manuais || [];
    t.manuais.push({ id: c.ref_id, secao: a.secao, valor: v, forma_nome: a.forma_nome, bandeira: a.bandeira, descricao: a.descricao, item_vendido: !!a.item_vendido, qtd: a.qtd, recebido_em: a.recebido_em || null, deposito: a.deposito || null, conta_id: a.conta_id || null, conta_nome: a.conta_nome || null, titulo_id: a.titulo_id || null, extrato_exato: !!a.extrato_exato });
    // ITEM VENDIDO lançado à mão (frentista esqueceu): entra também como VENDA
    // de produto — os dois lados crescem juntos e o Resultado não desequilibra.
    if (a.item_vendido) { t.venda_prod += v; t.venda_total += v; }
    // A SEÇÃO manda (18/08): despesa lançada "em Dinheiro" é DESPESA — sai da
    // gaveta e desconta do esperado. A forma só diz de onde o dinheiro saiu.
    // (antes a forma vencia e a despesa virava RECEBIMENTO de dinheiro,
    // inflando o Resultado do Caixa — caso papelaria R$30,48.)
    if (a.secao === 'despesa') t.despesa += v;
    else if (a.secao === 'suprimento') t.suprimento += v;
    else if (a.secao === 'deposito') t.deposito += v;
    else if (a.secao === 'receita') {
      t.receita += v;
      // RECEITA EM CARTÃO / PIX / CHEQUE (11/10/2026, pedido do Ronan no SEVEN): o dinheiro
      // não passa pela gaveta — vai para o banco (ou é um cheque). Entra na ORIGEM (receita)
      // e também no RECEBIDO da mesma forma, para o Resultado fechar e a conciliação bancária
      // enxergar; e fica FORA do esperado na gaveta (receita_banco). Antes, uma receita em Pix
      // era cobrada da gaveta E não aparecia no recebido: "falta" dupla no valor da receita.
      // Só a receita em Dinheiro continua na régua da gaveta.
      const gR = (typeof _fcGrupoNome === 'function' ? _fcGrupoNome(String(a.forma_nome || ''), '') : null) || 'dinheiro';
      if (['cartao', 'pix', 'pix_cnpj', 'cheque', 'frota'].includes(gR)) {
        t.rec[gR] = (t.rec[gR] || 0) + v;
        t.receita_banco = (t.receita_banco || 0) + v;
        _fcRecConta(t, gR, a.conta_id, v);
      }
    }
    // SANGRIA LANÇADA À MÃO que virou depósito (🏦 Gerar depósito, 16/10/2026): igual à sangria do PDV —
    // sai da sangria/cofre e entra como Depósito em Conta (a régua da gaveta fecha igual: sai do contado, entra no sai)
    else if ((a.secao === 'sangria' || a.secao === 'dinheiro') && a.deposito) {
      t.deposito += v; t.sangria_depositada += v;
      t.sangrias_dep.push({ ref: 'manual:' + c.ref_id, valor: v, hora: a.recebido_em || null, deposito: a.deposito });
    }
    else if (a.secao === 'sangria') t.sangria += v;
    // manual no balão 💵 Dinheiro/Sangria = DEPÓSITO no cofre lançado à mão
    // (19/08 — caso LUAN: Brink's registrou 1.850, sangria real 1.930): soma na
    // linha "Dinheiro (depositado no cofre)" e no CONTADO da conferência —
    // não é venda em dinheiro, é dinheiro físico que saiu da gaveta pro cofre.
    else if (a.secao === 'dinheiro') t.receb_ext_cofre += v;
    else {
      // A SEÇÃO MANDA quando ela é frota: quem lançou escolheu o balão 🚛 Cartão
      // Frota, e a forma lá é "Crédito"/"Débito" com a OPERADORA na bandeira --
      // pelo nome sozinho isso virava 'cartao' e sumia do campo (31/08).
      // Nas outras seções o nome continua decidindo (o balão cartão soma Pix
      // junto, e Pix tem campo próprio na tela).
      const nomeCompleto = String(a.forma_nome || '') + ' ' + String(a.bandeira || '');
      const g = a.secao === 'frota' ? 'frota'
        : ((typeof _fcGrupoNome === 'function' ? _fcGrupoNome(nomeCompleto, '') : null) || a.secao);
      const GRUPOS_REC = ['dinheiro', 'cartao', 'pix', 'pix_cnpj', 'frota', 'prazo', 'cheque'];
      const chave = GRUPOS_REC.includes(g) ? g : (GRUPOS_REC.includes(a.secao) ? a.secao : 'outros');
      if (chave === 'outros') t.outrosCaixa += v;
      else { t.rec[chave] = (t.rec[chave] || 0) + v; _fcRecConta(t, chave, a.conta_id, v); }
    }
  });

  // TÍTULO PAGO NA MAQUININHA × CAIXA SUBSTITUÍDO PELO EXTRATO (19/10/2026, Florestal caixa 1206: 3 títulos no cartão,
  // R$ 1.055,29, contavam 2× — "falta" de 462,23 escondia 1.517,52). O extrato traz TODA transação da maquininha no turno,
  // inclusive o título pago nela. Com o caixa substituído, o título de cartão/Pix que casa com uma linha do extrato
  // (mesma forma, mesmo valor; cada linha casa uma vez) já está no Cartão/Pix e não soma de novo. O que não casa (outra
  // maquininha, Pix no banco) continua entrando na linha da forma, como manda a regra de 16/10.
  Object.values(porTurno).forEach(t => {
    const fora = t._titFora || [];
    if (!fora.length) return;
    t.titulos_receb = t.titulos_receb || {};
    const livres = (t.manuais || []).filter(m => String(m.id || '').indexOf('ext-') === 0).map(m => ({
      id: String(m.id), c: Math.round(Number(m.valor || 0) * 100), usado: false,
      pix: (typeof _fcGrupoNome === 'function' ? _fcGrupoNome(String(m.forma_nome || ''), '') : '') === 'pix' }));
    // VÍNCULO DIRETO (05/11/2026, Florestal caixa 1184: 3 títulos do GILBERTO LOPES — 278,15 + 39,66 + 182,19 — pagos numa
    // passada só de R$ 500 no débito; nenhum casava sozinho pelo valor e os 500 contavam 2× → "sobra" de 434,99 que era
    // falta de 65,01). O título guarda a transação da maquininha que o pagou (recebimento_id); se ela é uma linha do
    // extrato deste caixa ('ext-' + id), o título já está no Cartão/Pix — vale para vários títulos na mesma passada.
    const extPorId = {};
    livres.forEach(l => { extPorId[l.id] = l; });
    // TÍTULO PAGO NO CARTÃO FROTA JÁ LANÇADO À MÃO NO BALÃO 🚛 (29/10/2026, Ronan, Florestal caixa 1205: a fatura 27 da AFLORA
    // foi paga na Ticket Log — a frota de R$ 2.072,06 (fatura 2.006,06 + 66,00 de juros) foi lançada à mão no balão E o PDV
    // gravou o recebimento; o mesmo dinheiro contava 2× e virava "sobra" de 1.949,58). O título de frota que casa com um
    // lançamento manual de frota (mesmo valor, com ou sem os juros; cada lançamento casa uma vez) já está no Cartão Frota.
    const frotaMan = (t.manuais || []).filter(m => m.secao === 'frota').map(m => ({ c: Math.round(Number(m.valor || 0) * 100), usado: false }));
    const pend = [];   // não casou sozinho: tenta em grupo (abaixo) e o que sobrar soma na linha da forma
    fora.forEach(f => {
      if (f.g === 'frota' && frotaMan.length) {
        const alvos = [Math.round(f.dinheiro * 100), Math.round(f.valor * 100)];
        const m = frotaMan.find(l => !l.usado && alvos.includes(l.c));
        if (m) {
          m.usado = true; f.x._na_frota = true;
          t.titulos_na_frota = Math.round(((t.titulos_na_frota || 0) + f.dinheiro) * 100) / 100;
          return;
        }
      }
      const vinc = f.x && f.x.recebimento_id ? extPorId['ext-' + String(f.x.recebimento_id)] : null;
      if (vinc && (f.g === 'cartao' || f.g === 'pix' || f.g === 'pix_cnpj')) {
        vinc.usado = true; f.x._no_extrato = true;
        t.titulos_no_extrato = Math.round(((t.titulos_no_extrato || 0) + f.dinheiro) * 100) / 100;
        return;
      }
      if (livres.length && (f.g === 'cartao' || f.g === 'pix')) {
        const alvos = [Math.round(f.dinheiro * 100), Math.round(f.valor * 100)];
        const m = livres.find(l => !l.usado && l.pix === (f.g === 'pix') && alvos.includes(l.c));
        if (m) {
          m.usado = true; f.x._no_extrato = true;
          t.titulos_no_extrato = Math.round(((t.titulos_no_extrato || 0) + f.dinheiro) * 100) / 100;
          return;
        }
      }
      pend.push(f);
    });
    // VÁRIOS TÍTULOS NUMA PASSADA SEM O VÍNCULO (06/11/2026, Ronan — Florestal caixa 1226: os 3 títulos do JOAO TEIXEIRA,
    // 692,38 + 17,79 + 684,93, pagos numa passada só de 1.395,10 no crédito, sem recebimento_id; nenhum casava sozinho e os
    // 1.395,10 contavam 2× → "sobra" de 940,94 que era falta de 454,16). O que não casou sozinho casa em GRUPO: títulos do
    // MESMO cliente e da mesma forma (cartão ou Pix) cuja soma bate no centavo com uma linha do extrato ainda livre — do
    // maior grupo para o menor, cada linha e cada título casam uma vez. Crédito (haver) gerado fica de fora.
    if (livres.length && pend.length > 1) {
      const nomeK = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
      const porCli = {};
      pend.forEach(f => {
        if ((f.g !== 'cartao' && f.g !== 'pix') || f.haver || !f.x || !nomeK(f.x.cliente_nome)) return;
        const k = f.g + '|' + nomeK(f.x.cliente_nome);
        (porCli[k] = porCli[k] || []).push(f);
      });
      Object.values(porCli).forEach(gs => {
        const n = gs.length;
        if (n < 2 || n > 12) return;
        const pix = gs[0].g === 'pix';
        const masks = [];
        for (let m = 1; m < (1 << n); m++) {
          let b = 0; for (let i = 0; i < n; i++) if (m & (1 << i)) b++;
          if (b >= 2) masks.push([b, m]);
        }
        masks.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
        let usados = 0;
        masks.forEach(([, m]) => {
          if (m & usados) return;
          let cv = 0, cd = 0;
          for (let i = 0; i < n; i++) if (m & (1 << i)) { cv += Math.round(gs[i].valor * 100); cd += Math.round(gs[i].dinheiro * 100); }
          const l = livres.find(x => !x.usado && x.pix === pix && (x.c === cv || x.c === cd));
          if (!l) return;
          l.usado = true; usados |= m;
          for (let i = 0; i < n; i++) if (m & (1 << i)) {
            gs[i].x._no_extrato = true; gs[i].x._na_passada = l.id;
            t.titulos_no_extrato = Math.round(((t.titulos_no_extrato || 0) + gs[i].dinheiro) * 100) / 100;
          }
        });
      });
    }
    // o que soma na linha da forma também vai para o balão da forma (06/11/2026: tela e balão saem da mesma lista)
    t.titulos_receb_lst = [];
    const _exato = (t.manuais || []).some(m => m.extrato_exato && String(m.id || '').indexOf('ext-') === 0);
    pend.forEach(f => {
      if (f.x && f.x._no_extrato) return;
      // extrato exato (v186) — 17/11/2026, Ronan (AC caixa 849 de 04/11: tela 12.661,77 × PagBank 10.105,71; a diferença de
      // 2.556,06 eram 6 títulos da CEMTAL em Pix): "tem que substituir pelo extrato exato, independente se foi recebimento de
      // título ou de abastecimento, e a substituição não pode afetar a baixa do título, são coisas independentes (valor que
      // entra com valor que sai, valores independentes que caso dê diferença aí sim procuramos os erros)". No caixa trocado
      // pelo extrato, o título (ou crédito) em cartão/Pix que não achou a transação dele NÃO soma mais na forma: Cartão + Pix
      // = extrato. Ele continua baixado e em Títulos Recebidos (Vendas); o valor fica como diferença do caixa até achar o
      // pagamento (Pix que caiu no banco = forma Pix CNPJ). Pix CNPJ, frota, cheque e "Outro" seguem somando na forma deles.
      // Vale para a substituição feita a partir da v186 (linha do extrato com extrato_exato); o caixa trocado antes fica como
      // foi fechado até alguém refazer a substituição nele.
      if (_fcExtratoExato(_exato, f.g)) {
        if (f.x) f.x._fora_extrato = true;
        t.titulos_fora_extrato = Math.round(((t.titulos_fora_extrato || 0) + f.dinheiro) * 100) / 100;
        (t.titulos_fora_extrato_lst = t.titulos_fora_extrato_lst || []).push(f);
        return;
      }
      t.titulos_receb[f.g] = (t.titulos_receb[f.g] || 0) + f.dinheiro;   // líquido (10/11/2026): o que o cliente pagou nessa forma
      t.titulos_receb_lst.push(f);
    });
  });

  // RECEITA DO PDV EM PIX/CARTÃO NO RECEBIDO (28/11/2026): soma na linha da forma, como a receita do balão (11/10/2026),
  // menos quando o dinheiro dela JÁ ESTÁ no recebido:
  //   - LANÇADO À MÃO: um lançamento manual de recebimento (Pix, Pix CNPJ, cartão, cheque, frota) do mesmo valor — era
  //     assim que se compensava (Florestal caixa 1217, 27/10: receita "Coleta de Óleo" R$ 440 em Pix + manual Pix CNPJ 440);
  //     cada lançamento casa uma receita;
  //   - CAIXA TROCADO PELO EXTRATO (qualquer substituição): Cartão + Pix = extrato, a passada da maquininha já está lá.
  Object.values(porTurno).forEach(t => {
    const lst = t._recPdvBanco || [];
    if (!lst.length) return;
    const trocado = (t.manuais || []).some(m => String(m.id || '').indexOf('ext-') === 0);
    const NAO_REC = ['despesa', 'suprimento', 'deposito', 'receita', 'sangria', 'dinheiro'];
    const maos = (t.manuais || []).filter(m => String(m.id || '').indexOf('ext-') !== 0 && !NAO_REC.includes(m.secao) && !m.deposito)
      .map(m => ({ c: Math.round(Number(m.valor || 0) * 100), usado: false }));
    lst.forEach(r => {
      const mao = maos.find(x => !x.usado && x.c === Math.round(r.valor * 100));
      if (mao) { mao.usado = true; t.receita_ja_lancada = Math.round(((t.receita_ja_lancada || 0) + r.valor) * 100) / 100; return; }
      if (_fcExtratoExato(trocado, r.g)) { t.receita_no_extrato = Math.round(((t.receita_no_extrato || 0) + r.valor) * 100) / 100; return; }
      t.rec[r.g] = (t.rec[r.g] || 0) + r.valor;
    });
  });

  // ---- CONFERÊNCIA DE CAIXA FÍSICO (dinheiro esperado × contado) ----
  // Modelo TecnoX: Falta/Sobra de Caixa = dinheiro CONTADO na gaveta − dinheiro
  // ESPERADO pelo sistema. Só DINHEIRO (cartão/pix/prazo não entram na gaveta).
  //   esperado = fundo abertura + vendas em dinheiro + suprimentos + receitas
  //              − sangrias − despesas em dinheiro − depósitos
  //   contado  = valor_fechamento (o operador informa ao fechar o turno)
  lista.forEach(t => {
    const d = porTurno[t.id]; if (!d) return;
    // TÍTULO EM DINHEIRO NO PDV CONTAVA EM DOBRO (16/10/2026, Florestal turno 1205 — Juarez R$ 108,01): o PDV grava o
    // recebimento (Títulos Recebidos) E lança a mesma quantia como receita no caixa (para o esperado da gaveta). O
    // Vendido somava as duas. receita_titulo sai do Vendido e da linha Receitas; continua no esperado da gaveta.
    d.receita_titulo = Math.round(Math.min(Number(d.receita_receb_tit || 0), Number(d.titulos_din_pdv || 0)) * 100) / 100;
    const abertura = Number(t.valor_abertura || 0);
    // receita em cartão/pix/cheque (receita_banco) não está na gaveta: só a receita em dinheiro entra
    d.receita_dinheiro = Math.round((Number(d.receita || 0) - Number(d.receita_banco || 0)) * 100) / 100;
    const entra = abertura + Number(d.rec.dinheiro || 0) + Number(d.suprimento || 0) + d.receita_dinheiro
      + Math.max(0, Number(d.haver_din || 0) - Number(d.receita_haver || 0));   // crédito em dinheiro lançado pelo retaguarda (sem a receita do PDV)
    // COFRE EM DOBRO (06/10/2026 — Florestal, turno 1188: esperado −208,35 e "sobra"
    // de 2.059,90). O depósito no cofre chegava duas vezes: o TecnoX lança uma
    // "SANGRIA AUTOMATICA BRINKS" a cada depósito (o espelho traz para oct_pdv_caixa)
    // e o Octano lê o mesmo depósito direto do cofre (receb_ext_cofre, que entra no
    // CONTADO logo abaixo). Descontar a sangria do esperado E somar o cofre no contado
    // inflava a diferença exatamente no valor depositado. Régua: se o turno tem cofre
    // no contado, a sangria automática do TecnoX não desconta. Sem cofre lido pelo
    // Octano ela continua valendo (aí o contado é só a gaveta). Sangria manual sempre vale.
    d.sangria_cofre_dup = Number(d.receb_ext_cofre || 0) > 0.009
      ? Math.round(Number(d.sangria_cofre_tecnox || 0) * 100) / 100 : 0;
    d.sangria_gaveta = Math.round((Number(d.sangria || 0) - d.sangria_cofre_dup) * 100) / 100;
    const sai = d.sangria_gaveta + Number(d.despesa || 0) + Number(d.deposito || 0);
    d.dinheiro_esperado = Math.round((entra - sai) * 100) / 100;
    // CONTADO = gaveta no fechamento + DEPOSITADO NO COFRE no turno (18/08):
    // no posto com cofre Brink's o dinheiro não fica na gaveta — sem somar o
    // cofre, a "falta" era exatamente o valor depositado (1.202,08 × 1.202,00).
    d.dinheiro_contado = (t.valor_fechamento != null)
      ? Math.round((Number(t.valor_fechamento) + Number(d.receb_ext_cofre || 0)) * 100) / 100
      : null; // null = ainda não contado
    // DIFERENÇA NO DINHEIRO (régua física da gaveta/cofre) — nome próprio p/ não
    // se confundir com a SOBRA/FALTA DE CAIXA (regra Ronan 20/08: essa é o
    // RESULTADO do caixa, recebido × vendido, calculado logo abaixo).
    d.dif_dinheiro = (d.dinheiro_contado == null) ? null : Math.round((d.dinheiro_contado - d.dinheiro_esperado) * 100) / 100;
    d.falta_dinheiro = (d.dif_dinheiro != null && d.dif_dinheiro < 0) ? -d.dif_dinheiro : 0;
    d.sobra_dinheiro = (d.dif_dinheiro != null && d.dif_dinheiro > 0) ? d.dif_dinheiro : 0;

    // ---- RESULTADO DO CAIXA = prestação de contas − origem (a MESMA fórmula
    // das colunas do detalhe; aqui p/ a lista e os balões usarem o mesmo número).
    //   recebido: cofre + cartão + pix + frota + prazo + cheque + despesas
    //             + depósito em conta + troco final na gaveta
    //   vendido : produtos + combustíveis + títulos + remessas (fundo+suprimento)
    // SANGRIA NA PRESTAÇÃO DE CONTAS (10/10/2026 — Ronan conferindo o SEVEN, posto SEM
    // cofre): a sangria é o dinheiro que saiu da gaveta para o gerente — mesmo papel do
    // depósito no cofre. Sem ela, o Resultado acusava "falta" exatamente no valor sangrado
    // (turno 2 do SEVEN: −642,02 com sangrias de 642,00). Vale sangria_gaveta (a automática
    // do cofre TecnoX já é descontada quando o cofre entra no contado) — e o que virou
    // depósito já está em d.deposito.
    const _trTot = Object.values(d.titulos_receb || {}).reduce((sm, v) => sm + Number(v || 0), 0);   // títulos fora do dinheiro
    const recebido = _trTot + Number(d.receb_ext_cofre || 0) + Number(d.sangria_gaveta || 0) + Number(d.rec.cartao || 0)
      + Number(d.rec.pix || 0) + Number(d.rec.pix_cnpj || 0) + Number(d.rec.frota || 0) + Number(d.rec.prazo || 0)
      + Number(d.rec.cheque || 0) + Number(d.despesa || 0) + Number(d.deposito || 0)
      + Number(d.rec.haver || 0)   // abastecido com o crédito do cliente (20/10/2026)
      - Number(d.haver_gerado || 0)   // HAVER CRÉDITO: parte do recebido que virou crédito, não venda (20/10/2026)
      + Number(t.valor_fechamento || 0);
    const vendido = Number(d.venda_prod || 0) + Number(d.venda_comb || 0)
      - Number(d.desconto || 0) + Number(d.acrescimo || 0)   // descontos/acréscimos à parte (05/11/2026)
      - Number(d.afericao || 0)                              // aferição: dentro de venda_comb, não é venda (05/11/2026)
      + Number(d.titulos || 0) + abertura + Number(d.suprimento || 0)
      + Number(d.receita || 0) - Number(d.receita_titulo || 0)   // receita lançada entra na origem (menos a de título, que já está em Títulos Recebidos)
      - Math.min(Number(d.receita_haver || 0), Number(d.haver_din || 0));   // receita do crédito em dinheiro: a origem é o Haver crédito (à esquerda)
    d.recebido_caixa = Math.round(recebido * 100) / 100;
    d.vendido_caixa = Math.round(vendido * 100) / 100;
    d.resultado_caixa = Math.round((recebido - vendido) * 100) / 100;
    // SOBRA/FALTA DE CAIXA (termo único do sistema) = resultado do caixa
    d.diferenca_caixa = d.resultado_caixa;
    d.falta_caixa = d.resultado_caixa < 0 ? -d.resultado_caixa : 0;
    d.sobra_caixa = d.resultado_caixa > 0 ? d.resultado_caixa : 0;
  });
  return { turnos: lista, porTurno };
}

// FILTRO POR FUNCIONÁRIO (07/11/2026, Ronan: "aqui também quero poder filtrar por funcionário"): o operador do caixa.
// Filtra o que já foi lido (não volta ao banco); a navegação ⏮◀▶⏭ dentro do caixa segue o filtro.
function _fcOpChave(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().replace(/\s+/g, ' ').toUpperCase(); }
function _fcTurnosNav() {
  const todos = ((window._fcCache || {}).turnos || []).slice()
    .sort((a, b) => String(a.aberto_em).localeCompare(String(b.aberto_em)));
  const op = window._fcOp;
  if (!op) return todos;
  const so = todos.filter(t => _fcOpChave(t.operador) === op);
  // caixa aberto por outro caminho (fora do filtro): navega por todos, como antes
  return so.some(t => t.id === window._fcTurnoAtual) ? so : todos;
}
function fcFiltrarOperador(v) { window._fcOp = v || ''; fcListar(true); }

// ---------- LISTA (1ª tela do TecnoX) ----------
async function fcListar(doGuardado) {
  const conteudo = document.getElementById('conteudo');
  let turnos, porTurno;
  if (doGuardado === true && window._fcCache) ({ turnos, porTurno } = window._fcCache);   // só o filtro mudou
  else {
    conteudo.innerHTML = '<p style="color:#888;padding:20px">Carregando turnos...</p>';
    ({ turnos, porTurno } = await fcCarregarDados());
    window._fcCache = { turnos, porTurno };
  }
  // operadores do período (o nome mais usado de cada um)
  const ops = {};
  turnos.forEach(t => {
    const k = _fcOpChave(t.operador); if (!k) return;
    const o = ops[k] = ops[k] || { k, n: 0, nomes: {} };
    o.n++; o.nomes[String(t.operador).trim()] = (o.nomes[String(t.operador).trim()] || 0) + 1;
  });
  const opsLista = Object.values(ops).map(o => ({ k: o.k, n: o.n, nome: Object.entries(o.nomes).sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  if (window._fcOp && !ops[window._fcOp]) window._fcOp = '';   // o operador não tem caixa no período novo
  const fOp = window._fcOp || '';
  const visiveis = fOp ? turnos.filter(t => _fcOpChave(t.operador) === fOp) : turnos;
  const somaV = campo => visiveis.reduce((s, t) => s + Number((porTurno[t.id] || {})[campo] || 0), 0);
  const fTot = somaV('falta_caixa'), sTot = somaV('sobra_caixa'), dTot = somaV('diferenca_caixa');

  // TURNO DO DIA (pedido Ronan 15/08): a coluna "Turno" mostra a ordem DENTRO
  // do dia (1, 2...) — "dia 14/08 06:11 turno 1" — e não o nº global (31, 32...),
  // que continua na coluna Seq.
  const ordemDia = {};
  turnos.slice().sort((a, b) => String(a.aberto_em || '').localeCompare(String(b.aberto_em || '')))
    .forEach(t => {
      const dia = _fcData(t.aberto_em);
      ordemDia[t.id] = (ordemDia[dia] = (ordemDia[dia] || 0) + 1);
    });

  const linhas = visiveis.map(t => {
    const d = porTurno[t.id] || {}; const rec = d.rec || {};
    const sit = _fcEstadoCx(t);
    const corSit = sit === 'ABERTO' ? '#c0392b' : sit === 'A CONFERIR' ? '#f0b45c' : '#127a2e';
    return `<tr onclick="fcDetalhe('${t.id}')" style="cursor:pointer" onmouseover="this.style.background='#1b2233'" onmouseout="this.style.background=''">
      <td class="fc-td">${t.numero ?? ''}</td>
      <td class="fc-td" style="font-weight:600">${ordemDia[t.id] ? ordemDia[t.id] + 'º' : ''}</td>
      <td class="fc-td">${fcEsc(t.operador) || ''}</td>
      <td class="fc-td">${_fcData(t.aberto_em)}</td>
      <td class="fc-td">${_fcHora(t.aberto_em)}</td>
      <td class="fc-td">${_fcData(t.fechado_em)}</td>
      <td class="fc-td">${_fcHora(t.fechado_em)}</td>
      <td class="fc-td" style="color:${corSit};font-weight:600">${sit}</td>
      <td class="fc-td fc-r" style="color:#e06c6c">${d.falta_caixa ? fcMoney(d.falta_caixa) : (d.diferenca_caixa == null ? '—' : '0,00')}</td>
      <td class="fc-td fc-r" style="color:#7ee2a0">${d.sobra_caixa ? fcMoney(d.sobra_caixa) : (d.diferenca_caixa == null ? '—' : '0,00')}</td>
      <td class="fc-td fc-r" style="font-weight:600;color:${d.diferenca_caixa == null ? '#667' : (Math.abs(d.diferenca_caixa) < 0.01 ? '#7ee2a0' : (d.diferenca_caixa < 0 ? '#e06c6c' : '#f0b45c'))}">${d.diferenca_caixa == null ? '—' : fcMoney(d.diferenca_caixa)}</td>
      <td class="fc-td fc-r">${fcMoney(d.venda_total)}</td>
      <td class="fc-td fc-r" style="color:#f0b45c;font-weight:600">${fcMoney(Number(d.venda_total || 0) + Number(d.vale_desconto || 0))}</td>
      <td class="fc-td fc-r">${fcMoney(rec.dinheiro)}</td>
      <td class="fc-td fc-r">${fcMoney(rec.cartao)}</td>
      <td class="fc-td fc-r">${fcMoney(rec.prazo)}</td>
      <td class="fc-td fc-r">${fcMoney(rec.cheque)}</td>
    </tr>`;
  }).join('');

  conteudo.innerHTML = `
    ${_fcEstilo()}
    <div class="fc-janela">
      <div class="fc-titbar">Fechamento de Caixa</div>
      <div class="fc-toolbar">
        <button class="fc-btn" disabled>✔ Confirmar Caixa</button>
        <button class="fc-btn" onclick="fcListar()">🔍 F4 - Pesquisar</button>
        <button class="fc-btn" onclick="fcLimparPeriodo()">🧽 F5 - Limpar</button>
        <span class="fc-sep"></span>
        <button class="fc-btn" disabled>🗒 F6 - Listar</button>
        <span class="fc-count">${visiveis.length} de ${turnos.length}</span>
        <span class="fc-sep"></span>
        <button class="fc-btn" disabled>➕ Incluir Caixa Zerado</button>
        <button class="fc-btn" disabled>📄 Importar XML</button>
      </div>
      <div class="fc-periodo">
        Período: <input type="date" id="fc-de" value="${window._fcDe}" class="fc-inp"> até
        <input type="date" id="fc-ate" value="${window._fcAte}" class="fc-inp">
        <button class="fc-btn azul" onclick="fcAplicarPeriodo()">🔍 F4 - Pesquisar</button>
        <span class="fc-sep"></span>
        Operador: <select id="fc-op" class="fc-inp" onchange="fcFiltrarOperador(this.value)" style="max-width:300px">
          <option value="">Todos (${turnos.length} caixas)</option>
          ${opsLista.map(o => `<option value="${fcEsc(o.k)}" ${o.k === fOp ? 'selected' : ''}>${fcEsc(o.nome)} (${o.n})</option>`).join('')}
        </select>
        ${fOp ? `<button class="fc-btn" onclick="fcFiltrarOperador('')" title="Mostrar os caixas de todos os operadores">✕</button>` : ''}
        <span style="margin-left:auto;font-size:0.78rem;font-variant-numeric:tabular-nums">${visiveis.length} caixa(s) ·
          falta <b style="color:#e06c6c">${fcMoney(fTot)}</b> · sobra <b style="color:#7ee2a0">${fcMoney(sTot)}</b> ·
          diferença <b style="color:${Math.abs(dTot) < 0.01 ? '#7ee2a0' : dTot < 0 ? '#e06c6c' : '#f0b45c'}">${fcMoney(dTot)}</b></span>
      </div>
      <div class="fc-gridwrap">
        <table class="fc-grid">
          <thead><tr>
            <th>Seq.</th><th>Turno</th><th>Operador</th><th>Abertura</th><th>Hora Abert.</th>
            <th>Fechamento</th><th>Hora Fec.</th><th>Situação</th>
            <th>Falta Caixa</th><th>Sobra Caixa</th><th>Diferença Caixa</th>
            <th>Venda</th><th>Movimentado</th><th>Dinheiro</th><th>Cartão</th><th>Nota a prazo</th><th>Cheque</th>
          </tr></thead>
          <tbody>${linhas || `<tr><td colspan="17" style="padding:20px;text-align:center;color:#888">${fOp ? 'Nenhum caixa deste operador no período.' : 'Nenhum turno no período.'}</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

function fcAplicarPeriodo() {
  const de = document.getElementById('fc-de')?.value, ate = document.getElementById('fc-ate')?.value;
  if (de) window._fcDe = de; if (ate) window._fcAte = ate; fcListar();
}
function fcLimparPeriodo() {
  const hoje = new Date(), d = new Date(hoje.getTime() - 30 * 86400000);
  window._fcAte = hoje.toISOString().slice(0, 10); window._fcDe = d.toISOString().slice(0, 10);
  window._fcOp = '';   // F5 limpa o filtro de operador também
  fcListar();
}

// ---------- DETALHE (2ª tela do TecnoX) ----------
function fcDetalhe(turnoId) {
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === turnoId);
  const d = (cache.porTurno || {})[turnoId] || {};
  if (!t) return;
  window._fcTurnoAtual = turnoId;
  const rec = d.rec || {};

  // MODELO TECNOX (12/08): os dois lados se igualam e o "Resultado do Caixa" fica
  // sempre 0 — a diferença real aparece em FALTA / SOBRA DE CAIXA (o plug). Cada
  // campo é preenchido da melhor fonte do Octano; o plug absorve o que ainda não
  // é capturado. Calibrar com um turno real do TecnoX lado a lado.
  // O balanço fecha por FORMA DE PAGAMENTO × VENDAS (o que se paga = o que se
  // vende). Os MOVIMENTOS de caixa (troco, depósito, despesa, sangria, vales)
  // são o destino/uso do MESMO dinheiro já contado — entram como (mov.), fora do
  // total, senão geram falta/sobra falsa. Troco é NET (fechamento − abertura):
  // fundo de caixa que não mudou não é sobra.
  const trocoNet = Number((Number(t.valor_fechamento || 0) - Number(t.valor_abertura || 0)).toFixed(2));
  const I = { info: true };
  // RECEBIMENTOS — formas de pagamento (entram no total) + movimentos (mov.)
  const _trd = d.titulos_receb || {};   // títulos recebidos fora do dinheiro, pela forma (16/10/2026)
  const recebBase = [
    // DINHEIRO = o DEPOSITADO NO COFRE no turno (decisão Ronan 18/08): é o
    // físico que entrou, sem dedução de despesa (despesa tem linha própria e
    // pode nem ter saído do dinheiro). A venda em dinheiro do sistema segue
    // na conferência de gaveta ("Vendas em dinheiro").
    // (10/10/2026) + SANGRIA da gaveta: no posto sem cofre é ela que presta contas do dinheiro.
    ['Dinheiro (sangria / cofre)', Number(d.receb_ext_cofre || 0) + Number(d.sangria_gaveta || 0)],
    ['Cartão', Number(rec.cartao || 0) + Number(_trd.cartao || 0)],
    ['Pix', Number(rec.pix || 0) + Number(_trd.pix || 0)],
    ['Pix CNPJ', Number(rec.pix_cnpj || 0) + Number(_trd.pix_cnpj || 0)],   // direto no banco (16/10/2026)
    ['Cartão Frota', Number(rec.frota || 0) + Number(_trd.frota || 0)],
    ['Nota a prazo', rec.prazo],
    ['Cheque', Number(rec.cheque || 0) + Number(_trd.cheque || 0)],
    // MODELO DO RONAN (18/08): o lado esquerdo é a PRESTAÇÃO DE CONTAS — onde
    // o dinheiro foi parar. Despesa paga, depósito em banco e o que ficou na
    // gaveta SOMAM aqui; contra vendas + troco inicial do outro lado, a
    // diferença é a falta/sobra (bate com a conferência de gaveta).
    ['Despesas', d.despesa],
    ['Deposito em Conta', Number(d.deposito || 0) + Number(_trd.deposito || 0)],   // + títulos em "Outro" (boleto, transferência)
    ['Troco Final (gaveta)', Number(t.valor_fechamento || 0)],
    // VALE HAVER (20/10/2026, Ronan: "aqui teria que ter só o valor abastecido, não o valor de crédito gerado"): o que o
    // cliente abasteceu pagando com o crédito dele (forma "Crédito do cliente" do cupom). SOMA, como a nota a prazo —
    // é o pagamento daquela venda. O crédito GERADO no turno fica do lado das Vendas, em "Haver (crédito gerado)".
    ['Vale Haver', Number(rec.haver || 0), { node: 'vale_haver' }],
    // HAVER CRÉDITO (20/10/2026, Ronan: "criar uma linha na coluna da esquerda que vai servir para lançar/editar esse
    // valor"): o crédito que o cliente PAGOU neste caixa. O dinheiro dele já está na linha da forma (Cheque, Pix, Cartão,
    // Depósito em Conta, ou na gaveta) — aqui ele sai do total, porque não é venda: vira saldo do cliente, e o consumo
    // aparece depois em Vale Haver. Clique para lançar ou editar (forma, data do pagamento, conta).
    ['Haver crédito', -Number(d.haver_gerado || 0), { node: 'haver_credito' }],
    ...(Number(d.haver_sem_forma || 0) > 0.004 ? [['Haver crédito sem forma de pagamento', d.haver_sem_forma, { info: true, node: 'haver_credito' }]] : []),
    // TÍTULO TIRADO DO RECEBIDO (16/11/2026): baixado no Faturar, mas o pagamento não foi achado neste caixa — é ele a falta.
    // (mov.): não soma; só mostra de onde vem a diferença. Clique = 💵 Títulos Recebidos (↩ devolve, ✎ corrige a forma).
    ...(Number(d.titulos_fora || 0) > 0.004 ? [['Títulos sem pagamento localizado', d.titulos_fora, { info: true, node: 'titulos' }]] : []),
    // TÍTULO FORA DO EXTRATO (v186): caixa trocado pelo extrato e o título em cartão/Pix não achou a transação dele — não soma
    // (Cartão + Pix = extrato). (mov.): só mostra de onde vem a diferença. Clique = 💳 Cartão + Pix (a lista fica no fim).
    ...(Number(d.titulos_fora_extrato || 0) > 0.004 ? [['Títulos fora do extrato', d.titulos_fora_extrato, { info: true, node: 'cartao' }]] : []),
    // "Vale Motorista" saiu da tela (Ronan 25/08): nao existe no negocio. Era
    // heranca do layout TecnoX e so' mostrava numero errado — os R$349,38 que
    // apareceram no turno 52 eram a MESMA falta de caixa lancada 6x como vale,
    // residuo do modelo antigo (hoje a falta vira titulo em Faturar). A tabela
    // oct_vales esta vazia nos tres postos.
    // O calculo de d.vale_desconto continua: a linha era (mov.), nao somava em
    // total nenhum, e o balao de "Vale / Consumo" segue acessivel se um dia
    // houver vale de funcionario de verdade.
  ];
  // VENDAS/SAÍDAS — o que gerou o movimento (entram no total) + movimentos (mov.)
  const vendasBase = [
    ['Venda produtos', d.venda_prod],
    ['Venda serviços', 0],
    ['Venda combustíveis', d.venda_comb],   // tudo que a bomba/automação registrou, com a aferição (05/11/2026)
    // AFERIÇÃO (05/11/2026, Ronan): saiu da bomba mas voltou para o tanque — está dentro de Venda combustíveis e SUBTRAI.
    ['Aferição', -Number(d.afericao || 0) || 0, { node: 'afericao' }],
    // DESCONTOS / ACRÉSCIMOS (05/11/2026, Ronan): o que os cupons cobraram a menos (desconto do gerente, tabela, forma de
    // pagamento) e a mais (acréscimo da nota a prazo) sobre o valor cheio. Desconto SUBTRAI do total. Clique = a lista.
    ['Descontos', -Number(d.desconto || 0) || 0, { node: 'desc_acr' }],
    ['Acréscimos', Number(d.acrescimo || 0), { node: 'desc_acr' }],
    // (06/10/2026) a linha "Combustível nos cupons (TecnoX)" saiu da tela a pedido do Ronan:
    // a venda de combustível é a bomba; o total dos cupons segue em d.cupom_comb, sem exibir.
    ['Títulos Recebidos', d.titulos],
    // Remessas = TROCO INICIAL (fundo de abertura) + suprimentos avulsos —
    // SOMA no Total Vendas/Saída (pedido 18/08); o par dele nos Recebimentos
    // é a linha "Troco inicial (fundo)", mantendo o Resultado em zero.
    ['Remessas', Number(t.valor_abertura || 0) + Number(d.suprimento || 0)],
    ['Cheque troco', 0, I],
    // crédito GERADO no turno (crédito adiantado / troco pendente). (mov.) por enquanto: o lançamento do PDV ainda não
    // diz em que forma o dinheiro entrou — sem isso, somar aqui acusaria falta do valor inteiro (20/10/2026).
    // RECEITAS (06/10/2026 — turno 1188 do Florestal): a linha era um zero fixo. A receita
    // lançada (balão Receitas ou oct_pdv_caixa tipo 'receita') aparecia no balão e entrava
    // no esperado da gaveta, mas o campo ficava 0,00 e o Resultado a ignorava. É dinheiro
    // que entrou sem ser venda — mesma natureza de Títulos Recebidos: SOMA em Vendas/Saídas.
    ['Receitas', Math.round((Number(d.receita || 0) - Number(d.receita_titulo || 0) - Math.min(Number(d.receita_haver || 0), Number(d.haver_din || 0))) * 100) / 100],   // sem o dinheiro de título (já em Títulos Recebidos)
  ];
  const soma = (arr) => arr.reduce((s, r) => s + (r[2] && r[2].info ? 0 : Number(r[1] || 0)), 0);
  const somaReceb = soma(recebBase);
  const somaVenda = soma(vendasBase);
  // DIFERENÇA APURADA entre as duas colunas, antes de qualquer atribuição.
  const difApurada = Number((somaReceb - somaVenda).toFixed(2));
  // RESPONSÁVEL pela quebra, se já foi lançado (Conferência › Lançar para o responsável).
  const _st = _fcDifStatus(turnoId, difApurada);
  const respNome = _st.respNome;
  // TÍTULO GERADO é a condição para o caixa fechar (regra Ronan 25/08). Registrar
  // o nome não basta: dá para registrar responsável sem gerar título (pessoa fora
  // do cadastro), e aí a quebra fecharia o caixa sem virar cobrança nenhuma —
  // sumiria de graça. Só há título na FALTA; na SOBRA quem deve é o posto, e não
  // existe título a receber, então ali o responsável registrado é o que dá.
  // COM RESPONSÁVEL, A DIFERENÇA SOMA E O CAIXA FECHA (regra Ronan 25/08, modelo
  // TecnoX: lá a "Falta de Caixa 6,00" entra nos Recebimentos e o "Resultado do
  // Caixa" fica 0,00). Faz sentido de conta: ao lançar a falta no nome do
  // operador ela deixa de ser um buraco e vira um DIREITO A RECEBER dele — o
  // turno está prestado, o valor agora é cobrança (o título em Faturar).
  // SEM responsável continua fora do total, senão o caixa fecharia sozinho e a
  // quebra sumiria sem ninguém responder por ela — foi o que aconteceu no turno
  // 31, quando somar sempre contava o mesmo dinheiro duas vezes.
  const temTitulo = _st.temTitulo;
  // só zera o Resultado quando o lançado é ESTA diferença (04/11/2026: com o valor mudado, o caixa volta a mostrar a quebra)
  const faltaQuitada = _st.resolvida && difApurada < 0;   // virou cobrança
  const sobraAtribuida = _st.resolvida && difApurada > 0; // sobra não gera título
  const totalReceb = Number((somaReceb + (faltaQuitada ? -difApurada : 0)).toFixed(2));
  const totalVenda = Number((somaVenda + (sobraAtribuida ? difApurada : 0)).toFixed(2));
  // Resultado = contas prestadas − origem. Negativo = FALTA, positivo = SOBRA.
  // (mesma fórmula de d.resultado_caixa em fcCarregarDados — a lista, os balões
  //  e este quadro precisam mostrar SEMPRE o mesmo número.)
  const resultado = Number((totalReceb - totalVenda).toFixed(2));
  // FALTA/SOBRA DE CAIXA destas colunas = O RESULTADO DO CAIXA (regra Ronan
  // 20/08): a linha apura o desequilíbrio ENTRE AS DUAS COLUNAS (recebi × vendi),
  // que é a régua desta tabela. A conferência do DINHEIRO FÍSICO (gaveta+cofre ×
  // esperado) é outra régua e vive no painel "Conferência de Caixa (dinheiro)" —
  // os dois números divergem quando o dinheiro da despesa/troco não sai do
  // depósito, e cada um precisa dizer a sua verdade.
  // a linha mostra a diferença APURADA (o valor da quebra), não o resultado já
  // fechado — como no TecnoX, que exibe "Falta de Caixa 6,00" com Resultado 0,00.
  const faltaCaixa = difApurada < 0 ? -difApurada : 0;
  const sobraCaixa = difApurada > 0 ? difApurada : 0;
  // O rótulo diz de quem é a quebra assim que ela tem dono — é o que explica,
  // olhando a coluna, por que o Resultado do Caixa fechou em zero.
  const _rotDif = (base, val) => {
    if (!(val > 0.009) || !respNome) return base + ' (resultado)';
    // sem título, o nome está lá mas a quebra ainda não virou cobrança: o rótulo
    // precisa dizer isso, senão o operador vê o nome e não entende o porquê do
    // caixa seguir aberto.
    const _reg = ((window._fcConf || {})['diferenca:' + turnoId] || {}).ajuste || {};
    const pend = _st.mudou ? ' (lançada ' + _st.regTipo + ' de ' + fcMoney(_st.regValor) + ' — feche o caixa de novo)'
      : (difApurada < 0 && !temTitulo && _reg.pessoa_id && !t.conferido_em) ? ' (o título vai para o Faturar ao fechar o caixa)'
      : (difApurada < 0 && !temTitulo) ? ' (sem título)' : '';
    return base + ' — ' + fcEsc(respNome) + pend;
  };
  const receb = recebBase.concat([[_rotDif('Falta de Caixa', faltaCaixa), faltaCaixa]]);
  const vendas = vendasBase.concat([[_rotDif('Sobra de Caixa', sobraCaixa), sobraCaixa]]);

  // TOTAL MOVIMENTADO no caixa = tudo que passou (vendas/saídas: fila+transmitidos
  // + títulos recebidos).
  // usa a ORIGEM pura (somaVenda), nao o total ja fechado: a sobra atribuida ao
  // operador entra em totalVenda para zerar o resultado, mas nao e' dinheiro que
  // passou pelo caixa — somar aqui inflaria o movimentado.
  const totalMov = somaVenda;
  const cuponsTransm = Math.max(0, Number(d.venda_total || 0) - Number(d.fila_total || 0));

  const linhaVal = (rot, val, opt) => `<div class="fc-lin"${opt && opt.node ? ` onclick="fcNode('${opt.node}')" style="cursor:pointer" title="Clique para ver, lançar ou editar"` : ''}><span class="fc-lbl">${rot}${opt && opt.node ? ' <span style="color:#6b7688;font-size:9px">✎</span>' : ''}${opt && opt.info ? ' <span style="color:#6b7688;font-size:9px">(mov.)</span>' : ''}</span><span class="fc-box"${opt && opt.info ? ' style="opacity:.75"' : ''}>${fcMoney(val)}</span></div>`;
  const nodo = (txt, tipo) => `<li ${tipo ? `onclick="fcNode('${tipo}')" style="cursor:pointer"` : ''}>${txt}</li>`;

  const conteudo = document.getElementById('conteudo');
  conteudo.innerHTML = `
    ${_fcEstilo()}
    <div class="fc-janela">
      <div class="fc-titbar">Fechamento de Caixa</div>
      <div class="fc-toolbar">
        <button class="fc-btn" onclick="fcListar()">↩ Voltar / Estornar</button>
        <button class="fc-btn" onclick="fcListar()">🔍 F4 - Pesquisar</button>
        <span class="fc-sep"></span>
        ${(() => {
          // NAVEGAÇÃO ENTRE CAIXAS (19/08 — modelo TecnoX ⏮◀▶⏭ + "N de M")
          const ts = _fcTurnosNav();   // segue o filtro de operador da lista (07/11/2026)
          const i = ts.findIndex(x => x.id === turnoId);
          return `<button class="fc-btn" ${i <= 0 ? 'disabled' : ''} onclick="fcNavTurno('first')" title="Primeiro caixa">⏮</button>
            <button class="fc-btn" ${i <= 0 ? 'disabled' : ''} onclick="fcNavTurno(-1)" title="Caixa anterior">◀</button>
            <button class="fc-btn" ${i >= ts.length - 1 ? 'disabled' : ''} onclick="fcNavTurno(1)" title="Próximo caixa">▶</button>
            <button class="fc-btn" ${i >= ts.length - 1 ? 'disabled' : ''} onclick="fcNavTurno('last')" title="Último caixa">⏭</button>
            <span style="color:#9aa;font-size:0.78rem;padding:0 6px">${i + 1} de ${ts.length}</span>`;
        })()}
        <span class="fc-sep"></span>
        <button class="fc-btn" onclick="fcListar()">🗒 F6 - Listar</button>
        <span class="fc-sep"></span>
        <button class="fc-btn" disabled>➕ Incluir Caixa Zerado</button>
        <button class="fc-btn" disabled>📄 Importar XML</button>
        <span class="fc-sep"></span>
        ${_fcEstadoCx(t) === 'A CONFERIR' ? `<button class="fc-btn" style="border-color:#2a5a3a;color:#7be0a0;font-weight:700" onclick="fcConfirmarCaixa('${t.id}')">✅ Fechar caixa</button>` : ''}
        ${_fcEstadoCx(t) === 'FECHADO' ? `<button class="fc-btn" style="border-color:#5a4a2a;color:#f0b45c;font-weight:700" onclick="fcReabrirCaixa('${t.id}')">🔓 Reabrir caixa</button>` : ''}
      </div>

      <div class="fc-cab">
        <div><label>Seq.:</label><input value="${t.numero ?? ''}" class="fc-inp2" readonly></div>
        ${(() => {
          // TURNO DO DIA (pedido Ronan 15/08): "dia 14/08 06:11 a 14:19 turno 1".
          // O nº global (31, 32...) não diz nada pro operador — o que importa é
          // se foi o 1º ou 2º turno DAQUELE dia (ordem de abertura no dia).
          const doDia = (cache.turnos || [])
            .filter(x => _fcData(x.aberto_em) === _fcData(t.aberto_em))
            .sort((a, b) => String(a.aberto_em).localeCompare(String(b.aberto_em)));
          const nDia = doDia.findIndex(x => x.id === t.id) + 1;
          return `<div><label>Turno do dia:</label><input value="${nDia > 0 ? nDia + 'º turno' : (t.numero ?? '')}" class="fc-inp2 mini" readonly></div>`;
        })()}
        <div><label>Status:</label><input value="${_fcEstadoCx(t)}" class="fc-inp2" readonly style="color:${_fcEstadoCx(t) === 'A CONFERIR' ? '#f0b45c' : _fcEstadoCx(t) === 'FECHADO' ? '#7ee2a0' : '#e06c6c'};font-weight:700"></div>
        <div><label>Abertura:</label><input value="${_fcData(t.aberto_em)}" class="fc-inp2 data" readonly></div>
        <div><label>Hora Aber.:</label><input value="${_fcHora(t.aberto_em)}" class="fc-inp2 mini" readonly></div>
        <div><label>Fechamento:</label><input value="${_fcData(t.fechado_em)}" class="fc-inp2 data" readonly></div>
        <div><label>Hora Fec.:</label><input value="${_fcHora(t.fechado_em)}" class="fc-inp2 mini" readonly></div>
      </div>
      <div class="fc-cab">
        <div><label>Vendedor:</label><input value="TODOS" class="fc-inp2 lg" readonly></div>
        <button class="fc-btn" disabled>Rateio</button>
        <div><label>Operador:</label><input value="${fcEsc(t.operador) || ''}" class="fc-inp2 lg" readonly></div>
        <div><label>PDV:</label><input value="PDV 01" class="fc-inp2 mini" readonly></div>
      </div>

      <div class="fc-corpo">
        <div class="fc-tree">
          <ul>
            ${nodo('📁 Principal')}
            <li>😊 Recebimentos<ul>
              ${nodo('💵 Dinheiro / Sangria', 'dinheiro')}${nodo('💳 Cartão + Pix', 'cartao')}${nodo('🚛 Cartão Frota', 'frota')}${nodo('🏦 Pix CNPJ', 'pix_cnpj')}${nodo('📄 Nota a Prazo', 'prazo')}
              ${nodo('🧾 Cheque', 'cheque')}
              ${nodo('Troco Final', 'troco_final')}${nodo('Vale Haver', 'vale_haver')}${nodo('Haver crédito', 'haver_credito')}${nodo('Despesa', 'despesa')}${nodo('🏦 Depósito em Conta', 'deposito')}
            </ul></li>
            <li>📁 Remessas<ul>
              ${nodo('Suprimentos', 'suprimento')}${nodo('Títulos Recebidos', 'titulos')}${nodo('Receita', 'receita')}
            </ul></li>
            <li>📁 Diferença de Caixa<ul>
              ${nodo('🔴 Falta de Caixa', 'diferenca')}${nodo('🟢 Sobra de Caixa', 'diferenca')}
            </ul></li>
            <li>📁 Detalhes<ul>
              ${nodo('🧾 Movimentação completa', 'movimentacao')}
              ${nodo('💳 Recebimentos (maquininha/cofre)', 'receb_ext')}
              ${nodo('📑 Cupons Fiscais', 'cupons')}${nodo('🏷 Descontos e Acréscimos', 'desc_acr')}${nodo('🧪 Aferições', 'afericao')}${nodo('👤 Demonstrativo Vendedor', 'vendedor')}
              ${nodo('📋 Itens Vendidos', 'itens')}${nodo('⛽ Combustível Vendido', 'combustivel')}
              ${nodo('🗑 Cancelamentos de Pista', 'cancelados')}
              ${nodo('📦 Estoque Fech. Caixa', 'estoque')}
            </ul></li>
          </ul>
        </div>

        <div class="fc-col">
          <div class="fc-coltit">Recebimentos</div>
          ${receb.map(r => linhaVal(r[0], r[1], r[2])).join('')}
          ${d.sangria_f7 > 0.009 ? `<div class="fc-lin" style="cursor:pointer" onclick="fcNode('dinheiro')"><span class="fc-lbl">Sangrias (retiradas) <span style="color:#6b7688;font-size:9px">(mov.)</span></span><span class="fc-box" style="opacity:.75">${fcMoney(d.sangria_f7)}</span></div>` : ''}
          <div class="fc-total"><span>Total Recebimentos:</span><span class="fc-box forte">${fcMoney(totalReceb)}</span></div>
          <div class="fc-total"><span>Resultado do Caixa</span><span class="fc-box ${Math.abs(resultado) < 0.01 ? 'ok' : 'alerta'}">${fcMoney(resultado)}</span></div>
          <div class="fc-total" style="border-top:2px solid #f97316;margin-top:6px"><span>💰 Total movimentado</span><span class="fc-box forte" style="background:#2a1e0f;border-color:#7a5a20;color:#f0b45c;cursor:pointer" onclick="fcNode('movimentacao')">${fcMoney(totalMov)}</span></div>
        </div>

        <div class="fc-col">
          <div class="fc-coltit">Vendas / Saídas</div>
          ${vendas.map(r => linhaVal(r[0], r[1], r[2])).join('')}
          <div class="fc-litros">${fcNum(d.litros_comb, 3)} L de combustível &nbsp;·&nbsp; ${d.qtd_vendas} cupons</div>
          ${d.fila_total > 0.009 ? `<div class="fc-litros" style="color:#fbbf24;cursor:pointer" onclick="fcNode('fila')">⏳ ${(d.fila_itens || []).length} abastecimento(s) pagos na fila de transmissão: ${fcMoney(d.fila_total)} (já somados acima — clique p/ detalhar)</div>` : ''}
          ${d.fila_sem_pgto > 0.009 ? `<div class="fc-litros" style="color:#e06c6c">⚠ ${(d.fila_sem_pgto_itens || []).length} abastecimento(s) SEM pagamento confirmado: ${fcMoney(d.fila_sem_pgto)} (somado nas VENDAS; fora dos recebimentos até confirmar)</div>` : ''}
          <div class="fc-total"><span>Total Vendas / Saída:</span><span class="fc-box forte azulf">${fcMoney(totalVenda)}</span></div>
          <div class="fc-total" style="border-top:2px solid #f97316;margin-top:6px">
            <span>💰 Total movimentado no caixa</span>
            <span class="fc-box forte" style="background:#2a1e0f;border-color:#7a5a20;color:#f0b45c;cursor:pointer" onclick="fcNode('movimentacao')">${fcMoney(totalMov)}</span>
          </div>
          <div class="fc-litros">Fila ${fcMoney(d.fila_total)} + pista/cupons/pendências ${fcMoney(cuponsTransm)}${d.vale_desconto > 0.009 ? ' + Vale/consumo ' + fcMoney(d.vale_desconto) : ''}${rec.prazo > 0.009 ? ' · (nota a prazo ' + fcMoney(rec.prazo) + ' já incluída nas vendas)' : ''} · combustível = tudo o que a bomba/automação registrou (a aferição sai na linha Aferição); o que os cupons cobraram a menos ou a mais está em Descontos e Acréscimos</div>
        </div>

        <div class="fc-painel">
          ${_fcObsIaHtml(t)}
          <div class="fc-obscab"><span>Observação da conferência:</span><button class="fc-btn mini" onclick="fcSalvarObs()">💾 Salvar Obs.</button></div>
          <textarea id="fc-obs" class="fc-obs" placeholder="Observações de quem confere o caixa..." oninput="_fcObsRascunho(this.value)">${fcEsc(_fcObsValor(t))}</textarea>
          <div style="background:#0f1520;border:1px solid #2a3a4a;border-radius:8px;padding:10px 12px;margin-top:10px">
            <div style="color:#f0b45c;font-weight:700;font-size:0.82rem;margin-bottom:6px">💵 Conferência de Caixa (dinheiro)</div>
            <div style="font-size:0.78rem;color:#b8c4d0;line-height:1.7">
              <div style="display:flex;justify-content:space-between"><span>Fundo de abertura</span><b>${fcMoney(t.valor_abertura)}</b></div>
              <div style="display:flex;justify-content:space-between"><span>+ Vendas em dinheiro</span><b>${fcMoney(rec.dinheiro)}</b></div>
              ${d.suprimento > 0.009 ? `<div style="display:flex;justify-content:space-between"><span>+ Suprimentos</span><b>${fcMoney(d.suprimento)}</b></div>` : ''}
              ${d.receita_dinheiro > 0.009 ? `<div style="display:flex;justify-content:space-between"><span>+ Receitas em dinheiro</span><b>${fcMoney(d.receita_dinheiro)}</b></div>` : ''}
              ${d.receita_banco > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#667;font-size:0.7rem" title="Receita lançada em cartão, Pix ou cheque: não passa pela gaveta — conta no recebido da forma e na conciliação bancária."><span>Receitas em cartão/pix/cheque — fora da gaveta</span><span>${fcMoney(d.receita_banco)}</span></div>` : ''}
              ${d.sangria_gaveta > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#e0a0a0"><span>− Sangrias</span><b>${fcMoney(d.sangria_gaveta)}</b></div>` : ''}
              ${d.sangria_cofre_dup > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#667;font-size:0.7rem" title="O TecnoX lança uma sangria a cada depósito no cofre. O mesmo depósito já está no Contado (cofre), então não é descontado de novo."><span>Sangrias do cofre (TecnoX) — já no contado</span><span>${fcMoney(d.sangria_cofre_dup)}</span></div>` : ''}
              ${d.despesa > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#e0a0a0"><span>− Despesas</span><b>${fcMoney(d.despesa)}</b></div>` : ''}
              ${d.despesa_banco > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#667;font-size:0.7rem" title="Despesa lançada no PDV paga em cartão ou Pix: não saiu da gaveta."><span>Despesas em cartão/pix — fora da gaveta</span><span>${fcMoney(d.despesa_banco)}</span></div>` : ''}
              ${d.deposito > 0.009 ? `<div style="display:flex;justify-content:space-between;color:#e0a0a0"><span>− Depósitos</span><b>${fcMoney(d.deposito)}</b></div>` : ''}
              <div style="display:flex;justify-content:space-between;border-top:1px solid #2a3a4a;margin-top:4px;padding-top:4px"><span>= Esperado na gaveta</span><b style="color:#7ea8d8">${fcMoney(d.dinheiro_esperado)}</b></div>
              <div style="display:flex;justify-content:space-between"><span>Contado (gaveta ${fcMoney(t.valor_fechamento)} + cofre ${fcMoney(d.receb_ext_cofre)})</span><b>${d.dinheiro_contado == null ? '—' : fcMoney(d.dinheiro_contado)}</b></div>
              <div style="display:flex;justify-content:space-between;font-size:0.92rem;margin-top:4px"><span style="font-weight:700">${d.dif_dinheiro == null ? 'Turno em aberto' : (Math.abs(d.dif_dinheiro) < 0.01 ? '✓ Dinheiro confere' : (d.dif_dinheiro < 0 ? '🔴 FALTA no dinheiro' : '🟢 SOBRA no dinheiro'))}</span><b style="color:${d.dif_dinheiro == null ? '#667' : (Math.abs(d.dif_dinheiro) < 0.01 ? '#7ee2a0' : (d.dif_dinheiro < 0 ? '#e06c6c' : '#7ee2a0'))}">${d.dif_dinheiro == null ? '' : fcMoney(Math.abs(d.dif_dinheiro))}</b></div>
              <div style="font-size:0.7rem;color:#667;margin-top:3px">Régua do DINHEIRO físico (gaveta+cofre). A Sobra/Falta de Caixa do quadro é o RESULTADO (recebido × vendido) = ${fcMoney(d.resultado_caixa)}.</div>
              ${(() => { const aR = ((window._fcConf || {})['diferenca:' + turnoId] || {}).ajuste; return (aR && aR.responsavel) ? `<div style="display:flex;justify-content:space-between;color:#f0b45c"><span>👤 Responsável (${aR.tipo || 'diferença'})</span><b>${fcEsc(aR.responsavel)}</b></div>` : ''; })()}
            </div>
            ${d.dinheiro_contado != null ? `<button class="fc-btn2" style="margin-top:8px;width:100%;border-color:#2a5a3a;color:#7be0a0" onclick="fcConfirmarCaixa('${turnoId}')">✔ Confirmar conferência</button>` : '<div style="font-size:0.72rem;color:#667;margin-top:6px">Turno ainda aberto — a conferência fecha quando o operador informar o dinheiro contado.</div>'}
          </div>
          ${(() => {
            // 🏦 CONCILIAÇÃO BANCÁRIA — o que o SISTEMA registrou (vendas+fila paga)
            // × o que a MAQUININHA reportou (oct_recebimentos EDI/e-mail), por forma.
            const sisCartao = Number(rec.cartao || 0);
            const sisPix = Number(rec.pix || 0);
            const maqCartao = Number(d.receb_ext_cartao || 0);
            const maqPix = Number(d.receb_ext_pix || 0);
            if (sisCartao < 0.01 && sisPix < 0.01 && maqCartao < 0.01 && maqPix < 0.01) return '';
            const linha = (nome, sis, maq) => {
              const dif = Math.round((maq - sis) * 100) / 100;
              const ok = Math.abs(dif) < 0.01;
              const semMaq = maq < 0.01 && sis >= 0.01;
              return `<div style="display:flex;justify-content:space-between"><span>${nome} — sistema</span><b>${fcMoney(sis)}</b></div>
                <div style="display:flex;justify-content:space-between"><span>${nome} — maquininha</span><b>${semMaq ? '<span style="color:#8892a0">sem dados</span>' : fcMoney(maq)}</b></div>
                <div style="display:flex;justify-content:space-between;border-bottom:1px dashed #223044;margin-bottom:4px;padding-bottom:4px"><span style="font-weight:700">${semMaq ? '⚠ sem retorno da maquininha' : (ok ? '✓ concilia' : 'Diferença')}</span><b style="color:${semMaq ? '#f0b45c' : (ok ? '#7ee2a0' : '#e06c6c')}">${semMaq ? '' : fcMoney(Math.abs(dif))}</b></div>`;
            };
            return `<div style="background:#0f1520;border:1px solid #2a3a4a;border-radius:8px;padding:10px 12px;margin-top:10px">
              <div style="color:#7ea8d8;font-weight:700;font-size:0.82rem;margin-bottom:6px">🏦 Conciliação bancária (cartão/pix)</div>
              ${_fcPausaPagbank(t) ? `<div style="background:#2a1d0d;border:1px solid #7a4a10;border-radius:6px;padding:6px 8px;color:#f0b45c;font-size:0.74rem;margin-bottom:6px">⚠ Recebimento automático do PagBank DESLIGADO neste posto desde ${fcEsc(_fcPausaQuando(_fcPausaPagbank(t)))}: o lado "maquininha" deste turno está incompleto (diferença aqui não é falta).</div>` : ''}
              <div style="font-size:0.78rem;color:#b8c4d0;line-height:1.7">
                ${linha('Cartão', sisCartao, maqCartao)}
                ${linha('Pix', sisPix, maqPix)}
              </div>
              <div style="font-size:0.7rem;color:#667;margin-top:4px">Maquininha = recebimentos EDI/e-mail do período do turno. "Sem dados" = ingestão parada ou D-1 ainda não chegou.</div>
            </div>`;
          })()}
          ${(() => {
            // 🧾 MAQUININHA DO TURNO (pedido Ronan 15/08): o que o EDI/e-mail
            // puxou DENTRO da janela do turno, total por forma+bandeira.
            const maq = (d.receb_ext || []).filter(r => String(r.origem || '').toLowerCase().includes('pagbank'));
            if (!maq.length) return '';
            const por = {};
            maq.forEach(r => {
              const k = _fcRotForma(null, r.forma, r.bandeira);
              por[k] = (por[k] || 0) + Number(r.valor || 0);
            });
            const linhas = Object.entries(por).sort((a, b) => b[1] - a[1])
              .map(([k, v]) => `<div style="display:flex;justify-content:space-between"><span>${fcEsc(k)}</span><b>${fcMoney(v)}</b></div>`).join('');
            const tot = maq.reduce((s, r) => s + Number(r.valor || 0), 0);
            // 🕵️ DETECTOR DE PIX FANTASMA (19/08): e-mail de venda que passou de
            // D+1 SEM ganhar o carimbo do EDI (bandeira segue vazia) = sem prova
            // além do e-mail → conferir no extrato PagBank. (Regra: prova de
            // Pix/cartão = extrato/EDI, nunca só o e-mail — caso R$180 de 18/08.)
            const ontem = new Date(Date.now() - 24 * 3600e3);
            const suspeitos = maq.filter(r =>
              String(r.origem || '') === 'pagbank_email' && !r.bandeira &&
              _fcTsLocal(r.recebido_em) < ontem.setHours(23, 59, 59, 999) &&
              _fcTsLocal(r.recebido_em) >= new Date('2026-08-18T00:00:00').getTime());
            const alerta = suspeitos.length ? `<div style="color:#e06c6c;font-size:0.75rem;margin-top:6px;border-top:1px dashed #4a2a2a;padding-top:5px">
              🕵️ ${suspeitos.length} recebimento(s) do e-mail SEM confirmação do EDI após D+1 (${fcMoney(suspeitos.reduce((s, r) => s + Number(r.valor || 0), 0))}) — conferir no extrato PagBank:<br>
              ${suspeitos.slice(0, 6).map(r => `· ${_fcHoraLocal(r.recebido_em)} ${fcEsc(r.forma)} ${fcMoney(r.valor)}`).join('<br>')}${suspeitos.length > 6 ? '<br>…' : ''}</div>` : '';
            return `<div style="background:#0f1520;border:1px solid #2a3a4a;border-radius:8px;padding:10px 12px;margin-top:10px;cursor:pointer" onclick="fcNode('cartao')" title="Clique para ver transação a transação">
              <div style="color:#7ea8d8;font-weight:700;font-size:0.82rem;margin-bottom:6px">🧾 Maquininha do turno (EDI/e-mail) — ${maq.length} transações</div>
              <div style="font-size:0.78rem;color:#b8c4d0;line-height:1.7">
                ${linhas}
                <div style="display:flex;justify-content:space-between;border-top:1px solid #2a3a4a;margin-top:4px;padding-top:4px"><span style="font-weight:700">Total maquininha</span><b style="color:#7ee2a0">${fcMoney(tot)}</b></div>
              </div>
              ${alerta}
            </div>`;
          })()}
          <button class="fc-btn2" onclick="fcNode('demonstrativo')">📊 Demonstrativo do Caixa</button>
          <button class="fc-btn2" onclick="fcNode('encerrantes')">🔢 Encerrantes</button>
          <button class="fc-btn2" onclick="fcNode('itens')">📋 Rel. itens vendidos</button>
          <button class="fc-btn2" disabled>🔄 Reseta itens</button>
          <button class="fc-btn2" disabled>💳 Importar Cartões (Conciliação Automática)</button>
          <div class="fc-adgrid">
            <label>Acréscimo:</label><input class="fc-inp3" value="0,00" readonly>
            <label>Desconto:</label><input class="fc-inp3" value="0,00" readonly>
            <label>Acresc. Manual:</label><input class="fc-inp3" value="0,00" readonly>
            <label>Acresc. Especial:</label><input class="fc-inp3" value="0,00" readonly>
            <label>Desc. Manual:</label><input class="fc-inp3" value="0,00" readonly>
            <label>Desc. Especial:</label><input class="fc-inp3" value="0,00" readonly>
          </div>
        </div>
      </div>
    </div>`;
}

// Nós de "Detalhes" com dado real do octano (lazy load).
async function fcNode(tipo) {
  const turnoId = window._fcTurnoAtual; if (!turnoId) return;
  window._fcNodeAtual = tipo;   // p/ reabrir o mesmo balão após salvar edição
  // nós v2 — lidos do cache (movimentação completa do PDV)
  if (tipo === 'haver_credito') return fcNodeHaverCredito();
  if (tipo === 'vale_haver' || tipo === 'vale_motorista' || tipo === 'vales'
      || tipo === 'movimentacao' || tipo === 'receb_ext' || tipo === 'titulos') {
    return fcNodeMov(tipo);
  }
  if (tipo === 'desc_acr') return fcModalDescAcr(turnoId);
  if (tipo === 'afericao') return fcModalAfericao(turnoId);
  if (tipo === 'cupons') return fcModalCupons(turnoId);   // só o documento fiscal (05/11/2026)
  if (tipo === 'itens' || tipo === 'combustivel' || tipo === 'vendedor') {
    fcModalNav('Carregando...', '<p style="padding:20px;color:#888">Buscando...</p>');
    const { data: vendas } = await sb.from('oct_pdv_vendas')
      .select('id,numero,valor_total,itens,pagamentos,status,vendedor,operador,cliente_nome,data_venda')
      .eq('turno_id', turnoId).order('numero');
    const vs = (vendas || []).filter(v => String(v.status || '').toLowerCase() !== 'cancelada');
    if (tipo === 'itens') return fcModalItens(vs);
    if (tipo === 'combustivel') {
      // nome do cliente da nota a prazo: o cupom espelhado do TecnoX nem sempre traz
      let notas = [];
      try {
        const rn = await sb.from('oct_pdv_notas_prazo').select('numero_nfe,cliente_nome,status').eq('turno_id', turnoId);
        notas = (rn.data || []).filter(n => String(n.status || '') !== 'cancelado');
      } catch (e) {}
      window._fcComb = { vs, notas };
      return fcModalCombustivel(vs);
    }
    if (tipo === 'vendedor') return fcModalVendedor(vs);
  } else if (FC_DETALHES[tipo]) {
    return fcNodeDetalhe(tipo);
  } else {
    fcModalNav(tipo, '<p style="padding:24px;color:#777">Este detalhe será ligado na próxima etapa.</p>');
  }
}

// ============================================================
// LANÇAMENTOS INTERATIVOS (15/08 — modelo TecnoX)
// Toda linha de lançamento tem: checkbox de CONFERIDO (clique ou tecla
// ESPAÇO; a linha muda de cor), setas ↑↓ navegam, e ✎ abre a EDIÇÃO
// (overlay em oct_fc_lancamentos — o dado original nunca muda).
// ============================================================
window._fcLancBase = {};   // 'tipo:id' -> dados originais p/ o modal de edição
window._fcSel = new Set(); // seleção em massa (checkbox — NÃO é o conferido)

// linha interativa: ☑ = MARCAR (seleção p/ ações em massa, azul); ESPAÇO ou os
// botões Conferir = CONFERIDO (persistido, fica laranja). Igual ao TecnoX:
// checkbox seleciona, espaço confere.
function _fcRow(refTipo, refId, tds, btnDetalhe, acoes) {
  // acoes (10/11/2026): HTML dos botões da linha no lugar do ✎/✖ padrão — o título recebido usa o 🗑 do recebimento
  const k = refTipo + ':' + refId;
  const conf = (window._fcConf && window._fcConf[k] || {}).conferido;
  const aj = (window._fcConf && window._fcConf[k] || {}).ajuste;
  const sel = window._fcSel.has(k);
  return `<tr tabindex="0" data-fcref="${k}" class="${conf ? 'fc-confrow' : ''}${sel ? ' fc-selrow' : ''}"
      onkeydown="fcRefKey(event,this)" onclick="this.focus()">
    <td class="fc-td" style="width:26px;text-align:center"><input type="checkbox" ${sel ? 'checked' : ''}
      onclick="event.stopPropagation();fcSelToggle('${k}',this)"></td>
    ${tds}
    <td class="fc-td" style="width:84px;white-space:nowrap">${btnDetalhe ? `<button class="fc-btn mini" title="Abrir detalhes" onclick="event.stopPropagation();${btnDetalhe}">🔎</button>` : ''}${aj ? '<span title="editado" style="color:#f0b45c">•</span>' : ''}${acoes != null ? acoes : `<button class="fc-btn mini" title="Alterar lançamento" onclick="event.stopPropagation();fcLancEditar('${refTipo}','${refId}')">✎</button><button class="fc-btn mini" title="Excluir lançamento" style="color:#f08080" onclick="event.stopPropagation();fcLancExcluirRef('${refTipo}','${refId}')">✖</button>`}</td></tr>`;
}

function fcSelToggle(k, cb) {
  if (window._fcSel.has(k)) window._fcSel.delete(k); else window._fcSel.add(k);
  const tr = cb.closest('tr');
  if (tr) tr.classList.toggle('fc-selrow', window._fcSel.has(k));
}

function fcRefKey(ev, tr) {
  if (ev.key === ' ') {
    ev.preventDefault();
    const k = tr.dataset.fcref; const i = k.indexOf(':');
    fcRefToggle(k.slice(0, i), k.slice(i + 1), tr);
    // conferiu → pula sozinho pro PRÓXIMO lançamento (pedido Ronan 19/08)
    let n = tr.nextElementSibling;
    while (n && !(n.dataset && n.dataset.fcref)) n = n.nextElementSibling;
    if (n) n.focus();
  } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault();
    let n = ev.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
    while (n && !(n.dataset && n.dataset.fcref)) n = ev.key === 'ArrowDown' ? n.nextElementSibling : n.previousElementSibling;
    if (n) n.focus();
  }
}

// navega entre caixas (⏮◀▶⏭ do topo, modelo TecnoX)
function fcNavTurno(onde) {
  const ts = _fcTurnosNav();
  const i = ts.findIndex(x => x.id === window._fcTurnoAtual);
  const j = onde === 'first' ? 0 : onde === 'last' ? ts.length - 1 : i + onde;
  if (j < 0 || j >= ts.length || j === i) return;
  fcDetalhe(ts[j].id);
}

// CICLO DO CAIXA (19/08 — pedido Ronan): PDV fecha → chega "A CONFERIR";
// o gerente confere e clica ✅ Fechar caixa → "FECHADO" (edição travada);
// 🔓 Reabrir destrava para ajustes.
// toast de confirmação (pedido Ronan 20/08): toda alteração salva dá retorno visual
function _fcToast(msg) {
  let t = document.getElementById('fc-toast');
  if (!t) {
    t = document.createElement('div'); t.id = 'fc-toast';
    t.style.cssText = 'position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:99999;'
      + 'background:#0f2a18;border:1px solid #2a5a3a;color:#7be0a0;padding:10px 22px;border-radius:8px;'
      + 'font-weight:700;font-size:0.9rem;box-shadow:0 4px 18px rgba(0,0,0,0.5);transition:opacity .3s';
    document.body.appendChild(t);
  }
  t.textContent = msg; t.style.display = 'block'; t.style.opacity = '1';
  clearTimeout(t._tm);
  t._tm = setTimeout(() => { t.style.opacity = '0'; setTimeout(() => { t.style.display = 'none'; }, 350); }, 2200);
}

// aviso com OK (v182) — 17/11/2026, Ronan (Florestal caixa 1234): "quando clico em salvar observação dentro do caixa aparece
// apenas esse balão [...] queria que aparecesse uma aba confirmando [...] mas que eu tivesse que clicar ok para ela sair".
// O balão verde (_fcToast) some sozinho em 2 s, no alto da tela, longe do campo: passava despercebido. Este fica no meio,
// na frente de tudo, até o OK. Enter, Espaço e Esc também fecham (o botão nasce com o foco); clicar FORA não fecha.
// Fecha ao SOLTAR a tecla e ignora tecla presa: quem salvou segurando o Enter não fecha o aviso sem ver, nem salva de novo.
// Enquanto está aberto, as teclas não chegam na tela de trás (F9/F10 do balão, Ctrl+K, setas do caixa).
function _fcAvisoOk(titulo, detalhe) {
  return new Promise(resolve => {
    const velho = document.getElementById('fc-aviso-ok');
    if (velho && velho._fechar) velho._fechar();
    const antes = document.activeElement;
    const m = document.createElement('div'); m.id = 'fc-aviso-ok';
    m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center';
    m.innerHTML = '<div role="alertdialog" aria-modal="true" aria-labelledby="fc-aviso-ok-tit" style="background:#13151f;'
      + 'border:1px solid #2a5a3a;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.6);padding:22px 28px 18px;'
      + 'min-width:300px;max-width:min(460px,90vw);text-align:center">'
      + `<div id="fc-aviso-ok-tit" style="color:#7be0a0;font-weight:700;font-size:1.05rem">${fcEsc(titulo)}</div>`
      + (detalhe ? `<div style="color:#aeb9c7;font-size:0.82rem;margin-top:8px;white-space:pre-line">${fcEsc(detalhe)}</div>` : '')
      + '<button type="button" id="fc-aviso-ok-btn" style="margin-top:18px;min-width:120px;padding:8px 18px;font-size:0.9rem;'
      + 'font-weight:700;background:#f97316;color:#fff;border:1px solid #f97316;border-radius:6px;cursor:pointer">OK</button></div>';
    let armada = null;
    const fecha = k => k === 'Enter' || k === 'Escape' || k === ' ';
    const baixou = (ev) => {
      if (ev.key === 'F5' || ev.key === 'F12') return;          // do navegador: seguem valendo
      ev.stopImmediatePropagation(); ev.preventDefault();
      if (!ev.repeat && fecha(ev.key)) armada = ev.key;
    };
    const soltou = (ev) => {
      if (ev.key === 'F5' || ev.key === 'F12') return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      if (armada !== null && ev.key === armada) fechar();
    };
    const fechar = () => {
      document.removeEventListener('keydown', baixou, true);
      document.removeEventListener('keyup', soltou, true);
      m.remove();
      try { if (antes && antes.focus && document.contains(antes)) antes.focus(); } catch (e) {}
      resolve();
    };
    m._fechar = fechar;
    document.addEventListener('keydown', baixou, true);
    document.addEventListener('keyup', soltou, true);
    document.body.appendChild(m);
    const b = m.querySelector('#fc-aviso-ok-btn');
    b.onclick = fechar;
    b.focus();
  });
}

function _fcEstadoCx(t) {
  if (String((t && t.status) || '').toLowerCase() !== 'fechado') return 'ABERTO';
  return t.conferido_em ? 'FECHADO' : 'A CONFERIR';
}
function _fcTravado(avisa) {
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === window._fcTurnoAtual);
  const trav = !!(t && t.conferido_em);
  if (trav && avisa !== false) alert('Caixa FECHADO (já conferido) — clique em 🔓 Reabrir caixa para editar.');
  return trav;
}
// CAIXA ABERTO NÃO TEM TÍTULO DE FALTA (07/11/2026, Ronan: "reabri o caixa e a fatura continua lá, com o caixa aberto a
// fatura não pode aparecer"): ao reabrir, o título da falta (livre no Faturar) SAI; o registro do responsável fica, e ao
// fechar de novo o título volta com a falta apurada naquele momento. Título já faturado/recebido não sai (avisa).
async function fcReabrirCaixa(turnoId) {
  if (!podeOuAvisa('fcaixa.reabrir')) return;
  const tit = await _fcTituloDifExistente(turnoId);
  const lv = tit ? await _fcTituloManualLivre(tit.id) : null;
  const vTit = tit ? fcMoney(Number(tit.valor_original != null ? tit.valor_original : tit.valor || 0)) : '';
  const avisoTit = !tit ? '' : lv.livre
    ? '\n\nO título da falta (' + vTit + ', ' + (tit.cliente_nome || '') + ') sai do Faturar enquanto o caixa estiver aberto.\nAo fechar de novo, ele volta com a falta apurada.'
    : '\n\n⚠ O título da falta (' + vTit + ', ' + (tit.cliente_nome || '') + ') ' + lv.motivo + ' e continua no Faturar.';
  if (!confirm('Reabrir este caixa para edição?\nEle volta ao estado "A CONFERIR" até ser fechado de novo.\nO que a confirmação lançou no livro financeiro (Conciliação) é apagado.' + avisoTit)) return;
  // as linhas do livro saem junto — presa (conciliada com o extrato) trava a reabertura
  let des = { ok: true };
  try { des = await _fcLivroDesfazerTurno(turnoId); } catch (e) { des = { ok: true }; }
  if (!des.ok) { alert('Este caixa tem lançamento já conciliado com o extrato do banco (' + des.motivo + ').\nDesconcilie na tela de Conciliação antes de reabrir.'); return; }
  const { error } = await sb.from('oct_pdv_turnos').update({ conferido_em: null, conferido_por: null }).eq('id', turnoId);
  if (error) { alert('Erro: ' + error.message); return; }
  // reaberto: o título livre sai (depois de reabrir — se falhar, o caixa já está aberto e o aviso diz o que ficou)
  if (tit && lv.livre) {
    const r = await _fcTituloDifRecolher(turnoId, tit);
    if (!r.ok) alert('O caixa foi reaberto, mas o título da falta (' + vTit + ') não saiu do Faturar: ' + r.msg);
  }
  _fcTurnoNaMemoria(turnoId, { conferido_em: null, conferido_por: null });   // v200: a tela já mostra o caixa reaberto
  fcRecarregar();
}
// CAIXA REABERTO/FECHADO JÁ VALE NA TELA (v200) — 03/12/2026, Ronan (balão Diferença de Caixa do Florestal 1240, falta de 7,72
// do Estevão): "Por que não consigo exluir a falta de caixa?". O 🔓 Reabrir gravava no banco e só então recarregava o período
// inteiro (31 caixas, ~17 s). Nesse tempo a tela seguia com o caixa FECHADO na memória: o balão Diferença de Caixa aberto ali
// saía sem o 🗑 Excluir a falta lançada (e já com "Nenhum título foi gerado", porque o título tinha acabado de sair do Faturar)
// e não se redesenhava depois. No ✅ Fechar caixa era o contrário: a tela seguia "a conferir" com o caixa já fechado. Agora o
// estado do caixa muda na memória e no desenho assim que o banco confirma; a recarga completa vem em seguida, como antes.
function _fcTurnoNaMemoria(turnoId, campos) {
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId);
  if (!t) return;
  Object.assign(t, campos);
  try { if (window._fcTurnoAtual === turnoId) fcDetalhe(turnoId); } catch (e) {}
}
// tira do Faturar o título livre da falta de um caixa que não está fechado; o registro (responsável, valor) fica,
// marcado sem título — o ✅ Fechar caixa gera de novo com a falta apurada
async function _fcTituloDifRecolher(turnoId, tit) {
  const r = await sb.from('oct_pdv_notas_prazo').delete().eq('id', tit.id).eq('status', 'aberto').is('fatura_id', null).select('id');
  if (r.error) return { ok: false, msg: r.error.message };
  if (!(r.data || []).length) return { ok: false, msg: 'ele mudou (entrou numa fatura ou foi recebido)' };
  // o registro vem do banco (não do que está na memória da tela)
  const { data: reg } = await sb.from('oct_fc_lancamentos').select('conferido,ajuste')
    .eq('empresa_id', window._fcEmpresaId).eq('turno_id', turnoId).eq('ref_tipo', 'diferenca').eq('ref_id', turnoId).maybeSingle();
  if (reg && reg.ajuste) {
    const ajuste = Object.assign({}, reg.ajuste, { titulo_gerado: false, pessoa_id: reg.ajuste.pessoa_id || tit.cliente_id || null });
    const { error } = await sb.from('oct_fc_lancamentos').upsert({
      empresa_id: window._fcEmpresaId, turno_id: turnoId,
      ref_tipo: 'diferenca', ref_id: turnoId, conferido: !!reg.conferido, ajuste,
    }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
    if (error) return { ok: false, msg: 'o título saiu, mas o registro da falta não foi marcado: ' + error.message };
    window._fcConf = window._fcConf || {};
    window._fcConf['diferenca:' + turnoId] = { conferido: !!reg.conferido, ajuste };
  }
  return { ok: true };
}

function _fcConfPintar(tr, conferido) {
  if (!tr) return;
  tr.classList.toggle('fc-confrow', conferido);
}

async function fcRefToggle(refTipo, refId, tr) {
  if (_fcTravado()) return;
  const k = refTipo + ':' + refId;
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  cur.conferido = !cur.conferido;
  _fcConfPintar(tr || document.querySelector(`tr[data-fcref="${k}"]`), cur.conferido);
  try {
    await sb.from('oct_fc_lancamentos').upsert({
      empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
      ref_tipo: refTipo, ref_id: refId, conferido: cur.conferido,
      conferido_em: new Date().toISOString(), ajuste: cur.ajuste || null,
    }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  } catch (e) {
    alert('Não salvou a conferência: ' + (e.message || e) + '\n\n→ Rode o SQL-FC-LANCAMENTOS.sql no Supabase.');
  }
}

// ---- BARRA DE AÇÕES (modelo TecnoX): presente em toda lista de lançamentos ----
function _fcToolbar(extra) {
  return `<div class="fc-filtros" style="gap:5px">
    <button class="fc-btn mini" onclick="fcSelTodos(true)">☑ Marcar</button>
    <button class="fc-btn mini" onclick="fcSelTodos(false)">☐ Desmarcar</button>
    <span class="fc-sep"></span>
    <button class="fc-btn mini" onclick="fcLancIncluir()">➕ Incluir</button>
    <button class="fc-btn mini" onclick="fcLancAlterar()">✎ Alterar</button>
    <button class="fc-btn mini" onclick="fcLancExcluir(false)">❌ Excluir</button>
    <button class="fc-btn mini" onclick="fcLancExcluir(true)">❌ Excluir marcados</button>
    <span class="fc-sep"></span>
    <button class="fc-btn mini" onclick="fcConfEspaco()">☑ Conferir/Desconferir (Espaço)</button>
    <button class="fc-btn mini" style="border-color:#2a5a3a;color:#7be0a0" onclick="fcConfTodos(true)">✔ Conferir todas (F9)</button>
    <button class="fc-btn mini" style="border-color:#7a2a2a;color:#f0a0a0" onclick="fcConfTodos(false)">✖ Desconferir todas (F10)</button>
    ${extra || ''}
  </div>`;
}

function _fcRodape(n, total) {
  return `<div class="fc-filtros" style="justify-content:flex-end;gap:10px;border-top:1px solid #2a2d3e;border-bottom:none">
    <span>Nº de títulos: <b style="color:#e5e7eb">${n}</b></span>
    <span>Total: <b style="background:#10231a;border:1px solid #245a35;border-radius:5px;padding:2px 10px;color:#7ee2a0">${fcMoney(total)}</b></span>
  </div>`;
}

function fcSelTodos(v) {
  document.querySelectorAll('#fc-modal tr[data-fcref]').forEach(tr => {
    const k = tr.dataset.fcref;
    if (v) window._fcSel.add(k); else window._fcSel.delete(k);
    tr.classList.toggle('fc-selrow', v);
    const cb = tr.querySelector('input[type=checkbox]');
    if (cb) cb.checked = v;
  });
}

// conferir/desconferir a linha focada; sem foco, aplica nos MARCADOS
function fcConfEspaco() {
  const foco = document.activeElement && document.activeElement.closest && document.activeElement.closest('tr[data-fcref]');
  const alvos = foco ? [foco]
    : [...document.querySelectorAll('#fc-modal tr[data-fcref]')].filter(tr => window._fcSel.has(tr.dataset.fcref));
  if (!alvos.length) { alert('Clique numa linha (ou marque ☑) antes de conferir.'); return; }
  alvos.forEach(tr => {
    const k = tr.dataset.fcref; const i = k.indexOf(':');
    fcRefToggle(k.slice(0, i), k.slice(i + 1), tr);
  });
}

// F9/F10 — conferir/desconferir TODAS as linhas do modal aberto (upsert em lote)
async function fcConfTodos(v) {
  if (!podeOuAvisa('fcaixa.conferir')) return;
  if (_fcTravado()) return;
  // se há linhas MARCADAS (☑), age só nelas; sem marcação, age em todas
  let rows = [...document.querySelectorAll('#fc-modal tr[data-fcref]')];
  const marcadas = rows.filter(tr => window._fcSel.has(tr.dataset.fcref));
  if (marcadas.length) rows = marcadas;
  if (!rows.length) return;
  const payload = rows.map(tr => {
    const k = tr.dataset.fcref; const i = k.indexOf(':');
    const cur = window._fcConf[k] = window._fcConf[k] || {};
    cur.conferido = v;
    _fcConfPintar(tr, v);
    return {
      empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
      ref_tipo: k.slice(0, i), ref_id: k.slice(i + 1), conferido: v,
      conferido_em: new Date().toISOString(), ajuste: cur.ajuste || null,
    };
  });
  // DESMARCA a seleção depois do ato (19/08 — pedido Ronan): o azul da marcação
  // escondia o laranja do "conferido" e não dava pra ver o resultado
  window._fcSel.clear();
  document.querySelectorAll('#fc-modal tr[data-fcref]').forEach(tr => {
    tr.classList.remove('fc-selrow');
    const cb = tr.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = false;
  });
  try {
    await sb.from('oct_fc_lancamentos').upsert(payload, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  } catch (e) {
    alert('Não salvou: ' + (e.message || e));
  }
}

// F9/F10 funcionam com o modal aberto (registrado uma vez)
if (!window._fcTeclasOk) {
  window._fcTeclasOk = true;
  document.addEventListener('keydown', (ev) => {
    if (!document.getElementById('fc-modal')) return;
    if (ev.key === 'F9') { ev.preventDefault(); fcConfTodos(true); }
    else if (ev.key === 'F10') { ev.preventDefault(); fcConfTodos(false); }
  });
}

// F1 = INCLUIR (v188) — 23/11/2026, Ronan (➕ Incluir lançamento, balão Pix CNPJ): "Consegue vincular o botão de Incluir
// SEMPRE ao botão F1?". Com a janela ➕ Incluir lançamento aberta (qualquer balão; no de Itens é a ➕ Lançar item vendido),
// o F1 aperta o botão que grava — o que leva data-fc-f1. Vale com o cursor em qualquer campo. Tecla presa não repete e, com
// o aviso de OK na frente, o F1 não passa. Com uma janela do F.Caixa aberta o F1 não abre a Ajuda do navegador, tenha ela
// botão de F1 ou não (quem aperta uma vez a mais não ganha uma aba de ajuda).
if (!window._fcF1Ok) {
  window._fcF1Ok = true;
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'F1' || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    const m = document.getElementById('fc-modal');
    if (!m) return;                                    // fora das janelas do F.Caixa o F1 segue como era
    ev.preventDefault();
    if (ev.repeat || document.getElementById('fc-aviso-ok')) return;
    const b = m.querySelector('[data-fc-f1]');
    if (b && !b.disabled && b.getClientRects().length) b.click();
  });
}

// INCLUIR lançamento manual na seção aberta (vira ref_tipo='manual' e SOMA no fechamento)
// (19/08 — pedido Ronan): antes de digitar valor solto, PROCURA na pista os
// abastecimentos do turno que ainda não viraram lançamento (fila/cupom) —
// selecionar um preenche tudo e amarra o lançamento ao abastecimento real.
async function fcLancIncluir() {
  if (_fcTravado()) return;
  const secao = window._fcNodeAtual || 'dinheiro';
  // no balão de itens vendidos, incluir = lançar item esquecido (com produto do cadastro)
  if (secao === 'itens') { fcItemVendidoForm(); return; }
  // FORMA POR SEÇÃO: o balão só aceita a forma que ele soma. Sem isto dava para
  // lançar "Dinheiro" dentro de Cartão + Pix -- e o valor entrava na conferência
  // do dinheiro sem entrar no Total Recebimentos (falta fantasma de R$ 2.500 no
  // turno 1110, achada pelo Ronan em 31/08).
  const FORMAS_SECAO = {
    cartao:       ['Crédito', 'Débito', 'Pix'],
    pix_cnpj:     ['Pix CNPJ'],   // balão próprio (16/10/2026)
    frota:        ['Crédito', 'Débito'],
    dinheiro:     ['Dinheiro'],
    cheque:       ['Cheque'],
    troco_final:  ['Dinheiro'],
    despesa:      ['Dinheiro'],
    deposito:     ['Dinheiro'],
    suprimento:   ['Dinheiro'],
    // RECEITA em cartão (11/10/2026, Ronan no SEVEN: "não dá a opção de fazer como cartão"):
    // Crédito/Débito entram aqui e a receita que não é dinheiro vai para o banco, não para a
    // gaveta (ver os lançamentos manuais em fcCarregarDados).
    receita:      ['Dinheiro', 'Crédito', 'Débito', 'Pix', 'Pix CNPJ', 'Cheque'],
    titulos:      ['Dinheiro', 'Pix', 'Crédito', 'Débito', 'Cheque'],
  };
  const formas = FORMAS_SECAO[secao]
    || ['Dinheiro', 'Crédito', 'Débito', 'Pix', 'Pix CNPJ', 'Nota a prazo', 'Cheque', 'Outro'];
  // DEPÓSITO EM CONTA (16/10/2026, Ronan: "temos que poder colocar a data do depósito e escolher o banco")
  let depHtml = '';
  if (secao === 'deposito') {
    const contasDep = (await _fcContasDoPosto()).filter(c => String(c.tipo || '') !== 'caixa');
    window._fcDepContasManual = contasDep;
    const hj = new Date(); const p2 = n => String(n).padStart(2, '0');
    depHtml = `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Em qual conta (banco) foi o depósito? *</label>
      ${contasDep.length
        ? `<select id="fcm-dep-conta" class="fc-inp2" style="width:100%">${contasDep.map(c => `<option value="${c.id}">${fcEsc(c.nome)}</option>`).join('')}</select>`
        : `<input id="fcm-dep-conta-nome" class="fc-inp2 lg" style="width:100%" placeholder="ex.: Sicoob, Banco do Brasil">
           <p style="color:#f0b45c;font-size:0.72rem;margin-top:4px">Este posto ainda não tem contas cadastradas em Conciliação — o depósito fica registrado só aqui no fechamento.</p>`}
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Data do depósito *</label>
      <input id="fcm-dep-data" type="date" class="fc-inp2" value="${hj.getFullYear()}-${p2(hj.getMonth() + 1)}-${p2(hj.getDate())}">`;
  }

  // CONTA DO PIX (23/10/2026, Ronan: "quando lanço um pix no sistema, tem que deixar escolher em qual conta o pix
  // caiu"): Pix vai direto para um banco; a conta escolhida vai junto no lançamento e o livro financeiro (✔ Confirmar)
  // credita cada Pix na conta dele. Vem marcada a conta da forma de pagamento (Formas de Pagamento › conta).
  let contaPixHtml = '';
  if (secao === 'pix' || secao === 'pix_cnpj') contaPixHtml = await _fcContaPixHtml('fcm-pix-conta', secao, null);

  // pista da janela do turno × lançamentos existentes (valor exato + hora ±2h).
  // SÓ na nota a prazo (31/08): é lá que se amarra o abastecimento ao título;
  // nas outras seções a lista atrapalhava e ainda pagava duas consultas.
  let livresHtml = '';
  if (secao === 'prazo') try {
    const cache = window._fcCache || {};
    const t = (cache.turnos || []).find(x => x.id === window._fcTurnoAtual) || {};
    const d0 = (cache.porTurno || {})[window._fcTurnoAtual] || {};
    // FUSO (19/08): data_abast é hora LOCAL com +00:00 falso; o turno é UTC real.
    // Comparar direto cortava as 3 primeiras horas do turno da lista de candidatos.
    const _naive = (ms) => { const d = new Date(ms); const p = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
    const ini = _naive(_fcTsUtc(t.aberto_em)), fim = _naive(t.fechado_em ? _fcTsUtc(t.fechado_em) : Date.now());
    const { data: pista } = await sb.from('oct_pdv_abastecimentos')
      .select('id,data_abast,bico,combustivel,litros,valor_total,tipo')
      .eq('empresa_id', window._fcEmpresaId)
      .gte('data_abast', String(ini).slice(0, 19)).lte('data_abast', String(fim).slice(0, 19))
      .or('tipo.is.null,tipo.neq.afericao').order('data_abast');
    const usados = [];
    (d0.fila_itens || []).forEach(f => usados.push({ v: Number(f.valor || 0), h: f.ocorrido_em }));
    // v198: só o lançamento manual de RECEBIMENTO de venda cobre abastecimento (nota a prazo, cartão, Pix, frota, cheque). A linha
    // do extrato ('ext-') é o pagamento de um cupom, e despesa/depósito/receita/sangria não são venda: não consomem
    (d0.manuais || []).filter(m => String(m.id || '').indexOf('ext-') !== 0 && ['prazo', 'cartao', 'pix', 'pix_cnpj', 'frota', 'cheque'].includes(m.secao))
      .forEach(m => usados.push({ v: Number(m.valor || 0), h: null }));
    // CUPONS também cobrem abastecimento (19/08 — pedido Ronan): cupom ativo
    // consome; cupom EXCLUÍDO pelo ✖ deixa de consumir → o abastecimento volta
    // pra esta lista e dá pra amarrar um lançamento novo no lugar.
    // CUPOM TIRADO COMO OPÇÃO DA NOTA A PRAZO (v198) — 01/12/2026, Ronan (Florestal 1242, cupom 6871: Pix CNPJ de 161,36
    // excluído; 2 óleos + gasolina): "Se eu exclui um pix nesse caixa de 161,36, então ele não deveria aparecer como opção para
    // lançar como nota a prazo?". A lista era só da BOMBA (aparecia a gasolina, 49,38). Agora os cupons com pagamento TIRADO
    // deste caixa (✖ no cupom, ou um pagamento tirado) vêm primeiro, com o valor tirado; e a bomba casa pelo ID do
    // abastecimento que o cupom traz (exato, com desconto/acréscimo ou não) antes do valor + hora de sempre.
    const { data: vsCup } = await sb.from('oct_pdv_vendas')
      .select('id,numero,data_venda,itens,status,pagamentos,cliente_nome,valor_total').eq('turno_id', window._fcTurnoAtual);
    const idsCupom = new Set();    // abastecimentos que algum cupom traz pelo id
    const tirados = [];            // cupons (ou pagamentos) tirados deste caixa, ainda sem nota a prazo lançada no lugar
    const relancados = new Set(Object.values(window._fcConf || {}).filter(c => c && c.ajuste && c.ajuste.venda_ref && !c.ajuste.excluido).map(c => String(c.ajuste.venda_ref)));
    (vsCup || []).forEach(v => {
      if (String(v.status || '').toLowerCase() === 'cancelada') return;
      const aX = ((window._fcConf || {})['venda:' + v.id] || {}).ajuste;
      let pags = v.pagamentos; if (typeof pags === 'string') { try { pags = JSON.parse(pags); } catch (e) { pags = []; } }
      pags = Array.isArray(pags) ? pags : [];
      const foraInteiro = !!(aX && aX.excluido && !aX.extrato_lote);
      const iFora = foraInteiro ? -1 : pags.findIndex((p, i) => _fcPagFora(pags, i, aX));
      if ((foraInteiro || iFora >= 0) && !relancados.has(String(v.id))) {
        const valT = foraInteiro ? (pags.length ? pags.reduce((sm, p) => sm + Number(p.valor || 0), 0) : Number(v.valor_total || 0)) : Number(pags[iFora].valor || 0);
        if (valT > 0.004) tirados.push({ v, valor: Math.round(valT * 100) / 100, obs: String((aX && aX.obs) || ''),
          forma: foraInteiro ? [...new Set(pags.map(p => _fcRotPag(p, null)))].join(' + ') : _fcRotPag(pags[iFora], null) });
      }
      (Array.isArray(v.itens) ? v.itens : []).filter(it => !_fcItemLoja(it)).forEach(it => {
        const abId = String(it.abastecimento_id || (it.dados || {}).id || '');
        if (abId && abId.indexOf('prod-') !== 0) { idsCupom.add(abId); return; }   // pelo id: exato (inclusive o do cupom tirado, que é opção acima)
        if (foraInteiro) return;   // (19/08) cupom excluído SEM o id do abastecimento: deixa de consumir, o abastecimento volta para a lista
        const tot = Number(it.total);
        const qu = Math.round((Number(it.qtd || 0) * Number(it.unit || 0)) * 100) / 100;
        const val = tot > 0.004 ? Math.round(tot * 100) / 100 : qu;
        // data_venda é UTC real → converte p/ naive local, mesma régua da pista
        if (val > 0) usados.push({ v: val, v2: qu, h: _naive(_fcTsUtc(v.data_venda)) });
      });
    });
    const consumidos = new Set();
    const livres = (pista || []).filter(a => {
      if (idsCupom.has(String(a.id))) return false;
      const va = Number(a.valor_total || 0);
      const ta = new Date(String(a.data_abast).slice(0, 19)).getTime();
      const i = usados.findIndex((u, idx) => !consumidos.has(idx) && (Math.abs(u.v - va) < 0.005 || (u.v2 > 0 && Math.abs(u.v2 - va) < 0.005)) &&
        (!u.h || Math.abs(new Date(String(u.h).slice(0, 19)).getTime() - ta) < 2 * 3600e3));
      if (i >= 0) { consumidos.add(i); return false; }
      return true;
    });
    const tiradosHtml = !tirados.length ? '' : `<p style="color:#f59e0b;font-size:0.75rem;margin-bottom:6px">✖ ${tirados.length} cupom(ns) com pagamento TIRADO deste caixa — selecione para lançar a prazo:</p>
        <div style="max-height:130px;overflow:auto;border:1px solid #4a3a1a;border-radius:6px;margin-bottom:10px">
        ${tirados.map(x => {
          const its = (Array.isArray(x.v.itens) ? x.v.itens : []).map(it => String(it.desc || it.cod || '').trim()).filter(Boolean).join(' + ');
          const desc = 'Cupom ' + (x.v.numero ?? '') + (its ? ' — ' + its : '') + ' (' + x.forma + ' não recebido)';
          return `<label style="display:flex;gap:8px;padding:5px 8px;border-bottom:1px solid #1a1d2e;cursor:pointer;font-size:0.78rem"${x.obs ? ` title="${fcEsc(x.obs)}"` : ''}>
          <input type="radio" name="fcm-abast" value="venda:${fcEsc(String(x.v.id))}" data-venda="${fcEsc(String(x.v.id))}" data-valor="${x.valor.toFixed(2)}"
            data-desc="${fcEsc(desc)}" data-cliente="${fcEsc(String(x.v.cliente_nome || '').trim())}" onclick="fcmCupomToggle(this)">
          <span style="width:44px;color:#889">${_fcHora(x.v.data_venda)}</span>
          <span style="flex:1">cupom ${fcEsc(String(x.v.numero ?? ''))}${its ? ' · ' + fcEsc(its) : ''}${x.v.cliente_nome ? ' · <span style="color:#7ea8d8">' + fcEsc(x.v.cliente_nome) + '</span>' : ''} <span style="color:#889">(${fcEsc(x.forma)})</span></span>
          <b>${fcMoney(x.valor)}</b></label>`;
        }).join('')}
        </div>`;
    if (livres.length) {
      livresHtml = tiradosHtml + `<p style="color:#fbbf24;font-size:0.75rem;margin-bottom:6px">⚠ ${livres.length} abastecimento(s) da pista deste turno SEM lançamento — selecione pra amarrar:</p>
        <div style="max-height:160px;overflow:auto;border:1px solid #2a2d3e;border-radius:6px;margin-bottom:10px">
        ${livres.map(a => `<label style="display:flex;gap:8px;padding:5px 8px;border-bottom:1px solid #1a1d2e;cursor:pointer;font-size:0.78rem">
          <input type="radio" name="fcm-abast" value="${a.id}"
            onclick="fcmAbastToggle(this,'${Number(a.valor_total || 0).toFixed(2)}','${fcEsc(a.combustivel || 'Abastecimento')} bico ${a.bico ?? ''} ${_fcHoraLocal(a.data_abast)} (pista ${String(a.id).slice(0, 8)})')">
          <span style="width:44px;color:#889">${_fcHoraLocal(a.data_abast)}</span>
          <span style="flex:1">${fcEsc(a.combustivel) || '—'} · bico ${a.bico ?? '—'} · ${fcNum(a.litros, 2)} L</span>
          <b>${fcMoney(a.valor_total)}</b></label>`).join('')}
        </div>`;
    } else {
      livresHtml = tiradosHtml + '<p style="color:#7ee2a0;font-size:0.75rem;margin-bottom:6px">✓ Todos os abastecimentos da pista deste turno já têm lançamento' + (tirados.length ? '.' : ' — este será um lançamento avulso.') + '</p>';
    }
  } catch (e) { livresHtml = ''; }

  // BANDEIRA DA FROTA: as operadoras vêm do cadastro (Formas de Pagamento >
  // classificação "Cartão Frota"). A lista de cartão comum (Visa/Master/Elo)
  // não serve aqui — pedido Ronan 31/08.
  let bandeiras = ['Visa', 'Mastercard', 'Elo', 'Hipercard', 'Amex'];
  let avisoBand = '';
  if (secao === 'frota') {
    let ops = [];
    try {
      const r = await sb.from('oct_formas_pagamento').select('nome')
        .eq('empresa_id', window._fcEmpresaId).eq('ativo', true)
        .eq('classificacao', 'cartao_frota').order('ordem');
      // a forma genérica "CARTAO FROTA" não é operadora, é o guarda-chuva
      ops = (r.data || []).map(x => String(x.nome || '').trim())
        .filter(nm => nm && !/^cart[aã]o\s*frota$/i.test(nm));
    } catch (e) { /* sem cadastro: cai no padrão abaixo */ }
    if (ops.length) {
      bandeiras = ops;
    } else {
      bandeiras = ['Ticket Log', 'ValeCard', 'Prime', 'FitCard', 'Goodcard',
                   'Sem Parar', 'WEX / Link', 'Abastece Aí'];
      avisoBand = '<p style="color:#f0b45c;font-size:0.72rem;margin:4px 0 0">'
        + 'Nenhuma operadora de frota cadastrada — cadastre em <b>Formas de Pagamento</b> '
        + '(classificação "Cartão Frota") para esta lista virar a sua.</p>';
    }
  }

  fcModal('➕ Incluir lançamento', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0">
      <p style="color:#888;font-size:0.75rem;margin-bottom:10px">Lançamento manual na seção <b>${fcEsc(secao)}</b> — entra nas somas do fechamento (auditável como manual).</p>
      ${livresHtml}
      <label style="display:block;color:#9aa;font-size:0.75rem">Valor (R$) *</label>
      <input id="fcm-valor" type="number" step="0.01" class="fc-inp2" style="width:140px">
      ${_fcSecaoAceitaNegativo(secao) ? '<p style="color:#8892a0;font-size:0.72rem;margin:4px 0 0">Aceita valor <b>negativo</b> (ex.: -500,00): é a sangria negativa — diminui o Dinheiro (sangria / cofre) deste caixa, para acertar com o depósito bancário.</p>' : ''}
      ${secao === 'prazo'
        // NOTA A PRAZO só pode ser prazo, e não tem bandeira: os dois campos
        // saem da tela e vão fixos, para ninguém lançar uma nota como
        // "Dinheiro / Visa" por descuido (pedido Ronan 25/08).
        ? `<input type="hidden" id="fcm-forma" value="Nota a prazo">
           <input type="hidden" id="fcm-bandeira" value="">
           <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Cliente</label>
           <input id="fcm-cliente" class="fc-inp2 lg" style="width:100%" autocomplete="off"
                  placeholder="digite o nome para procurar no cadastro"
                  oninput="_fcCliDigitou(this.value)">
           <input type="hidden" id="fcm-cliente-id" value="">
           <input type="hidden" id="fcm-venda-ref" value="">
           <div id="fcm-cli-lista" style="max-height:170px;overflow:auto"></div>`
        : `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Forma</label>
           ${formas.length === 1
             ? `<input type="hidden" id="fcm-forma" value="${fcEsc(formas[0])}">
                <div class="fc-inp2" style="width:200px;color:#8892a0">${fcEsc(formas[0])}</div>`
             : `<select id="fcm-forma" class="fc-inp2" style="width:200px">${formas.map(f => `<option>${f}</option>`).join('')}</select>`}
           ${(secao === 'cartao' || secao === 'frota')
             ? `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">${secao === 'frota' ? 'Operadora' : 'Bandeira'}</label>
                <select id="fcm-bandeira" class="fc-inp2" style="width:200px">
                  <option value="">${secao === 'frota' ? '(sem operadora)' : '(sem bandeira)'}</option>
                  ${bandeiras.map(b => `<option value="${fcEsc(b)}">${fcEsc(b)}</option>`).join('')}
                </select>${avisoBand}`
             : `<input type="hidden" id="fcm-bandeira" value="">`}`}
      ${depHtml}
      ${contaPixHtml}
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Descrição</label>
      <input id="fcm-desc" class="fc-inp2 lg" style="width:100%">
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="fc-btn" onclick="fcModalFechar()">Cancelar</button>
        <button class="fc-btn azul" data-fc-f1="1" style="flex:1" onclick="fcLancIncluirSalvar('${secao}')">💾 Incluir (F1)</button>
      </div>
    </div>`);
  window._fcModalVolta = true;   // fechar sem salvar volta pra conferência
}

// BUSCA DE CLIENTE (31/08): o nome ia solto e o título nascia sem cliente_id.
// Procura no cadastro a cada 300 ms; escolher preenche nome E id.
let _fcCliTimer = null;

function _fcCliDigitou(v) {
  const hid = document.getElementById('fcm-cliente-id');
  if (hid) hid.value = '';        // mexeu no texto: a escolha anterior não vale mais
  clearTimeout(_fcCliTimer);
  _fcCliTimer = setTimeout(function () { _fcCliBuscar(v); }, 300);
}

async function _fcCliBuscar(termo) {
  const el = document.getElementById('fcm-cli-lista');
  if (!el) return;
  const t = String(termo || '').trim();
  if (t.length < 2) { el.innerHTML = ''; return; }
  el.innerHTML = '<p style="color:#888;font-size:0.75rem;padding:4px 2px">procurando...</p>';
  let achados = [];
  try {
    const lim = t.replace(/[,()*%"']/g, ' ').trim();
    const r = await sb.from('oct_pessoas').select('id,nome,documento,aceita_nota_prazo')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true)
      .ilike('nome', '*' + lim + '*').order('nome').limit(12);
    achados = r.data || [];
  } catch (e) {
    el.innerHTML = '<p style="color:#f87171;font-size:0.75rem;padding:4px 2px">erro ao procurar</p>';
    return;
  }
  if (!achados.length) {
    el.innerHTML = '<p style="color:#f0b45c;font-size:0.75rem;padding:4px 2px">'
      + 'ninguém com esse nome no cadastro — o título ficará com o nome digitado, sem vínculo.</p>';
    return;
  }
  el.innerHTML = achados.map(function (p) {
    const doc = String(p.documento || '').trim();
    const naoAceita = p.aceita_nota_prazo === false
      ? ' <span style="color:#f0b45c">· não aceita a prazo</span>' : '';
    return '<div onclick="_fcCliEscolher(\'' + p.id + '\',this)" data-nome="' + fcEsc(p.nome)
      + '" style="padding:5px 8px;border-bottom:1px solid #1a1d2e;cursor:pointer;font-size:0.8rem">'
      + fcEsc(p.nome) + (doc ? ' <span style="color:#8892a0">· ' + fcEsc(doc) + '</span>' : '')
      + naoAceita + '</div>';
  }).join('');
}

function _fcCliEscolher(id, el) {
  const inp = document.getElementById('fcm-cliente');
  const hid = document.getElementById('fcm-cliente-id');
  if (inp) inp.value = el.getAttribute('data-nome') || '';
  if (hid) hid.value = id || '';
  const lst = document.getElementById('fcm-cli-lista');
  if (lst) lst.innerHTML = '<p style="color:#7ee2a0;font-size:0.75rem;padding:4px 2px">'
    + '\u2714 cliente do cadastro</p>';
}

// rádio da pista com DESMARCAR: clicar de novo no selecionado limpa a escolha
// (rádio puro não desmarca — reclamação do Ronan 19/08)
// v198: opção "cupom com pagamento tirado deste caixa" — preenche valor, descrição e o nome do cliente; guarda o cupom
function fcmCupomToggle(radio) {
  const ligou = radio.dataset.on !== '1';
  fcmAbastToggle(radio, radio.dataset.valor, radio.dataset.desc);
  const ref = document.getElementById('fcm-venda-ref'); if (ref) ref.value = ligou ? (radio.dataset.venda || '') : '';
  const cli = document.getElementById('fcm-cliente'), hid = document.getElementById('fcm-cliente-id');
  if (!cli) return;
  // a busca do cadastro não aceita parênteses/vírgula: procura pelo começo do nome ("JOAO CARLOS ALVES DA SILVA (IDALMO) - POSTO"
  // acha por "JOAO CARLOS ALVES DA SILVA"); o campo fica com o nome inteiro do cupom até a pessoa escolher na lista
  if (ligou && radio.dataset.cliente) { cli.value = radio.dataset.cliente; if (hid) hid.value = ''; _fcCliDigitou(String(radio.dataset.cliente).split(/[,()*%"']/)[0].trim() || radio.dataset.cliente); }
  else if (!ligou) { cli.value = ''; if (hid) hid.value = ''; }
}
function fcmAbastToggle(radio, valor, desc) {
  { const vr = document.getElementById('fcm-venda-ref'); if (vr) vr.value = ''; }   // v198: trocar de opção solta o cupom
  if (radio.dataset.on === '1') {
    radio.checked = false;
    radio.dataset.on = '';
    document.getElementById('fcm-valor').value = '';
    document.getElementById('fcm-desc').value = '';
    return;
  }
  document.querySelectorAll('input[name="fcm-abast"]').forEach(r => r.dataset.on = '');
  radio.dataset.on = '1';
  document.getElementById('fcm-valor').value = valor;
  document.getElementById('fcm-desc').value = desc;
}

// sangria negativa (v185) — 17/11/2026, Ronan (AC caixa 862): "Sistema não deixa eu incluir sangria negativa (é preciso para
// fazer ajuste com depósitos bancários)". No balão 💵 Dinheiro / Sangria o valor do ➕ Incluir pode ser NEGATIVO: diminui a
// linha "Dinheiro (sangria / cofre)" e o contado da gaveta — no resultado, o mesmo efeito de uma receita, sem aparecer em
// Receitas. Nos outros balões continua só valor positivo: lá o lançamento cria título, linha no livro ou venda.
function _fcSecaoAceitaNegativo(secao) { return secao === 'dinheiro' || secao === 'sangria'; }

async function fcLancIncluirSalvar(secao) {
  // F1 = INCLUIR (v188): uma gravação por vez — F1 ou clique repetido enquanto grava não inclui dois lançamentos
  if (window._fcIncluindo) return;
  window._fcIncluindo = true;
  try { return await _fcLancIncluirSalvar(secao); }
  finally { window._fcIncluindo = false; }
}
async function _fcLancIncluirSalvar(secao) {
  if (!podeOuAvisa('fcaixa.lanc_incluir')) return;
  const valor = parseFloat(document.getElementById('fcm-valor').value);
  if (isNaN(valor) || valor === 0) { alert('Informe o valor.'); return; }
  if (valor < 0 && !_fcSecaoAceitaNegativo(secao)) { alert('Valor negativo só no balão Dinheiro / Sangria (sangria negativa).'); return; }
  const ajuste = {
    manual: true, secao, valor,
    forma_nome: document.getElementById('fcm-forma').value,
    bandeira: (document.getElementById('fcm-bandeira').value || '').trim() || null,
    descricao: document.getElementById('fcm-desc').value.trim() || null,
  };
  if (secao === 'prazo') {
    const cli = (document.getElementById('fcm-cliente') || {}).value || '';
    ajuste.cliente_nome = cli.trim() || null;
    // id do cadastro quando veio da busca: é o que liga o título à pessoa no Faturar
    ajuste.cliente_id = (document.getElementById('fcm-cliente-id') || {}).value || null;
    { const vRef = String((document.getElementById('fcm-venda-ref') || {}).value || ''); if (vRef) ajuste.venda_ref = vRef; }   // v198: nota a prazo no lugar de um cupom tirado do caixa
    if (!ajuste.descricao && ajuste.cliente_nome) ajuste.descricao = ajuste.cliente_nome;
    if (!ajuste.cliente_id && !confirm('Cliente fora do cadastro: a nota entra no caixa, mas NÃO vira título no Faturar.' + N2
      + 'Para ir ao Faturar, escolha o cliente na lista que aparece ao digitar o nome. Continuar sem título?')) return;
  }
  if (secao === 'pix' || secao === 'pix_cnpj') {
    const cp = _fcContaPixEscolhida('fcm-pix-conta');
    if (cp === false) { alert('Escolha em qual conta o Pix caiu.'); return; }
    if (cp) { ajuste.conta_id = cp.id; ajuste.conta_nome = cp.nome; }
  }
  let depConta = null;
  if (secao === 'deposito') {
    const selC = document.getElementById('fcm-dep-conta');
    const contaId = selC ? Number(selC.value) : null;
    const conta = contaId ? (window._fcDepContasManual || []).find(c => c.id === contaId) : null;
    const contaNome = conta ? conta.nome : String((document.getElementById('fcm-dep-conta-nome') || {}).value || '').trim();
    const dataDep = (document.getElementById('fcm-dep-data') || {}).value || '';
    if (!contaNome) { alert('Informe a conta (banco) do depósito.'); return; }
    if (!dataDep) { alert('Informe a data do depósito.'); return; }
    ajuste.deposito = { conta_id: contaId, conta_nome: contaNome, data: dataDep, obs: ajuste.descricao, por: await _fcAutor(), em: new Date().toISOString() };
    depConta = contaId;
  }
  const refId = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
  // nota a prazo com cliente do cadastro: vira TÍTULO no Faturar (antes ficava só no F.Caixa)
  if (secao === 'prazo' && ajuste.cliente_id) {
    // DUPLICIDADE (17/11/2026, Bread Life: notinha de R$ 1.213,82 digitada à mão no caixa 1188 era a MESMA venda do cupom
    // 178 já cobrada na fatura 101): se o cliente já tem título ou cupom parecido nesses dias, pergunta antes
    try {
      const dup = await _fcNpDuplicadas(window._fcTurnoAtual, ajuste.cliente_id, Number(ajuste.valor || 0));
      if (dup.length && !confirm('ATENÇÃO — pode ser lançamento em dobro.' + N2 + 'Já existe para ' + (ajuste.cliente_nome || 'este cliente')
        + ' nesses dias:' + N2 + dup.slice(0, 8).map(x => '• ' + x).join('\n') + N2
        + 'Se for a mesma venda, NÃO lance de novo (a fatura cobraria duas vezes).' + N2 + 'Continuar mesmo assim?')) return;
    } catch (e) { /* sem a conferência não trava o lançamento */ }
    try { ajuste.titulo_id = await _fcTituloDoManual(window._fcTurnoAtual, ajuste); }
    catch (e) { alert('Não consegui criar o título no Faturar: ' + (e.message || e) + N2 + 'Nada foi lançado.'); return; }
  }
  const { error } = await sb.from('oct_fc_lancamentos').insert({
    empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
    ref_tipo: 'manual', ref_id: refId, conferido: false, ajuste,
  });
  if (error) {
    if (ajuste.titulo_id) await sb.from('oct_pdv_notas_prazo').delete().eq('id', ajuste.titulo_id).eq('status', 'aberto');
    alert('Erro: ' + error.message); return;
  }
  // livro financeiro do depósito: Caixa → conta (como o 🏦 Gerar depósito da sangria) — vai para a Conciliação
  if (secao === 'deposito' && depConta) {
    try {
      const caixa = (await _fcContasDoPosto()).find(c => String(c.tipo || '') === 'caixa');
      if (caixa && caixa.id !== depConta) {
        const t = ((window._fcCache || {}).turnos || []).find(x => x.id === window._fcTurnoAtual) || {};
        const k = 'manual:' + refId;
        const comum = { empresa_id: window._fcEmpresaId, data: ajuste.deposito.data, valor, tipo: 'deposito',
          descricao: `DEPÓSITO · turno ${t.numero || ''}${t.operador ? ' · ' + t.operador : ''}`.trim(), detalhe: ajuste.descricao,
          origem: 'fcaixa_deposito', transferencia_id: (crypto.randomUUID && crypto.randomUUID()) || null,
          autor: ajuste.deposito.por, atualizado_em: ajuste.deposito.em };
        const { error: e2 } = await sb.from('oct_fin_lancamentos').insert([
          Object.assign({}, comum, { conta_id: caixa.id, natureza: 'D', origem_id: k + ':D' }),
          Object.assign({}, comum, { conta_id: depConta, natureza: 'C', origem_id: k + ':C' }),
        ]);
        if (e2) console.warn('livro financeiro:', e2.message);
      }
    } catch (e) { console.warn('livro financeiro:', e); }
  }
  _fcToast('✔ Lançamento incluído');
  await _fcRecarregarNode();
}

// ALTERAR: 1 marcado ou a linha focada
function fcLancAlterar() {
  const marcados = [...window._fcSel];
  let k = null;
  if (marcados.length === 1) k = marcados[0];
  else {
    const foco = document.activeElement && document.activeElement.closest && document.activeElement.closest('tr[data-fcref]');
    if (foco) k = foco.dataset.fcref;
  }
  if (!k) { alert('Marque UM lançamento (☑) ou clique na linha antes de alterar.'); return; }
  const i = k.indexOf(':');
  fcLancEditar(k.slice(0, i), k.slice(i + 1));
}

// EXCLUIR: manual = apaga de vez; original = overlay "excluído" (sai das somas,
// o dado do núcleo continua intacto e dá pra desfazer no ✎)
// ✖ da própria linha (19/08 — pedido Ronan: excluir sem depender de marcar antes)
async function fcLancExcluirRef(refTipo, refId) {
  await fcLancExcluir(false, [refTipo + ':' + refId]);
}

// ✖ do recebimento UNIFICADO: exclui todos os itens vinculados de uma vez
async function fcLancExcluirGrupo(idsCsv) {
  await fcLancExcluir(false, String(idsCsv).split(',').filter(Boolean).map(id => 'fila:' + id));
}

// ✖ do pagamento de VÁRIAS NOTAS — TÍTULOS RECEBIDOS JUNTOS (v196): tira do recebido todas as notas dele, numa pergunta só
async function fcTitExcluirGrupo(idsCsv) {
  await fcLancExcluir(false, String(idsCsv).split(',').filter(Boolean).map(id => 'titulo:' + id));
}

// PAGAMENTO TIRADO DO CAIXA (v197) — 01/12/2026, Ronan (Florestal 1251, cupom 7986: dinheiro 50 + Pix CNPJ 50, o Pix só caiu
// no banco no dia seguinte): "Ao invés de mudar o valor para zero, exclua o pix do caixa". O ✖ do cupom exclui o cupom INTEIRO;
// para tirar só UM pagamento o registro é o do lápis (valor 0 no pagamento pag_idx) com a marca `pag_excluido`: o pagamento
// sai da lista e do painel do balão e fica em "✖ Pagamentos tirados deste caixa", com o ↩. As somas já contavam 0,00.
function _fcPagFora(pags, i, ajV) {
  if (!ajV || !ajV.pag_excluido || Number(ajV.valor) !== 0) return false;
  const n = Array.isArray(pags) ? pags.length : 0;
  return i === (ajV.pag_idx != null ? Number(ajV.pag_idx) : (n === 1 ? 0 : -1));
}
// ✖ na linha de um cupom com MAIS DE UM pagamento: tira só aquele pagamento (o resto do cupom continua no caixa)
async function fcPagExcluir(vendaId, iPag) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  const k = 'venda:' + vendaId;
  window._fcConf = window._fcConf || {};
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  const aj = Object.assign({}, cur.ajuste || {});
  if (aj.valor != null && aj.pag_idx != null && Number(aj.pag_idx) !== Number(iPag)) {   // o registro guarda UM pagamento alterado por cupom
    alert('Este cupom já tem OUTRO pagamento alterado no ✎. Desfaça aquela alteração antes de tirar este.'); return;
  }
  const b = (window._fcLancBase || {})[k] || {};
  if (!confirm('Tirar do caixa SÓ este pagamento' + (b.forma_nome ? ' (' + b.forma_nome + ' ' + fcMoney(b.valor) + ')' : '') + '?\n'
    + 'O resto do cupom continua no caixa. A venda e o documento fiscal não mudam, e dá para devolver no ↩.')) return;
  const novo = Object.assign(aj, { valor: 0, pag_idx: Number(iPag), pag_excluido: true });
  const u = await sb.from('oct_fc_lancamentos').upsert({
    empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
    ref_tipo: 'venda', ref_id: String(vendaId), conferido: !!cur.conferido, ajuste: novo,
  }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  if (u && u.error) { alert('Erro ao tirar o pagamento: ' + u.error.message); return; }
  cur.ajuste = novo;
  window._fcSel.clear();
  _fcToast('✔ Pagamento tirado do caixa — o resto do cupom continua');
  await _fcRecarregarNode();
}
// ↩ devolve o pagamento tirado: sai a marca e o valor zerado (e a observação da retirada)
async function fcPagVoltar(vendaId) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  const k = 'venda:' + vendaId;
  window._fcConf = window._fcConf || {};
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  const aj = Object.assign({}, cur.ajuste || {});
  if (!aj.pag_excluido) { await _fcRecarregarNode(); return; }
  delete aj.pag_excluido; delete aj.valor; delete aj.pag_idx; delete aj.obs;
  const vazio = !Object.keys(aj).length && !cur.conferido;
  const q = vazio
    ? await sb.from('oct_fc_lancamentos').delete().eq('empresa_id', window._fcEmpresaId).eq('turno_id', window._fcTurnoAtual).eq('ref_tipo', 'venda').eq('ref_id', String(vendaId))
    : await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
        ref_tipo: 'venda', ref_id: String(vendaId), conferido: !!cur.conferido, ajuste: aj,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  if (q && q.error) { alert('Não consegui devolver o pagamento: ' + q.error.message); return; }
  if (vazio) delete window._fcConf[k]; else cur.ajuste = aj;
  _fcToast('✔ Pagamento voltou a contar neste caixa');
  await _fcRecarregarNode();
}

async function fcLancExcluir(marcados, alvosDiretos) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  let alvos = alvosDiretos || [];
  if (!alvos.length && marcados) alvos = [...window._fcSel];
  if (!alvos.length) {
    const foco = document.activeElement && document.activeElement.closest && document.activeElement.closest('tr[data-fcref]');
    if (foco) alvos = [foco.dataset.fcref];
  }
  if (!alvos.length) { alert('Marque (☑) ou clique num lançamento antes de excluir.'); return; }
  // TÍTULO RECEBIDO (16/11/2026, Ronan: "tem que deixar excluir e gerar apenas a quebra de caixa"): o ✖ tira o título só do
  // RECEBIDO da forma neste caixa (overlay `excluido`) — a nota/fatura continua baixada; desfazer a baixa é o 🗑 do 💵.
  const _nTit = alvos.filter(k => k.indexOf('titulo:') === 0).length;
  const _msgTit = 'Título recebido: sai só do recebido desta forma neste caixa e o valor vira FALTA do caixa. A nota/fatura continua baixada (para desfazer a baixa, use o 🗑 em Títulos Recebidos). Dá para devolver no ↩.';
  if (!confirm(_nTit === alvos.length
    ? `Tirar ${alvos.length} título(s) recebido(s) deste recebido?\n${_msgTit}`
    : `Excluir ${alvos.length} lançamento(s) do fechamento?\nManual apaga de vez (nota a prazo à mão: o título dela sai do Faturar junto); os demais (inclusive cupom transmitido) ficam como excluídos — o documento fiscal continua existindo e dá pra desfazer no ✎.` + (_nTit ? '\n' + _msgTit : ''))) return;
  let _quemTit = null, _nTitFeitos = 0;
  for (const k of alvos) {
    const i = k.indexOf(':'); const refTipo = k.slice(0, i); const refId = k.slice(i + 1);
    let _histTit = null;
    if (refTipo === 'titulo') {
      // em DINHEIRO não há linha de forma para tirar: o título já está no esperado da gaveta (a falta aparece lá)
      const tx = ((((window._fcCache || {}).porTurno || {})[window._fcTurnoAtual] || {}).titulos_lst || []).find(x => String(x.id) === String(refId));
      if (tx && /dinheiro/i.test(String(tx.forma || ''))) {
        alert('Título recebido em DINHEIRO não sai por aqui: ele já conta no esperado da gaveta — se o dinheiro não entrou, a falta aparece na conferência do dinheiro.');
        continue;
      }
      if (_quemTit == null) _quemTit = (await _fcAutor()) || 'retaguarda';
      _histTit = { em: new Date().toISOString(), por: _quemTit, acao: 'tirou' };
    }
    try {
      if (refTipo === 'manual') {
        const ajM = ((window._fcConf || {})[k] || {}).ajuste || {};
        if (ajM.titulo_id) {            // nota a prazo à mão: o título dela no Faturar sai junto (só se ainda em aberto)
          const lv = await _fcTituloManualLivre(ajM.titulo_id);
          if (!lv.livre) { alert('A nota de ' + (ajM.cliente_nome || 'cliente') + ' (' + fcMoney(ajM.valor) + ') não foi excluída: o título dela no Faturar ' + lv.motivo + '.' + N2 + 'Resolva no Faturar primeiro.'); return; }
          if (!lv.sumiu) {
            const { error: eT } = await sb.from('oct_pdv_notas_prazo').delete().eq('id', ajM.titulo_id).eq('status', 'aberto');
            if (eT) { alert('Não consegui tirar o título do Faturar: ' + eT.message); return; }
          }
        }
        if (ajM.deposito) {             // depósito lançado à mão: as duas pernas do livro saem junto
          const { data: concM } = await sb.from('oct_fin_lancamentos').select('id,conciliado')
            .eq('origem', 'fcaixa_deposito').in('origem_id', [k + ':D', k + ':C']);
          if ((concM || []).some(l => l.conciliado)) { alert('Este depósito já está conciliado com o extrato do banco: desconcilie na tela de Conciliação antes de excluir.'); return; }
          await sb.from('oct_fin_lancamentos').delete().eq('origem', 'fcaixa_deposito').in('origem_id', [k + ':D', k + ':C']);
        }
        await sb.from('oct_fc_lancamentos').delete()
          .eq('empresa_id', window._fcEmpresaId).eq('turno_id', window._fcTurnoAtual)
          .eq('ref_tipo', 'manual').eq('ref_id', refId);
        delete window._fcConf[k];
      } else {
        const cur = window._fcConf[k] = window._fcConf[k] || {};
        const ajNovo = Object.assign({}, cur.ajuste || {}, { excluido: true });
        if (_histTit) ajNovo.fora_hist = (ajNovo.fora_hist || []).concat([_histTit]);
        const uX = await sb.from('oct_fc_lancamentos').upsert({
          empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
          ref_tipo: refTipo, ref_id: refId, conferido: !!cur.conferido, ajuste: ajNovo,
        }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
        if (uX && uX.error) throw new Error(uX.error.message || 'não gravou');   // sem isto a tela dizia "excluído" sem ter gravado
        cur.ajuste = ajNovo;
        if (_histTit) _nTitFeitos++;
      }
    } catch (e) { alert('Erro ao excluir: ' + (e.message || e)); return; }
  }
  window._fcSel.clear();
  _fcToast(_nTitFeitos && _nTitFeitos === alvos.length ? '✔ Título(s) tirado(s) do recebido — o valor entra como falta do caixa' : '✔ Lançamento(s) excluído(s)');
  await _fcRecarregarNode();
}

// ↩ DEVOLVE o título tirado do recebido (16/11/2026): limpa o `excluido` do overlay 'titulo:<id>' — ele volta a somar na
// linha da forma. A trilha (quem tirou / quem devolveu) fica em ajuste.fora_hist.
async function fcTitVoltarCaixa(id) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  const k = 'titulo:' + id;
  window._fcConf = window._fcConf || {};
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  const aj = Object.assign({}, cur.ajuste || {});
  if (!aj.excluido) { await _fcRecarregarNode(); return; }
  delete aj.excluido;
  aj.fora_hist = (aj.fora_hist || []).concat([{ em: new Date().toISOString(), por: (await _fcAutor()) || 'retaguarda', acao: 'voltou' }]);
  const u = await sb.from('oct_fc_lancamentos').upsert({
    empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
    ref_tipo: 'titulo', ref_id: String(id), conferido: !!cur.conferido, ajuste: aj,
  }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  if (u && u.error) { alert('Não consegui devolver o título ao recebido: ' + u.error.message); return; }
  cur.ajuste = aj;
  _fcToast('✔ Título voltou a contar no recebido da forma');
  await _fcRecarregarNode();
}

// ---- GERAR DEPÓSITO (10/10/2026 — pedido Ronan): a sangria marcada no balão
// 💵 Dinheiro / Sangria vira 🏦 Depósito em Conta. Pergunta a conta (cadastro de
// Conciliação › contas; sem cadastro, o nome da conta é digitado), a data e a
// observação. Grava: (a) o overlay da sangria em oct_fc_lancamentos
// (ajuste.deposito = {conta_id, conta_nome, data, obs, por, em}) — o registro
// original não muda, como todo ajuste da tela; (b) o lançamento no livro
// financeiro (oct_fin_lancamentos, tipo 'deposito', duas pernas Caixa → conta,
// origem 'fcaixa_deposito') quando o posto tem as contas cadastradas — assim o
// crédito aparece na Conciliação para casar com o extrato do banco.
async function _fcAutor() {
  try { const s = await getSession(); return (s && s.user && (s.user.email || s.user.id)) || null; } catch (e) { return null; }
}
// conta padrão do Pix: a da forma de pagamento do grupo (Pix CNPJ / Pix) que aponta uma conta no livro
async function _fcContaPadraoPix(grupo) {
  try {
    const { data } = await sb.from('oct_formas_pagamento').select('nome,cod_sefaz,classificacao,conta_id,ordem,ativo')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true);
    const f = (data || []).filter(x => x.conta_id && _fcGrupoDaForma(x) === grupo)
      .sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0))[0];
    return f ? Number(f.conta_id) : null;
  } catch (e) { return null; }
}
// campo "Em qual conta o Pix caiu?" (Incluir e ✎ Editar). marcada = conta já escolhida no lançamento
// SÓ PIX CNPJ, SÓ BANCO (16/11/2026, Ronan — ✎ do cupom 4948 em Pix, com "PagBank (maquininha)" marcada: "todos os pix CNPJ
// caem na conta sicoob, até porque pix na maquininha já é baixado com os cartões, não coloque essa opção"). O Pix da
// maquininha (grupo 'pix') não pergunta conta: ele é baixado junto com os cartões. No Pix CNPJ a conta da maquininha não é
// opção. Vem marcada: a conta já escolhida › a da forma Pix CNPJ › o Sicoob › a única conta de banco do posto.
function _fcContaEhMaquininha(c) {
  return String((c && c.tipo) || '') === 'pagbank' || /maquininha/i.test(String((c && c.nome) || ''));
}
async function _fcContaPixHtml(id, grupo, marcada) {
  if (grupo !== 'pix_cnpj') { window._fcPixContas = []; return ''; }
  // fora: o caixa/cofre, as contas das operadoras de cartão frota ("CARTÃO TICKETLOG - …") e a maquininha: Pix CNPJ não cai nelas
  const contas = (await _fcContasDoPosto())
    .filter(c => String(c.tipo || '') !== 'caixa' && !/^cart[aã]o\s/i.test(String(c.nome || '').trim()) && !_fcContaEhMaquininha(c));
  window._fcPixContas = contas;
  if (!contas.length) {
    return '<p style="color:#f0b45c;font-size:0.72rem;margin-top:8px">Este posto ainda não tem contas cadastradas em '
      + 'Conciliação — o Pix fica registrado só aqui no fechamento.</p>';
  }
  const tem = v => v != null && contas.some(c => Number(c.id) === Number(v));
  let sel = tem(marcada) ? Number(marcada) : null;
  if (sel == null) { const p = await _fcContaPadraoPix('pix_cnpj'); if (tem(p)) sel = Number(p); }
  if (sel == null) {
    const sic = contas.filter(c => String(c.tipo || '') === 'sicoob');
    if (sic.length === 1) sel = Number(sic[0].id); else if (contas.length === 1) sel = Number(contas[0].id);
  }
  return `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Em qual conta o Pix caiu? *</label>
    <select id="${id}" class="fc-inp2" style="width:100%">
      ${sel == null ? '<option value="">— escolha a conta —</option>' : ''}
      ${contas.map(c => `<option value="${c.id}" ${Number(c.id) === sel ? 'selected' : ''}>${fcEsc(c.nome)}</option>`).join('')}
    </select>`;
}
// conta escolhida no campo: {id, nome}; null = posto sem contas (campo nao existe); false = campo sem escolha
function _fcContaPixEscolhida(id) {
  const el = document.getElementById(id);
  if (!el) return null;
  const c = (window._fcPixContas || []).find(x => Number(x.id) === Number(el.value));
  return c ? { id: Number(c.id), nome: c.nome } : false;
}

async function _fcContasDoPosto() {
  try {
    const { data } = await sb.from('oct_fin_contas').select('id,nome,tipo,ativo,ordem')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true).order('ordem');
    return data || [];
  } catch (e) { return []; }
}
function _fcSangriasMarcadas(depositadas) {
  const d0 = ((window._fcCache || {}).porTurno || {})[window._fcTurnoAtual] || {};
  const base = window._fcLancBase || {};
  const out = [];
  [...window._fcSel].forEach(k => {
    const i = k.indexOf(':'); const refTipo = k.slice(0, i);
    if (refTipo !== 'caixa' && refTipo !== 'receb' && refTipo !== 'manual') return;
    const aj = ((window._fcConf || {})[k] || {}).ajuste || {};
    const b = base[k] || {};
    // manual do balão Dinheiro/Sangria (secao 'dinheiro') ou 'sangria' também é sangria (16/10/2026)
    const ehSangria = /sangria/i.test(String(b.rotulo || '')) || (d0.sangrias_dep || []).some(x => x.ref === k)
      || (refTipo === 'manual' && (b.secao === 'dinheiro' || b.secao === 'sangria'));
    if (!ehSangria) return;
    if (depositadas ? !aj.deposito : !!aj.deposito) return;
    out.push({ k, valor: Number(b.valor || 0), rotulo: b.rotulo || 'Sangria' });
  });
  return out;
}
// "· depósito único de R$ X (N sangrias)" nas listas (16/10/2026)
function _fcDepLote(dep) {
  return dep && dep.lote ? ` · depósito único de ${fcMoney(dep.lote_total)} (${dep.lote_qtd} sangrias)` : '';
}
async function fcGerarDeposito() {
  if (!podeOuAvisa('fcaixa.lanc_incluir')) return;
  if (_fcTravado(true)) return;
  const alvos = _fcSangriasMarcadas(false);
  if (!alvos.length) { alert('Marque (☑) a(s) sangria(s) que foram depositadas.'); return; }
  // sangria negativa (v185) é ajuste, não dinheiro levado ao banco: não vira depósito (o livro não tem depósito negativo)
  if (alvos.some(a => a.valor < 0)) { alert('Sangria negativa é ajuste e não vira depósito: desmarque-a e gere o depósito só das sangrias positivas.'); return; }
  const total = alvos.reduce((s, a) => s + a.valor, 0);
  const contas = (await _fcContasDoPosto()).filter(c => String(c.tipo || '') !== 'caixa');
  const hoje = new Date(); const p = n => String(n).padStart(2, '0');
  const iso = `${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}`;
  fcModal('🏦 Gerar depósito', `
    <div style="padding:6px 4px">
      <p style="color:#cbd5e1;font-size:0.8rem;margin-bottom:8px">${alvos.length} sangria(s) marcada(s) · total <b style="color:#7ee2a0">${fcMoney(total)}</b></p>
      <ul style="margin:0 0 10px 16px;color:#9aa;font-size:0.76rem">${alvos.map(a => `<li>${fcEsc(a.rotulo)} — ${fcMoney(a.valor)}</li>`).join('')}</ul>
      <label style="display:block;color:#9aa;font-size:0.75rem">Em qual conta foi feito o depósito?</label>
      ${contas.length
        ? `<select id="fcd-conta" class="fc-inp2" style="width:100%">${contas.map(c => `<option value="${c.id}">${fcEsc(c.nome)}</option>`).join('')}</select>`
        : `<input id="fcd-conta-nome" class="fc-inp2 lg" style="width:100%" placeholder="ex.: Sicoob, Banco do Brasil">
           <p style="color:#f0b45c;font-size:0.72rem;margin-top:4px">Este posto ainda não tem contas cadastradas em Conciliação — o depósito fica registrado só aqui no fechamento.</p>`}
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Data do depósito</label>
      <input id="fcd-data" type="date" class="fc-inp2" value="${iso}">
      ${alvos.length > 1 ? `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:10px">Como o dinheiro entrou no banco?</label>
        <label style="display:flex;gap:6px;align-items:flex-start;color:#ddd;font-size:0.8rem;margin-top:4px"><input type="radio" name="fcd-modo" value="unico" checked>
          <span><b>Um depósito só</b> de ${fcMoney(total)} (as ${alvos.length} sangrias juntas) — uma linha na Conciliação, igual ao extrato</span></label>
        <label style="display:flex;gap:6px;align-items:flex-start;color:#ddd;font-size:0.8rem;margin-top:4px"><input type="radio" name="fcd-modo" value="individual">
          <span>Um depósito para cada sangria (${alvos.length} linhas na Conciliação)</span></label>` : ''}
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Observação</label>
      <input id="fcd-obs" class="fc-inp2 lg" style="width:100%" placeholder="comprovante, envelope, quem levou…">
      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="fc-btn" onclick="fcModalFechar()">Cancelar</button>
        <button class="fc-btn azul" style="flex:1" onclick="fcGerarDepositoSalvar()">💾 Gerar depósito</button>
      </div>
    </div>`);
  window._fcModalVolta = true;
  window._fcDepAlvos = { alvos, contas };
}
async function fcGerarDepositoSalvar() {
  const st = window._fcDepAlvos || { alvos: [], contas: [] };
  if (!st.alvos.length) return;
  const sel = document.getElementById('fcd-conta');
  const contaId = sel ? Number(sel.value) : null;
  const conta = contaId ? st.contas.find(c => c.id === contaId) : null;
  const contaNome = conta ? conta.nome : String((document.getElementById('fcd-conta-nome') || {}).value || '').trim();
  if (!contaNome) { alert('Informe a conta do depósito.'); return; }
  const data = (document.getElementById('fcd-data') || {}).value || '';
  if (!data) { alert('Informe a data do depósito.'); return; }
  const obs = String((document.getElementById('fcd-obs') || {}).value || '').trim() || null;
  const por = await _fcAutor();
  const em = new Date().toISOString();
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === window._fcTurnoAtual) || {};
  const caixa = (await _fcContasDoPosto()).find(c => String(c.tipo || '') === 'caixa');
  // DEPÓSITO ÚNICO × UM POR SANGRIA (16/10/2026): no banco cai UM depósito com a soma — é ela que tem de virar
  // UMA linha no livro para a Conciliação bater com o extrato
  const modoEl = document.querySelector('input[name="fcd-modo"]:checked');
  const unico = st.alvos.length > 1 && (!modoEl || modoEl.value === 'unico');
  const loteId = unico ? ('dep-' + ((crypto.randomUUID && crypto.randomUUID()) || String(Date.now()))) : null;
  const loteTotal = Math.round(st.alvos.reduce((s, a) => s + Number(a.valor || 0), 0) * 100) / 100;
  const descBase = `DEPÓSITO DE SANGRIA · turno ${t.numero || ''}${t.operador ? ' · ' + t.operador : ''}`.trim();
  const livroOk = !!(contaId && caixa && caixa.id !== contaId);
  try {
    for (const a of st.alvos) {
      const i = a.k.indexOf(':'); const refTipo = a.k.slice(0, i); const refId = a.k.slice(i + 1);
      const cur = window._fcConf[a.k] = window._fcConf[a.k] || {};
      const dep = { conta_id: contaId, conta_nome: contaNome, data, obs, por, em };
      if (unico) Object.assign(dep, { lote: loteId, lote_total: loteTotal, lote_qtd: st.alvos.length });
      cur.ajuste = Object.assign({}, cur.ajuste || {}, { deposito: dep });
      const { error } = await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
        ref_tipo: refTipo, ref_id: refId, conferido: !!cur.conferido, ajuste: cur.ajuste,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
      if (error) throw error;
      // livro financeiro: Caixa → conta (só com as duas contas cadastradas). Apaga a perna antiga
      // desta sangria antes (gerar de novo não duplica)
      if (livroOk) {
        await sb.from('oct_fin_lancamentos').delete().eq('origem', 'fcaixa_deposito').in('origem_id', [a.k + ':D', a.k + ':C']);
        if (!unico) {
          const tid = (crypto.randomUUID && crypto.randomUUID()) || null;
          const comum = { empresa_id: window._fcEmpresaId, data, valor: a.valor, tipo: 'deposito', descricao: descBase, detalhe: obs,
            origem: 'fcaixa_deposito', transferencia_id: tid, autor: por, atualizado_em: em };
          const { error: e2 } = await sb.from('oct_fin_lancamentos').insert([
            Object.assign({}, comum, { conta_id: caixa.id, natureza: 'D', origem_id: a.k + ':D' }),
            Object.assign({}, comum, { conta_id: contaId, natureza: 'C', origem_id: a.k + ':C' }),
          ]);
          if (e2) console.warn('livro financeiro:', e2.message);
        }
      }
    }
    // DEPÓSITO ÚNICO: UMA transferência com o total (é o valor que aparece no extrato do banco)
    if (unico && livroOk) {
      const tid = (crypto.randomUUID && crypto.randomUUID()) || null;
      const comum = { empresa_id: window._fcEmpresaId, data, valor: loteTotal, tipo: 'deposito',
        descricao: `${descBase} · ${st.alvos.length} sangrias`, detalhe: obs,
        origem: 'fcaixa_deposito', transferencia_id: tid, autor: por, atualizado_em: em };
      const { error: e3 } = await sb.from('oct_fin_lancamentos').insert([
        Object.assign({}, comum, { conta_id: caixa.id, natureza: 'D', origem_id: 'lote:' + loteId + ':D' }),
        Object.assign({}, comum, { conta_id: contaId, natureza: 'C', origem_id: 'lote:' + loteId + ':C' }),
      ]);
      if (e3) console.warn('livro financeiro:', e3.message);
    }
  } catch (e) { alert('Erro ao gerar o depósito: ' + (e.message || e)); return; }
  window._fcSel.clear();
  window._fcDepAlvos = null;
  _fcToast(unico ? '✔ Depósito único de ' + fcMoney(loteTotal) + ' gerado em ' + contaNome : '✔ Depósito gerado em ' + contaNome);
  await fcRecarregar('deposito');
}
async function fcDesfazerDeposito() {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado(true)) return;
  const alvos = _fcSangriasMarcadas(true);
  if (!alvos.length) { alert('Marque (☑) o(s) depósito(s) gerado(s) a partir de sangria.'); return; }
  // DEPÓSITO ÚNICO (16/10/2026): o valor no banco era a SOMA — desfazer uma sangria desfaz o depósito inteiro
  const _depDe = k => ((((window._fcConf || {})[k] || {}).ajuste) || {}).deposito || null;
  const lotes = new Set(alvos.map(a => (_depDe(a.k) || {}).lote).filter(Boolean));
  if (lotes.size) {
    Object.keys(window._fcConf || {}).forEach(k => {
      const dp = _depDe(k);
      if (dp && dp.lote && lotes.has(dp.lote) && !alvos.some(a => a.k === k)) alvos.push({ k, valor: 0, rotulo: 'Sangria' });
    });
  }
  if (!confirm(`Desfazer ${alvos.length} depósito(s)?${lotes.size ? ' (inclui o depósito ÚNICO inteiro: todas as sangrias dele voltam)' : ''} A sangria volta para o balão Dinheiro / Sangria e o lançamento sai do livro financeiro (se ainda não estiver conciliado).`)) return;
  try {
    if (lotes.size) {
      const idsLote = [...lotes].flatMap(l => ['lote:' + l + ':D', 'lote:' + l + ':C']);
      const { data: concL } = await sb.from('oct_fin_lancamentos').select('id,conciliado').eq('origem', 'fcaixa_deposito').in('origem_id', idsLote);
      if ((concL || []).some(l => l.conciliado)) { alert('Este depósito único já está conciliado com o extrato do banco: desconcilie na tela de Conciliação antes de desfazer.'); return; }
      await sb.from('oct_fin_lancamentos').delete().eq('origem', 'fcaixa_deposito').in('origem_id', idsLote);
    }
    for (const a of alvos) {
      const { data: conc } = await sb.from('oct_fin_lancamentos').select('id,conciliado')
        .eq('origem', 'fcaixa_deposito').in('origem_id', [a.k + ':D', a.k + ':C']);
      if ((conc || []).some(l => l.conciliado)) { alert('Este depósito já está conciliado com o extrato do banco: desconcilie na tela de Conciliação antes de desfazer.'); return; }
      await sb.from('oct_fin_lancamentos').delete().eq('origem', 'fcaixa_deposito').in('origem_id', [a.k + ':D', a.k + ':C']);
      const i = a.k.indexOf(':'); const refTipo = a.k.slice(0, i); const refId = a.k.slice(i + 1);
      const cur = window._fcConf[a.k] = window._fcConf[a.k] || {};
      const aj = Object.assign({}, cur.ajuste || {}); delete aj.deposito;
      cur.ajuste = Object.keys(aj).length ? aj : null;
      const { error } = await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
        ref_tipo: refTipo, ref_id: refId, conferido: !!cur.conferido, ajuste: cur.ajuste,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
      if (error) throw error;
    }
  } catch (e) { alert('Erro ao desfazer: ' + (e.message || e)); return; }
  window._fcSel.clear();
  _fcToast('✔ Depósito desfeito');
  await fcRecarregar('dinheiro');
}

// ---- LIVRO FINANCEIRO AO CONFIRMAR O CAIXA (11/10/2026, pedido do Ronan) ----
// "quando cadastrar a forma de pagamento (cartões, pix, cheque) o sistema pede em qual
// banco/conta os valores entram. quando eu confirmar o lançamento no caixa ele já vai
// direto para a conciliação." Cada forma (Formas de Pagamento) aponta para uma conta do
// livro (oct_formas_pagamento.conta_id). Ao ✔ Confirmar conferência, o RECEBIDO do turno
// por grupo (Cartão, Pix, Cheque, Cartão Frota — os mesmos números da tela) vira um
// crédito na conta daquele grupo: origem 'fcaixa_turno', origem_id '<turno>:<grupo>'.
// Confirmar de novo regrava (linha já conciliada com o extrato fica como está); 🔓 Reabrir
// apaga as linhas — se alguma estiver conciliada, pede para desconciliar antes.
// Dinheiro e nota a prazo não entram: dinheiro presta contas pela gaveta/sangria/depósito
// e prazo é direito a receber, não recebimento.
// CARTÃO fica FORA daqui (11/10/2026, 2º pedido do mesmo dia): o cartão entra na Conciliação pela aba
// 💳 Cartões, por transação e com a taxa do EDI — se o F.Caixa lançasse o total do turno também,
// a conta PagBank contaria em dobro. Pix só vai quando a forma Pix tem conta (Florestal: Sicoob);
// Pix da maquininha também vem pela aba Cartões, então nesses postos a forma Pix fica sem conta.
// CARTÃO FROTA também saiu daqui (17/10/2026): a aba 💳 Cartões passou a conferir a frota por venda e mandar para a
// conta da operadora (com a taxa do contrato) — o total do turno aqui contaria em dobro. Nenhum turno tinha lançado
// frota (nenhuma forma CARTÃO FROTA tinha conta), então não há linha antiga a apagar.
// O F.CAIXA NÃO LANÇA MAIS NO LIVRO (05/11/2026, OK do Ronan): o "CAIXA · turno N · PIX" repetia o que o livro já recebe
// linha a linha — a venda Pix da maquininha (origem 'maquininha', conta PagBank) e o PIX RECEBIDO / liberação de cheque do
// extrato Sicoob (origem 'extrato'), pela oct_fin_sincronizar_vendas. Florestal: 39.000,62 em dobro na conta PagBank; AC:
// 26.003,35 (e o Pix da maquininha caindo na conta Sicoob); Pix CNPJ e cheque também. Sem grupos, o ✅ Fechar caixa só
// apaga o que restar não conciliado deste turno (_fcLivroDoTurno). A sincronização roda no servidor (cron) — não depende
// de abrir a Conciliação.
const _FC_LIVRO_GRUPOS = {};
function _fcGrupoDaForma(f) {
  const c = String((f && f.classificacao) || '');
  if (c === 'cartao_frota') return 'frota';
  if (c === 'pix' && /cnpj/i.test(String((f && f.nome) || ''))) return 'pix_cnpj';   // Pix CNPJ: conta própria (16/10/2026)
  if (c === 'cartao' || c === 'pix' || c === 'cheque') return c;
  if (c) return null;                                   // dinheiro, nota_prazo, vale, outros
  const g = _fcGrupoForma(f && f.cod_sefaz);
  if (g === 'pix' && /cnpj/i.test(String((f && f.nome) || ''))) return 'pix_cnpj';
  return ['cartao', 'pix', 'cheque'].includes(g) ? g : null;
}
// PIX POR CONTA (23/10/2026): quanto do recebido de Pix / Pix CNPJ do turno foi marcado numa conta específica
// ("Em qual conta o Pix caiu?" no Incluir/✎). O livro financeiro credita esse valor na conta escolhida e o resto do
// grupo na conta da forma de pagamento, como antes.
function _fcRecConta(t, g, contaId, v) {
  if (!contaId || (g !== 'pix' && g !== 'pix_cnpj')) return;
  const m = ((t.rec_conta = t.rec_conta || {})[g] = t.rec_conta[g] || {});
  m[contaId] = (m[contaId] || 0) + Number(v || 0);
}
function _fcDiaLocal(iso) {
  const d = iso ? new Date(iso) : new Date();
  const p = n => String(n).padStart(2, '0');
  return isNaN(d) ? null : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
// PURA: as linhas do livro para um turno (t) com os totais da tela (d) e as formas do posto.
// A conta do grupo é a da primeira forma ativa (pela ordem) daquele grupo que tem conta —
// crédito e débito normalmente apontam para a mesma (PagBank).
function _fcLinhasLivroTurno(t, d, formas, autor, agora) {
  const contaDoGrupo = {};
  (formas || []).filter(f => f && f.ativo !== false && f.conta_id)
    .sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0))
    .forEach(f => { const g = _fcGrupoDaForma(f); if (g && !contaDoGrupo[g]) contaDoGrupo[g] = { conta_id: Number(f.conta_id), forma: f.nome }; });
  const data = t && t.aberto_em ? _fcDiaLocal(t.aberto_em) : null;   // turno sem abertura: não lança
  const rec = (d && d.rec) || {};
  const linhas = [];
  const r2 = x => Math.round(Number(x || 0) * 100) / 100;
  Object.keys(_FC_LIVRO_GRUPOS).forEach(g => {
    if (!data) return;
    // Pix com conta escolhida vai para a conta dele; o resto do grupo, para a conta da forma (23/10/2026)
    const porConta = {};
    let marcado = 0;
    Object.entries(((d && d.rec_conta) || {})[g] || {}).forEach(([cid, val]) => {
      const vv = r2(val); if (!(vv >= 0.01)) return;
      porConta[Number(cid)] = r2((porConta[Number(cid)] || 0) + vv); marcado += vv;
    });
    const c = contaDoGrupo[g];
    const resto = r2(Number(rec[g] || 0) - marcado);
    if (c && resto >= 0.01) porConta[c.conta_id] = r2((porConta[c.conta_id] || 0) + resto);
    Object.entries(porConta).forEach(([cid, v]) => {
      // a conta da forma mantem o origem_id de sempre (linhas ja' gravadas/conciliadas continuam sendo achadas)
      const daForma = c && Number(cid) === Number(c.conta_id);
      linhas.push({
        empresa_id: window._fcEmpresaId, conta_id: Number(cid), data, natureza: 'C', valor: v, tipo: 'venda_caixa',
        descricao: `CAIXA · turno ${t.numero || ''} · ${_FC_LIVRO_GRUPOS[g]}`.replace(/\s+/g, ' ').trim(),
        detalhe: [t.operador, 'conferido no F.Caixa'].filter(Boolean).join(' · '),
        origem: 'fcaixa_turno', origem_id: daForma ? `${t.id}:${g}` : `${t.id}:${g}:${cid}`, autor: autor || null, atualizado_em: agora,
      });
    });
  });
  return linhas;
}
async function _fcLivroDoTurno(turnoId) {
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === turnoId);
  const d = (cache.porTurno || {})[turnoId];
  if (!t || !d) return { lancadas: [], mantidas: [], aviso: null };
  let formas = [];
  try {
    const r = await sb.from('oct_formas_pagamento').select('id,nome,cod_sefaz,classificacao,conta_id,ordem,ativo')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true);
    if (r.error) throw r.error;
    formas = r.data || [];
  } catch (e) {
    // coluna conta_id ainda não existe (SQL-FORMA-CONTA.sql) ou sem permissão: segue sem o livro
    return { lancadas: [], mantidas: [], aviso: /conta_id/.test(String(e.message || '')) ? 'Falta rodar SQL-FORMA-CONTA.sql para o livro financeiro.' : null };
  }
  // nenhuma forma aponta conta e nenhum Pix marcado numa conta (23/10/2026): nada a lançar
  if (!formas.some(f => f.conta_id) && !(d.rec_conta && Object.keys(d.rec_conta).length)) return { lancadas: [], mantidas: [], aviso: null };
  const linhas = _fcLinhasLivroTurno(t, d, formas, await _fcAutor(), new Date().toISOString());
  const { data: atuais } = await sb.from('oct_fin_lancamentos').select('id,origem_id,conciliado,valor,conta_id')
    .eq('origem', 'fcaixa_turno').like('origem_id', turnoId + ':%');
  const conciliadas = new Set((atuais || []).filter(l => l.conciliado).map(l => l.origem_id));
  const mantidas = linhas.filter(l => conciliadas.has(l.origem_id));
  const novas = linhas.filter(l => !conciliadas.has(l.origem_id));
  const apagar = (atuais || []).filter(l => !l.conciliado).map(l => l.id);
  if (apagar.length) await sb.from('oct_fin_lancamentos').delete().in('id', apagar);
  if (novas.length) {
    const { error } = await sb.from('oct_fin_lancamentos').insert(novas);
    if (error) return { lancadas: [], mantidas, aviso: 'Livro financeiro: ' + error.message };
  }
  return { lancadas: novas, mantidas, aviso: null };
}
async function _fcLivroDesfazerTurno(turnoId) {
  const { data: atuais, error } = await sb.from('oct_fin_lancamentos').select('id,conciliado,descricao')
    .eq('origem', 'fcaixa_turno').like('origem_id', turnoId + ':%');
  if (error) return { ok: true };                       // sem a tabela/coluna: nada a desfazer
  const presas = (atuais || []).filter(l => l.conciliado);
  if (presas.length) return { ok: false, motivo: presas.map(l => l.descricao).join(', ') };
  if ((atuais || []).length) await sb.from('oct_fin_lancamentos').delete().in('id', atuais.map(l => l.id));
  return { ok: true, apagadas: (atuais || []).length };
}
function _fcLivroResumo(liv) {
  if (!liv) return '';
  const L = String.fromCharCode(10);
  const nomes = {};
  (window._fcContasCache || []).forEach(c => { nomes[c.id] = c.nome; });
  const linha = l => `${l.descricao.replace(/^CAIXA · turno \S* · /, '')}: R$ ${Number(l.valor).toFixed(2).replace('.', ',')} → ${nomes[l.conta_id] || 'conta ' + l.conta_id}`;
  let s = '';
  if (liv.lancadas.length) s += L + L + '📒 Lançado no livro financeiro (Conciliação):' + L + liv.lancadas.map(linha).join(L);
  if (liv.mantidas.length) s += L + L + 'Já conciliado com o extrato (mantido): ' + liv.mantidas.map(linha).join('; ');
  if (liv.aviso) s += L + L + '⚠ ' + liv.aviso;
  return s;
}

// ---- RECARREGAMENTO CENTRAL (18/08): toda ação que muda valor chama isto.
// Erro aparece (nada de falhar em silêncio e a tela ficar velha).
async function fcRecarregar(reabrirNode) {
  try {
    const { turnos, porTurno } = await fcCarregarDados();
    window._fcCache = { turnos, porTurno };
    if (window._fcTurnoAtual) fcDetalhe(window._fcTurnoAtual);
    else fcListar();
    if (reabrirNode) fcNode(reabrirNode);
  } catch (e) {
    alert('Falha ao atualizar a tela: ' + ((e && e.message) || e));
  }
}
async function _fcRecarregarNode() { await fcRecarregar(window._fcNodeAtual); }

// abre/fecha os itens de um recebimento unificado (grupo por marca)
function fcGrpToggle(k, btn) {
  let aberto = false;
  document.querySelectorAll(`tr[data-fcgrp="${k}"]`).forEach(tr => {
    aberto = tr.style.display === 'none';
    tr.style.display = aberto ? '' : 'none';
  });
  if (btn) btn.innerHTML = btn.innerHTML.replace(aberto ? '▸' : '▾', aberto ? '▾' : '▸');
}

// AUTO-ATUALIZAÇÃO (18/08): com a tela do turno aberta, os números se
// renovam sozinhos a cada 30s — depósito do cofre, venda nova, edição de
// outro usuário. Pausa quando um modal está aberto (não atrapalha edição).
// RASCUNHO DA OBSERVAÇÃO (20/10/2026, Ronan: "antes que eu termine ele simplesmente apaga tudo"): o redesenho dos 30 s
// voltava o campo para o texto SALVO. O que foi digitado fica guardado por turno até o "Salvar Obs.".
window._fcObsRasc = window._fcObsRasc || {};
function _fcObsRascunho(v) { if (window._fcTurnoAtual) window._fcObsRasc[window._fcTurnoAtual] = v; }
function _fcObsValor(t) { const r = (window._fcObsRasc || {})[t && t.id]; return r != null ? r : ((t && t.observacao) || ''); }
// OBSERVAÇÃO DA IA SEPARADA (v191) — 26/11/2026, Ronan: "quero outra aba de observações, precisamos diferenciar quando as
// observações são feitas por você e quando são feitas por mim". A apuração do Claude era gravada no mesmo campo em que a
// pessoa digita (oct_pdv_turnos.observacao). Agora ela vem de oct_pdv_turnos.observacao_ia e aparece num quadro próprio, só
// de leitura: a tela NÃO grava nesse campo. O campo de sempre fica para quem confere. Recolhido mostra o começo do texto;
// "Ver tudo" abre inteiro e a escolha vale para os outros caixas (o redesenho dos 30 s não fecha).
window._fcObsIaAberta = window._fcObsIaAberta != null ? window._fcObsIaAberta
  : (() => { try { return localStorage.getItem('fc_obs_ia_aberta') === '1'; } catch (e) { return false; } })();
// ITENS EXCLUÍDOS EM DESTAQUE (v193) — 01/12/2026, Ronan: "preciso que observações que foram excluidas dos caixas fiquem em
// destaque, talvez com fonte vermelha". Na apuração, a frase que diz que um lançamento saiu do caixa traz RETIRADO / RETIRADA
// / EXCLUÍDO / EXCLUÍDA em MAIÚSCULAS. Essa frase e a anterior da mesma linha (a que descreve o item) saem em vermelho; o
// resto da linha fica como está. Minúsculas ("nada retirado", "fica como excluído") e negação ("NADA FOI RETIRADO") não
// contam. O texto não muda, só ganha a cor. Devolve HTML já escapado.
const _FC_OBS_EXC = /(^|[^A-Za-zÀ-ÿ])(RETIRAD[OA]S?|EXCLU[IÍ]D[OA]S?)(?![A-Za-zÀ-ÿ])/;
const _FC_OBS_EXC_NAO = /(^|[^A-Za-zÀ-ÿ])(N[ÃA]O|NADA|NENHUMA?)\s+(FOI\s+|FORAM\s+)?(RETIRAD|EXCLU[IÍ]D)/;
function _fcObsIaMarcar(txt) {
  return String(txt == null ? '' : txt).split('\n').map(linha => {
    if (!_FC_OBS_EXC.test(linha)) return fcEsc(linha);
    // as frases da linha, cada uma com o espaço que vem depois dela (juntando de novo dá a linha igual)
    const partes = []; let ini = 0, m; const re = /[.!?][)"”]?\s+(?=[A-ZÀ-Ú"“(])/g;
    while ((m = re.exec(linha))) { const fim = m.index + m[0].length; partes.push(linha.slice(ini, fim)); ini = fim; }
    partes.push(linha.slice(ini));
    const sai = partes.map(p => _FC_OBS_EXC.test(p) && !_FC_OBS_EXC_NAO.test(p));
    return partes.map((p, i) => (sai[i] || sai[i + 1]) ? '<span class="fc-obsia-exc">' + fcEsc(p) + '</span>' : fcEsc(p)).join('');
  }).join('\n');
}
function _fcObsIaHtml(t) {
  const txt = String((t && t.observacao_ia) || '').trim();
  if (!txt) return '<div class="fc-obscab fc-obsia-cab"><span>🤖 Apuração do Claude (IA):</span></div><div class="fc-obsia-vazia">Sem apuração neste caixa.</div>';
  const ab = !!window._fcObsIaAberta;
  return '<div class="fc-obscab fc-obsia-cab"><span>🤖 Apuração do Claude (IA):</span>'
    + '<button class="fc-btn mini" id="fc-obs-ia-btn" onclick="fcObsIaAlternar()">' + (ab ? '▴ Recolher' : '▾ Ver tudo') + '</button></div>'
    + '<div id="fc-obs-ia" class="fc-obsia' + (ab ? ' aberta' : '') + '">' + _fcObsIaMarcar(txt) + '</div>';
}
function fcObsIaAlternar() {
  window._fcObsIaAberta = !window._fcObsIaAberta;
  try { localStorage.setItem('fc_obs_ia_aberta', window._fcObsIaAberta ? '1' : '0'); } catch (e) { /* sem armazenamento: vale só nesta tela */ }
  const el = document.getElementById('fc-obs-ia'), b = document.getElementById('fc-obs-ia-btn');
  if (el) el.classList.toggle('aberta', !!window._fcObsIaAberta);
  if (b) b.textContent = window._fcObsIaAberta ? '▴ Recolher' : '▾ Ver tudo';
}
if (!window._fcAutoTimer) {
  window._fcAutoTimer = setInterval(() => {
    try {
      if (!window._fcTurnoAtual) return;
      if (document.getElementById('fc-modal')) return;
      // digitando num campo do F.Caixa (observação, troco, contado...): espera — redesenhar tira o cursor e o texto
      const ae = document.activeElement;
      if (ae && /^(TEXTAREA|INPUT|SELECT)$/.test(ae.tagName) && ae.closest && ae.closest('.fc-corpo')) return;
      if (!document.querySelector('.fc-corpo')) return;   // F.Caixa não está na tela
      fcRecarregar();
    } catch (e) { /* nunca derruba o timer */ }
  }, 30000);
}

// rótulo completo forma+bandeira ("Crédito Mastercard", "Débito Elo", "Pix")
function _fcRotForma(formaNome, forma, bandeira) {
  let f = String(formaNome || '').trim();
  const cod = String(forma || '').padStart(2, '0');
  const low = (f + ' ' + String(forma || '')).toLowerCase();
  if (/créd|cred/.test(low) || cod === '03') f = 'Crédito';
  else if (/déb|deb/.test(low) || cod === '04') f = 'Débito';
  else if (/pix/.test(low) || ['17', '18', '19'].includes(cod)) f = 'Pix';
  else if (/dinheiro/.test(low) || cod === '01') f = 'Dinheiro';
  else if (!f || f === 'Cartão') f = 'Cartão';
  const b = String(bandeira || '').trim();
  const bCap = b ? b.charAt(0).toUpperCase() + b.slice(1).toLowerCase() : '';
  // O PagBank repete o nome da forma no campo bandeira ("Pix"/"Pix"), o que
  // gerava a linha "Pix Pix" separada de "Pix" no fechamento — mesma forma
  // contada em dois lugares. Bandeira redundante não entra no rótulo.
  // Bandeira DIVERGENTE (ex.: "Pix Mastercard") continua aparecendo de
  // propósito: ali é dado errado na origem e precisa ficar visível.
  const redundante = bCap && bCap.toLowerCase() === f.toLowerCase();
  return (f + (bCap && !redundante ? ' ' + bCap : '')).trim();
}

// CARTÃO FROTA (17/10/2026, Ronan: "não fala qual tipo de cartão é (ticketlog, prime, vale card...) e na pista o
// operador tem que selecionar qual é esse cartão"): o PDV grava a operadora em pagamento.frota.operadora. Na frota o
// rótulo é a OPERADORA — o "Crédito" do código 03 não diz nada. Nome canônico (mesma lista do PDV), "" = não informada.
function _fcOperadoraFrota(s) {
  const t = String(s || '').trim();
  const n = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  if (!n || n === 'frota' || /^cart.{0,2}frota$/.test(n)) return '';   // "CARTÃO FROTA" (com ou sem o til) = genérica
  if (/ticket|edenred/.test(n)) return 'TicketLog';
  if (/fit|prime/.test(n)) return 'FitCard / Prime';
  if (/valecard/.test(n)) return 'ValeCard';
  if (/^agil/.test(n)) return 'Agilli';
  if (/semparar/.test(n)) return 'Sem Parar';
  if (/good/.test(n)) return 'GoodCard';
  return t;
}
function _fcRotFrota(operadora) { return _fcOperadoraFrota(operadora) || 'Frota (operadora não informada)'; }
// VALOR EDITADO NO CUPOM (22/10/2026, Ronan, balão Cheque do caixa 1200: "quando eu edito o valor, ele salva mas não
// muda aqui"). O ✎ grava ajuste.valor por CUPOM, mas só a FORMA do ajuste era aplicada: a lista, os totais do balão, o
// recebido do turno e a substituição pelo extrato seguiam no valor original. O valor editado vale para UM pagamento: o de
// índice ajuste.pag_idx (gravado a partir de agora); sem ele (edições antigas), só se o cupom tem um pagamento só — as 6
// edições gravadas até 22/10 são todas assim. Cupom com pagamento dividido e edição antiga: fica o original (ambíguo).
function _fcPagValor(pags, p, i, ajV) {
  const orig = Number((p && p.valor) || 0);
  if (!ajV || ajV.valor == null || ajV.valor === '' || isNaN(Number(ajV.valor))) return orig;
  const n = Array.isArray(pags) ? pags.length : 0;
  const alvo = ajV.pag_idx != null ? Number(ajV.pag_idx) : (n === 1 ? 0 : -1);
  return i === alvo ? Math.round(Number(ajV.valor) * 100) / 100 : orig;
}
// rótulo de um pagamento do cupom (com o ajuste ✎ por cima): frota = a operadora; o resto, forma + bandeira
function _fcRotPag(p, ajV) {
  const nome = (ajV && ajV.forma_nome) || p.nome || _fcFormaNome(p.forma);
  if (_fcGrupoNome(nome, p.forma) === 'frota') return _fcRotFrota((ajV && ajV.bandeira) || (p.frota && p.frota.operadora) || p.bandeira);
  return _fcRotForma(nome, p.forma, p.bandeira || '');
}
// "nome e sobrenome" do vendedor (17/10/2026): MATEUS HENRIQUE TAVARES TEIXEIRA LEMOS → MATEUS LEMOS;
// ESTEVAO DE OLIVEIRA FONSECA → ESTEVAO FONSECA; JOSE DA SILVA JUNIOR → JOSE SILVA JUNIOR
function _fcNomeCurto(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (p.length <= 2) return p.join(' ');
  const sufixo = /^(junior|júnior|junio|filho|neto|sobrinho)$/i.test(p[p.length - 1]) ? p.pop() : '';
  const resto = p.slice(1).filter(x => !/^(de|da|do|das|dos|e)$/i.test(x));
  return [p[0], resto.length ? resto[resto.length - 1] : '', sufixo].filter(Boolean).join(' ');
}

// OPERADORAS DE FROTA na edição (22/10/2026, Ronan: "quando vou editar o cartão, não aparece a opção alterá-lo para
// fitcard"): a mesma lista do PDV — Parâmetros › "Operadoras de cartão frota" (frota_operadoras, nomes separados por
// ";"); em branco = a lista padrão do PDV (FROTA_OPERADORAS em pagamento.js). Os nomes são os que o PDV grava.
const _FC_FROTA_PADRAO = ['TicketLog', 'FitCard / Prime', 'ValeCard', 'Sem Parar'];
async function _fcFrotaOperadoras() {
  const eid = window._fcEmpresaId;
  const c = window._fcFrotaOpsCache;
  if (c && c.eid === eid && Date.now() - c.em < 300000) return c.lista;
  let lista = _FC_FROTA_PADRAO.slice();
  try {
    const { data } = await sb.from('oct_parametros').select('valor')
      .eq('empresa_id', eid).eq('chave', 'frota_operadoras').maybeSingle();
    const doPosto = String((data && data.valor) || '').split(/[;\r\n]+/)
      .map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x && !/^outr[ao]s?$/i.test(x));
    if (doPosto.length) lista = doPosto;
  } catch (e) { /* sem parâmetro: lista padrão do PDV */ }
  window._fcFrotaOpsCache = { eid, em: Date.now(), lista };
  return lista;
}

// modal de EDIÇÃO do lançamento — grava só o que mudou (overlay)
async function fcLancEditar(refTipo, refId) {
  if (refTipo === 'titulo') return fcTitEditarAbrir(refId);   // título recebido (10/11/2026): editor próprio (forma, conta, data, juros/desc.)
  const k = refTipo + ':' + refId;
  const base = window._fcLancBase[k] || {};
  const aj = (window._fcConf[k] || {}).ajuste || {};
  const v = (campo) => aj[campo] != null ? aj[campo] : (base[campo] != null ? base[campo] : '');
  const formas = ['Dinheiro', 'Cartão', 'Crédito', 'Débito', 'Pix', 'Pix CNPJ', 'Cartão Frota', 'Nota a prazo', 'Cheque', 'Outro'];
  const bandAtual = String(v('bandeira') || '');
  const bandeiras = ['Visa', 'Mastercard', 'Elo', 'Hipercard', 'Amex'];
  const bandFrota = await _fcFrotaOperadoras();
  const _opts = lista => lista.filter(b => b !== bandAtual).map(b => `<option value="${fcEsc(b)}">${fcEsc(b)}</option>`).join('');
  // Pix: em qual conta caiu (23/10/2026) — no manual de Pix/Pix CNPJ e em qualquer lançamento com forma Pix
  const grupoPix = ['pix', 'pix_cnpj'].includes(base.secao) ? base.secao
    : (typeof _fcGrupoNome === 'function' ? _fcGrupoNome(String(v('forma_nome') || ''), '') : null);
  // (16/11/2026) só o Pix CNPJ pergunta a conta; o campo fica pronto e aparece quando a forma (a mantida ou a escolhida) é Pix CNPJ
  window._fcLancGrupoBase = grupoPix || '';
  const contaPixEd = refTipo !== 'np'
    ? `<div id="fcl-pix-conta-box" style="display:${grupoPix === 'pix_cnpj' ? 'block' : 'none'}">${await _fcContaPixHtml('fcl-pix-conta', 'pix_cnpj', (grupoPix === 'pix_cnpj' && aj.conta_id != null) ? aj.conta_id : null)}</div>` : '';
  // CUPOM QUE VIRA NOTA A PRAZO (03/11/2026): escolher "Nota a prazo" abre o cliente — vem do cupom (cadastro pelo id ou
  // pelo CPF/CNPJ) e pode ser trocado pela busca, como no ➕ Incluir. É ele que leva o título ao Faturar.
  window._fcNpPodeCriar = refTipo === 'venda' && !aj.titulo_id && _fcGrupoNome(String(v('forma_nome') || ''), '') !== 'prazo';
  let npCli = { id: '', nome: '' };
  if (window._fcNpPodeCriar) { try { npCli = await _fcClienteDaVenda(refId); } catch (e) { /* a busca resolve */ } }
  const npBloco = !window._fcNpPodeCriar ? (aj.titulo_id ? '<p style="color:#7ee2a0;font-size:0.75rem;margin-top:8px">📄 título no Faturar</p>' : '') : `
      <div id="fcl-np-cli" style="display:none;margin-top:8px;padding:8px;border:1px solid #2a2d3e;border-radius:6px">
        <label style="display:block;color:#9aa;font-size:0.75rem">Cliente da nota a prazo — vira título no Faturar</label>
        <input id="fcm-cliente" value="${fcEsc(npCli.nome)}" oninput="_fcCliDigitou(this.value)" class="fc-inp2 lg" style="width:100%" autocomplete="off">
        <input type="hidden" id="fcm-cliente-id" value="${fcEsc(npCli.id)}">
        <div id="fcm-cli-lista">${npCli.id ? '<p style="color:#7ee2a0;font-size:0.75rem;padding:4px 2px">✔ cliente do cadastro</p>' : ''}</div>
      </div>`;
  fcModal('✎ Editar lançamento', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0">
      <p style="color:#888;font-size:0.75rem;margin-bottom:10px">${fcEsc(base.rotulo || refTipo)} — o valor original não é apagado: a edição fica registrada por cima (auditável).</p>
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Valor (R$)</label>
      <input id="fcl-valor" type="number" step="0.01" value="${Number(v('valor') || 0).toFixed(2)}" class="fc-inp2" style="width:140px">
      ${refTipo === 'np'
        // NOTA A PRAZO só pode ser prazo e não tem bandeira: mesma regra do
        // Incluir. Aqui edita-se o que faz sentido — valor e cliente.
        ? `<input type="hidden" id="fcl-forma" value="">
           <input type="hidden" id="fcl-bandeira" value="">
           <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Cliente</label>
           <input id="fcl-cliente" value="${fcEsc(v('cliente_nome') || (base.rotulo || '').replace('Nota a prazo — ', ''))}" class="fc-inp2 lg" style="width:100%">`
        : `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Forma de pagamento</label>
           <select id="fcl-forma" class="fc-inp2" style="width:200px" onchange="_fcNpCliMostrar(this.value);_fcPixContaMostrar(this.value)">
             <option value="">(manter: ${fcEsc(v('forma_nome') || '—')})</option>
             ${formas.map(f => `<option value="${f}">${f}</option>`).join('')}
           </select>
           ${npBloco}
           <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Bandeira</label>
           <select id="fcl-bandeira" class="fc-inp2" style="width:200px">
             <option value="${fcEsc(bandAtual)}">${bandAtual ? '(manter: ' + fcEsc(bandAtual) + ')' : '(sem bandeira)'}</option>
             <optgroup label="Cartão">${_opts(bandeiras)}</optgroup>
             <optgroup label="Cartão frota">${_opts(bandFrota)}</optgroup>
           </select>
           ${contaPixEd}`}
      ${refTipo === 'manual' ? `
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Descrição</label>
      <input id="fcl-desc" value="${fcEsc(aj.descricao || '')}" class="fc-inp2 lg" style="width:100%">` : ''}
      <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Observação</label>
      <input id="fcl-obs" value="${fcEsc(aj.obs || '')}" class="fc-inp2 lg" style="width:100%">
      <div style="display:flex;gap:8px;margin-top:14px">
        ${(window._fcConf[k] || {}).ajuste && refTipo !== 'manual' ? '<button class="fc-btn" onclick="fcLancSalvar(\'' + refTipo + '\',\'' + refId + '\',true)">↩ Desfazer edição</button>' : ''}
        <button class="fc-btn" onclick="fcModalFechar()">Cancelar</button>
        <button class="fc-btn azul" style="flex:1" onclick="fcLancSalvar('${refTipo}','${refId}')">💾 Salvar</button>
      </div>
    </div>`);
  // fechar SEM salvar (✕/fundo/Cancelar) volta pra tela de conferência do balão
  window._fcModalVolta = true;
}

async function fcLancSalvar(refTipo, refId, desfazer) {
  if (!podeOuAvisa('fcaixa.lanc_alterar')) return;
  if (_fcTravado()) return;
  const k = refTipo + ':' + refId;
  const base = window._fcLancBase[k] || {};
  let ajuste = null, tituloNovo = null;
  if (!desfazer) {
    const valor = parseFloat(document.getElementById('fcl-valor').value);
    const forma = document.getElementById('fcl-forma').value;
    const band = (document.getElementById('fcl-bandeira').value || '').trim();
    const obs = document.getElementById('fcl-obs').value.trim();
    const descEl = document.getElementById('fcl-desc');
    if (refTipo === 'manual') {
      // MANUAL vive inteiro no ajuste: preservar manual/secao/descricao/qtd —
      // sobrescrever tudo apagava o lançamento (bug visto 19/08)
      ajuste = Object.assign({}, (window._fcConf[k] || {}).ajuste || {});
      if (!isNaN(valor)) ajuste.valor = valor;
      if (forma) ajuste.forma_nome = forma;
      if (band) ajuste.bandeira = band;
      if (obs) ajuste.obs = obs;
      // DESCRIÇÃO editável do manual (20/08 — antes só existia Observação e a
      // edição parecia não salvar: ia parar em obs)
      if (descEl && descEl.value.trim()) ajuste.descricao = descEl.value.trim();
      ajuste.manual = true;
      _fcPixContaLimpar(ajuste, forma);
      const cpM = _fcPixContaDoForm();
      if (cpM) { ajuste.conta_id = cpM.id; ajuste.conta_nome = cpM.nome; }
      // nota a prazo à mão: o valor novo vai também para o título no Faturar (só se ainda em aberto)
      const antes = (window._fcConf[k] || {}).ajuste || {};
      if (antes.titulo_id && Math.abs(Number(ajuste.valor || 0) - Number(antes.valor || 0)) > 0.004) {
        const lv = await _fcTituloManualLivre(antes.titulo_id);
        if (!lv.livre) { alert('Valor não alterado: o título desta nota no Faturar ' + lv.motivo + '.' + N2 + 'Resolva no Faturar primeiro.'); return; }
        if (!lv.sumiu) {
          const vN = Math.round(Number(ajuste.valor) * 100) / 100;
          const { error: eT } = await sb.from('oct_pdv_notas_prazo').update({ valor: vN, valor_original: vN }).eq('id', antes.titulo_id).eq('status', 'aberto');
          if (eT) { alert('Não consegui alterar o título no Faturar: ' + eT.message); return; }
        }
      }
    } else {
      ajuste = {};
      // 22/10/2026: regravar não pode apagar o que o formulário não mostra (depósito da sangria, lote do extrato,
      // exclusão) nem a forma já trocada quando se escolhe "(manter: …)" — antes o ajuste recomeçava do zero.
      const prev = (window._fcConf[k] || {}).ajuste || {};
      Object.keys(prev).forEach(c => { if (!['valor', 'forma_nome', 'bandeira', 'obs', 'cliente_nome', 'pag_idx'].includes(c)) ajuste[c] = prev[c]; });
      if (!isNaN(valor) && Math.abs(valor - Number(base.valor || 0)) > 0.004) {
        ajuste.valor = valor;
        if (refTipo === 'venda' && base.pag_idx != null) ajuste.pag_idx = base.pag_idx;   // qual pagamento do cupom (_fcPagValor)
      } else if (prev.valor != null && !isNaN(valor) && Math.abs(valor - Number(prev.valor)) <= 0.004) {
        // valor já editado antes e não mexido agora (na fila/caixa a base já vem com ele aplicado): continua
        ajuste.valor = prev.valor;
        if (prev.pag_idx != null) ajuste.pag_idx = prev.pag_idx;
      }
      if (forma) ajuste.forma_nome = forma;
      else if (prev.forma_nome) ajuste.forma_nome = prev.forma_nome;
      if (band && band !== String(base.bandeira || '')) ajuste.bandeira = band;
      if (obs) ajuste.obs = obs;
      // NOTA A PRAZO: o campo que se edita, além do valor, é o CLIENTE — forma e
      // bandeira nem aparecem no formulário dela.
      const cliEl = document.getElementById('fcl-cliente');
      if (refTipo === 'np' && cliEl && cliEl.value.trim()) ajuste.cliente_nome = cliEl.value.trim();
      _fcPixContaLimpar(ajuste, forma);
      const cpE = _fcPixContaDoForm();   // Pix CNPJ: em qual conta caiu (23/10/2026; 16/11/2026: só Pix CNPJ, só banco)
      if (cpE) { ajuste.conta_id = cpE.id; ajuste.conta_nome = cpE.nome; }
      // CUPOM TROCADO PARA NOTA A PRAZO VIRA TÍTULO (03/11/2026, Ronan: "pode mudar o F.Caixa para criar o título"; NFC-e
      // 1009 da Sônia saiu como dinheiro e a troca da forma arrumou só o caixa — o título nunca chegou ao Faturar).
      // Desfazer a troca (ou trocar de novo) tira o título, só enquanto ele está livre (aberto, sem fatura/recebimento).
      if (refTipo === 'venda') {
        const gNovo = _fcGrupoNome(String(ajuste.forma_nome || base.forma_nome || ''), '');
        const gAntes = _fcGrupoNome(String(prev.forma_nome || base.forma_nome || ''), '');
        const vTit = Math.round(Number(ajuste.valor != null ? ajuste.valor : base.valor || 0) * 100) / 100;
        if (prev.titulo_id && gNovo !== 'prazo') {
          if (!(await _fcTituloVendaTirar(prev.titulo_id))) return;
          delete ajuste.titulo_id;
        } else if (prev.titulo_id) {
          const vAntes = Math.round(Number(prev.valor != null ? prev.valor : base.valor || 0) * 100) / 100;
          if (Math.abs(vTit - vAntes) > 0.004) {
            const lv = await _fcTituloManualLivre(prev.titulo_id);
            if (!lv.livre) { alert('Valor não alterado: o título desta nota no Faturar ' + lv.motivo + '.' + N2 + 'Resolva no Faturar primeiro.'); return; }
            if (!lv.sumiu) {
              const { error: eT } = await sb.from('oct_pdv_notas_prazo').update({ valor: vTit, valor_original: vTit }).eq('id', prev.titulo_id).eq('status', 'aberto');
              if (eT) { alert('Não consegui alterar o título no Faturar: ' + eT.message); return; }
            }
          }
        } else if (forma && gNovo === 'prazo' && gAntes !== 'prazo') {
          const cliId = String((document.getElementById('fcm-cliente-id') || {}).value || '');
          const cliNome = String((document.getElementById('fcm-cliente') || {}).value || '').trim();
          if (!cliId) {
            if (!confirm('Cliente fora do cadastro: o cupom passa a contar como nota a prazo no caixa, mas NÃO vira título no Faturar.' + N2
              + 'Para ir ao Faturar, escolha o cliente na lista que aparece ao digitar o nome. Continuar sem título?')) return;
          } else {
            try {
              const r = await _fcTituloDaVenda(refId, window._fcTurnoAtual, vTit, { id: cliId, nome: cliNome }, base.forma_nome);
              if (r.existente) alert('Este cupom já tem título no Faturar — não criei outro.');
              else { ajuste.titulo_id = r.id; tituloNovo = r.id; }
            } catch (e) { alert('Não consegui criar o título no Faturar: ' + (e.message || e) + N2 + 'Nada foi alterado.'); return; }
          }
        }
      }
      if (!Object.keys(ajuste).length) ajuste = null;
    }
  } else {
    // ↩ desfazer a edição de um cupom que virou nota a prazo: o título sai junto (se ainda livre)
    const prevD = (window._fcConf[k] || {}).ajuste || {};
    if (refTipo === 'venda' && prevD.titulo_id && !(await _fcTituloVendaTirar(prevD.titulo_id))) return;
  }
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  const ajusteAntes = cur.ajuste;
  cur.ajuste = ajuste;
  try {
    const { error: eU } = await sb.from('oct_fc_lancamentos').upsert({
      empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
      ref_tipo: refTipo, ref_id: refId, conferido: !!cur.conferido,
      ajuste, conferido_em: new Date().toISOString(),
    }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
    if (eU) throw eU;
  } catch (e) {
    cur.ajuste = ajusteAntes;
    if (tituloNovo) await sb.from('oct_pdv_notas_prazo').delete().eq('id', tituloNovo).eq('status', 'aberto');
    alert('Não salvou: ' + (e.message || e) + '\n\n→ Rode o SQL-FC-LANCAMENTOS.sql no Supabase.');
    return;
  }
  _fcToast(desfazer ? '↩ Edição desfeita' : '✔ Alteração salva');
  // recarrega os dados (o ajuste entra nas somas) e reabre onde estava
  await fcRecarregar(window._fcNodeAtual);
}

// ---------- BALÕES da árvore lateral: detalhamento de cada recebimento/remessa ----------
// dinheiro (15/08): SEM venda detalhada — o balão mostra o DEPOSITADO
// (sangrias do caixa + depósitos do cofre), pedido do Ronan.
// cartao (15/08): Pix aparece JUNTO do cartão + filtro por bandeira.
const FC_DETALHES = {
  dinheiro:       { titulo: '💵 Dinheiro / Sangria', formas: [], caixa: ['sangria'], cofre: true },
  cartao:         { titulo: '💳 Cartão + Pix', formas: ['03', '04', '10', '11', '12', '13', '17', '18', '19'], grupos: ['cartao', 'pix'], filtroBandeira: true },
  frota:          { titulo: '🚛 Cartão Frota', formas: [], grupos: ['frota'] },
  pix:            { titulo: '⚡ Pix', formas: ['17', '18', '19'], grupos: ['pix'] },
  pix_cnpj:       { titulo: '🏦 Pix CNPJ', formas: [], grupos: ['pix_cnpj'] },   // direto no banco (16/10/2026)
  prazo:          { titulo: '📄 Nota a Prazo', formas: ['05', '99', '90'] },
  cheque:         { titulo: '🧾 Cheque', formas: ['02'] },
  ctf:            { titulo: 'CTF', formas: [] },
  carta_frete:    { titulo: '🚚 Carta Frete', formas: [] },
  vale_motorista: { titulo: '👷 Vale Motorista', formas: [] },
  troco_final:    { titulo: 'Troco Final', formas: [] },
  vale_haver:     { titulo: 'Vale Haver', formas: [] },
  despesa:        { titulo: 'Despesas', caixa: ['desp'] },
  deposito:       { titulo: '🏦 Depósito em Conta', caixa: ['depos'] },
  suprimento:     { titulo: 'Suprimentos', caixa: ['suprim'] },
  haver:          { titulo: 'Haver', formas: [] },
  cheque_troco:   { titulo: 'Cheque Troco', formas: [] },
  titulos:        { titulo: 'Títulos Recebidos', formas: [] },
  receita:        { titulo: 'Receitas', caixa: ['receita'] },
  diferenca:      { titulo: 'Diferença de Caixa', especial: 'diferenca' },
  fila:           { titulo: '⏳ Fila de transmissão (PDV)', especial: 'fila' },
  cancelados:     { titulo: '🗑 Cancelamentos de Pista', especial: 'cancelados' },
  encerrantes:    { titulo: '🔢 Encerrantes por bico', especial: 'encerrantes' },
};

async function fcNodeDetalhe(tipo) {
  const cfg = FC_DETALHES[tipo];
  const turnoId = window._fcTurnoAtual;
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === turnoId);
  if (!cfg || !t) return;
  fcModalNav(cfg.titulo, '<p style="padding:20px;color:#888">Buscando...</p>');

  // fila de transmissão: lista do cache (já veio no fcCarregarDados)
  if (cfg.especial === 'fila') {
    const d0 = (cache.porTurno || {})[turnoId] || {};
    const its = d0.fila_itens || [];
    const linhas = its.map(f => {
      const vf = Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
      return `<tr><td class="fc-td">${fcEsc(f.descricao) || '—'}</td>
        <td class="fc-td">${f.bico ?? '—'}</td>
        <td class="fc-td fc-r">${Number(f.litros || 0) ? fcNum(f.litros, 2) + ' L' : '—'}</td>
        <td class="fc-td">${fcEsc(f.forma_nome || f.forma) || '—'}${f.bandeira ? ' ' + fcEsc(f.bandeira) : ''}</td>
        <td class="fc-td fc-r">${fcMoney(f.valor)}</td>
        <td class="fc-td fc-r">${(Number(f.desconto || 0) || Number(f.acrescimo || 0)) ? fcMoney(vf) : '—'}</td></tr>`;
    });
    fcModalNav(cfg.titulo, its.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Abastecimentos baixados no PDV aguardando NFC-e. Já estão SOMADOS nos totais do caixa; desconto/acréscimo é lançado na aba NFC-e do retaguarda.</p>
         <table class="fc-grid"><thead><tr><th>Combustível/Produto</th><th>Bico</th><th>Litros</th><th>Forma</th><th>Valor</th><th>Valor c/ ajuste</th></tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="4"><b>Total</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(d0.fila_total)}</b></td></tr></tbody></table>`
      : '<p style="padding:24px;color:#777">Nenhum abastecimento na fila deste caixa.</p>');
    return;
  }

  // cancelamentos de pista: abastecimentos cancelados na janela do turno
  // ENCERRANTES POR BICO (23/09/2026, pedido Ronan): a régua da pista, como no
  // fechamento do TecnoX. Encerrante = totalizador do bico: inicial = menor
  // venc_ini e final = maior venc_fin dos abastecimentos da JANELA do turno
  // (turno_id vem nulo em boa parte das linhas, então a janela é por hora).
  // O encerrante conta TUDO que saiu do bico (venda, aferição, cancelado);
  // "Vendido" é só o vendido — a diferença mostra o que saiu sem virar venda.
  if (cfg.especial === 'encerrantes') {
    const ini0 = t.aberto_em, fim0 = t.fechado_em || new Date().toISOString();
    let ab = [], cad = [];
    try {
      const r = await _fcTudo(() => sb.from('oct_pdv_abastecimentos')
        .select('bico,bomba,combustivel,litros,venc_ini,venc_fin,status,tipo,data_abast')
        .eq('empresa_id', window._fcEmpresaId).gte('data_abast', ini0).lte('data_abast', fim0)
        .order('data_abast'));
      ab = r.data || [];
    } catch (e) { /* segue vazio */ }
    try {
      const b = await sb.from('oct_bicos').select('numero,bomba,combustivel').eq('empresa_id', window._fcEmpresaId);
      cad = b.data || [];
    } catch (e) { /* sem cadastro: usa o que veio da pista */ }
    const cadDe = n => cad.find(c => Number(c.numero) === Number(n)) || {};
    const por = {};
    ab.forEach(a => {
      if (a.bico == null) return;
      const e = por[a.bico] || (por[a.bico] = { bico: Number(a.bico), bomba: a.bomba, comb: a.combustivel, ini: null, fim: null, vendido: 0, afer: 0, canc: 0, n: 0 });
      const vi = Number(a.venc_ini), vf = Number(a.venc_fin);
      if (vi > 0 && (e.ini == null || vi < e.ini)) e.ini = vi;
      if (vf > 0 && (e.fim == null || vf > e.fim)) e.fim = vf;
      const st = String(a.status || '').toLowerCase(), tp = String(a.tipo || '').toLowerCase();
      const l = Number(a.litros || 0);
      if (st === 'cancelado') e.canc += l;
      else if (tp.indexOf('afer') === 0) e.afer += l;
      else e.vendido += l;
      e.n++;
    });
    const lista = Object.values(por).sort((a, b) => a.bico - b.bico);
    const tot = { enc: 0, vendido: 0, afer: 0, canc: 0 };
    const linhas = lista.map(e => {
      const c = cadDe(e.bico);
      const enc = (e.ini != null && e.fim != null) ? e.fim - e.ini : null;
      const dif = enc != null ? enc - e.vendido - e.afer - e.canc : null;
      if (enc != null) tot.enc += enc;
      tot.vendido += e.vendido; tot.afer += e.afer; tot.canc += e.canc;
      const difCor = dif == null ? '#777' : Math.abs(dif) < 0.05 ? '#86efac' : '#f87171';
      return `<tr><td class="fc-td">B${e.bico}</td>
        <td class="fc-td">${c.bomba ?? e.bomba ?? '—'}</td>
        <td class="fc-td">${fcEsc(c.combustivel || e.comb) || '—'}</td>
        <td class="fc-td fc-r">${e.ini != null ? fcNum(e.ini, 2) : '—'}</td>
        <td class="fc-td fc-r">${e.fim != null ? fcNum(e.fim, 2) : '—'}</td>
        <td class="fc-td fc-r"><b>${enc != null ? fcNum(enc, 3) : '—'}</b></td>
        <td class="fc-td fc-r">${fcNum(e.vendido, 3)}</td>
        <td class="fc-td fc-r">${e.afer ? fcNum(e.afer, 3) : '—'}</td>
        <td class="fc-td fc-r">${e.canc ? fcNum(e.canc, 3) : '—'}</td>
        <td class="fc-td fc-r" style="color:${difCor}">${dif != null ? fcNum(dif, 3) : '—'}</td>
        <td class="fc-td fc-r">${e.n}</td></tr>`;
    });
    const difT = tot.enc - tot.vendido - tot.afer - tot.canc;
    fcModalNav(cfg.titulo, lista.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Encerrante = totalizador do bico (inicial = 1º abastecimento do turno, final = último). Ele conta tudo que saiu da bomba; <b>Diferença</b> = encerrante − vendido − aferição − cancelado (deveria ficar em ~0).</p>
         <div class="fc-gridwrap"><table class="fc-grid"><thead><tr><th>Bico</th><th>Bomba</th><th>Combustível</th><th>Enc. inicial</th><th>Enc. final</th><th>Encerrante (L)</th><th>Vendido (L)</th><th>Aferição</th><th>Cancelado</th><th>Diferença</th><th>Abast.</th></tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="5"><b>Total</b></td><td class="fc-td fc-r"><b>${fcNum(tot.enc, 3)}</b></td><td class="fc-td fc-r"><b>${fcNum(tot.vendido, 3)}</b></td><td class="fc-td fc-r">${tot.afer ? fcNum(tot.afer, 3) : '—'}</td><td class="fc-td fc-r">${tot.canc ? fcNum(tot.canc, 3) : '—'}</td><td class="fc-td fc-r" style="color:${Math.abs(difT) < 0.05 ? '#86efac' : '#f87171'}"><b>${fcNum(difT, 3)}</b></td><td class="fc-td"></td></tr></tbody></table></div>`
      : '<p style="padding:24px;color:#777">Nenhum abastecimento na janela deste turno.</p>');
    return;
  }

  if (cfg.especial === 'cancelados') {
    const ini0 = t.aberto_em, fim0 = t.fechado_em || new Date().toISOString();
    let cs = [];
    try {
      const r = await sb.from('oct_abastecimentos_cancelados').select('*')
        .eq('empresa_id', window._fcEmpresaId)
        .gte('ocorrido_em', ini0).lte('ocorrido_em', fim0).order('ocorrido_em');
      cs = r.data || [];
    } catch (e) { /* tabela pode não existir ainda */ }
    const linhas = cs.map(c => `<tr>
      <td class="fc-td">${_fcHoraLocal(c.ocorrido_em)}</td>
      <td class="fc-td">${c.bico ?? '—'}</td>
      <td class="fc-td">${fcEsc(c.combustivel) || '—'}</td>
      <td class="fc-td fc-r">${fcNum(c.litros, 3)} L</td>
      <td class="fc-td fc-r">${fcMoney(c.valor)}</td>
      <td class="fc-td">${fcEsc(c.vendedor) || '—'}</td>
      <td class="fc-td">${c.motivo ? fcEsc(c.motivo) + (c.operador ? ` <span style="color:#888">(${fcEsc(c.operador)})</span>` : '')
        : '<b style="color:#f87171">⚠ SEM MOTIVO (fora do PDV)</b>'}</td></tr>`);
    const totC = cs.reduce((s, c) => s + Number(c.valor || 0), 0);
    fcModalNav(cfg.titulo, cs.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Combustível que SAIU DA BOMBA e teve o registro cancelado. Sem motivo = cancelado por fora do fluxo oficial do PDV.</p>
         <table class="fc-grid"><thead><tr><th>Hora</th><th>Bico</th><th>Combustível</th><th>Litros</th><th>Valor</th><th>Frentista</th><th>Motivo</th></tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="4"><b>Total</b></td><td class="fc-td fc-r"><b>${fcMoney(totC)}</b></td><td class="fc-td" colspan="2"></td></tr></tbody></table>`
      : '<p style="padding:24px;color:#777">Nenhum cancelamento de pista neste caixa. ✓</p>');
    return;
  }

  // diferença de caixa (15/08): usa a CONFERÊNCIA DE GAVETA (esperado × contado)
  // e permite LANÇAR A FALTA/SOBRA PARA O RESPONSÁVEL (vira vale/haver da pessoa).
  if (cfg.especial === 'diferenca') {
    const d = (cache.porTurno || {})[turnoId] || {};
    // SOBRA/FALTA DE CAIXA = RESULTADO do caixa (recebido × vendido) — a régua
    // do quadro (Ronan 20/08). A diferença do DINHEIRO físico vem logo abaixo,
    // como segunda leitura (é outra régua e pode divergir; ex.: despesa paga
    // por fora não sai do depósito e vira "sobra" só no dinheiro).
    const dif = d.resultado_caixa == null ? null : d.resultado_caixa;
    const dinDif = d.dif_dinheiro;
    fcModalNav(cfg.titulo, `
      <div style="padding:16px;font-size:0.9rem;color:#cdd6e0">
        <div style="color:#f97316;font-weight:700;font-size:0.8rem;margin-bottom:6px">RESULTADO DO CAIXA (recebido × vendido)</div>
        <div style="display:flex;justify-content:space-between;padding:5px 0"><span>Total recebido (prestação de contas)</span><b>${fcMoney(d.recebido_caixa)}</b></div>
        <div style="display:flex;justify-content:space-between;padding:5px 0"><span>Total vendido (origem)</span><b>${fcMoney(d.vendido_caixa)}</b></div>
        <div style="display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid #2a2d3e;margin-top:6px">
          <span>${dif == null ? 'Turno em aberto' : dif < -0.009 ? '🔴 FALTA de caixa' : dif > 0.009 ? '🟢 SOBRA de caixa' : '✓ Caixa confere'}</span>
          <b style="color:${dif == null ? '#667' : dif < -0.009 ? '#f87171' : dif > 0.009 ? '#4ade80' : '#cdd6e0'}">${dif == null ? '' : fcMoney(Math.abs(dif))}</b>
        </div>
        ${(() => {
          // quem já ficou como responsável por esta quebra (e se virou título)
          const aR = ((window._fcConf || {})['diferenca:' + turnoId] || {}).ajuste;
          if (!aR || !aR.responsavel) return '';
          // o lançado não é mais o apurado (07/11/2026, Tijuco 193: lançada falta de 10,00, caixa agora com 8,00)
          const apur = dif == null ? 0 : dif;
          const bate = Math.abs(Number(aR.valor || 0) - Math.abs(apur)) < 0.01 && aR.tipo === (apur < 0 ? 'falta' : 'sobra');
          return `<div style="margin-top:10px;padding:10px 12px;border:1px solid #5a4a20;border-radius:8px;background:#1a1710">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="color:#f0b45c">👤 Responsável pela ${fcEsc(aR.tipo || 'diferença')}</span>
              <b style="color:#f0b45c">${fcEsc(aR.responsavel)}</b></div>
            <div style="color:#8892a0;font-size:0.74rem;margin-top:4px">
              ${aR.titulo_gerado
                ? '📄 Título de ' + fcMoney(aR.valor || 0) + ' gerado no nome dele — cobre em Faturar › Notas/Títulos em Aberto.'
                : (aR.tipo === 'falta' && aR.pessoa_id && !t.conferido_em)
                  ? 'Falta de ' + fcMoney(aR.valor || 0) + ' registrada. O título vai para o Faturar quando o caixa for fechado.'
                  : 'Registrado como responsável. Nenhum título foi gerado.'}
            </div>
            ${!bate ? `<div style="color:#f0c674;font-size:0.76rem;margin-top:6px">⚠ Foi lançada ${fcEsc(aR.tipo || '')} de <b>${fcMoney(aR.valor || 0)}</b>, mas o caixa agora tem
              ${Math.abs(apur) < 0.01 ? '<b>nenhuma diferença</b>' : (apur < 0 ? 'falta' : 'sobra') + ' de <b>' + fcMoney(Math.abs(apur)) + '</b>'}. Lance de novo ou exclua o lançamento.</div>` : ''}
            ${t.conferido_em ? `<div style="color:#8892a0;font-size:0.74rem;margin-top:8px">🔒 Caixa fechado: para excluir ${aR.tipo === 'sobra' ? 'a sobra lançada' : 'a falta lançada'}, clique em <b>🔓 Reabrir caixa</b> e abra este balão de novo.</div>` : `<button class="fc-btn2" style="margin-top:8px;border-color:#7f1d1d;color:#fca5a5" onclick="fcDifExcluir()">
              🗑 Excluir ${aR.tipo === 'sobra' ? 'a sobra lançada' : 'a falta lançada'}${aR.titulo_gerado ? ' (o título sai do Faturar)' : ''}</button>`}
            </div>`;
        })()}
        ${dif != null && Math.abs(dif) > 0.009 ? `
        <button class="fc-btn2" style="margin-top:12px;border-color:#7a5a20;color:#f0b45c" onclick="fcDifResponsavel(${dif})">
          👷 ${t.conferido_em ? 'Lançar' : 'Escolher'} ${dif < 0 ? 'a FALTA' : 'a SOBRA'} para o responsável${dif < 0 ? (t.conferido_em ? ' (gera título a faturar)' : ' (o título nasce ao fechar o caixa)') : ''}
        </button>
        <p style="color:#667;font-size:0.72rem;margin-top:6px">${t.conferido_em
          ? 'A FALTA vira <b>título a faturar</b> no nome do funcionário (Faturar › Notas/Títulos em Aberto), para descontar dele. A SOBRA só registra o responsável.'
          : 'Não precisa lançar antes: o <b>✅ Fechar caixa</b> pergunta o responsável e gera o título da FALTA na hora (Faturar › Notas/Títulos em Aberto). Reabrir o caixa tira o título do Faturar, se ele ainda estiver pendente. A SOBRA só registra o responsável.'}</p>` : ''}
        <div style="margin-top:16px;padding-top:10px;border-top:1px dashed #2a3a4a">
          <div style="color:#7ea8d8;font-weight:700;font-size:0.78rem;margin-bottom:4px">Conferência do DINHEIRO físico (outra régua)</div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:0.82rem"><span>Esperado na gaveta (sistema)</span><b>${fcMoney(d.dinheiro_esperado)}</b></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:0.82rem"><span>Contado (gaveta + cofre)</span><b>${d.dinheiro_contado == null ? '—' : fcMoney(d.dinheiro_contado)}</b></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:0.82rem"><span style="font-weight:700">${dinDif == null ? 'Turno em aberto' : Math.abs(dinDif) < 0.01 ? '✓ Dinheiro confere' : dinDif < 0 ? 'Falta no dinheiro' : 'Sobra no dinheiro'}</span>
            <b style="color:${dinDif == null ? '#667' : Math.abs(dinDif) < 0.01 ? '#7ee2a0' : dinDif < 0 ? '#e06c6c' : '#f0b45c'}">${dinDif == null ? '' : fcMoney(Math.abs(dinDif))}</b></div>
          ${dinDif != null && Math.abs(dinDif - (dif || 0)) > 0.01 ? `<p style="color:#667;font-size:0.72rem;margin-top:5px">As duas réguas divergem em ${fcMoney(Math.abs(dinDif - (dif || 0)))}: normalmente é despesa/troco pago por fora (o dinheiro não saiu do depósito) ou venda sem forma de pagamento identificada.</p>` : ''}
        </div>
      </div>`);
    return;
  }

  // TROCO INICIAL (fundo) e TROCO FINAL — mostram e EDITAM direto no turno
  // (pedido 15/08: não apareciam nem editavam)
  if (tipo === 'suprimento' || tipo === 'troco_final') {
    const campo = tipo === 'suprimento' ? 'valor_abertura' : 'valor_fechamento';
    const rot = tipo === 'suprimento' ? 'Troco inicial (fundo de abertura da gaveta)' : 'Troco final (dinheiro contado no fechamento)';
    let ms = [];
    if (tipo === 'suprimento') {
      try {
        // a tabela usa data_mov/created_at (criado_em NÃO existe — a query
        // quebrava em silêncio e o balão mostrava 0 lançamentos; bug 20/08)
        const r = await sb.from('oct_pdv_caixa').select('id,tipo,valor,descricao,criado_em:data_mov')
          .eq('turno_id', turnoId).order('data_mov');
        ms = (r.data || []).filter(m => String(m.tipo || '').toLowerCase().includes('suprim'))
          // MESMA marca dos outros balões: excluído some, editado mostra o valor novo.
          // Sem isto o ✖ "não excluía" (06/10/2026, turno 1189 do Florestal): o
          // lançamento saía das somas, mas continuava na lista como se nada tivesse sido feito.
          .filter(m => {
            const a = ((window._fcConf || {})['caixa:' + m.id] || {}).ajuste;
            if (!a) return true;
            if (a.excluido) return false;
            if (a.valor != null) m.valor = a.valor;
            if (a.descricao) m.descricao = a.descricao;
            return true;
          });
      } catch (e) {}
    }
    // com fundo no turno, o troco inicial vindo do TecnoX não soma: é o mesmo dinheiro do
    // campo acima — ou o troco do turno SEGUINTE do TecnoX, que a cópia (6/6h) encaixa aqui
    // pela hora quando o turno do Octano fecha depois (1189: troco das 13:10, turno fechado 15:07)
    const temFundo = Number(t.valor_abertura || 0) > 0.009;
    const linhas = ms.map(m => {
      window._fcLancBase['caixa:' + m.id] = { rotulo: 'Suprimento', valor: m.valor, forma_nome: 'Dinheiro' };
      const dup = temFundo && _fcEhTrocoInicialTecnox(m);
      return _fcRow('caixa', m.id, `<td class="fc-td">${_fcHora(m.criado_em)}</td>
        <td class="fc-td">${fcEsc(m.descricao) || '—'}${dup ? ' <span style="color:#f59e0b;font-size:0.72rem">— troco inicial do TecnoX: o fundo deste turno já é o do campo acima, não soma</span>' : ''}</td>
        <td class="fc-td fc-r"${dup ? ' style="color:#667;text-decoration:line-through"' : ''}>${fcMoney(m.valor)}</td>`);
    });
    // CONTA DA LINHA "REMESSAS" (06/10/2026 — pedido do Ronan): a janela dizia "nenhum
    // suprimento" enquanto Remessas mostrava o troco inicial, e apagar a cópia do TecnoX
    // não mexia no número. Agora a janela mostra de onde sai o valor — o MESMO cálculo
    // da tela (fundo do turno + d.suprimento do cache).
    let conta = '';
    if (tipo === 'suprimento') {
      const dT = (cache.porTurno || {})[turnoId] || {};
      const fundo = Number(t.valor_abertura || 0), sup = Number(dT.suprimento || 0);
      const naoSoma = ms.filter(m => temFundo && _fcEhTrocoInicialTecnox(m)).reduce((s, m) => s + Number(m.valor || 0), 0);
      const lin = (r, v, extra) => `<div style="display:flex;justify-content:space-between;${extra || ''}"><span>${r}</span><b>${fcMoney(v)}</b></div>`;
      conta = `<div style="background:#0f1520;border:1px solid #2a3a4a;border-radius:8px;padding:8px 12px;margin-top:12px;max-width:440px;font-size:0.8rem;line-height:1.7">
          <div style="color:#f0b45c;font-weight:700;margin-bottom:2px">Conta da linha Remessas</div>
          ${lin('Troco inicial (campo acima)', fundo)}
          ${lin('+ Suprimentos lançados', sup)}
          ${lin('= Remessas', fundo + sup, 'border-top:1px solid #2a3a4a;margin-top:4px;padding-top:4px;color:#fff')}
          ${naoSoma > 0.009 ? lin('Troco copiado do TecnoX (não soma)', naoSoma, 'color:#667;font-size:0.72rem') : ''}
        </div>`;
    }
    fcModalNav(cfg.titulo, `
      <div style="padding:14px;font-size:0.85rem;color:#cdd6e0">
        <label style="color:#9aa;font-size:0.75rem;display:block;margin-bottom:4px">${rot}</label>
        <input id="fc-troco-inp" type="number" step="0.01" value="${Number(t[campo] || 0).toFixed(2)}" class="fc-inp2" style="width:140px">
        <button class="fc-btn azul" onclick="fcTrocoSalvar('${campo}')">💾 Salvar</button>
        <p style="color:#667;font-size:0.72rem;margin-top:6px">Editar aqui corrige o turno — a conferência de gaveta (esperado × contado) recalcula na hora.</p>
        ${conta}
        ${tipo === 'suprimento' ? (linhas.length
          ? `<div style="color:#f97316;font-weight:700;font-size:0.8rem;margin:12px 0 4px">Suprimentos avulsos do caixa</div>`
            + _fcToolbar()
            + `<table class="fc-grid"><thead><tr><th></th><th>Hora</th><th>Descrição</th><th>Valor</th><th></th></tr></thead><tbody>${linhas.join('')}</tbody></table>`
          : '<p style="color:#777;margin-top:12px">Nenhum suprimento lançado além do troco inicial (use ➕ Incluir no balão Despesas/Depósito se precisar lançar).</p>') : ''}
      </div>`);
    return;
  }

  // consultas do turno (vendas por forma, movimentos de caixa, maquininha/cofre no período)
  // Régua de fuso (15/08): consulta larga (±6h, o +00:00 dos receb é falso) e
  // corte fino no cliente pela época local (_fcTsLocal) contra o turno em UTC.
  const eid = window._fcEmpresaId;
  const iniE = _fcTsUtc(t.aberto_em), fimE = t.fechado_em ? _fcTsUtc(t.fechado_em) : Date.now();
  const ini = new Date(iniE - 6 * 3600e3).toISOString(), fim = new Date(fimE + 6 * 3600e3).toISOString();
  const pedidos = [
    // vendas: busca também quando o nó é por GRUPOS (ex.: 🚛 frota, que não
    // tem código próprio — vive de nome/reclassificação). Era só cfg.formas
    // e o cupom reclassificado nunca aparecia no balão (18/08).
    ((cfg.formas && cfg.formas.length) || (cfg.grupos && cfg.grupos.length))
      ? sb.from('oct_pdv_vendas').select('id,numero,data_venda,vendedor,operador,cliente_nome,valor_total,pagamentos,itens,status').eq('turno_id', turnoId).order('data_venda')
      : Promise.resolve({ data: [] }),
    (cfg.caixa && cfg.caixa.length)
      ? sb.from('oct_pdv_caixa').select('id,tipo,forma,valor,descricao,operador,criado_em:data_mov').eq('turno_id', turnoId).order('data_mov')
      : Promise.resolve({ data: [] }),
    (cfg.maq || cfg.cofre || tipo === 'deposito')   // deposito: sangria F7 que virou depósito (🏦)
      ? sb.from('oct_recebimentos').select('id,recebido_em,forma,bandeira,valor,origem,parcelas').eq('empresa_id', eid)
          .gte('recebido_em', ini).lte('recebido_em', fim).order('recebido_em')
      : Promise.resolve({ data: [] }),
  ];
  const [rV, rC, rR] = await Promise.all(pedidos);
  // aplica o overlay do gerente (ajuste/excluído) também nas consultas frescas
  const _apl = (arr, tipoRef) => (arr || []).filter(x => {
    const a = ((window._fcConf || {})[tipoRef + ':' + x.id] || {}).ajuste;
    if (a) {
      if (a.excluido) return false;
      if (a.valor != null) x.valor = a.valor;
      if (a.forma_nome) x.forma = a.forma_nome;
      if (a.bandeira) x.bandeira = a.bandeira;
      if (a.descricao) x.descricao = a.descricao;
    }
    return true;
  });
  rC.data = _apl(rC.data, 'caixa');
  // MESMA RÉGUA DA TELA (05/11/2026, Ronan — Florestal caixa 1200, 13/10): o balão cortava os recebimentos pela janela
  // exata do turno e a tela usa a régua do vão (_turnoDeposito / _turnoFila). O Estevão fechou às 12:58 e depositou mais
  // 204,00 no cofre às 13:01, sem venda no meio (depósito de fechamento): a linha "Dinheiro (sangria / cofre)" mostrava
  // 1.804,00 e o balão listava 1.600,00. Recebimento que a tela já pôs num turno segue esse turno; o resto, a janela.
  const _turnoDoReceb = {};
  Object.keys(cache.porTurno || {}).forEach(tid => {
    const dT = cache.porTurno[tid] || {};
    (dT.receb_ext || []).forEach(r => { _turnoDoReceb[r.id] = tid; });
    (dT.sangrias_lst || []).forEach(r => { _turnoDoReceb[r.id] = tid; });
    (dT.sangrias_dep || []).forEach(s => { if (String(s.ref || '').indexOf('receb:') === 0) _turnoDoReceb[String(s.ref).slice(6)] = tid; });
  });
  rR.data = _apl(rR.data, 'receb')
    .filter(r => {
      if (_turnoDoReceb[r.id] != null) return _turnoDoReceb[r.id] === turnoId;
      const ts = _fcTsLocal(r.recebido_em); return ts >= iniE && ts <= fimE;
    });
  const _hm = ms => { const x = new Date(ms); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
  const _foraDoTurno = r => {
    const ts = _fcTsLocal(r.recebido_em);
    if (!ts) return '';
    if (t.fechado_em && ts > fimE) return ` <span style="color:#f59e0b;font-size:0.72rem">— depois do fechamento (${_hm(fimE)}), sem venda no meio: depósito de fechamento deste caixa</span>`;
    if (ts < iniE) return ` <span style="color:#f59e0b;font-size:0.72rem">— antes da abertura (${_hm(iniE)}), com o posto já vendendo: conta neste caixa</span>`;
    return '';
  };

  const secoes = [];
  let listaN = 0, listaTot = 0;   // rodapé: nº de títulos + total do balão
  const tab = (cab, linhas, rodape) => `<table class="fc-grid"><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead>
    <tbody>${linhas.join('')}${rodape || ''}</tbody></table>`;
  const stit = txt => `<div style="padding:10px 4px 4px;color:#f97316;font-weight:700;font-size:0.82rem">${txt}</div>`;

  // filtros SEPARADOS de forma e bandeira (19/08 — pedido Ronan) + ordenação
  // FILTRO DO PAINEL EM TODO BALÃO (v195) — 01/12/2026, Ronan (Cartão Frota do Florestal 1246): "Quando clico na operadora o
  // sistema não filtra para recebimentos apenas daquela operadora". O clique no painel lateral gravava o filtro, mas só o
  // Cartão + Pix (filtroBandeira) o lia, e a lista comparava forma + bandeira — o painel soma a frota pela OPERADORA e o
  // título por "forma · título". Agora vale em todo balão com painel, cada linha é comparada pelo MESMO rótulo que o painel
  // soma (lista filtrada = linhas e valor da linha clicada) e o filtro é do balão e do caixa em que foi escolhido: abrir outro
  // balão ou outro caixa começa sem filtro (antes, o "TicketLog" clicado na frota esvaziava o Cartão + Pix).
  const _filtroDe = tipo + '|' + turnoId;
  if (window._fcNodeFiltroDe !== _filtroDe) { window._fcNodeForma = ''; window._fcNodeBand = ''; window._fcNodeFiltroDe = _filtroDe; }
  const selForma = (cfg.filtroBandeira && window._fcNodeForma) || '';
  const selBand = window._fcNodeBand || '';
  const ordem = window._fcNodeOrd || 'valor_desc';
  const _rotParte = (x) => {
    const rot = _fcRotForma(x.forma_nome, x.forma, x.bandeira) || '';
    const i = rot.indexOf(' ');
    return { forma: i > 0 ? rot.slice(0, i) : rot, band: i > 0 ? rot.slice(i + 1) : '' };
  };
  const fBand = (x, rotPainel) => {
    const p = _rotParte(x);
    const rot = rotPainel != null ? rotPainel : p.forma + (p.band ? ' ' + p.band : '');   // v195: o rótulo que o painel soma
    if (selForma && p.forma !== selForma) return false;
    if (selBand && rot !== selBand) return false;   // rótulo completo: "Débito Mastercard", "Pix"
    return true;
  };
  const _ordena = (arr, fnValor, fnHora) => {
    if (ordem === 'valor_desc') arr.sort((a, b) => fnValor(b) - fnValor(a));
    else if (ordem === 'valor_asc') arr.sort((a, b) => fnValor(a) - fnValor(b));
    else arr.sort((a, b) => String(fnHora(a) || '').localeCompare(String(fnHora(b) || '')));
    return arr;
  };

  // 1) CUPONS pagos na(s) forma(s) — respeitando RECLASSIFICAÇÃO pelo ✎:
  // venda ajustada p/ outro grupo (ex.: frota) some daqui e aparece lá.
  const gruposNode0 = cfg.grupos || [tipo];
  let manuaisMesclados = false;
  if ((cfg.formas && cfg.formas.length) || (cfg.grupos && cfg.grupos.length)) {
    // LISTA ÚNICA (19/08 — pedido Ronan): cupom transmitido, item da fila e
    // lançamento manual entram na MESMA tabela, ordenados juntos. Cada tipo
    // leva um marcador (🧾 cupom · ⏳ fila · ✍ manual · 🧷 unificado).
    const d0 = (cache.porTurno || {})[turnoId] || {};
    const grupos = cfg.grupos || [tipo];
    const entradas = [];   // {val, hora, rows: [tr...], oficial: 1}

    // 1) cupons transmitidos — cupom EXCLUÍDO pelo ✖ sai da lista também (o
    // _apl só cobria caixa/receb; a venda ficava visível mesmo fora das somas)
    // cupom SUBSTITUÍDO pelo extrato (06/11/2026): só a parte de cartão/Pix sai (está nas linhas ext-); dinheiro/prazo/
    // frota/cheque do mesmo cupom continuam no balão da forma deles, igual à soma da tela
    const _subst = (a, g) => !!(a && a.excluido && a.extrato_lote && (g === 'cartao' || g === 'pix'));
    const vs = (rV.data || []).filter(v => String(v.status || '').toLowerCase() !== 'cancelada')
      .filter(v => { const a = ((window._fcConf || {})['venda:' + v.id] || {}).ajuste; return !(a && a.excluido && !a.extrato_lote); });
    const _pagFora = [];   // v197: pagamentos tirados do caixa (fora da lista e do painel; seção própria embaixo)
    vs.forEach(v => (v.pagamentos || []).forEach((p, iPag) => {
      const ajV = ((window._fcConf || {})['venda:' + v.id] || {}).ajuste;
      const gAj = (ajV && ajV.forma_nome) ? _fcGrupoNome(ajV.forma_nome, p.forma)
        : (p.nome ? _fcGrupoNome(p.nome, p.forma) : null);
      if (_subst(ajV, gAj || _fcGrupoForma(p.forma))) return;
      const pertence = gAj
        ? gruposNode0.includes(gAj)
        : (cfg.formas || []).includes(String(p.forma || '').padStart(2, '0'));
      if (!pertence) return;
      // valor que vale no caixa: o editado pelo ✎ (22/10/2026), senão o do cupom
      const vPag = _fcPagValor(v.pagamentos, p, iPag, ajV);
      const vEditado = Math.abs(vPag - Number(p.valor || 0)) > 0.004;
      if (_fcPagFora(v.pagamentos, iPag, ajV)) { _pagFora.push({ v, p, rot: _fcRotPag(p, ajV), obs: String(ajV.obs || '') }); return; }
      // rótulo NORMALIZADO ("Pix", nunca "PIX"): mesma régua da fila, senão o
      // Σ de totais divide a mesma forma em duas linhas (visto 19/08)
      const nomeBase = (ajV && ajV.forma_nome) || p.nome || _fcFormaNome(p.forma);
      if (!fBand({ forma_nome: nomeBase, forma: p.forma, bandeira: p.bandeira || '' }, _fcRotPag(p, ajV))) return;
      const rotF = _fcRotPag(p, ajV);
      const fr = gAj === 'frota' && p.frota && typeof p.frota === 'object' ? p.frota : null;
      const frotaAut = fr && fr.autorizacao && String(fr.autorizacao).trim() !== '0' ? String(fr.autorizacao).trim() : '';
      const frotaTxt = fr && (frotaAut || fr.placa) ? ` <span style="color:#7ea8d8;font-size:0.72rem">🚛 ${[frotaAut ? 'aut. ' + fcEsc(frotaAut) : '', fr.placa ? 'placa ' + fcEsc(fr.placa) : '', fr.km ? fcEsc(fr.km) + ' km' : ''].filter(Boolean).join(' · ')}</span>` : '';
      // ITENS do cupom na descrição (19/08 — pedido Ronan): "C" indica cupom e
      // o operador vê O QUE foi vendido, não só o número
      const its = v.itens || [];
      // nome fiscal feio ("ONU 3475,MISTURA DE ETANOL... - GASOLINA C") vira o
      // apelido depois do último " - "; sem hífen, cai fora só o prefixo ONU
      const amigavel = (s) => {
        s = String(s || '');
        if (/^ONU\s*\d/i.test(s)) {
          const i = s.lastIndexOf(' - ');
          return i > 0 ? s.slice(i + 3).trim() : s.replace(/^ONU\s*\d+\s*,?\s*/i, '').trim();
        }
        return s;
      };
      const descItens = its.map(it => amigavel(it.desc || it.cod)).filter(Boolean).join(' + ');
      const litrosCupom = its.filter(it => !_fcItemLoja(it))
        .reduce((s, it) => s + Number(it.qtd || 0), 0);
      // base = valor ORIGINAL do pagamento (o formulário mostra o editado por cima) + qual pagamento é (pag_idx)
      window._fcLancBase['venda:' + v.id] = { rotulo: 'Cupom ' + (v.numero ?? '') + (descItens ? ' — ' + descItens : ''), valor: p.valor, pag_idx: iPag,
        forma_nome: gAj === 'frota' ? 'Cartão Frota' : rotF,
        bandeira: gAj === 'frota' ? _fcOperadoraFrota((ajV && ajV.bandeira) || (p.frota && p.frota.operadora) || p.bandeira) : undefined };
      // CHEQUE (10/10/2026 — Florestal): o PDV grava os dados do cheque no pagamento
      const chq = p.cheque && typeof p.cheque === 'object' ? p.cheque : null;
      const chqTxt = chq ? ` <span style="color:#7ea8d8;font-size:0.72rem">🧾 cheque nº ${fcEsc(chq.numero || '?')}${chq.banco ? ' · bco ' + fcEsc(chq.banco) : ''}${chq.emitente ? ' · ' + fcEsc(chq.emitente) : ''}${chq.bom_para ? ' · bom p/ ' + fcEsc(String(chq.bom_para).slice(0, 10).split('-').reverse().join('/')) : ''}</span>` : '';
      entradas.push({ val: vPag, hora: v.data_venda, oficial: 1, rows: [
        _fcRow('venda', v.id, `<td class="fc-td" style="white-space:nowrap">${_fcDataHora(v.data_venda)}</td>
          <td class="fc-td"><b style="color:#7ab8f0">C</b> ${fcEsc(descItens) || 'Cupom'} <span style="color:#667;font-size:0.7rem">(cupom ${v.numero ?? ''})</span>${chqTxt}${frotaTxt}</td>
          <td class="fc-td">—</td>
          <td class="fc-td fc-r">${litrosCupom ? fcNum(litrosCupom, 2) + ' L' : '—'}</td>
          <td class="fc-td">${fcEsc(v.cliente_nome || _fcNomeCurto(v.vendedor || v.operador)) || '—'}</td>
          <td class="fc-td">${fcEsc(rotF) || '—'}</td>
          <td class="fc-td fc-r"${vEditado ? ` title="editado no fechamento — no cupom: R$ ${fcMoney(p.valor)}"` : ''}>${vEditado ? `<span style="color:#667;text-decoration:line-through;font-size:0.72rem">${fcMoney(p.valor)}</span> <b style="color:#f0b45c">${fcMoney(vPag)}</b>` : fcMoney(p.valor)}</td>`, `fcCupomResumo('${v.id}')`)] });
      if ((v.pagamentos || []).length > 1) {   // v197: o ✖ da linha tira SÓ este pagamento (antes levava o cupom inteiro, com o dinheiro)
        const eU = entradas[entradas.length - 1];
        eU.rows[0] = eU.rows[0].replace(`fcLancExcluirRef('venda','${v.id}')`, `fcPagExcluir('${v.id}',${iPag})`)
          .replace('title="Excluir lançamento"', 'title="Tirar do caixa só este pagamento (o resto do cupom continua)"');
      }
    }));

    // 2) fila de transmissão (agrupada por marca — recebimento unificado)
    // caixa espelhado do TecnoX: o recebimento vem do TecnoX e a fila do PDV do Octano (que rodava junto) NÃO soma na tela —
    // listar aqui fazia o balão passar da tela (06/11/2026, AC caixa 829: 12.897,64 × 9.987,39)
    const _filaConta = f => !d0.espelho_tecnox && grupos.includes(_fcGrupoNome(f.forma_nome, f.forma));
    const fsFila = (d0.fila_itens || []).filter(_filaConta).filter(f => fBand(f));
    const porMarca = {}; const ordemG = [];
    fsFila.forEach(f => {
      const k = (f.marca && String(f.marca)) || 'solo:' + f.id;
      if (!porMarca[k]) { porMarca[k] = []; ordemG.push(k); }
      porMarca[k].push(f);
    });
    const vfDe = (f) => Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
    const linhaDe = (f) => {
      window._fcLancBase['fila:' + f.id] = { rotulo: fcEsc(f.descricao) || 'Abastecimento', valor: f.valor, forma_nome: f.forma_nome, bandeira: f.bandeira };
      return _fcRow('fila', f.id, `<td class="fc-td" style="white-space:nowrap">${_fcDataHoraLocal(f.ocorrido_em || f.criado_em)}</td>
        <td class="fc-td">⏳ ${fcEsc(f.descricao) || '—'}</td>
        <td class="fc-td">${f.bico ?? '—'}</td>
        <td class="fc-td fc-r">${Number(f.litros || 0) ? fcNum(f.litros, 2) + ' L' : '—'}</td>
        <td class="fc-td">${fcEsc(_fcNomeCurto(f.vendedor)) || '—'}</td>
        <td class="fc-td">${fcEsc(_fcRotForma(f.forma_nome, f.forma, f.bandeira)) || '—'}</td>
        <td class="fc-td fc-r">${fcMoney(vfDe(f))}</td>`);
    };
    const linhaDetalhe = (f, k) => `<tr data-fcgrp="${k}" style="display:none;background:#0d1420;color:#9aa">
        <td class="fc-td"></td>
        <td class="fc-td" style="font-size:0.78rem">${_fcDataHoraLocal(f.ocorrido_em || f.criado_em)}</td>
        <td class="fc-td" style="font-size:0.78rem">↳ ${fcEsc(f.descricao) || '—'}</td>
        <td class="fc-td" style="font-size:0.78rem">${f.bico ?? '—'}</td>
        <td class="fc-td fc-r" style="font-size:0.78rem">${Number(f.litros || 0) ? fcNum(f.litros, 2) + ' L' : '—'}</td>
        <td class="fc-td" style="font-size:0.78rem">${fcEsc(_fcNomeCurto(f.vendedor)) || '—'}</td>
        <td class="fc-td" style="font-size:0.78rem">${fcEsc(_fcRotForma(f.forma_nome, f.forma, f.bandeira)) || '—'}</td>
        <td class="fc-td fc-r" style="font-size:0.78rem">${fcMoney(vfDe(f))}</td>
        <td class="fc-td" style="width:84px"></td></tr>`;
    ordemG.forEach(k => {
      const g = porMarca[k];
      if (g.length === 1) {
        entradas.push({ val: vfDe(g[0]), hora: g[0].ocorrido_em || g[0].criado_em, oficial: 1, rows: [linhaDe(g[0])] });
        return;
      }
      const f0 = g[0];
      const vG = g.reduce((s, f) => s + vfDe(f), 0);
      const lG = g.reduce((s, f) => s + Number(f.litros || 0), 0);
      window._fcLancBase['fila:' + f0.id] = { rotulo: `Recebimento unificado (${g.length} itens)`, valor: vG, forma_nome: f0.forma_nome, bandeira: f0.bandeira };
      let hdr = _fcRow('fila', f0.id, `<td class="fc-td" style="white-space:nowrap">${_fcDataHoraLocal(f0.ocorrido_em || f0.criado_em)}</td>
        <td class="fc-td">🧷 <b>Recebimento unificado</b> <button class="fc-btn mini" onclick="event.stopPropagation();fcGrpToggle('${fcEsc(k)}',this)" title="Ver os itens vinculados">▸ ${g.length} itens</button></td>
        <td class="fc-td">—</td>
        <td class="fc-td fc-r">${fcNum(lG, 2)} L</td>
        <td class="fc-td">${fcEsc(_fcNomeCurto(f0.vendedor)) || '—'}</td>
        <td class="fc-td">${fcEsc(_fcRotForma(f0.forma_nome, f0.forma, f0.bandeira)) || '—'}</td>
        <td class="fc-td fc-r"><b>${fcMoney(vG)}</b></td>`);
      hdr = hdr.replace(`fcLancExcluirRef('fila','${f0.id}')`,
                        `fcLancExcluirGrupo('${g.map(x => x.id).join(',')}')`);
      entradas.push({ val: vG, hora: f0.ocorrido_em || f0.criado_em, oficial: 1,
                      rows: [hdr].concat(g.map(f => linhaDetalhe(f, k))) });
    });

    // 3) lançamentos manuais deste grupo — na MESMA sequência
    // SÓ a seção onde foi lançado. Casar pelo grupo da FORMA trazia a despesa
    // paga em dinheiro para dentro do balão Dinheiro/Sangria (31/08).
    // + receita lançada em cartão/pix/cheque (11/10/2026): ela soma no campo da forma, então
    // aparece também no balão da forma (e segue no balão Receita, que é a origem dela).
    const _gRec = m => (m.secao === 'receita' ? _fcGrupoNome(m.forma_nome, '') : null);
    const _fcManDep = m => !!m.deposito && (m.secao === 'dinheiro' || m.secao === 'sangria');   // sangria à mão depositada
    const mans = (d0.manuais || []).filter(m => _fcManDep(m) ? tipo === 'deposito'
      : (m.secao === tipo || grupos.includes(m.secao)
        || (['cartao', 'pix', 'pix_cnpj', 'cheque', 'frota'].includes(_gRec(m)) && grupos.includes(_gRec(m)))));   // + pix_cnpj (v197)
    // frota lançada à mão: forma Crédito/Débito com a OPERADORA na bandeira → o rótulo é a operadora (igual ao cupom)
    const _rotMan = m => (m.secao === 'frota' || _gRec(m) === 'frota') ? _fcRotFrota(m.bandeira) : _fcRotForma(m.forma_nome, '', m.bandeira);
    mans.filter(m => fBand({ forma_nome: m.forma_nome, forma: '', bandeira: m.bandeira || '' }, _rotMan(m) || 'Manual')).forEach(m => {
      window._fcLancBase['manual:' + m.id] = { rotulo: 'Manual — ' + (m.descricao || m.forma_nome || ''), valor: m.valor, forma_nome: m.forma_nome, bandeira: m.bandeira, secao: m.secao };
      entradas.push({ val: Number(m.valor || 0), hora: m.recebido_em || '9999', oficial: 1, rows: [
        _fcRow('manual', m.id, `<td class="fc-td" style="white-space:nowrap">${m.recebido_em ? _fcDataHoraLocal(m.recebido_em) : '—'}</td>
          <td class="fc-td">✍ ${fcEsc(m.descricao) || 'manual'}${_fcManDep(m) ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 sangria depositada em ${fcEsc(m.deposito.conta_nome || 'conta')}${m.deposito.data ? ' · ' + fcEsc(String(m.deposito.data).split('-').reverse().join('/')) : ''}${_fcDepLote(m.deposito)}</span>` : ''}${m.conta_nome ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 Pix caiu em ${fcEsc(m.conta_nome)}</span>` : ''}${m.secao === 'prazo' ? (m.titulo_id ? ' <span style="color:#7ee2a0;font-size:0.72rem">📄 título no Faturar</span>' : ' <span style="color:#f0b45c;font-size:0.72rem" title="Lançado sem cliente do cadastro (ou antes de 29/10/2026): não está no Faturar">sem título no Faturar</span>') : ''}</td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">—</td>
          <td class="fc-td">${fcEsc(_rotMan(m)) || '—'}</td>
          <td class="fc-td fc-r">${fcMoney(m.valor)}</td>`)] });
    });
    manuaisMesclados = true;

    // 3b) TÍTULOS RECEBIDOS NESTA FORMA (06/11/2026, Ronan: "o número que aparece ali tem que ser sempre o resultado dos
    // recebimentos da tela cartão + pix"). A linha da tela soma o título pago fora do dinheiro (regra de 16/10) que não está
    // no extrato — sem ele aqui, tela e balão nunca batiam (Florestal 1226: 10.273,55 × 8.456,02). Com o caixa trocado pelo
    // extrato, o título que não achou a transação dele leva o aviso: ou o dinheiro caiu no banco (era Pix CNPJ), ou é a
    // mesma passada contada de novo.
    const _temExtrato = (d0.manuais || []).some(m => String(m.id || '').indexOf('ext-') === 0);
    const _titsNo = (d0.titulos_receb_lst || []).filter(f => grupos.includes(f.g));
    // TÍTULO PAGO NO CARTÃO FROTA soma na operadora (10/11/2026, Ronan: "não precisa ficar separado o que é recebimento de
    // título e o que é fitcard já que tudo é fitcard"): "Frota FitCard / Prime" → "FitCard / Prime", "Frota (outra)" → "Outra",
    // o mesmo rótulo da fila/cupom/manual (_fcRotFrota). Nos outros balões o "· título" fica (Cartão + Pix, regra de 06/11).
    const _rotTit = f => {
      const forma = String((f.x && f.x.forma) || '');
      if (f.g === 'frota') {
        let op = forma.replace(/^\s*frota\s*/i, '').trim();
        if (/^\(?outr[ao]s?\)?$/i.test(op)) op = 'Outra';
        return _fcRotFrota(op);
      }
      return (_fcRotForma(forma, '', '') || 'Título') + ' · título';
    };
    const _dataTit = f => {
      const s = String((f.x && (f.x.pago_em || f.x.data_recebimento || f.x.criado_em)) || '').slice(0, 10);
      return s ? s.split('-').reverse().slice(0, 2).join('/') : '—';
    };
    // ✎ no crédito (haver) gerado (06/11/2026, Ronan: "não estou corrigindo esse lançamento, tem que dar a opção de editar"):
    // abre o mesmo formulário do balão Haver crédito (forma, data, conta, valor, obs.) e volta para ESTE balão.
    // TÍTULOS RECEBIDOS JUNTOS (v196): as notas do mesmo pagamento (x._pag) viram UMA linha, com a soma e as notas dentro
    const _titPag = {};
    _titsNo.forEach(f => { const p = f.x && f.x._pag; if (p != null && !f.haver) (_titPag[p] = _titPag[p] || []).push(f); });
    Object.values(_titPag).forEach(g => g.sort((a, b) => Number(a.x.id) - Number(b.x.id)));
    const _titJunto = f => { const g = (f.x && f.x._pag != null && !f.haver) ? _titPag[f.x._pag] : null; return g && g.length > 1 ? g : null; };
    const _titVal = f => Number(f.dinheiro != null ? f.dinheiro : f.valor || 0);
    _titsNo.filter(f => fBand({ forma_nome: String((f.x && f.x.forma) || ''), forma: '', bandeira: '' }, _rotTit(f))).forEach(f => {
      const gPag = _titJunto(f);
      if (gPag) {
        if (gPag[0] !== f) return;                      // o pagamento entra uma vez, na primeira nota
        const cab = gPag[0].x, vG = Math.round(gPag.reduce((s, m) => s + _titVal(m), 0) * 100) / 100;
        const kG = 'tit-' + cab.id, idsG = gPag.map(m => String(m.x.id));
        const rotG = f.g === 'frota' ? _rotTit(f) : _fcRotForma(String(cab.forma || ''), '', '');
        const avisoG = (_temExtrato && (f.g === 'cartao' || f.g === 'pix'))
          ? ` <span style="color:#f59e0b;font-size:0.72rem" title="O caixa foi trocado pelo extrato da maquininha e nenhuma transação do extrato casa com este pagamento.">⚠ sem transação no extrato</span>` : '';
        const hdrG = _fcRow('titulo', String(cab.id), `<td class="fc-td" style="white-space:nowrap">${_dataTit(gPag[0])}</td>
          <td class="fc-td">📄 <b>Títulos recebidos juntos</b> <button class="fc-btn mini" onclick="event.stopPropagation();fcGrpToggle('${fcEsc(kG)}',this)" title="Um pagamento só quitou estas notas. Clique para ver cada uma">▸ ${gPag.length} notas</button>${avisoG}</td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">${fcEsc(cab.cliente_nome || cab.pessoa_nome || '') || '—'}</td>
          <td class="fc-td">${fcEsc(rotG) || '—'}</td>
          <td class="fc-td fc-r"><b>${fcMoney(vG)}</b></td>`, null,
          `<button class="fc-btn mini" title="Alterar o pagamento: a forma, a conta do Pix e a data valem para as ${gPag.length} notas (juros/desconto são por nota)" onclick="event.stopPropagation();fcTitEditarAbrir('${fcEsc(String(cab.id))}')">✎</button><button class="fc-btn mini" title="Tirar este pagamento do recebido: as ${gPag.length} notas saem daqui, o valor vira falta do caixa e as notas/faturas continuam baixadas" style="color:#f08080" onclick="event.stopPropagation();fcTitExcluirGrupo('${fcEsc(idsG.join(','))}')">✖</button>`);
        const detG = gPag.map(m => {
          const xm = m.x || {};
          const infM = (Number(xm.juros || 0) || Number(xm.desconto || 0))
            ? ' <span style="color:#8aa;font-size:0.72rem">(título ' + fcMoney(xm.valor) + (Number(xm.juros || 0) ? ' + juros ' + fcMoney(xm.juros) : '') + (Number(xm.desconto || 0) ? ' − desconto ' + fcMoney(xm.desconto) : '') + ')</span>' : '';
          return `<tr data-fcgrp="${fcEsc(kG)}" data-fctit="${fcEsc(String(xm.id))}" style="display:none;background:#0d1420;color:#9aa">
            <td class="fc-td"></td>
            <td class="fc-td" style="font-size:0.78rem">${_dataTit(m)}</td>
            <td class="fc-td" style="font-size:0.78rem">↳ Título recebido${infM}</td>
            <td class="fc-td" style="font-size:0.78rem">—</td><td class="fc-td fc-r" style="font-size:0.78rem">—</td>
            <td class="fc-td" style="font-size:0.78rem">${fcEsc(xm.cliente_nome || xm.pessoa_nome || '') || '—'}</td>
            <td class="fc-td" style="font-size:0.78rem">${fcEsc(rotG) || '—'}</td>
            <td class="fc-td fc-r" style="font-size:0.78rem">${fcMoney(_titVal(m))}</td>
            <td class="fc-td" style="width:84px;white-space:nowrap">${xm.id ? `<button class="fc-btn mini" title="Alterar esta nota (juros/desconto); a forma, a conta e a data valem para o pagamento inteiro" onclick="event.stopPropagation();fcTitEditarAbrir('${fcEsc(String(xm.id))}')">✎</button><button class="fc-btn mini" title="Tirar deste recebido só esta nota: o valor dela vira falta do caixa e a nota/fatura continua baixada" style="color:#f08080" onclick="event.stopPropagation();fcLancExcluirRef('titulo','${fcEsc(String(xm.id))}')">✖</button>` : ''}</td></tr>`;
        });
        entradas.push({ val: vG, hora: String(cab.data_recebimento || '9999'), oficial: 1, rows: [hdrG].concat(detG) });
        return;
      }
      const x = f.x || {};
      const quem = x.cliente_nome || x.pessoa_nome || '';
      const btnH = (f.haver && x.id)
        ? `<button class="fc-btn mini" title="Editar o crédito do cliente (forma, data, conta, valor)" onclick="event.stopPropagation();fcHaverForm('${x.id}')">✎</button>`
          + `<button class="fc-btn mini" title="Excluir o crédito (apaga do caixa e da conta do cliente)" style="color:#f08080" onclick="event.stopPropagation();fcHaverExcluir('${x.id}')">✖</button>`
        : '';
      const aviso = (_temExtrato && (f.g === 'cartao' || f.g === 'pix'))
        ? ` <span style="color:#f59e0b;font-size:0.72rem" title="O caixa foi trocado pelo extrato da maquininha e nenhuma transação do extrato casa com este título (nem sozinho, nem somado com os outros do mesmo cliente). Se o cliente pagou na maquininha, ele já está numa linha do extrato e conta 2×; se o Pix caiu direto no banco, a forma certa é Pix CNPJ.">⚠ sem transação no extrato</span>`
        : '';
      // líquido (10/11/2026): valor do título + juros − desconto = o que o cliente pagou nesta forma
      const vLiq = Number(f.dinheiro != null ? f.dinheiro : f.valor || 0);
      const tLiq = (Number(x.juros || 0) || Number(x.desconto || 0))
        ? ` title="Título ${fcMoney(x.valor)} + juros ${fcMoney(x.juros)} − desconto ${fcMoney(x.desconto)}"` : '';
      const tdsTit = `<td class="fc-td" style="white-space:nowrap">${_dataTit(f)}</td>
          <td class="fc-td">📄 ${f.haver ? 'Crédito (haver) gerado' : 'Título recebido'}${tLiq ? ' <span style="color:#8aa;font-size:0.72rem">(título ' + fcMoney(x.valor) + (Number(x.juros || 0) ? ' + juros ' + fcMoney(x.juros) : '') + (Number(x.desconto || 0) ? ' − desconto ' + fcMoney(x.desconto) : '') + ')</span>' : ''}${aviso}</td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">${fcEsc(quem) || '—'}</td>
          <td class="fc-td">${fcEsc(f.g === 'frota' ? _rotTit(f) : _fcRotForma(String(x.forma || ''), '', '')) || '—'}</td>
          <td class="fc-td fc-r"${tLiq}>${fcMoney(vLiq)}</td>`;
      // CONFERIR O TÍTULO (10/11/2026, Ronan — Cartão Frota do caixa 1230: "quando o recebimento é de título recebido ele não me
      // deixa conferir (deixar laranja)"): a linha do título entra na mesma régua das outras — ☑ marca, Espaço/F9/F10 conferem
      // (laranja), gravado em oct_fc_lancamentos com ref_tipo 'titulo' e ref_id = id do recebimento. Ações da linha (16/11/2026):
      // ✎ do recebimento e ✖ = TIRA DO RECEBIDO desta forma (vira falta do caixa; a nota/fatura continua baixada). Desfazer a
      // baixa (🗑, a nota/fatura volta para em aberto) é outra coisa e fica só no balão 💵 Títulos Recebidos.
      const rowTit = (!f.haver && x.id)
        ? _fcRow('titulo', String(x.id), tdsTit, null, `<button class="fc-btn mini" title="Alterar o recebimento (forma, conta do Pix, data, juros/desconto)" onclick="event.stopPropagation();fcTitEditarAbrir('${fcEsc(String(x.id))}')">✎</button><button class="fc-btn mini" title="Tirar deste recebido: o valor vira falta do caixa e a nota/fatura continua baixada" style="color:#f08080" onclick="event.stopPropagation();fcLancExcluirRef('titulo','${fcEsc(String(x.id))}')">✖</button>`)
        : `<tr><td class="fc-td"></td>${tdsTit}<td class="fc-td" style="width:84px;white-space:nowrap">${btnH}</td></tr>`;
      entradas.push({ val: vLiq, hora: String(x.data_recebimento || '9999'), oficial: 1, rows: [rowTit] });
    });

    // 4) NOTAS A PRAZO espelhadas do TecnoX. Nos postos que ainda operam por lá
    // a venda a prazo não gera cupom no Octano — a nota é o único registro, e
    // sem ela o balão ficava vazio embora o resumo somasse o valor.
    if (tipo === 'prazo') {
      (d0.np_itens || []).forEach(n => {
        if (selBand) return;   // v195: a nota espelhada não soma em linha nenhuma do painel
        const vN = Number(n.valor_original != null ? n.valor_original : n.valor || 0);
        if (!(vN > 0)) return;
        const cli = fcEsc(n.cliente_nome) || 'cliente não identificado';
        // _fcLancBase é o que o ✎ lê para abrir o formulário já preenchido.
        window._fcLancBase['np:' + n.id] = {
          rotulo: 'Nota a prazo — ' + (n.cliente_nome || ''), valor: vN,
          forma_nome: 'Nota a prazo', bandeira: null,
        };
        entradas.push({ val: vN, hora: n.registrado_em || '9999', oficial: 1, rows: [
          _fcRow('np', n.id, `<td class="fc-td" style="white-space:nowrap">${n.registrado_em ? _fcDataHoraLocal(n.registrado_em) : '—'}</td>
            <td class="fc-td">📄 Nota a prazo <span style="color:#6b7688;font-size:9px">(TecnoX)</span></td>
            <td class="fc-td">—</td>
            <td class="fc-td fc-r">—</td>
            <td class="fc-td">${cli}</td>
            <td class="fc-td">Nota a prazo</td>
            <td class="fc-td fc-r">${fcMoney(vN)}</td>`)] });
      });
    }

    _ordena(entradas, e => e.val, e => e.hora);
    const totalLista = entradas.reduce((s, e) => s + e.val, 0);
    listaN += entradas.length; listaTot += totalLista;
    secoes.push(stit(`Lançamentos do caixa (${entradas.length}) — 🧾 cupom · ⏳ fila · ✍ manual`));
    secoes.push(entradas.length
      ? tab(['', 'Data/Hora', 'Descrição', 'Bico', 'Litros', 'Vendedor/Cliente', 'Forma', 'Valor', ''],
            entradas.flatMap(e => e.rows),
            `<tr><td class="fc-td" colspan="7"><b>Total</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(totalLista)}</b></td></tr>`)
      : '<p style="padding:6px 8px;color:#777">Nenhum lançamento nesta forma neste caixa.</p>');

    // PAGAMENTOS TIRADOS DO CAIXA (v197): fora da lista e das somas; ficam à vista, com o ↩ para devolver
    if (_pagFora.length) {
      const totPF = _pagFora.reduce((sm, x) => sm + Number(x.p.valor || 0), 0);
      secoes.push(stit(`✖ Pagamentos tirados deste caixa (${_pagFora.length}) — não somam aqui; a venda e o cupom não mudam`));
      secoes.push(tab(['', 'Data/Hora', 'Descrição', '', '', 'Vendedor/Cliente', 'Forma', 'Valor', ''],
        _pagFora.map(x => {
          const idV = fcEsc(String(x.v.id));
          return `<tr data-fcpagfora="${idV}" style="opacity:.8"><td class="fc-td"></td>
          <td class="fc-td" style="white-space:nowrap">${_fcDataHora(x.v.data_venda)}</td>
          <td class="fc-td"><b style="color:#7ab8f0">C</b> cupom ${fcEsc(String(x.v.numero ?? ''))}${x.obs ? ` <span style="color:#f59e0b;font-size:0.72rem" title="${fcEsc(x.obs)}">${fcEsc(x.obs.length > 60 ? x.obs.slice(0, 60) + '…' : x.obs)}</span>` : ''}</td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">${fcEsc(x.v.cliente_nome || _fcNomeCurto(x.v.vendedor || x.v.operador)) || '—'}</td>
          <td class="fc-td">${fcEsc(x.rot) || '—'}</td>
          <td class="fc-td fc-r" style="text-decoration:line-through;color:#8aa">${fcMoney(x.p.valor)}</td>
          <td class="fc-td" style="width:84px;white-space:nowrap"><button class="fc-btn mini" title="Devolver: o pagamento volta a somar neste caixa" onclick="event.stopPropagation();fcPagVoltar('${idV}')">↩</button></td></tr>`;
        }),
        `<tr><td class="fc-td" colspan="7"><b>Fora do caixa</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(totPF)}</b></td></tr>`));
    }
    // TÍTULOS TIRADOS DESTE RECEBIDO (16/11/2026): fora da lista e das somas; ficam à vista, com o ↩ para devolver
    const _titsForaCx = (d0.titulos_fora_lst || []).filter(f => grupos.includes(f.g));
    if (_titsForaCx.length) {
      const totFora = _titsForaCx.reduce((sm, f) => sm + Number(f.dinheiro || 0), 0);
      secoes.push(stit(`✖ Títulos tirados deste recebido (${_titsForaCx.length}) — não somam aqui; o valor é falta do caixa até achar o pagamento`));
      secoes.push(tab(['', 'Data', 'Descrição', '', '', 'Cliente', 'Forma', 'Valor', ''],
        _titsForaCx.map(f => {
          const x = f.x || {}, idT = fcEsc(String(x.id));
          return `<tr data-fctitfora="${idT}" style="opacity:.8"><td class="fc-td"></td>
          <td class="fc-td" style="white-space:nowrap">${_dataTit(f)}</td>
          <td class="fc-td">📄 Título recebido <span style="color:#f59e0b;font-size:0.72rem">continua baixado no Faturar</span></td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">${fcEsc(x.cliente_nome || '') || '—'}</td>
          <td class="fc-td">${fcEsc(_fcRotForma(String(x.forma || ''), '', '')) || '—'}</td>
          <td class="fc-td fc-r" style="text-decoration:line-through;color:#8aa">${fcMoney(f.dinheiro)}</td>
          <td class="fc-td" style="width:84px;white-space:nowrap"><button class="fc-btn mini" title="Devolver: volta a somar nesta forma" onclick="event.stopPropagation();fcTitVoltarCaixa('${idT}')">↩</button><button class="fc-btn mini" title="Achou o pagamento? Corrija a forma: o título volta ao caixa na forma certa" onclick="event.stopPropagation();fcTitEditarAbrir('${idT}')">✎</button></td></tr>`;
        }),
        `<tr><td class="fc-td" colspan="7"><b>Fora do recebido</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(totFora)}</b></td></tr>`));
    }

    // TÍTULOS FORA DO EXTRATO (v186): caixa trocado pelo extrato — o título/crédito em cartão/Pix sem transação no extrato não
    // soma (Cartão + Pix = extrato). Fica à vista, com o ✎ para corrigir a forma (Pix que caiu no banco = Pix CNPJ).
    const _titsForaExt = (d0.titulos_fora_extrato_lst || []).filter(f => grupos.includes(f.g));
    if (_titsForaExt.length) {
      const totFE = _titsForaExt.reduce((sm, f) => sm + Number(f.dinheiro || 0), 0);
      secoes.push(stit(`🏦 Títulos fora do extrato (${_titsForaExt.length}) — não somam aqui: o caixa está igual ao extrato. A baixa não muda; o valor é diferença do caixa até achar o pagamento`));
      secoes.push(tab(['', 'Data', 'Descrição', '', '', 'Cliente', 'Forma', 'Valor', ''],
        _titsForaExt.map(f => {
          const x = f.x || {}, idT = fcEsc(String(x.id));
          const btnFE = !x.id ? '' : f.haver
            ? `<button class="fc-btn mini" title="Editar o crédito do cliente (forma, data, conta, valor)" onclick="event.stopPropagation();fcHaverForm('${idT}')">✎</button>`
            : `<button class="fc-btn mini" title="Achou o pagamento? Corrija a forma (Pix que caiu direto no banco = Pix CNPJ): o título passa a somar na forma certa" onclick="event.stopPropagation();fcTitEditarAbrir('${idT}')">✎</button>`;
          return `<tr data-fctitext="${idT}" style="opacity:.8"><td class="fc-td"></td>
          <td class="fc-td" style="white-space:nowrap">${_dataTit(f)}</td>
          <td class="fc-td">📄 ${f.haver ? 'Crédito (haver) gerado' : 'Título recebido'} <span style="color:#f59e0b;font-size:0.72rem">sem transação no extrato${f.haver ? '' : ' · continua baixado no Faturar'}</span></td>
          <td class="fc-td">—</td><td class="fc-td fc-r">—</td>
          <td class="fc-td">${fcEsc(x.cliente_nome || x.pessoa_nome || '') || '—'}</td>
          <td class="fc-td">${fcEsc(_fcRotForma(String(x.forma || ''), '', '')) || '—'}</td>
          <td class="fc-td fc-r" style="text-decoration:line-through;color:#8aa">${fcMoney(f.dinheiro)}</td>
          <td class="fc-td" style="width:84px;white-space:nowrap">${btnFE}</td></tr>`;
        }),
        `<tr><td class="fc-td" colspan="7"><b>Fora do extrato</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(totFE)}</b></td></tr>`));
    }

    // Σ TOTAIS POR FORMA — nó inteiro (fila + cupons + manuais), sem o filtro
    {
      const totais = {};
      const soma1 = (rot, v) => { (totais[rot] = totais[rot] || { n: 0, v: 0 }); totais[rot].n++; totais[rot].v += v; };
      (d0.fila_itens || []).filter(_filaConta)
        .forEach(f => { const p = _rotParte(f); soma1(p.forma + (p.band ? ' ' + p.band : ''), vfDe(f)); });
      vs.forEach(v => (v.pagamentos || []).forEach((p, iPag) => {
        const ajV = ((window._fcConf || {})['venda:' + v.id] || {}).ajuste;
        const gAj = (ajV && ajV.forma_nome) ? _fcGrupoNome(ajV.forma_nome, p.forma)
          : (p.nome ? _fcGrupoNome(p.nome, p.forma) : null);
        if (_subst(ajV, gAj || _fcGrupoForma(p.forma))) return;
        const pertence = gAj ? gruposNode0.includes(gAj)
          : (cfg.formas || []).includes(String(p.forma || '').padStart(2, '0'));
        if (pertence && !_fcPagFora(v.pagamentos, iPag, ajV)) soma1(_fcRotPag(p, ajV), _fcPagValor(v.pagamentos, p, iPag, ajV));   // v197: tirado não conta
      }));
      mans.forEach(m => soma1(_rotMan(m) || 'Manual', Number(m.valor || 0)));
      _titsNo.forEach(f => {   // títulos na forma (06/11/2026): TODOS = linha da tela; líquido (10/11/2026)
        const gP = _titJunto(f);   // pagamento de várias notas conta uma vez, com a soma (v196)
        if (gP && gP[0] !== f) return;
        soma1(_rotTit(f), gP ? Math.round(gP.reduce((s, m) => s + _titVal(m), 0) * 100) / 100 : _titVal(f));
      });
      const chavesT = Object.keys(totais).sort((a, b) => totais[b].v - totais[a].v);
      if (chavesT.length) {
        const totalGeral = chavesT.reduce((s, k) => s + totais[k].v, 0);
        const nGeral = chavesT.reduce((s, k) => s + totais[k].n, 0);
        // Σ como PAINEL LATERAL fixo (19/08 — modelo TecnoX "Totais por Forma pagto")
        // ATALHO (19/08): clicar numa forma FILTRA a lista por ela; TODOS limpa.
        window.__fcLadoTotais = `<div style="font-weight:700;color:#f97316;font-size:0.8rem;margin-bottom:6px;text-align:center">${tipo === 'frota' ? 'Totais por operadora' : 'Totais por Forma pagto'}</div>
          <table class="fc-grid" style="width:100%"><thead><tr><th>${tipo === 'frota' ? 'Operadora' : 'Forma'}</th><th style="text-align:right">Valor</th></tr></thead><tbody>
          ${chavesT.map(k => `<tr data-fcrot="${fcEsc(k)}" onclick="window._fcNodeForma='';window._fcNodeBand=this.getAttribute('data-fcrot');fcNodeDetalhe('${tipo}')"
              style="cursor:pointer${selBand === k ? ';background:#26324a' : ''}" title="Filtrar a lista por ${fcEsc(k)}">
            <td class="fc-td" style="font-size:0.78rem">${selBand === k ? '▶ ' : ''}${fcEsc(k)} <span style="color:#667;font-size:0.68rem">(${totais[k].n})</span></td>
            <td class="fc-td fc-r" style="font-size:0.78rem">${fcMoney(totais[k].v)}</td></tr>`).join('')}
          <tr onclick="window._fcNodeForma='';window._fcNodeBand='';fcNodeDetalhe('${tipo}')" style="background:#132015;cursor:pointer" title="Mostrar todas as formas">
            <td class="fc-td"><b>TODOS</b> <span style="color:#667;font-size:0.68rem">(${nGeral})</span></td>
            <td class="fc-td fc-r"><b style="color:#7ee2a0">${fcMoney(totalGeral)}</b></td></tr>
          </tbody></table>
          <p style="color:#556;font-size:0.66rem;margin-top:6px;text-align:center">clique numa ${tipo === 'frota' ? 'operadora' : 'forma'} pra filtrar a lista</p>`;
      } else { window.__fcLadoTotais = ''; }
    }
  }

  // 2) MOVIMENTOS DE CAIXA (sangria/suprimento/despesa/depósito/receita)
  if (cfg.caixa && cfg.caixa.length) {
    const _depDe = m => ((window._fcConf || {})['caixa:' + m.id] || {}).ajuste && ((window._fcConf || {})['caixa:' + m.id] || {}).ajuste.deposito;
    // sangria que virou depósito (🏦): some do balão de sangria e aparece no de Depósito em Conta
    let ms = (rC.data || []).filter(m => {
      const ehSangria = String(m.tipo || '').toLowerCase().includes('sangria');
      if (ehSangria && _depDe(m)) return tipo === 'deposito';
      return cfg.caixa.some(p => String(m.tipo || '').toLowerCase().includes(p));
    });
    // RECEITAS (05/11/2026, Ronan: "não precisa aparecer em receitas porque a informação já aparece em títulos recebidos"):
    // o "Recebimento de título/fatura — CLIENTE" que o PDV lança no caixa quando o título é pago em DINHEIRO (receber_titulo.js)
    // está em Títulos Recebidos; aqui sai — na mesma medida em que o painel tira da linha Receitas (receita_titulo).
    // Continua no esperado da gaveta (Conferência de Caixa — dinheiro), porque o dinheiro está lá.
    let recTitOcultos = 0;
    if (tipo === 'receita') {
      let resto = Number(((cache.porTurno || {})[turnoId] || {}).receita_titulo || 0) + 0.005;
      ms = ms.filter(m => {
        if (!/^recebimento de (t[ií]tulo|fatura)/i.test(String(m.descricao || ''))) return true;
        const v = Number(m.valor || 0);
        if (v <= resto) { resto -= v; recTitOcultos++; return false; }
        return true;
      });
    }
    // sangria automática do cofre (TecnoX) em turno com cofre lido pelo Octano: é o mesmo
    // depósito da lista de baixo — aparece, com o aviso, e não desconta do esperado
    const cofreNoContado = Number((((cache.porTurno || {})[turnoId]) || {}).receb_ext_cofre || 0) > 0.009;
    const linhas = ms.map(m => {
      window._fcLancBase['caixa:' + m.id] = { rotulo: fcEsc(m.tipo || 'Movimento'), valor: m.valor, forma_nome: m.forma };
      const dupCofre = cofreNoContado && String(m.tipo || '').toLowerCase().includes('sangria') && _fcEhSangriaCofreTecnox(m);
      const dep = _depDe(m);
      const depTxt = dep ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 sangria ${_fcHora(m.criado_em)} depositada em ${fcEsc(dep.conta_nome || 'conta')}${dep.data ? ' · ' + fcEsc(String(dep.data).split('-').reverse().join('/')) : ''}${_fcDepLote(dep)}</span>` : '';
      return _fcRow('caixa', m.id, `<td class="fc-td" style="white-space:nowrap">${_fcDataHora(m.criado_em)}</td>
        <td class="fc-td">${fcEsc(m.descricao) || (dep ? 'Depósito da sangria' : '—')}${depTxt}${dupCofre ? ' <span style="color:#f59e0b;font-size:0.72rem">— mesmo depósito do cofre (lista abaixo): não desconta de novo</span>' : ''}</td><td class="fc-td">${fcEsc(m.forma) || '—'}</td>
        <td class="fc-td fc-r">${fcMoney(m.valor)}</td>`);
    });
    const total = ms.reduce((s, m) => s + Number(m.valor || 0), 0);
    listaN += ms.length; listaTot += total;
    secoes.push(stit(`${tipo === 'dinheiro' ? 'Sangrias (valores retirados/depositados)' : cfg.titulo} — ${ms.length} lançamento(s)`));
    secoes.push(ms.length
      ? tab(['', 'Data/Hora', 'Descrição', 'Forma', 'Valor', ''], linhas,
            `<tr><td class="fc-td" colspan="4"><b>Total</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(total)}</b></td></tr>`)
      : '<p style="padding:6px 8px;color:#777">Nenhum lançamento neste caixa.</p>');
    if (recTitOcultos) secoes.push(`<p style="padding:4px 8px;color:#6b7688;font-size:0.74rem">Recebimento de título em dinheiro (${recTitOcultos}) não aparece aqui: está em <b>Títulos Recebidos</b>. O dinheiro dele entra na conferência da gaveta.</p>`);
  }

  // (18/08 — pedido Ronan) a lista de transações da MAQUININHA saiu deste
  // balão: o operador confere a FILA; a prova da maquininha vive nos painéis
  // "Conciliação bancária" e "Maquininha do turno" do fechamento. Mostrar as
  // duas listas juntas confundia (parecia dinheiro em dobro).

  // 4) DEPÓSITOS DO COFRE / SANGRIA AUTOMÁTICA (dinheiro) — o VALOR DEPOSITADO
  if (cfg.cofre || tipo === 'deposito') {
    // sangria do PDV (F7, espelhada em oct_recebimentos) que virou depósito (🏦 Gerar
    // depósito): sai daqui e aparece no balão Depósito em Conta
    const _depDeR = r => (((window._fcConf || {})['receb:' + r.id] || {}).ajuste || {}).deposito;
    const rs = (rR.data || []).filter(r => {
      const org = String(r.origem || '').toLowerCase();
      if (org.includes('sangria') && _depDeR(r)) return tipo === 'deposito';
      if (tipo === 'deposito') return false;
      return org.includes('cofre') || org.includes('sangria') || String(r.forma || '').toLowerCase().includes('dinheiro');
    });
    const linhas = rs.map(r => {
      window._fcLancBase['receb:' + r.id] = { rotulo: 'Depósito ' + (r.origem || 'cofre'), valor: r.valor, forma_nome: 'Dinheiro' };
      const dep = _depDeR(r);
      const depTxt = dep ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 sangria depositada em ${fcEsc(dep.conta_nome || 'conta')}${dep.data ? ' · ' + fcEsc(String(dep.data).split('-').reverse().join('/')) : ''}${_fcDepLote(dep)}</span>` : '';
      return _fcRow('receb', r.id, `<td class="fc-td" style="white-space:nowrap">${_fcDataHoraLocal(r.recebido_em)}</td>
        <td class="fc-td">${fcEsc(r.origem) || 'cofre'}${depTxt}${_foraDoTurno(r)}</td><td class="fc-td fc-r">${fcMoney(r.valor)}</td>`);
    });
    if (tipo === 'deposito' && !rs.length) { /* nenhuma sangria F7 depositada: sem seção */ } else {
    const total = rs.reduce((s, r) => s + Number(r.valor || 0), 0);
    listaN += rs.length; listaTot += total;
    secoes.push(stit(tipo === 'deposito' ? `Sangrias do PDV depositadas em conta — ${rs.length}` : `Depósitos (cofre/sangria) — ${rs.length}`));
    secoes.push(rs.length
      ? tab(['', 'Data/Hora', 'Origem', 'Valor', ''], linhas,
            `<tr><td class="fc-td" colspan="3"><b>Total depositado</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(total)}</b></td></tr>`)
      : '<p style="padding:6px 8px;color:#777">Nenhum depósito no período do turno.</p>');
    }
  }

  // LANÇAMENTOS MANUAIS desta seção (botão ➕ Incluir) — só quando NÃO foram
  // mesclados na lista única acima (19/08)
  if (!manuaisMesclados) {
    const gruposNode = cfg.grupos || [tipo];
    // sangria lançada à mão que virou depósito (16/10/2026): sai do Dinheiro/Sangria e aparece no Depósito em Conta
    const _manDepN = m => !!m.deposito && (m.secao === 'dinheiro' || m.secao === 'sangria');
    const mans = (((cache.porTurno || {})[turnoId] || {}).manuais || [])
      .filter(m => _manDepN(m) ? tipo === 'deposito' : (m.secao === tipo || gruposNode.includes(m.secao)));
    if (mans.length) {
      let totM = 0;
      const linM = mans.map(m => {
        totM += Number(m.valor || 0);
        window._fcLancBase['manual:' + m.id] = { rotulo: 'Manual — ' + (m.descricao || m.forma_nome || ''), valor: m.valor, forma_nome: m.forma_nome, bandeira: m.bandeira, secao: m.secao };
        const depN = m.deposito ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 ${_manDepN(m) ? 'sangria depositada' : 'depositado'} em ${fcEsc(m.deposito.conta_nome || 'conta')}${m.deposito.data ? ' · ' + fcEsc(String(m.deposito.data).split('-').reverse().join('/')) : ''}${_fcDepLote(m.deposito)}</span>` : '';
        const pixN = m.conta_nome ? ` <span style="color:#7ea8d8;font-size:0.72rem">🏦 Pix caiu em ${fcEsc(m.conta_nome)}</span>` : '';
        const negN = (Number(m.valor || 0) < 0 && _fcSecaoAceitaNegativo(m.secao)) ? ' <span style="color:#f0b45c;font-size:0.72rem">sangria negativa (ajuste): diminui o Dinheiro (sangria / cofre)</span>' : '';
        return _fcRow('manual', m.id, `<td class="fc-td" style="white-space:nowrap">${m.recebido_em ? _fcDataHoraLocal(m.recebido_em) : '✍ manual'}</td>
          <td class="fc-td">${fcEsc(m.descricao) || '—'}${negN}${depN}${pixN}</td>
          <td class="fc-td">${fcEsc(_fcRotForma(m.forma_nome, '', m.bandeira)) || '—'}</td>
          <td class="fc-td fc-r">${fcMoney(m.valor)}</td>`);
      });
      listaN += mans.length; listaTot += totM;
      secoes.push(stit(`✍ Lançamentos manuais (${mans.length})`));
      secoes.push(tab(['', 'Origem', 'Descrição', 'Forma', 'Valor', ''], linM,
        `<tr><td class="fc-td" colspan="4"><b>Total manual</b></td><td class="fc-td fc-r" colspan="2"><b>${fcMoney(totM)}</b></td></tr>`));
    }
  }

  // DINHEIRO: resumo do que o sistema registrou em espécie + de onde vêm os depósitos
  if (tipo === 'dinheiro') {
    const d0d = (cache.porTurno || {})[turnoId] || {};
    secoes.unshift(`<div style="padding:10px 12px;font-size:0.82rem;color:#cdd6e0;border-bottom:1px solid #2a2d3e">
      💵 Dinheiro recebido na pista (sistema): <b style="color:#7ee2a0">${fcMoney((d0d.rec || {}).dinheiro)}</b>
      <span style="color:#667;font-size:0.72rem;margin-left:8px">— o detalhe venda a venda fica em 📑 Cupons Fiscais; aqui entram os DEPÓSITOS (sangria/cofre). Depósito automático Brink's aparece quando a integração do cofre estiver ligada.</span>
    </div>`);
  }

  // filtros separados FORMA e BANDEIRA + ordenação (19/08 — pedido Ronan)
  if (cfg.filtroBandeira) {
    const d0b = (cache.porTurno || {})[turnoId] || {};
    const gruposNode = cfg.grupos || [tipo];
    const partes = (d0b.fila_itens || []).filter(f => gruposNode.includes(_fcGrupoNome(f.forma_nome, f.forma)))
      .map(f => _rotParte(f));
    const formas = [...new Set(partes.map(p => p.forma).filter(Boolean))].sort();
    // rótulo COMPLETO no seletor (19/08): "Débito Mastercard", "Pix"... — Pix e
    // Dinheiro não têm bandeira e apareciam num "(sem bandeira)" confuso.
    const bandas = [...new Set(partes.map(p => p.forma + (p.band ? ' ' + p.band : '')).filter(Boolean))].sort();
    window.__fcTopoFiltros = (`<div class="fc-filtros">
      <label>Forma:</label>
      <select class="fc-inp2" style="width:120px" onchange="window._fcNodeForma=this.value;fcNodeDetalhe('${tipo}')">
        <option value="">Todas</option>
        ${formas.map(b => `<option value="${fcEsc(b)}" ${selForma === b ? 'selected' : ''}>${fcEsc(b)}</option>`).join('')}
      </select>
      <label>Bandeira:</label>
      <select class="fc-inp2" style="width:140px" onchange="window._fcNodeBand=this.value;fcNodeDetalhe('${tipo}')">
        <option value="">Todas</option>
        ${bandas.map(b => `<option value="${fcEsc(b)}" ${selBand === b ? 'selected' : ''}>${fcEsc(b)}</option>`).join('')}
      </select>
      <label>Ordenar:</label>
      <select class="fc-inp2" style="width:130px" onchange="window._fcNodeOrd=this.value;fcNodeDetalhe('${tipo}')">
        <option value="valor_desc" ${ordem === 'valor_desc' ? 'selected' : ''}>Valor ↓ maior</option>
        <option value="valor_asc" ${ordem === 'valor_asc' ? 'selected' : ''}>Valor ↑ menor</option>
        <option value="hora" ${ordem === 'hora' ? 'selected' : ''}>Hora</option>
      </select>
      <span style="color:#667">☑ marca · ESPAÇO confere · ✎ altera · ✖ exclui</span></div>`);
  } else { window.__fcTopoFiltros = ''; }

  if (!secoes.length)
    secoes.push('<p style="padding:24px;color:#777">Sem lançamentos deste tipo neste caixa (o octano ainda não movimenta esta categoria).</p>');
  // barra de ações no topo + rodapé com contador/total (modelo TecnoX)
  fcModalNav(cfg.titulo, secoes.join(''), {
    topo: _fcToolbar(tipo === 'cartao'
      ? '<span class="fc-sep"></span><button class="fc-btn mini" style="border-color:#2a4a6a;color:#7ea8d8"'
        + ' title="Troca os lançamentos de cartão/Pix pelo que a maquininha reportou"'
        + ' onclick="fcExtratoSubstituir()">🏦 Substituir pelo extrato</button>'
        + (_fcPausaPagbank(window._fcTurnoAtual) ? '<span style="color:#f0b45c;font-size:0.74rem;margin-left:6px" title="O recebimento automático do PagBank está desligado neste posto: o extrato deste turno está incompleto">⚠ PagBank desligado desde ' + _fcPausaQuando(_fcPausaPagbank(window._fcTurnoAtual)) + ': extrato incompleto</span>' : '')
        + (_fcTemLoteExtrato() ? '<button class="fc-btn mini" style="border-color:#6a4a2a;color:#f0b45c" onclick="fcExtratoDesfazer()">↩ Desfazer substituição</button>' : '')
      : tipo === 'dinheiro'
      ? '<span class="fc-sep"></span><button class="fc-btn mini" style="border-color:#2a4a6a;color:#7ea8d8"'
        + ' title="A sangria marcada vira Depósito em Conta (pergunta em qual conta)"'
        + ' onclick="fcGerarDeposito()">🏦 Gerar depósito</button>'
      : tipo === 'deposito'
      ? '<span class="fc-sep"></span><button class="fc-btn mini" style="border-color:#6a4a2a;color:#f0b45c"'
        + ' title="Volta a sangria marcada para o balão Dinheiro / Sangria"'
        + ' onclick="fcDesfazerDeposito()">↩ Desfazer depósito</button>'
      : '') + (window.__fcTopoFiltros || ''),
    rodape: _fcRodape(listaN, listaTot),
    lado: window.__fcLadoTotais || '',
  });
  window.__fcTopoFiltros = '';
  window.__fcLadoTotais = '';
}

// nome amigável do cod_sefaz (p/ o modal de edição)
function _fcFormaNome(cod) {
  const m = { '01': 'Dinheiro', '02': 'Cheque', '03': 'Crédito', '04': 'Débito', '05': 'Nota a prazo', '17': 'Pix', '18': 'Pix', '19': 'Pix' };
  return m[String(cod || '').padStart(2, '0')] || String(cod || '');
}

// salva troco inicial/final editado direto no turno e recalcula tudo
async function fcTrocoSalvar(campo) {
  if (!podeOuAvisa('fcaixa.alterar_troco')) return;
  if (_fcTravado()) return;
  const val = parseFloat(document.getElementById('fc-troco-inp').value);
  if (isNaN(val) || val < 0) { alert('Valor inválido.'); return; }
  const { error } = await sb.from('oct_pdv_turnos').update({ [campo]: val }).eq('id', window._fcTurnoAtual);
  if (error) { alert('Erro ao salvar: ' + error.message); return; }
  _fcToast('✔ Alteração salva');
  await fcRecarregar(window._fcNodeAtual);
}

// PESSOA FISICA so'. Cadastro com CNPJ (ou razao social de empresa) marcado
// como funcionario por engano nao pode receber vale de diferenca de caixa --
// o Florestal tinha 5 fornecedores assim na lista.
function _fcEhGente(p) {
  const dig = String(p.documento || '').replace(/\D/g, '');
  if (dig.length === 14) return false;                       // CNPJ
  return !/\b(LTDA|S\.?A\.?|ME|EIRELI|EPP|MEI|INSTITUICAO|DISTRIBUIDORA|BANCO)\b/i
            .test(String(p.nome || ''));
}

// FUNCIONÁRIOS DO POSTO = os do cadastro dele E os COMPARTILHADOS com ele (30/10/2026, Ronan: "a luiza nonaka esta como
// funcionaria no seven, mas o nome dela não aparece para lançar falta ou sobra de caixa" — o cadastro dela é do Florestal,
// compartilhado com AC, SEVEN e Tijuco; a lista só olhava empresa_id e ignorava o compartilhamento, que a tela de Pessoas
// já considera). Mesma pessoa em dois cadastros (mesmo CPF): fica uma vez, a do próprio posto.
async function _fcFuncionariosDoPosto() {
  const eid = window._fcEmpresaId;
  const r = await sb.from('oct_pessoas').select('id,nome,documento,empresa_id')
    .or(`empresa_id.eq.${eid},compartilhado_com.cs.{${eid}}`).eq('ativo', true)
    .contains('classificacoes', ['funcionario']).order('nome');
  if (r.error) throw r.error;
  const vistos = new Map();
  (r.data || []).filter(_fcEhGente).forEach(p => {
    const k = String(p.documento || '').replace(/\D/g, '') || ('nome:' + String(p.nome || '').trim().toUpperCase());
    const ja = vistos.get(k);
    if (!ja || (ja.empresa_id !== eid && p.empresa_id === eid)) vistos.set(k, p);
  });
  return [...vistos.values()].sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
}

// lança a falta (vale: pessoa deve) ou sobra (haver) para o responsável escolhido
async function fcDifResponsavel(dif) {
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === window._fcTurnoAtual) || {};
  let pessoas = [];
  try {
    pessoas = await _fcFuncionariosDoPosto();   // do posto + compartilhados (30/10/2026)
  } catch (e) {}
  if (!pessoas.length) { alert('Nenhum funcionário ativo no cadastro de Pessoas.'); return; }
  fcModal('👷 Lançar diferença para o responsável', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0">
      <p style="color:#888;font-size:0.78rem;margin-bottom:10px">
        ${dif < 0 ? 'FALTA' : 'SOBRA'} de <b style="color:${dif < 0 ? '#f87171' : '#4ade80'}">${fcMoney(Math.abs(dif))}</b>
        do turno ${t.numero ?? ''} (${fcEsc(t.operador) || '—'}). ${dif < 0 ? 'Vira TÍTULO A FATURAR no nome dele — entra no Faturar para ser descontado.' : 'Só registra o responsável (sobra não vira título a receber).'}
      </p>
      <label style="display:block;color:#9aa;font-size:0.75rem">Responsável</label>
      <select id="fc-dif-pessoa" class="fc-inp2" style="width:100%;margin:4px 0 12px">
        ${pessoas.map(p => `<option value="${p.id}|${fcEsc(p.nome)}" ${String(p.nome).toLowerCase().includes(String(t.operador || '').toLowerCase()) && t.operador ? 'selected' : ''}>${fcEsc(p.nome)}</option>`).join('')}
      </select>
      <button class="fc-btn azul" style="width:100%" onclick="fcDifLancar(${dif})">✔ Confirmar lançamento</button>
    </div>`);
}

// Um título de diferença POR TURNO. Sem isto, cada clique no botão inseria de
// novo — em 24/08 o mesmo caixa gerou 3 títulos de R$ 58,23 para a mesma pessoa.
// A amarra é o turno_id (a coluna existe e não estava sendo preenchida).
async function _fcTituloDifExistente(turnoId) {
  try {
    const { data } = await sb.from('oct_pdv_notas_prazo')
      .select('id,valor,valor_original,cliente_id,cliente_nome,status,fatura_id')
      .eq('empresa_id', window._fcEmpresaId).eq('turno_id', turnoId)
      .eq('forma_nome', 'Diferença de caixa').limit(1);
    return (data || [])[0] || null;
  } catch (e) { return null; }
}

// TÍTULO DA FALTA ACOMPANHA O CAIXA (04/11/2026, Ronan: "as faturas não coincidem com as faltas registradas nos caixas"):
// reaberto e fechado de novo, o caixa mudava a falta mas o título ficava com o valor da 1ª vez — AC 840 cobrava 47,47 de
// uma falta de 98,31; 841 cobrava 35,23 de um caixa que fechou com sobra. Ao fechar/lançar, o título que já existe passa
// ao valor apurado agora, ou sai se não há mais falta — só enquanto livre no Faturar; senão avisa e o caixa não fecha.
async function _fcTituloDifSincronizar(turnoId, dif, pessoaId, pessoaNome) {
  const ja = await _fcTituloDifExistente(turnoId);
  if (!ja) return { ok: true, titulo: null };
  const alvo = dif <= -0.01 ? Math.round(Math.abs(dif) * 100) / 100 : 0;
  const antes = Number(ja.valor_original != null ? ja.valor_original : ja.valor || 0);
  const trocaPessoa = !!(alvo && pessoaId && pessoaId !== ja.cliente_id);
  if (Math.abs(antes - alvo) < 0.01 && !trocaPessoa) return { ok: true, titulo: ja };
  const agora = alvo ? 'falta de ' + fcMoney(alvo) : (dif >= 0.01 ? 'sobra de ' + fcMoney(dif) : 'nenhuma diferença');
  const lv = await _fcTituloManualLivre(ja.id);
  if (!lv.livre) return { ok: false, msg: 'O título da falta deste caixa (' + fcMoney(antes) + ', ' + ja.cliente_nome + ') ' + lv.motivo
    + ', e agora o caixa tem ' + agora + '.' + N2 + 'Acerte o título no Faturar antes de fechar o caixa.' };
  if (!alvo) {
    const { error } = await sb.from('oct_pdv_notas_prazo').delete().eq('id', ja.id).eq('status', 'aberto');
    if (error) return { ok: false, msg: 'Não consegui tirar o título da falta: ' + error.message };
    return { ok: true, titulo: null, aviso: 'O título de ' + fcMoney(antes) + ' de ' + ja.cliente_nome + ' saiu do Faturar (agora o caixa tem ' + agora + ').' };
  }
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId) || {};
  const nome = trocaPessoa ? pessoaNome : ja.cliente_nome;
  const upd = { valor: alvo, valor_original: alvo,
    observacao: 'Falta de caixa — turno ' + (t.numero != null ? t.numero : '') + ' (' + (_fcData(t.aberto_em) || '') + ') — responsável: ' + nome
      + ' — valor ajustado ao fechar o caixa de novo (' + new Date().toLocaleDateString('pt-BR') + '): ' + fcMoney(antes) + ' → ' + fcMoney(alvo) };
  if (trocaPessoa) { upd.cliente_id = pessoaId; upd.cliente_nome = pessoaNome; }
  const { error } = await sb.from('oct_pdv_notas_prazo').update(upd).eq('id', ja.id).eq('status', 'aberto').is('fatura_id', null);
  if (error) return { ok: false, msg: 'Não consegui acertar o título da falta: ' + error.message };
  return { ok: true, titulo: Object.assign({}, ja, upd),
    aviso: trocaPessoa && Math.abs(antes - alvo) < 0.01
      ? 'Título de ' + fcMoney(alvo) + ' passou de ' + ja.cliente_nome + ' para ' + nome + '.'
      : 'Título de ' + nome + ' acertado: ' + fcMoney(antes) + ' → ' + fcMoney(alvo) + (trocaPessoa ? ' (antes no nome de ' + ja.cliente_nome + ')' : '') + '.' };
}

async function fcDifLancar(dif) {
  if (!podeOuAvisa('fcaixa.lancar_diferenca')) return;
  const sel = document.getElementById('fc-dif-pessoa').value || '';
  const pid = sel.split('|')[0];
  const pnome = sel.split('|').slice(1).join('|');
  const cache = window._fcCache || {};
  const turnoId = window._fcTurnoAtual;
  const t = (cache.turnos || []).find(x => x.id === turnoId) || {};
  const rot = dif < 0 ? 'Falta' : 'Sobra';
  const quando = _fcData(t.aberto_em) || '';
  const obs = rot + ' de caixa — turno ' + (t.numero != null ? t.numero : '') + ' (' + quando + ')';

  // TÍTULO A FATURAR: a falta vira nota a prazo no nome do funcionário e é
  // cobrada/descontada pelo Faturar, junto com os demais títulos em aberto.
  // (Sobra não vira título a receber — ali o posto é que deve à pessoa.)
  let aviso = '';
  let ja = await _fcTituloDifExistente(turnoId);
  // CAIXA AINDA NÃO FECHADO (07/11/2026): o título só nasce no ✅ Fechar caixa — aqui fica só o responsável. Título livre
  // que já estava lá (lançado antes desta regra) sai do Faturar; faturado/recebido segue a regra de sempre (abaixo).
  const cxFechado = !!t.conferido_em;
  if (!cxFechado && ja && (await _fcTituloManualLivre(ja.id)).livre) {
    const r = await _fcTituloDifRecolher(turnoId, ja);
    if (!r.ok) { alert('Não consegui tirar o título da falta do Faturar: ' + r.msg); return; }
    ja = null;
  }
  // título de antes com outro valor, OUTRA PESSOA (05/11/2026) ou a falta virou sobra: acompanha o que foi lançado agora.
  // Era recusado ("exclua o título no Faturar e lance de novo") e o título ficava no nome errado. Título já faturado ou
  // recebido continua travado (_fcTituloDifSincronizar diz o motivo).
  const outraPessoa = !!(ja && pid && String(ja.cliente_id || '') !== String(pid));
  if (ja && (dif >= 0 || outraPessoa || Math.abs(Number(ja.valor_original != null ? ja.valor_original : ja.valor || 0) - Math.abs(dif)) >= 0.01)) {
    const s = await _fcTituloDifSincronizar(turnoId, dif, pid || null, pnome);
    if (!s.ok) { alert(s.msg); return; }
    aviso = s.aviso || '';
  }
  if (dif < 0 && !ja && cxFechado) {
    const { error } = await sb.from('oct_pdv_notas_prazo').insert({
      empresa_id: window._fcEmpresaId,
      turno_id: turnoId,
      cliente_id: pid || null,
      cliente_nome: pnome,
      valor: Math.round(Math.abs(dif) * 100) / 100,
      valor_original: Math.round(Math.abs(dif) * 100) / 100,
      forma_nome: 'Diferença de caixa',
      status: 'aberto',
      registrado_em: t.aberto_em || new Date().toISOString(),
      criado_em: new Date().toISOString(),
      observacao: obs + ' — responsável: ' + pnome,
    });
    if (error) { alert('Erro ao gerar o título: ' + error.message); return; }
  }

  // carimba o responsável no fechamento (aparece no quadro e no balão)
  const k = 'diferenca:' + turnoId;
  const cur = window._fcConf[k] = window._fcConf[k] || {};
  cur.ajuste = Object.assign({}, cur.ajuste, {
    responsavel: pnome, pessoa_id: pid || null,
    valor: Math.round(Math.abs(dif) * 100) / 100,
    tipo: dif < 0 ? 'falta' : 'sobra',
    titulo_gerado: dif < 0 && (cxFechado || !!ja),   // caixa aberto: o título nasce no ✅ Fechar caixa (07/11/2026)
  });
  await sb.from('oct_fc_lancamentos').upsert({
    empresa_id: window._fcEmpresaId, turno_id: turnoId,
    ref_tipo: 'diferenca', ref_id: turnoId, conferido: !!cur.conferido, ajuste: cur.ajuste,
  }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });

  await fcRecarregar();
  alert(rot + ' de ' + fcMoney(Math.abs(dif)) + ' lançada para ' + pnome + '.'
    + (aviso ? String.fromCharCode(10, 10) + '📄 ' + aviso
      : dif < 0 && (cxFechado || ja) ? String.fromCharCode(10, 10) + '📄 Gerou título a faturar no nome dele (Faturar › Notas/Títulos em Aberto).'
      : dif < 0 ? String.fromCharCode(10, 10) + '📄 O título vai para o Faturar (no nome dele) quando o caixa for fechado (✅ Fechar caixa).'
               : String.fromCharCode(10, 10) + 'Sobra: registrada como responsabilidade, sem título a receber.'));
  // quebra lancada: volta para a Diferenca de Caixa (v181) — 16/11/2026, Ronan: "após lançado ele fica parado na tela [do
  // formulário], gostaria que após o lançamento da quebra ele fosse automaticamente para a tela [Diferença de Caixa]". O
  // formulário "Lançar diferença para o responsável" ficava aberto por cima; agora o balão reabre já com o responsável.
  await fcNode('diferenca');
}
// EXCLUIR A FALTA/SOBRA LANÇADA (07/11/2026, Ronan: "não tem opção de excluir a falta de caixa" — Tijuco 193, falta de 10,00
// lançada para o Michael e o caixa agora com 8,00): o lançamento do responsável sai e o título dele, se livre, sai do Faturar.
// O caixa volta a mostrar a quebra sem dono (para fechar, lança de novo). Caixa FECHADO: reabra antes. Título já faturado ou
// recebido não sai daqui — acerte no Faturar primeiro.
async function fcDifExcluir() {
  if (!podeOuAvisa('fcaixa.lancar_diferenca')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual;
  const k = 'diferenca:' + turnoId;
  const aR = ((window._fcConf || {})[k] || {}).ajuste;
  const tit = await _fcTituloDifExistente(turnoId);
  if (!(aR && aR.responsavel) && !tit) { alert('Não há falta nem sobra lançada neste caixa.'); return; }
  const vTit = tit ? fcMoney(Number(tit.valor_original != null ? tit.valor_original : tit.valor || 0)) : '';
  if (tit) {
    const lv = await _fcTituloManualLivre(tit.id);
    if (!lv.livre) {
      alert('O título da falta deste caixa (' + vTit + ', ' + (tit.cliente_nome || '') + ') ' + lv.motivo + '.'
        + String.fromCharCode(10, 10) + 'Acerte no Faturar primeiro (exclua a fatura ou o recebimento) e depois exclua a falta aqui.');
      return;
    }
  }
  const tipo = (aR && aR.tipo) || 'falta';
  const quem = (aR && aR.responsavel) || (tit && tit.cliente_nome) || '';
  const L = String.fromCharCode(10);
  if (!confirm('Excluir a ' + tipo + ' de ' + fcMoney((aR && aR.valor) || (tit && tit.valor) || 0) + ' lançada para ' + quem + '?'
    + (tit ? L + L + 'O título de ' + vTit + ' sai do Faturar.' : '')
    + L + L + 'O caixa volta a mostrar a diferença sem responsável — para fechar, lance de novo.')) return;
  if (tit) {
    const r = await sb.from('oct_pdv_notas_prazo').delete().eq('id', tit.id).eq('status', 'aberto').is('fatura_id', null).select('id');
    if (r.error || !(r.data || []).length) {
      alert('Não consegui tirar o título do Faturar: ' + (r.error ? r.error.message : 'ele mudou (entrou numa fatura ou foi recebido)') + '. Nada foi alterado.');
      return;
    }
  }
  const { error } = await sb.from('oct_fc_lancamentos').upsert({
    empresa_id: window._fcEmpresaId, turno_id: turnoId,
    ref_tipo: 'diferenca', ref_id: turnoId, conferido: false, ajuste: null,
  }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  if (error) { alert((tit ? 'O título saiu do Faturar, mas o lançamento' : 'O lançamento') + ' não foi apagado: ' + error.message); return; }
  window._fcConf = window._fcConf || {};
  window._fcConf[k] = { conferido: false, ajuste: null };
  _fcToast((tipo === 'sobra' ? 'Sobra' : 'Falta') + ' excluída' + (tit ? ' — título saiu do Faturar' : ''));
  await fcRecarregar('diferenca');
}

// ---------- Nós de MOVIMENTAÇÃO (vales, recebimentos externos, ledger) ----------
const _VALE_ROT = {
  credito_adiantado: 'Crédito adiantado', troco_pendente: 'Troco pendente',
  vale_funcionario: 'Vale funcionário', consumo: 'Consumo', liquidacao: 'Liquidação',
};
function fcNodeMov(tipo) {
  const turnoId = window._fcTurnoAtual;
  const cache = window._fcCache || {};
  const d = (cache.porTurno || {})[turnoId] || {};

  if (tipo === 'titulos') {
    const ts = d.titulos_lst || [];
    const linhas = ts.map(x => {
      const tds = `<td class="fc-td">${_fcData(x.data_recebimento)}</td>
      <td class="fc-td">${fcEsc(x.cliente_nome) || '—'}</td>
      <td class="fc-td">${fcEsc(x.forma) || '—'}${x._na_frota ? ' <span style="color:#7ea8d8;font-size:0.72rem" title="Casou com um lançamento manual do balão Cartão Frota: o valor já está lá e não soma de novo">✓ já no Cartão Frota</span>' : ''}${x._fora_caixa ? ' <span style="color:#f59e0b;font-size:0.72rem" title="Tirado do recebido desta forma neste caixa (✖): o título continua baixado e o valor entra como falta até achar o pagamento. ✎ corrige a forma; ↩ devolve.">✖ fora do recebido — falta do caixa</span>' : ''}${x._no_extrato ? ' <span style="color:#7ea8d8;font-size:0.72rem" title="Caixa trocado pelo extrato da maquininha: este título casou com uma transação do extrato, o valor já está no Cartão + Pix e não soma de novo">✓ já no extrato</span>' : ''}${x._fora_extrato ? ' <span style="color:#f59e0b;font-size:0.72rem" title="Caixa trocado pelo extrato da maquininha: nenhuma transação do extrato casa com este título, então ele não soma no Cartão + Pix (que fica igual ao extrato). O título continua baixado; o valor é diferença do caixa até achar o pagamento. Se o Pix caiu direto no banco, ✎ e troque a forma para Pix CNPJ.">🏦 sem transação no extrato — não soma no Cartão + Pix</span>' : ''}</td>
      <td class="fc-td fc-r" style="color:#8aa">${fcMoney(x.valor)}</td>
      <td class="fc-td fc-r">${(Number(x.juros || 0) || Number(x.desconto || 0)) ? '+' + fcMoney(x.juros) + ' / -' + fcMoney(x.desconto) : '—'}</td>
      <td class="fc-td fc-r"><b>${fcMoney(_fcTitLiq(x))}</b></td>`;
      const lixo = x.id ? `<button class="fc-btn mini" title="Alterar o recebimento (forma, conta do Pix, data, juros/desconto)" onclick="event.stopPropagation();fcTitEditarAbrir('${fcEsc(String(x.id))}')">✎</button>${x._fora_caixa ? `<button class="fc-btn mini" title="Devolver ao recebido da forma (desfaz o ✖)" onclick="event.stopPropagation();fcTitVoltarCaixa('${fcEsc(String(x.id))}')">↩</button>` : ''}<button class="fc-btn mini" title="Excluir este recebimento (o título/fatura volta para em aberto)" style="color:#f87171" onclick="event.stopPropagation();fcTitExcluirAbrir('${fcEsc(String(x.id))}')">🗑</button>` : '';
      // conferência da linha (10/11/2026): a mesma do balão da forma — ☑ marca, Espaço/F9/F10 conferem (laranja), ref_tipo 'titulo'
      return x.id ? _fcRow('titulo', String(x.id), tds, null, lixo) : `<tr><td class="fc-td"></td>${tds}<td class="fc-td">${lixo}</td></tr>`;
    });
    // RECEBIDO = líquido (10/11/2026, Ronan: "o desconto não está sendo subtraído no valor final"): valor do título + juros
    // − desconto, o que o cliente pagou — é esse número que soma em Títulos Recebidos e na linha da forma.
    const tot = ts.reduce((s, x) => s + _fcTitLiq(x), 0);
    const totTit = ts.reduce((s, x) => s + Number(x.valor || 0), 0);
    const totJ = ts.reduce((s, x) => s + Number(x.juros || 0), 0), totD = ts.reduce((s, x) => s + Number(x.desconto || 0), 0);
    const btnBuscar = `<div style="padding:8px 10px">
        <button class="fc-btn azul" onclick="fcTitBuscar()">🔎 Buscar notas a prazo em aberto</button>
      </div>`;
    return fcModalNav('💵 Títulos Recebidos (baixa de a-prazo)', ts.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Clientes que pagaram nota a prazo antiga neste turno. Entra no lado Vendas/Saídas do fechamento.</p>
         ${btnBuscar}
         <table class="fc-grid"><thead><tr><th></th><th>Data</th><th>Cliente</th><th>Forma</th><th title="Valor que baixou do título no Faturar">Título</th><th>Juros/Desc.</th><th title="O que o cliente pagou: título + juros − desconto">Recebido</th><th></th></tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="4"><b>Total</b></td><td class="fc-td fc-r" style="color:#8aa">${fcMoney(totTit)}</td><td class="fc-td fc-r">${(totJ || totD) ? '+' + fcMoney(totJ) + ' / -' + fcMoney(totD) : '—'}</td><td class="fc-td fc-r"><b>${fcMoney(tot)}</b></td><td></td></tr></tbody></table>
         <p style="padding:6px 10px;color:#777;font-size:0.74rem">🗑 exclui um recebimento lançado por engano: a nota/fatura volta para em aberto (motivo obrigatório).</p>
         <p style="padding:0 10px 6px;color:#777;font-size:0.74rem">Título baixado, mas o pagamento não está na forma? No balão da forma (Pix CNPJ, Cartão, Frota…) o <b>✖</b> da linha tira só do recebido: vira falta do caixa e a nota/fatura continua baixada. Achou o pagamento: <b>✎</b> corrige a forma. <b>↩</b> devolve.</p>
         <p style="padding:0 10px 6px;color:#777;font-size:0.74rem">Recebido = título + juros − desconto: é o que entrou no caixa e o que soma em Títulos Recebidos e na linha da forma.</p>
         <p style="padding:0 10px 6px;color:#777;font-size:0.74rem">☑ marca · <b>Espaço</b> confere a linha (fica laranja) · F9 confere todas · F10 desconfere.</p>`
      : `<p style="padding:16px 10px 4px;color:#777">Nenhum título recebido neste caixa.</p>${btnBuscar}`);
  }

  if (tipo === 'vale_haver' || tipo === 'vale_motorista' || tipo === 'vales') {
    let vs = d.vales_lst || [];
    // Vale Haver (20/10/2026): o balão do lado dos Recebimentos mostra o que foi ABASTECIDO com o crédito (consumo);
    // o crédito gerado no turno aparece embaixo, separado (é a origem, não o pagamento)
    if (tipo === 'vale_haver') vs = vs.filter(v => v.tipo === 'consumo');
    else if (tipo === 'vale_motorista') vs = vs.filter(v => Number(v.valor || 0) < 0);
    const vh = tipo === 'vale_haver';
    // ✎ / ✖ no Vale Haver (09/11/2026): o lançado no retaguarda edita tudo e pode ser excluído; o do PDV veio do cupom
    // pago com "Crédito do cliente" — o valor é o do cupom (é ele que soma na linha), então só troca cliente/obs.
    const acoes = v => !vh ? '' : `<td class="fc-td" style="white-space:nowrap">
        <button class="fc-btn2" onclick="fcValeHaverForm('${v.id}')" title="${v.origem === 'pdv' ? 'Trocar o cliente ou a observação (o valor é o do cupom)' : 'Editar cliente, valor ou observação'}">✎</button>
        ${v.origem === 'pdv'
          ? `<span title="Veio do cupom${_fcNumNfce(v.nfce_chave) ? ' NFC-e ' + _fcNumNfce(v.nfce_chave) : ''} pago com Crédito do cliente. Para desfazer, cancele o cupom ou troque a forma de pagamento dele." style="color:#667;cursor:help">🔒</span>`
          : `<button class="fc-btn2" style="color:#f08080" onclick="fcValeHaverExcluir('${v.id}')" title="Excluir (sai do caixa e devolve o valor ao crédito do cliente)">✖</button>`}</td>`;
    const linhas = vs.map(v => {
      const val = Number(v.valor || 0);
      return `<tr><td class="fc-td">${vh ? _fcDataHoraLocal(v.criado_em) : _fcHoraLocal(v.criado_em)}</td>
        <td class="fc-td">${fcEsc(v.pessoa_nome) || '—'}</td>
        <td class="fc-td">${_VALE_ROT[v.tipo] || fcEsc(v.tipo) || '—'}${vh ? (v.origem === 'pdv' ? ' <span style="color:#667;font-size:0.72rem">(PDV)</span>' : ' <span style="color:#7ea8d8;font-size:0.72rem">(retaguarda)</span>') : ''}</td>
        <td class="fc-td">${fcEsc(v.descricao) || ''}</td>
        <td class="fc-td">${fcEsc(v.operador) || '—'}</td>
        <td class="fc-td fc-r" style="color:${val >= 0 ? '#7ee2a0' : '#f0b45c'}">${fcMoney(val)}</td>${acoes(v)}</tr>`;
    });
    const tot = vs.reduce((s, v) => s + Number(v.valor || 0), 0);
    const gerados = vh ? (d.vales_lst || []).filter(v => Number(v.valor || 0) > 0) : [];
    const extraGer = gerados.length ? `<p style="padding:10px 10px 4px;color:#9aa;font-size:0.78rem">Crédito lançado neste turno (está em Haver crédito, à esquerda): ${gerados.map(v => `${fcEsc(v.pessoa_nome)} ${fcMoney(v.valor)} (${v.forma ? fcEsc(v.forma) : _fcHaverIndep(v) ? 'independente' : 'sem forma'})`).join(' · ')}</p>` : '';
    const btnVh = vh ? `<button class="fc-btn2" style="margin:10px;border-color:#2a5a3a;color:#7be0a0" onclick="fcValeHaverForm('')">➕ Lançar Vale Haver (abastecido com o crédito)</button>` : '';
    const tit = vh ? '🤝 Vale Haver — abastecido com o crédito do cliente' : tipo === 'vale_motorista' ? '👷 Vale / Consumo (a pessoa deve)' : '📒 Vales do caixa';
    return fcModalNav(tit, vs.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">${vh
          ? 'O que o cliente abasteceu pagando com o crédito dele. Soma em Vale Haver (é o pagamento da venda) e sai do saldo de crédito do cliente.'
          : 'Conta corrente das pessoas neste turno. Positivo = haver do cliente (posto deve); negativo = vale a descontar (pessoa deve).'}</p>
         <table class="fc-grid"><thead><tr><th>${vh ? 'Data' : 'Hora'}</th><th>Pessoa</th><th>Tipo</th><th>Obs.</th><th>Operador</th><th>Valor</th>${vh ? '<th></th>' : ''}</tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="5"><b>${vh ? 'Total abastecido com crédito' : 'Saldo do turno'}</b></td><td class="fc-td fc-r"><b>${fcMoney(vh ? Math.abs(tot) : tot)}</b></td>${vh ? '<td></td>' : ''}</tr></tbody></table>${btnVh}${extraGer}`
      : `<p style="padding:24px;color:#777">Nenhum vale/haver neste caixa.</p>${btnVh}${extraGer}`);
  }

  if (tipo === 'receb_ext') {
    const rs = d.receb_ext || [];
    const linhas = rs.map(r => `<tr><td class="fc-td">${_fcHoraLocal(r.recebido_em)}</td>
      <td class="fc-td">${fcEsc(r.origem) || '—'}</td>
      <td class="fc-td">${fcEsc(r.forma) || '—'}${r.bandeira ? ' ' + fcEsc(r.bandeira) : ''}</td>
      <td class="fc-td">${r.parcelas ? fcEsc(r.parcelas) + 'x' : ''}</td>
      <td class="fc-td">${r.conciliado ? '✓' : '—'}</td>
      <td class="fc-td fc-r">${fcMoney(r.valor)}</td></tr>`);
    const tot = rs.reduce((s, r) => s + Number(r.valor || 0), 0);
    return fcModalNav('💳 Recebimentos (maquininha / cofre / Pix)', rs.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Tudo que entrou pela maquininha, cofre e Pix no período do turno (EDI/cofre). Já casa com os cupons/fila — aqui é a conferência bruta, casado ou não.</p>
         <div style="display:flex;gap:14px;padding:4px 10px;color:#9fb0c4;font-size:0.78rem">
           <span>Cartão: <b>${fcMoney(d.receb_ext_cartao)}</b></span>
           <span>Pix: <b>${fcMoney(d.receb_ext_pix)}</b></span>
           <span>Cofre/dinheiro: <b>${fcMoney(d.receb_ext_cofre)}</b></span></div>
         <table class="fc-grid"><thead><tr><th>Hora</th><th>Origem</th><th>Forma</th><th>Parc.</th><th>Casado</th><th>Valor</th></tr></thead>
         <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="5"><b>Total</b></td><td class="fc-td fc-r"><b>${fcMoney(tot)}</b></td></tr></tbody></table>`
      : '<p style="padding:24px;color:#777">Nenhum recebimento de maquininha/cofre no período.</p>');
  }

  // MOVIMENTAÇÃO COMPLETA — ledger único de tudo do turno, em ordem de horário
  if (tipo === 'movimentacao') {
    const ev = [];
    (d.sangrias_lst || []).forEach(s => ev.push([s.recebido_em, '💰 Sangria', 'retirada de dinheiro', -Number(s.valor || 0)]));
    (d.receb_ext || []).forEach(r => ev.push([r.recebido_em, '💳 Recebimento', (r.origem || '') + ' ' + (r.forma || ''), Number(r.valor || 0)]));
    (d.vales_lst || []).forEach(v => ev.push([v.criado_em, (Number(v.valor || 0) >= 0 ? '🤝 Haver' : '👷 Vale'), (v.pessoa_nome || '') + ' · ' + (_VALE_ROT[v.tipo] || v.tipo || ''), Number(v.valor || 0)]));
    (d.fila_itens || []).forEach(f => ev.push([f.atualizado_em, '⏳ Fila NFC-e', (f.descricao || '') + ' (bico ' + (f.bico ?? '?') + ')', Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0)]));
    ev.sort((a, b) => String(a[0] || '').localeCompare(String(b[0] || '')));
    const linhas = ev.map(e => `<tr><td class="fc-td">${_fcHora(e[0])}</td>
      <td class="fc-td">${e[1]}</td><td class="fc-td">${fcEsc(e[2])}</td>
      <td class="fc-td fc-r" style="color:${e[3] >= 0 ? '#7ee2a0' : '#f0b45c'}">${fcMoney(e[3])}</td></tr>`);
    return fcModalNav('🧾 Movimentação completa do turno', ev.length
      ? `<p style="padding:8px 10px;color:#888;font-size:0.78rem">Todo movimento do PDV neste turno, em ordem de horário: sangrias, recebimentos de maquininha/cofre, vales/haver e a fila de NFC-e. Vendas fiscais estão em "Cupons Fiscais".</p>
         <table class="fc-grid"><thead><tr><th>Hora</th><th>Movimento</th><th>Detalhe</th><th>Valor</th></tr></thead>
         <tbody>${linhas.join('')}</tbody></table>`
      : '<p style="padding:24px;color:#777">Sem movimentação registrada além dos cupons neste turno.</p>');
  }
}



// ---------- BAIXA DE NOTA A PRAZO (31/08) ----------
// A tela de Titulos Recebidos so' mostrava o que JA' tinha sido baixado; nao
// havia como ACHAR a nota em aberto para dar baixa. O Florestal tem 607 notas
// abertas, R$ 119.478,53 -- e o unico caminho era saber o numero de cor.
let _fcTitAbertas = [];
let _fcTitTotal = 0;     // quantas ha' no banco (nao so' as que couberam na tela)
let _fcTitFiltro = '';
let _fcTitSit = 'aberto';   // aberto | pago | todos
let _fcTitTimer = null;

// O FILTRO VAI AO BANCO. A primeira versao baixava 400 notas e peneirava no
// navegador -- so' que 400 com `registrado_em` CRESCENTE sao as mais ANTIGAS:
// iam de 01/02/2025 a 17/08/2026 e deixavam 208 notas de fora, justamente as
// recentes, que sao as que o operador procura ao conferir o caixa do dia.
function _fcTitSitMudou(v) {
  _fcTitSit = v || 'aberto';
  fcTitBuscar(_fcTitFiltro);
}

function _fcTitDigitou(v) {
  _fcTitFiltro = v;
  clearTimeout(_fcTitTimer);
  _fcTitTimer = setTimeout(function () { fcTitBuscar(v); }, 350);
}

async function fcTitBuscar(filtro) {
  if (_fcTravado()) return;
  const f = String(filtro == null ? _fcTitFiltro : filtro).trim();
  _fcTitFiltro = f;
  if (!document.getElementById('fctit-busca')) _fcTitCasca();
  const st = document.getElementById('fctit-status');
  if (st) st.textContent = 'procurando...';
  try {
    let q = sb.from('oct_pdv_notas_prazo')
      .select('id,cliente_id,cliente_nome,valor,valor_original,vencimento,registrado_em,' +
              'numero_nfe,observacao,status,pago_em', { count: 'exact' })
      .eq('empresa_id', window._fcEmpresaId);
    // 'pago' inclui o que o espelho do TecnoX ja' baixou (valor 0). Sem isso a
    // nota parecia nao existir no Octano.
    if (_fcTitSit !== 'todos') q = q.eq('status', _fcTitSit);
    if (f) {
      // limpa o que o PostgREST leria como sintaxe do filtro (a virgula fecha o or)
      const t = f.replace(/[,()*%"']/g, ' ').trim();
      if (t) q = q.or('cliente_nome.ilike.*' + t + '*,numero_nfe.ilike.*' + t + '*');
    }
    const { data, error, count } = await q
      .order('registrado_em', { ascending: false }).limit(300);
    if (error) throw error;
    _fcTitAbertas = data || [];
    _fcTitTotal = (count == null) ? _fcTitAbertas.length : count;
  } catch (e) {
    _fcTitAbertas = []; _fcTitTotal = 0;
    const el = document.getElementById('fctit-lista');
    if (el) el.innerHTML = '<p style="padding:16px;color:#f87171">Erro: '
      + fcEsc(String(e.message || e)) + '</p>';
    if (st) st.textContent = '';
    return;
  }
  _fcTitRender();
}

// a CASCA e' montada UMA vez: redesenhar o modal inteiro a cada tecla tirava o
// foco do campo e comia caracteres.
function _fcTitCasca() {
  fcModal('\uD83D\uDD0E Notas a prazo em aberto',
    '<div style="padding:10px 12px">'
    + '<input id="fctit-busca" placeholder="cliente ou n\u00ba da nota \u2014 procura em TODAS as notas em aberto"'
    + ' class="fc-inp2 lg" style="width:100%" oninput="_fcTitDigitou(this.value)" value="'
    + fcEsc(_fcTitFiltro || '') + '">'
    + '<div style="margin:8px 0 0;display:flex;gap:6px;align-items:center">'
    + '<label style="color:#9aa;font-size:0.75rem">Situa\u00e7\u00e3o</label>'
    + '<select id="fctit-sit" class="fc-inp2" style="width:210px" onchange="_fcTitSitMudou(this.value)">'
    + [['aberto', 'Em aberto'], ['pago', 'J\u00e1 baixadas'], ['todos', 'Todas']]
        .map(function (o) {
          return '<option value="' + o[0] + '"' + (_fcTitSit === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('')
    + '</select></div>'
    + '<p id="fctit-status" style="color:#888;font-size:0.75rem;margin:6px 0 0"></p></div>'
    + '<div id="fctit-lista" style="max-height:340px;overflow:auto"></div>'
    + '<div id="fctit-soma" style="padding:8px 12px;background:#0f1520;border-top:1px solid #2a3a4a;'
    + 'font-size:0.85rem;color:#b8c4d0">nenhuma nota selecionada</div>'
    + '<div style="padding:12px;border-top:1px solid #2a2d3e;display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">'
    + '<div><label style="display:block;color:#9aa;font-size:0.75rem">Forma</label>'
    + '<select id="fctit-forma" class="fc-inp2" style="width:150px">'
    // PIX CNPJ (05/11/2026, Ronan \u2014 Florestal caixas 1206 e 1219): sem esta op\u00e7\u00e3o quem recebia um Pix direto na conta do
    // CNPJ escolhia "Pix" (vai para a linha Pix da maquininha) e lan\u00e7ava \u00e0 m\u00e3o um "Pix CNPJ" para acertar a conta \u2014 o mesmo
    // dinheiro contava 2\u00d7 no Recebido e escondia a falta. "Pix CNPJ" cai na linha \ud83c\udfe6 Pix CNPJ (_fcGrupoNome).
    + ['Dinheiro', 'Pix', 'Pix CNPJ', 'Cart\u00e3o D\u00e9bito', 'Cart\u00e3o Cr\u00e9dito', 'Cheque', 'Dep\u00f3sito']
        .map(function (x) { return '<option>' + x + '</option>'; }).join('')
    + '</select></div>'
    + '<div><label style="display:block;color:#9aa;font-size:0.75rem">Juros (R$)</label>'
    + '<input id="fctit-juros" type="number" step="0.01" value="0" class="fc-inp2" style="width:90px"'
    + ' oninput="_fcTitSoma()"></div>'
    + '<div><label style="display:block;color:#9aa;font-size:0.75rem">Desconto (R$)</label>'
    + '<input id="fctit-desc" type="number" step="0.01" value="0" class="fc-inp2" style="width:90px"'
    + ' oninput="_fcTitSoma()"></div>'
    + '<button class="fc-btn azul" style="flex:1;min-width:150px" onclick="fcTitBaixar()">\uD83D\uDCBE Dar baixa</button>'
    + '</div><div id="fctit-msg" style="padding:0 12px 12px;font-size:0.78rem;color:#f87171"></div>');
  const inp = document.getElementById('fctit-busca');
  if (inp) inp.focus();
}

// TOTAL DO QUE ESTÁ MARCADO (31/08): o operador precisa bater com o dinheiro
// que o cliente trouxe antes de dar a baixa.
function _fcTitSoma() {
  const el = document.getElementById('fctit-soma');
  if (!el) return;
  const cks = Array.prototype.slice.call(document.querySelectorAll('.fctit-ck:checked'));
  const soma = cks.reduce(function (t, c) { return t + Number(c.dataset.valor || 0); }, 0);
  const j = parseFloat((document.getElementById('fctit-juros') || {}).value) || 0;
  const d = parseFloat((document.getElementById('fctit-desc') || {}).value) || 0;
  const liq = Math.round((soma + j - d) * 100) / 100;
  if (!cks.length) { el.innerHTML = 'nenhuma nota selecionada'; return; }
  el.innerHTML = '<b>' + cks.length + '</b> nota(s) selecionada(s) \u2014 soma <b style="color:#7ee2a0">'
    + fcMoney(soma) + '</b>'
    + ((j || d) ? ' &nbsp;·&nbsp; com juros/desconto: <b style="color:#f0b45c">' + fcMoney(liq) + '</b>' : '');
}

function _fcTitPaga(n) {
  return String(n.status || '') === 'pago' || Number(n.valor || 0) === 0;
}

function _fcTitRender() {
  const lst = _fcTitAbertas;
  // AGRUPA POR CLIENTE: e' assim que o pagamento chega -- o cliente aparece e
  // quita varias notas de uma vez, nao uma a uma.
  const porCli = {};
  lst.forEach(function (n) {
    const k = n.cliente_nome || '(sem cliente)';
    if (!porCli[k]) porCli[k] = { itens: [], total: 0, ult: '' };
    porCli[k].itens.push(n);
    porCli[k].total += _fcTitPaga(n) ? Number(n.valor_original || 0) : Number(n.valor || 0);
    const r = String(n.registrado_em || '');
    if (r > porCli[k].ult) porCli[k].ult = r;
  });
  // grupo mais RECENTE em cima: o que se paga hoje e' a nota de agora
  const nomes = Object.keys(porCli).sort(function (a, b) {
    return porCli[a].ult > porCli[b].ult ? -1 : (porCli[a].ult < porCli[b].ult ? 1 : 0);
  });
  const linhas = nomes.map(function (nome) {
    const g = porCli[nome];
    const its = g.itens.map(function (n) {
      // nota ja' baixada (pelo espelho do TecnoX) vem com valor 0: mostra o
      // valor ORIGINAL e nao oferece checkbox -- nao se baixa duas vezes.
      const pg = _fcTitPaga(n);
      const vMostrar = pg ? Number(n.valor_original || 0) : Number(n.valor || 0);
      return '<tr' + (pg ? ' style="opacity:.65"' : '') + '>'
        + '<td class="fc-td" style="width:26px">'
        + (pg ? '\u2714' : '<input type="checkbox" class="fctit-ck" onchange="_fcTitSoma()" value="' + n.id
                + '" data-valor="' + Number(n.valor || 0) + '">') + '</td>'
        + '<td class="fc-td">' + _fcData(n.registrado_em) + '</td>'
        + '<td class="fc-td">' + fcEsc(n.numero_nfe || '\u2014') + '</td>'
        + '<td class="fc-td" style="color:#888">'
        + (pg ? 'baixada' + (n.pago_em ? ' em ' + _fcData(n.pago_em) : '')
              : fcEsc(String(n.observacao || '').slice(0, 30))) + '</td>'
        + '<td class="fc-td fc-r">' + fcMoney(vMostrar) + '</td></tr>';
    }).join('');
    return '<tr><td class="fc-td" colspan="5" style="background:#151a22;color:#f0b45c;font-weight:600">'
      + fcEsc(nome) + ' \u2014 ' + g.itens.length + ' nota(s), ' + fcMoney(g.total) + '</td></tr>' + its;
  }).join('');
  const el = document.getElementById('fctit-lista');
  if (el) el.innerHTML = '<table class="fc-grid">'
    + '<thead><tr><th></th><th>Registro</th><th>Nota</th><th>Obs.</th><th>Valor</th></tr></thead><tbody>'
    + (linhas || '<tr><td class="fc-td" colspan="5" style="color:#777">Nada encontrado.</td></tr>')
    + '</tbody></table>';
  const rot = _fcTitSit === 'pago' ? 'j\u00e1 baixada(s)'
            : (_fcTitSit === 'todos' ? 'nota(s)' : 'em aberto');
  _fcTitSoma();   // a lista mudou: a seleção some junto
  const st = document.getElementById('fctit-status');
  if (st) st.textContent = (_fcTitFiltro
    ? (lst.length + ' de ' + _fcTitTotal + ' ' + rot + ' que casam com "' + _fcTitFiltro + '"'
       + (_fcTitTotal > lst.length ? ' \u2014 refine para ver o resto' : ''))
    : (_fcTitTotal + ' ' + rot + '; mostrando as ' + lst.length
       + ' mais recentes. Digite o cliente ou o n\u00ba para achar as antigas.'))
    + (_fcTitSit !== 'aberto'
       ? ' \u2014 as baixadas vieram do espelho do TecnoX (val_aberto_np) e mostram o valor original.'
       : '');
}

async function fcTitBaixar() {
  if (!podeOuAvisa('fcaixa.baixar_titulo')) return;
  if (_fcTravado()) return;
  const cks = Array.prototype.slice.call(document.querySelectorAll('.fctit-ck:checked'));
  const msg = document.getElementById('fctit-msg');
  if (!cks.length) { if (msg) msg.textContent = 'Marque ao menos uma nota.'; return; }
  const forma = document.getElementById('fctit-forma').value;
  const juros = parseFloat(document.getElementById('fctit-juros').value) || 0;
  const desc = parseFloat(document.getElementById('fctit-desc').value) || 0;
  const ids = cks.map(function (c) { return c.value; });
  const soma = cks.reduce(function (s, c) { return s + Number(c.dataset.valor || 0); }, 0);
  const liquido = Math.round((soma + juros - desc) * 100) / 100;
  let txt = 'Dar baixa em ' + ids.length + ' nota(s)?\n\nValor ' + fcMoney(soma);
  if (juros) txt += ' + juros ' + fcMoney(juros);
  if (desc) txt += ' - desconto ' + fcMoney(desc);
  txt += '\nRecebido: ' + fcMoney(liquido) + ' em ' + forma;
  if (!confirm(txt)) return;
  // a data e' a do TURNO, nao a de hoje: baixa de caixa retroativo (turno de
  // 25/08 conferido em 31/08) nascia com a data errada dentro do turno certo.
  const _tno = ((window._fcCache || {}).turnos || [])
    .find(function (x) { return x.id === window._fcTurnoAtual; }) || {};
  // aberto_em e' UTC verdadeiro: fatiar a string daria o dia errado no turno da
  // noite (25/08 22h BRT = 26/08 01h UTC). Converte para o dia LOCAL.
  const _dLocal = function (v) {
    const d = v ? new Date(v) : new Date();
    if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
         + '-' + String(d.getDate()).padStart(2, '0');
  };
  const hoje = _dLocal(_tno.aberto_em);
  try {
    // uma linha por nota; juros/desconto entram na PRIMEIRA, para o total do
    // turno fechar sem ratear centavo entre as notas
    const linhas = ids.map(function (id, i) {
      const n = _fcTitAbertas.find(function (x) { return x.id === id; }) || {};
      return {
        empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
        nota_prazo_id: id, cliente_id: n.cliente_id || null,
        cliente_nome: n.cliente_nome || null,
        valor: Number(n.valor || 0), forma: forma,
        juros: i === 0 ? juros : 0, desconto: i === 0 ? desc : 0,
        data_recebimento: hoje, origem: 'fechamento', autor: 'retaguarda',
      };
    });
    const r1 = await sb.from('oct_recebimentos_titulo').insert(linhas);
    if (r1.error) throw r1.error;
    // a nota sai de "aberto" -- senao reaparece na proxima busca e seria baixada
    // duas vezes
    const r2 = await sb.from('oct_pdv_notas_prazo')
      .update({ status: 'pago', pago_em: new Date().toISOString() }).in('id', ids);
    if (r2.error) throw r2.error;
  } catch (e) {
    if (msg) msg.textContent = 'Erro ao dar baixa: ' + (e.message || e);
    return;
  }
  _fcToast('\u2714 ' + ids.length + ' nota(s) baixada(s) \u2014 ' + fcMoney(liquido));
  await fcRecarregar('titulos');
}

// ---------- EXCLUIR RECEBIMENTO DE TÍTULO (16/10/2026) ----------
// Pedido do Ronan: "quando tem um recebimento indevido, tem que dar opção de excluir e ele voltar para as
// faturas/títulos em aberto". Desfaz UMA linha de oct_recebimentos_titulo:
//  - nota a prazo quitada volta 'aberto' com o valor desta baixa; baixa parcial devolve o valor ao saldo;
//  - fatura liquidada volta 'aberta' (o saldo é o líquido menos o que ainda ficou recebido nela);
//  - dinheiro recebido no PDV: o lançamento "Recebimento de título/fatura — CLIENTE" do caixa do turno é
//    reduzido (ou sai), senão a gaveta esperaria um dinheiro que não entrou;
//  - pagamento de maquininha/Pix vinculado volta a ficar sem par.
// Dinheiro de verdade não se desfaz pela tela — TRAVAS: caixa já conferido (reabra antes), boleto pago no
// banco, recebimento conciliado com o extrato, nota que já entrou numa fatura depois do recebimento.
// A exclusão vem PRIMEIRO; se a volta do título/fatura falhar, o recebimento é reinserido.
function _fcTitLiq(r) { return Math.round((Number(r.valor || 0) + Number(r.juros || 0) - Number(r.desconto || 0)) * 100) / 100; }
// TÍTULOS RECEBIDOS JUNTOS (v196): a chave do PAGAMENTO — a mesma régua do livro (oct_fin_sincronizar). Recebimento
// automático (boleto, cobrança Pix/cartão do app) nunca agrupa; sem o instante da gravação (criado_em) não há chave.
function _fcTitPagChave(x) {
  if (!x || x.boleto_id || x.pix_cobranca_id || x.cartao_cobranca_id || !x.criado_em) return null;
  return [x.criado_em, x.cliente_id || String(x.cliente_nome || '').trim(), x.forma || '', String(x.data_recebimento || '').slice(0, 10),
    x.conta_id != null ? Number(x.conta_id) : 0, x.turno_id || '', x.origem || ''].join('|');
}
async function _fcTitMarcarPagamentos(lst) {
  // candidatos: 2+ títulos do mesmo caixa, forma, data e origem. O cliente (pelo cadastro: o nome pode estar escrito de dois
  // jeitos) e o instante vêm da consulta abaixo
  const pre = {};
  (lst || []).forEach(x => {
    if (!x || x.boleto_id) return;
    const k = [x.turno_id, x.forma || '', x.data_recebimento, x.origem || ''].join('|');
    (pre[k] = pre[k] || []).push(x);
  });
  const cands = [].concat(...Object.values(pre).filter(g => g.length > 1));
  if (!cands.length) return;
  try {
    const porId = {};
    for (let i = 0; i < cands.length; i += 100) {
      const { data, error } = await sb.from('oct_recebimentos_titulo').select('id,criado_em,cliente_id,conta_id,pix_cobranca_id,cartao_cobranca_id')
        .in('id', cands.slice(i, i + 100).map(x => x.id));
      if (error) return;
      (data || []).forEach(r => { porId[String(r.id)] = r; });
    }
    const grupos = {};
    cands.forEach(x => {
      const r = porId[String(x.id)]; if (!r) return;
      const k = _fcTitPagChave(Object.assign({}, x, r));
      if (k) (grupos[k] = grupos[k] || []).push(x);
    });
    Object.values(grupos).forEach(g => {
      if (g.length < 2) return;
      const ids = g.map(x => x.id).sort((a, b) => Number(a) - Number(b));
      g.forEach(x => { x._pag = ids[0]; x._pagIds = ids; });
    });
  } catch (e) { /* sem a consulta: um título por linha, como antes */ }
}
async function _fcTitExcDados(id) {
  const r = await sb.from('oct_recebimentos_titulo').select('*').eq('id', id).maybeSingle();
  if (r.error || !r.data) return { erro: 'Recebimento não encontrado (pode já ter sido excluído). Atualize a tela.' };
  const rec = r.data;
  let nota = null, fat = null, caixa = null, conciliado = false;
  if (rec.nota_prazo_id) {
    const q = await sb.from('oct_pdv_notas_prazo').select('*').eq('id', rec.nota_prazo_id).maybeSingle();
    nota = q.data || null;
  }
  if (rec.fatura_id) {
    const q = await sb.from('oct_faturas').select('*').eq('id', rec.fatura_id).maybeSingle();
    fat = q.data || null;
  }
  // TÍTULOS RECEBIDOS JUNTOS (v196): as outras notas do MESMO pagamento (gravadas na mesma operação). No livro o pagamento
  // é uma linha só, no id da primeira — a conciliação vale para todas.
  let irmaos = [];
  try {
    const kP = _fcTitPagChave(rec);
    if (kP) {
      const q = await sb.from('oct_recebimentos_titulo').select('*').eq('empresa_id', rec.empresa_id).eq('criado_em', rec.criado_em).neq('id', rec.id);
      irmaos = (q.error ? [] : (q.data || [])).filter(x => _fcTitPagChave(x) === kP);
    }
  } catch (e) { irmaos = []; }
  try {
    const qL = sb.from('oct_fin_lancamentos').select('origem_id').eq('origem', 'receb_titulo').eq('conciliado', true);
    const q = await (irmaos.length ? qL.in('origem_id', [rec].concat(irmaos).map(x => String(x.id))) : qL.eq('origem_id', String(rec.id)));
    conciliado = (q.data || []).length > 0;
  } catch (e) { conciliado = false; }
  // BAIXA EM DOBRO (23/11/2026): os OUTROS recebimentos da mesma nota/fatura, que continuam depois deste sair
  let resta = 0, restaLst = [];
  try {
    const col = rec.nota_prazo_id ? 'nota_prazo_id' : (rec.fatura_id ? 'fatura_id' : null);
    if (col) {
      const q = await sb.from('oct_recebimentos_titulo').select('id,valor,forma,data_recebimento,recebimento_id').eq(col, rec[col]).neq('id', rec.id);
      restaLst = q.error ? [] : (q.data || []);
      resta = Math.round(restaLst.reduce((s, x) => s + Number(x.valor || 0), 0) * 100) / 100;
    }
  } catch (e) { resta = 0; restaLst = []; }
  // DINHEIRO recebido no PDV entra também como receita no caixa do turno (receber_titulo.js)
  if (rec.turno_id && /dinheiro/i.test(String(rec.forma || ''))) {
    try {
      const q = await sb.from('oct_pdv_caixa').select('id,tipo,forma,valor,descricao').eq('turno_id', rec.turno_id);
      const nome = String(rec.cliente_nome || '').trim().toUpperCase();
      const quanto = _fcTitLiq(rec);
      const cands = (q.data || []).filter(c => /receita/i.test(String(c.tipo || '')) &&
        /^recebimento de (t[ií]tulo|fatura)/i.test(String(c.descricao || '')) &&
        (!nome || String(c.descricao || '').toUpperCase().includes(nome)));
      caixa = cands.find(c => Math.abs(Number(c.valor || 0) - quanto) < 0.005)
           || cands.filter(c => Number(c.valor || 0) >= quanto - 0.005).sort((a, b) => Number(a.valor) - Number(b.valor))[0] || null;
    } catch (e) { caixa = null; }
  }
  return { rec, nota, fat, caixa, conciliado, resta, restaLst, irmaos };
}
// BAIXA EM DOBRO (23/11/2026) — Ronan, AC caixa 858 de 13/11, nota 271680 de R$ 51,02: "Essa nota está duplicada, já foi
// baixada dentro do caixa mas permanece em aberto no faturar". O PDV tinha gravado a mesma baixa duas vezes; excluir uma
// reabria a nota mesmo com a outra quitando ela. Se o que FICA recebido cobre a nota (valor original) ou a fatura (líquido),
// ela continua paga/liquidada e só o recebimento em dobro sai. Devolve null (caso comum: volta para em aberto) ou os textos.
function _fcTitExcSegue(d) {
  const lst = d.restaLst || [];
  if (!lst.length || !(d.resta > 0.005)) return null;
  let total = 0;
  if (d.nota && d.nota.status === 'pago') total = Number(d.nota.valor_original || 0) > 0.005 ? Number(d.nota.valor_original) : Number(d.nota.valor || 0);
  else if (d.fat && d.fat.status === 'liquidada') total = d.fat.valor_liquido != null ? Number(d.fat.valor_liquido)
    : Math.round((Number(d.fat.valor || 0) - Number(d.fat.desconto || 0) + Number(d.fat.acrescimo || 0)) * 100) / 100;
  if (!(total > 0.005) || d.resta + 0.005 < total) return null;
  const varios = lst.length > 1, doc = d.nota ? 'a nota' : 'a fatura';
  return {
    txt: `fica${varios ? 'm' : ''} o${varios ? 's' : ''} recebimento${varios ? 's' : ''} ` +
      lst.map(x => `#${x.id} de ${fcMoney(x.valor)} (${x.forma || '—'}, ${_fcData(x.data_recebimento)})`).join(' + ') +
      `, que já quita${varios ? 'm' : ''} ${doc}.`,
    obs: `${d.nota ? 'A nota' : 'A fatura'} continua ${d.nota ? 'paga' : 'liquidada'} pelo recebimento ${lst.map(x => '#' + x.id).join(' + ')} (este era em dobro).`,
    estado: d.nota ? 'continua paga' : 'continua liquidada',
    mesmoPagamento: !!d.rec.recebimento_id && lst.some(x => x.recebimento_id === d.rec.recebimento_id),
  };
}
function _fcTitExcTravas(d) {
  const t = [];
  if (_fcTravado(false)) t.push('O caixa deste turno já foi <b>conferido</b>. Reabra o caixa (🔓) antes de mexer nos recebimentos.');
  if (d.rec.boleto_id) t.push('Este recebimento veio do <b>boleto pago no banco</b> — o dinheiro entrou no banco e isso não se desfaz pelo Octano.');
  if (d.conciliado) t.push('Recebimento já <b>conciliado com o extrato</b> no Livro financeiro. Desfaça a conciliação antes.');
  if (d.rec.nota_prazo_id) {
    if (!d.nota) t.push('A nota a prazo deste recebimento não foi encontrada.');
    else if (d.nota.status === 'faturado' || d.nota.fatura_id) t.push(`A nota ${fcEsc(d.nota.numero_nfe || '')} já entrou numa <b>fatura</b> depois deste recebimento. Exclua a fatura (Faturar) antes.`);
    else if (!['pago', 'aberto'].includes(String(d.nota.status || ''))) t.push(`A nota está como "${fcEsc(d.nota.status)}" — não sei voltar daqui.`);
  }
  if (d.rec.fatura_id) {
    if (!d.fat) t.push('A fatura deste recebimento não foi encontrada.');
    else if (!['aberta', 'liquidada'].includes(String(d.fat.status || ''))) t.push(`A fatura ${fcEsc(d.fat.numero || '')} está "${fcEsc(d.fat.status)}" — exclua pelo Faturar.`);
  }
  return t;
}
async function fcTitExcluirAbrir(id) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  fcModal('🗑 Excluir recebimento', '<p style="padding:20px;color:#888">Conferindo o recebimento...</p>');
  const d = await _fcTitExcDados(id);
  if (d.erro) { fcModal('🗑 Excluir recebimento', `<p style="padding:20px;color:#f87171">${fcEsc(d.erro)}</p>`); return; }
  window._fcTitExc = d;
  const r = d.rec, travas = _fcTitExcTravas(d);
  const oque = [];
  oque.push(`Recebimento de <b>${fcMoney(_fcTitLiq(r))}</b> (${fcEsc(r.forma || '—')}${r.origem ? ', ' + fcEsc(r.origem) : ''}) de <b>${fcEsc(r.cliente_nome || '—')}</b> em ${_fcData(r.data_recebimento)} será <b>excluído</b>.`);
  const segue = _fcTitExcSegue(d);        // BAIXA EM DOBRO (23/11/2026)
  if (segue) oque.push(`<span style="color:#86efac">${d.nota ? 'A nota' : 'A fatura'} <b>${fcEsc(d.nota ? (d.nota.numero_nfe || '') : (d.fat.numero || ''))}</b> <b>${segue.estado}</b>: ${fcEsc(segue.txt)} Este recebimento era uma baixa em dobro.</span>`);
  else if (d.nota) oque.push(d.nota.status === 'pago'
    ? `A nota <b>${fcEsc(d.nota.numero_nfe || '')}</b> volta para <b>Títulos em aberto</b> com ${fcMoney(r.valor)}.`
    : `A nota <b>${fcEsc(d.nota.numero_nfe || '')}</b> continua em aberto e o saldo volta de ${fcMoney(d.nota.valor)} para ${fcMoney(Number(d.nota.valor || 0) + Number(r.valor || 0))}.`);
  if (!segue && d.fat) oque.push(d.fat.status === 'liquidada'
    ? `A fatura <b>${fcEsc(d.fat.numero || '')}</b> volta para <b>Faturas em aberto</b>.`
    : `A fatura <b>${fcEsc(d.fat.numero || '')}</b> continua em aberto, sem este recebimento.`);
  if (d.caixa) oque.push(`O lançamento do caixa "${fcEsc(d.caixa.descricao || '')}" (${fcMoney(d.caixa.valor)}) ${Number(d.caixa.valor) - _fcTitLiq(r) > 0.005 ? 'passa a ' + fcMoney(Number(d.caixa.valor) - _fcTitLiq(r)) : '<b>sai</b>'}.`);
  else if (/dinheiro/i.test(String(r.forma || '')) && r.origem === 'pdv') oque.push('<span style="color:#f0b45c">Não achei o lançamento de dinheiro deste recebimento no caixa do turno — confira o esperado da gaveta.</span>');
  if (r.recebimento_id && !(segue && segue.mesmoPagamento)) oque.push('<span style="color:#f0b45c">Estava ligado a um pagamento de maquininha/Pix: ele volta a aparecer sem par na conferência do caixa.</span>');
  const caixaHtml = (cor, fundo, borda, html) => `<div style="margin:10px 12px 0;background:${fundo};border:1px solid ${borda};border-radius:8px;padding:10px 12px;font-size:0.8rem;color:${cor};line-height:1.5">${html}</div>`;
  fcModal('🗑 Excluir recebimento', travas.length
    ? `<div style="padding:8px 0 14px">${travas.map(t => caixaHtml('#fecaca', '#2a1215', '#7f1d1d', '⛔ ' + t)).join('')}</div>`
    : `<div style="padding:4px 0 14px">${caixaHtml('#cdd6e0', '#13151f', '#2a2d3e', oque.join('<br>'))}
        <div style="padding:12px 12px 0">
          <label style="color:#9aa;font-size:0.76rem">Motivo <span style="color:#667">(obrigatório — fica no histórico da nota/fatura)</span></label>
          <input id="fctx-motivo" placeholder="ex.: cliente não pagou / recebido no cliente errado" style="width:100%;padding:8px;margin-top:4px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#eee">
          <div id="fctx-msg" style="color:#f87171;font-size:0.8rem;min-height:18px;margin-top:6px"></div>
          <div style="display:flex;gap:8px">
            <button class="fc-btn" style="flex:1" onclick="fcNode('titulos')">Voltar</button>
            <button id="fctx-ok" class="fc-btn" style="flex:2;background:#991b1b;border-color:#991b1b;color:#fff;font-weight:700" onclick="fcTitExcluirOk('${fcEsc(String(id))}')">🗑 Excluir — ${segue ? (d.nota ? 'a nota ' : 'a fatura ') + segue.estado : 'volta para em aberto'}</button>
          </div>
        </div></div>`);
  document.getElementById('fctx-motivo')?.focus();
}
async function fcTitExcluirOk(id) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  const msg = document.getElementById('fctx-msg'), btn = document.getElementById('fctx-ok');
  const motivo = (document.getElementById('fctx-motivo')?.value || '').trim();
  const erro = t => { if (msg) { msg.style.color = '#f87171'; msg.textContent = t; } if (btn) btn.disabled = false; };
  if (!motivo) return erro('Escreva o motivo — fica registrado.');
  if (btn) btn.disabled = true;
  if (msg) { msg.style.color = '#9aa'; msg.textContent = 'Excluindo...'; }
  // confere de novo: entre abrir a janela e confirmar, alguém pode ter faturado/conciliado
  const d = await _fcTitExcDados(id);
  if (d.erro) return erro(d.erro);
  if (_fcTitExcTravas(d).length) return erro('Apareceu uma trava agora. Feche e abra de novo para ver.');
  const r = d.rec;
  let quem = 'retaguarda';
  try { const s = await sb.auth.getSession(); quem = (s.data && s.data.session && s.data.session.user && s.data.session.user.email) || quem; } catch (e) { /* segue */ }
  const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const linha = `[${quando}] Recebimento de R$ ${_fcTitLiq(r).toFixed(2).replace('.', ',')} (${r.forma || '—'}, ${r.data_recebimento || ''}) excluído por ${quem}: ${motivo}.`;
  // 1) o recebimento sai (confere que saiu: sem permissão o PostgREST não dá erro, só não apaga)
  const d1 = await sb.from('oct_recebimentos_titulo').delete().eq('id', r.id).select('id');
  if (d1.error || !(d1.data || []).length) return erro('Não consegui excluir o recebimento' + (d1.error ? ': ' + d1.error.message : ' (sem permissão para apagar)') + '. Nada foi alterado.');
  const devolve = async (txt) => {           // falhou a volta: o recebimento volta para onde estava
    await sb.from('oct_recebimentos_titulo').insert(r);
    return erro(txt + ' O recebimento foi mantido; nada foi alterado.');
  };
  // 2) a nota / a fatura voltam para em aberto — menos quando OUTRO recebimento dela continua quitando:
  //    BAIXA EM DOBRO (23/11/2026), aí só o recebimento em dobro sai e a nota/fatura fica como está, com a observação
  const segue = _fcTitExcSegue(d);
  const linhaObs = linha + (segue ? ' ' + segue.obs : '');
  if (d.nota) {
    const upd = segue ? {} : (d.nota.status === 'pago'
      ? { status: 'aberto', pago_em: null, valor: Math.round(Number(r.valor || 0) * 100) / 100 }
      : { valor: Math.round((Number(d.nota.valor || 0) + Number(r.valor || 0)) * 100) / 100 });
    upd.observacao = (d.nota.observacao ? d.nota.observacao + ' | ' : '') + linhaObs;
    const u = await sb.from('oct_pdv_notas_prazo').update(upd).eq('id', d.nota.id).eq('status', d.nota.status).select('id');
    if (u.error || !(u.data || []).length) return devolve('Não consegui devolver a nota' + (u.error ? ': ' + u.error.message : ' (ela mudou)') + '.');
  }
  if (d.fat) {
    const upd = { observacoes: (d.fat.observacoes ? d.fat.observacoes + '\n' : '') + linhaObs };
    if (!segue && d.fat.status === 'liquidada') Object.assign(upd, { status: 'aberta', liquidado_em: null, forma_liquidacao: null });
    const u = await sb.from('oct_faturas').update(upd).eq('id', d.fat.id).eq('status', d.fat.status).select('id');
    if (u.error || !(u.data || []).length) return devolve('Não consegui reabrir a fatura' + (u.error ? ': ' + u.error.message : ' (ela mudou)') + '.');
  }
  // 3) dinheiro do PDV: o lançamento do caixa diminui (ou sai) — falha aqui só avisa
  const avisos = [];
  if (d.caixa) {
    const novo = Math.round((Number(d.caixa.valor || 0) - _fcTitLiq(r)) * 100) / 100;
    const c = novo > 0.005
      ? await sb.from('oct_pdv_caixa').update({ valor: novo }).eq('id', d.caixa.id).select('id')
      : await sb.from('oct_pdv_caixa').delete().eq('id', d.caixa.id).select('id');
    if (c.error || !(c.data || []).length) avisos.push('o lançamento de dinheiro do caixa NÃO foi ajustado (' + (c.error ? c.error.message : 'sem permissão') + ') — confira o esperado da gaveta');
  }
  // 4) pagamento de maquininha/Pix volta a ficar sem par
  if (r.recebimento_id && !(segue && segue.mesmoPagamento)) {
    try { await sb.from('oct_recebimentos').update({ conciliado: false }).eq('id', r.recebimento_id); } catch (e) { /* o painel do caixa mostra assim mesmo */ }
  }
  if (msg) { msg.style.color = '#7ee2a0'; msg.textContent = '✔ Recebimento excluído. Atualizando o caixa e voltando para a lista, aguarde…'; }   // v199: a janela fica até a lista voltar
  _fcToast('✔ Recebimento ' + (segue ? 'em dobro ' : '') + 'excluído — ' + (d.fat ? 'a fatura ' + (d.fat.numero || '') : 'a nota ' + ((d.nota || {}).numero_nfe || '')) + (segue ? ' ' + segue.estado : ' voltou para em aberto'));
  if (avisos.length) alert('Recebimento excluído, mas: ' + avisos.join('; ') + '.');
  await fcRecarregar('titulos');
  if (document.getElementById('fctx-ok')) fcModalFechar();   // v199: a recarga falhou e não trocou a janela
}

// ---------- ALTERAR RECEBIMENTO DE TÍTULO (10/11/2026) ----------
// Ronan: "os títulos recebidos não me permitem editar, por exemplo se a baixa tiver sido feita com a forma de pagamento
// errada, eu não consigo corrigir". ✎ na linha do título (balão da forma e 💵): muda FORMA, conta do Pix, DATA, JUROS e
// DESCONTO em oct_recebimentos_titulo — o registro real, porque é dele que vivem o F.Caixa, o Faturar e o livro. O valor
// do título (bruto) não muda aqui: baixa no título errado = 🗑 e receber de novo. Efeitos da alteração:
//  - dinheiro do PDV: a receita "Recebimento de título — CLIENTE" do caixa do turno acompanha (entra, sai ou ajusta), senão
//    a gaveta esperaria dinheiro que não entrou (ou deixaria de esperar o que entrou);
//  - livro: oct_fin_sincronizar refaz a linha 'receb_titulo' (conta pela conta_id/forma, data, valor líquido);
//  - trilha: o motivo vai para a observação da nota/fatura e para o overlay oct_fc_lancamentos ('titulo:<id>', ajuste.editado).
// TRAVAS: caixa conferido (reabra), recebimento automático (boleto/app/extrato), conciliado no livro. Ligado a uma
// transação da maquininha (recebimento_id) → a forma é a da transação: só data/juros/desconto.
const _FC_TIT_FORMAS = ['Dinheiro', 'Pix', 'Pix CNPJ', 'Cartão de débito', 'Cartão de crédito', 'Cheque'];
function _fcTitGrupoForma(f) {
  const s = String(f || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /dinheiro/.test(s) ? 'dinheiro' : /pix/.test(s) ? (/cnpj/.test(s) ? 'pix_cnpj' : 'pix') : /frota/.test(s) ? 'frota'
    : /cheque/.test(s) ? 'cheque' : /cart|credito|debito/.test(s) ? 'cartao' : 'deposito';
}
function _fcTitEdTravas(d) {
  const r = d.rec, t = [];
  if (_fcTravado(false)) t.push('O caixa deste turno já foi <b>conferido</b>. Reabra o caixa (🔓) antes de mexer nos recebimentos.');
  if (r.boleto_id || r.pix_cobranca_id || r.cartao_cobranca_id || /^(boleto|pix_app|cartao_app|extrato_sicoob)$/.test(String(r.origem || '')))
    t.push('Este recebimento é <b>automático</b> (boleto, app ou extrato do banco): a forma e a data são as do banco e não se alteram aqui.');
  if (d.conciliado) t.push('Recebimento já <b>conciliado com o extrato</b> no Livro financeiro. Desfaça a conciliação antes de alterar.');
  return t;
}
function _fcTitEdHoje() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
async function fcTitEditarAbrir(id) {
  if (!podeOuAvisa('fcaixa.lanc_alterar')) return;
  const TIT = '✎ Alterar recebimento de título';
  fcModal(TIT, '<p style="padding:20px;color:#888">Carregando o recebimento...</p>');
  const d = await _fcTitExcDados(id);
  if (d.erro) { fcModal(TIT, `<p style="padding:20px;color:#f87171">${fcEsc(d.erro)}</p>`); return; }
  window._fcTitEd = d;
  const r = d.rec, travas = _fcTitEdTravas(d);
  const caixaHtml = (cor, fundo, borda, html) => `<div style="margin:10px 12px 0;background:${fundo};border:1px solid ${borda};border-radius:8px;padding:10px 12px;font-size:0.8rem;color:${cor};line-height:1.5">${html}</div>`;
  const voltar = `<button class="fc-btn" style="flex:1" onclick="fcNode(window._fcNodeAtual || 'titulos')">Voltar</button>`;
  if (travas.length) {
    fcModal(TIT, `<div style="padding:8px 0 14px">${travas.map(t => caixaHtml('#fecaca', '#2a1215', '#7f1d1d', '⛔ ' + t)).join('')}
      <div style="display:flex;gap:8px;padding:12px 12px 0">${voltar}</div></div>`);
    return;
  }
  const formaAtual = String(r.forma || '');
  const ops = await _fcFrotaOperadoras();
  const formas = _FC_TIT_FORMAS.concat(ops.map(o => 'Frota ' + o), ['Frota (outra)', 'Outro']);
  if (formaAtual && !formas.includes(formaAtual)) formas.unshift(formaAtual);
  const formaTravada = !!r.recebimento_id;
  const g0 = _fcTitGrupoForma(formaAtual);
  // (16/11/2026) só o Pix CNPJ pergunta a conta (banco); título em Pix da maquininha vai com os cartões
  const contaHtml = await _fcContaPixHtml('fcte-conta', 'pix_cnpj', (g0 === 'pix_cnpj' && r.conta_id != null) ? r.conta_id : null);
  const campo = (rot, v) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:2px 0"><span style="color:#8aa">${rot}</span><span style="color:#e5e7eb;text-align:right">${v}</span></div>`;
  const doc = d.nota ? 'nota ' + fcEsc(d.nota.numero_nfe || '') + (d.nota.status === 'pago' ? ' (quitada)' : ' (saldo ' + fcMoney(d.nota.valor) + ')')
    : d.fat ? 'fatura ' + fcEsc(d.fat.numero || '') + ' (' + fcEsc(d.fat.status || '') + ')' : '—';
  const inp = 'class="fc-inp2" style="width:100%"';
  fcModal(TIT, `<div style="padding:4px 12px 14px;color:#cdd6e0;font-size:0.84rem">
    <div style="background:#13151f;border:1px solid #2a2d3e;border-radius:8px;padding:10px 12px;margin:8px 0 10px">
      ${campo('Cliente', fcEsc(r.cliente_nome) || '—')}
      ${campo('Título', doc)}
      ${campo('Valor do título (baixa)', '<b>' + fcMoney(r.valor) + '</b> <span style="color:#667;font-size:0.72rem">não muda aqui — baixa errada: 🗑 e receber de novo</span>')}
      ${campo('Origem', fcEsc(r.origem || '—') + (r.autor ? ' · ' + fcEsc(r.autor) : ''))}
      ${r.recebimento_id ? campo('Maquininha', '<span style="color:#f0b45c">ligado a uma transação da maquininha — a forma é a da transação</span>') : ''}
      ${(d.irmaos || []).length ? campo('Pagamento', '<span style="color:#7ea8d8">recebido junto com mais ' + d.irmaos.length + ' nota(s): <b>' + fcMoney(_fcTitLiq(r) + d.irmaos.reduce((s, x) => s + _fcTitLiq(x), 0)) + '</b> no total. A forma, a conta e a data mudam em todas; juros e desconto são só desta nota</span>') : ''}
      ${((((window._fcConf || {})['titulo:' + r.id]) || {}).ajuste || {}).excluido ? campo('Neste caixa', '<span style="color:#f59e0b">fora do recebido (✖) — trocando a forma, o título volta a contar na forma nova</span>') : ''}
    </div>
    <label style="display:block;color:#9aa;font-size:0.75rem">Forma de pagamento${formaTravada ? ' (travada pela maquininha)' : ''}</label>
    <select id="fcte-forma" ${inp} onchange="_fcTitEdForma()" ${formaTravada ? 'disabled' : ''}>
      ${formas.map(f => `<option value="${fcEsc(f)}" ${f === formaAtual ? 'selected' : ''}>${fcEsc(f)}</option>`).join('')}
    </select>
    <div id="fcte-conta-box" style="display:${g0 === 'pix_cnpj' ? 'block' : 'none'}">${contaHtml}</div>
    <div style="display:flex;gap:10px;margin-top:8px">
      <div style="flex:1"><label style="display:block;color:#9aa;font-size:0.75rem">Data do recebimento</label>
        <input type="date" id="fcte-data" value="${fcEsc(String(r.data_recebimento || '').slice(0, 10))}" max="${_fcTitEdHoje()}" ${inp}></div>
      <div style="flex:1"><label style="display:block;color:#9aa;font-size:0.75rem">Juros / multa</label>
        <input type="number" step="0.01" min="0" id="fcte-juros" value="${Number(r.juros || 0).toFixed(2)}" oninput="_fcTitEdRecalc()" ${inp}></div>
      <div style="flex:1"><label style="display:block;color:#9aa;font-size:0.75rem">Desconto</label>
        <input type="number" step="0.01" min="0" id="fcte-desc" value="${Number(r.desconto || 0).toFixed(2)}" oninput="_fcTitEdRecalc()" ${inp}></div>
    </div>
    <div style="text-align:right;margin-top:6px;font-size:0.8rem;color:#9aa">Recebido (título + juros − desconto): <b id="fcte-liq" style="color:#7ee2a0">${fcMoney(_fcTitLiq(r))}</b></div>
    <label style="display:block;color:#9aa;font-size:0.75rem;margin-top:8px">Motivo <span style="color:#667">(obrigatório — fica no histórico da nota/fatura)</span></label>
    <input id="fcte-motivo" placeholder="ex.: frentista marcou dinheiro, mas foi no cartão" ${inp}>
    <div id="fcte-msg" style="color:#f87171;font-size:0.8rem;min-height:18px;margin-top:6px"></div>
    <div style="display:flex;gap:8px">${voltar}
      <button id="fcte-ok" class="fc-btn azul" style="flex:2;font-weight:700" onclick="fcTitEditarOk('${fcEsc(String(id))}')">✔ Salvar alteração</button>
    </div></div>`);
  document.getElementById('fcte-motivo')?.focus();
}
function _fcTitEdForma() {
  const f = document.getElementById('fcte-forma'); const g = _fcTitGrupoForma(f && f.value);
  const box = document.getElementById('fcte-conta-box');
  if (box) box.style.display = g === 'pix_cnpj' ? 'block' : 'none';
  _fcTitEdRecalc();
}
function _fcTitEdRecalc() {
  const d = window._fcTitEd; if (!d) return;
  const el = id => document.getElementById(id);
  const liq = Math.round((Number(d.rec.valor || 0) + Number((el('fcte-juros') || {}).value || 0) - Number((el('fcte-desc') || {}).value || 0)) * 100) / 100;
  if (el('fcte-liq')) el('fcte-liq').textContent = fcMoney(liq);
}
async function fcTitEditarOk(id) {
  if (!podeOuAvisa('fcaixa.lanc_alterar')) return;
  const el = x => document.getElementById(x);
  const msg = el('fcte-msg'), btn = el('fcte-ok');
  const erro = t => { if (msg) { msg.style.color = '#f87171'; msg.textContent = t; } if (btn) btn.disabled = false; };
  const motivo = String((el('fcte-motivo') || {}).value || '').trim();
  if (!motivo) return erro('Escreva o motivo — fica registrado.');
  if (btn) btn.disabled = true;
  if (msg) { msg.style.color = '#9aa'; msg.textContent = 'Salvando...'; }
  // confere de novo: entre abrir e salvar, alguém pode ter conferido o caixa / conciliado
  const d = await _fcTitExcDados(id);
  if (d.erro) return erro(d.erro);
  if (_fcTitEdTravas(d).length) return erro('Apareceu uma trava agora. Feche e abra de novo para ver.');
  const r = d.rec;
  const forma = r.recebimento_id ? String(r.forma || '') : String((el('fcte-forma') || {}).value || r.forma || '').trim();
  const dataRec = String((el('fcte-data') || {}).value || r.data_recebimento || '').slice(0, 10);
  const juros = Math.round(Number((el('fcte-juros') || {}).value || 0) * 100) / 100;
  const desconto = Math.round(Number((el('fcte-desc') || {}).value || 0) * 100) / 100;
  if (!forma) return erro('Escolha a forma de pagamento.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataRec) || dataRec > _fcTitEdHoje()) return erro('Data do recebimento inválida (não pode ser no futuro).');
  if (!(juros >= 0) || !(desconto >= 0)) return erro('Juros e desconto não podem ser negativos.');
  if (desconto > Number(r.valor || 0) + 0.005) return erro('O desconto não pode passar do valor do título.');
  const g = _fcTitGrupoForma(forma), gAntes = _fcTitGrupoForma(r.forma);
  let contaId = r.conta_id != null ? Number(r.conta_id) : null;
  if (g === 'pix_cnpj') {
    const c = _fcContaPixEscolhida('fcte-conta');
    if (c === false) return erro('Escolha em qual conta o Pix caiu.');
    if (c) contaId = c.id;
  } else if (contaId != null && (gAntes === 'pix_cnpj' || (gAntes === 'pix' && g !== 'pix'))) {
    contaId = null;   // deixou de ser Pix CNPJ (ou de ser Pix): a conta volta a ser a padrão da forma (livro)
  }
  const liqAntes = _fcTitLiq(r), liqNovo = Math.round((Number(r.valor || 0) + juros - desconto) * 100) / 100;
  const de = { forma: String(r.forma || ''), data: String(r.data_recebimento || '').slice(0, 10), juros: Number(r.juros || 0), desconto: Number(r.desconto || 0), conta_id: r.conta_id != null ? Number(r.conta_id) : null };
  const para = { forma, data: dataRec, juros, desconto, conta_id: contaId };
  const mudou = Object.keys(para).some(k => (k === 'juros' || k === 'desconto') ? Math.abs(para[k] - de[k]) > 0.004 : para[k] !== de[k]);
  if (!mudou) return erro('Nada mudou.');
  // 1) o recebimento (confere que gravou: sem permissão o PostgREST não dá erro, só não grava)
  const u = await sb.from('oct_recebimentos_titulo').update({ forma, data_recebimento: dataRec, juros, desconto, conta_id: contaId }).eq('id', r.id).select('id');
  if (u.error || !(u.data || []).length) return erro('Não consegui alterar o recebimento' + (u.error ? ': ' + u.error.message : ' (sem permissão)') + '. Nada foi alterado.');
  const avisos = [];
  // TÍTULOS RECEBIDOS JUNTOS (v196): forma, conta e data são do PAGAMENTO — as outras notas dele acompanham
  const irm = d.irmaos || [];
  const somaIrm = Math.round(irm.reduce((s, x) => s + _fcTitLiq(x), 0) * 100) / 100;
  const mudouPag = para.forma !== de.forma || para.data !== de.data || para.conta_id !== de.conta_id;
  if (irm.length && mudouPag) {
    const ui = await sb.from('oct_recebimentos_titulo').update({ forma, data_recebimento: dataRec, conta_id: contaId }).in('id', irm.map(x => x.id)).select('id');
    if (ui.error || (ui.data || []).length !== irm.length) avisos.push('as outras ' + irm.length + ' nota(s) do mesmo pagamento NÃO acompanharam a alteração — altere uma a uma');
  }
  // 2) dinheiro do PDV: a receita do caixa do turno acompanha a forma e o valor
  if (r.origem === 'pdv' && r.turno_id) {
    const eraDin = gAntes === 'dinheiro', ficaDin = g === 'dinheiro';
    try {
      if (eraDin && !ficaDin) {
        if (d.caixa) {
          const novo = Math.round((Number(d.caixa.valor || 0) - liqAntes - somaIrm) * 100) / 100;   // v196: sai o pagamento inteiro
          const c = novo > 0.005 ? await sb.from('oct_pdv_caixa').update({ valor: novo }).eq('id', d.caixa.id).select('id')
                                 : await sb.from('oct_pdv_caixa').delete().eq('id', d.caixa.id).select('id');
          if (c.error || !(c.data || []).length) avisos.push('o lançamento de dinheiro do caixa NÃO foi ajustado — confira o esperado da gaveta');
        } else avisos.push('não achei o lançamento de dinheiro deste recebimento no caixa do turno — confira o esperado da gaveta');
      } else if (!eraDin && ficaDin) {
        const agora = new Date().toISOString();
        const c = await sb.from('oct_pdv_caixa').insert({ empresa_id: window._fcEmpresaId, turno_id: r.turno_id, tipo: 'receita', forma: 'Dinheiro', valor: Math.round((liqNovo + somaIrm) * 100) / 100,
          descricao: 'Recebimento de título — ' + String(r.cliente_nome || '').trim(), operador: r.autor || 'retaguarda', created_at: agora, data_mov: agora }).select('id');
        if (c.error || !(c.data || []).length) avisos.push('a receita de dinheiro NÃO entrou no caixa do turno (' + (c.error ? c.error.message : 'sem permissão') + ') — lance pelo balão Receitas');
      } else if (eraDin && ficaDin && Math.abs(liqNovo - liqAntes) > 0.004) {
        if (d.caixa) {
          const novo = Math.round((Number(d.caixa.valor || 0) - liqAntes + liqNovo) * 100) / 100;
          const c = novo > 0.005 ? await sb.from('oct_pdv_caixa').update({ valor: novo }).eq('id', d.caixa.id).select('id')
                                 : await sb.from('oct_pdv_caixa').delete().eq('id', d.caixa.id).select('id');
          if (c.error || !(c.data || []).length) avisos.push('o lançamento de dinheiro do caixa NÃO foi ajustado — confira o esperado da gaveta');
        } else avisos.push('não achei o lançamento de dinheiro deste recebimento no caixa do turno — confira o esperado da gaveta');
      }
    } catch (e) { avisos.push('caixa do turno: ' + (e.message || e)); }
  }
  // 3) trilha: observação da nota/fatura + overlay do F.Caixa
  let quem = 'retaguarda';
  try { const s = await sb.auth.getSession(); quem = (s.data && s.data.session && s.data.session.user && s.data.session.user.email) || quem; } catch (e) { /* segue */ }
  const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const mud = [];
  if (para.forma !== de.forma) mud.push('forma ' + de.forma + ' → ' + para.forma);
  if (para.data !== de.data) mud.push('data ' + de.data + ' → ' + para.data);
  if (Math.abs(para.juros - de.juros) > 0.004) mud.push('juros ' + de.juros.toFixed(2) + ' → ' + para.juros.toFixed(2));
  if (Math.abs(para.desconto - de.desconto) > 0.004) mud.push('desconto ' + de.desconto.toFixed(2) + ' → ' + para.desconto.toFixed(2));
  if (para.conta_id !== de.conta_id) mud.push('conta ' + (de.conta_id == null ? '—' : de.conta_id) + ' → ' + (para.conta_id == null ? '—' : para.conta_id));
  const linha = `[${quando}] Recebimento de R$ ${liqAntes.toFixed(2).replace('.', ',')} alterado por ${quem} (${mud.join(', ')}): ${motivo}.`;
  try {
    if (d.nota) await sb.from('oct_pdv_notas_prazo').update({ observacao: (d.nota.observacao ? d.nota.observacao + ' | ' : '') + linha }).eq('id', d.nota.id);
    if (d.fat) await sb.from('oct_faturas').update({ observacoes: (d.fat.observacoes ? d.fat.observacoes + '\n' : '') + linha }).eq('id', d.fat.id);
  } catch (e) { /* trilha é o melhor esforço */ }
  try {
    const k = 'titulo:' + r.id;
    const cur = window._fcConf[k] = window._fcConf[k] || {};
    const hist = ((cur.ajuste || {}).editado || []).concat([{ em: new Date().toISOString(), por: quem, motivo, de, para }]);
    cur.ajuste = Object.assign({}, cur.ajuste || {}, { editado: hist });
    // ACHOU O PAGAMENTO (16/11/2026): título tirado do recebido (✖) cuja FORMA foi corrigida volta a contar, na forma nova
    if (cur.ajuste.excluido && para.forma !== de.forma) {
      delete cur.ajuste.excluido;
      cur.ajuste.fora_hist = (cur.ajuste.fora_hist || []).concat([{ em: new Date().toISOString(), por: quem, acao: 'voltou', motivo: 'forma corrigida' }]);
    }
    await sb.from('oct_fc_lancamentos').upsert({
      empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
      ref_tipo: 'titulo', ref_id: String(r.id), conferido: !!cur.conferido, ajuste: cur.ajuste,
    }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  } catch (e) { /* o registro já está certo; a trilha do overlay é o melhor esforço */ }
  // v196: a trilha vai também para as outras notas do pagamento
  for (const x of (mudouPag ? irm : [])) {
    try {
      const lx = `[${quando}] Recebimento de R$ ${_fcTitLiq(x).toFixed(2).replace('.', ',')} alterado por ${quem} junto com o pagamento (${mud.filter(t => !/^(juros|desconto) /.test(t)).join(', ')}): ${motivo}.`;
      if (x.nota_prazo_id) {
        const qn = await sb.from('oct_pdv_notas_prazo').select('id,observacao').eq('id', x.nota_prazo_id).maybeSingle();
        if (qn.data) await sb.from('oct_pdv_notas_prazo').update({ observacao: (qn.data.observacao ? qn.data.observacao + ' | ' : '') + lx }).eq('id', qn.data.id);
      } else if (x.fatura_id) {
        const qf = await sb.from('oct_faturas').select('id,observacoes').eq('id', x.fatura_id).maybeSingle();
        if (qf.data) await sb.from('oct_faturas').update({ observacoes: (qf.data.observacoes ? qf.data.observacoes + '\n' : '') + lx }).eq('id', qf.data.id);
      }
      const kx = 'titulo:' + x.id;
      const cx = window._fcConf[kx] = window._fcConf[kx] || {};
      const deX = { forma: String(x.forma || ''), data: String(x.data_recebimento || '').slice(0, 10), conta_id: x.conta_id != null ? Number(x.conta_id) : null };
      cx.ajuste = Object.assign({}, cx.ajuste || {}, { editado: ((cx.ajuste || {}).editado || []).concat([{ em: new Date().toISOString(), por: quem, motivo, de: deX, para: { forma, data: dataRec, conta_id: contaId }, junto_com: String(r.id) }]) });
      if (cx.ajuste.excluido && para.forma !== de.forma) {
        delete cx.ajuste.excluido;
        cx.ajuste.fora_hist = (cx.ajuste.fora_hist || []).concat([{ em: new Date().toISOString(), por: quem, acao: 'voltou', motivo: 'forma corrigida' }]);
      }
      await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
        ref_tipo: 'titulo', ref_id: String(x.id), conferido: !!cx.conferido, ajuste: cx.ajuste,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
    } catch (e) { /* trilha é o melhor esforço */ }
  }
  // 4) livro: a linha 'receb_titulo' é refeita pela sincronização (conta, data, valor líquido)
  try {
    const desde = dataRec < de.data ? dataRec : de.data;
    await sb.rpc('oct_fin_sincronizar', { p_empresa: window._fcEmpresaId, p_desde: desde });
  } catch (e) { avisos.push('o livro financeiro será refeito pela sincronização automática (a cada 20 min)'); }
  // VOLTA PARA O BALÃO DEPOIS DE SALVAR (v199) — 01/12/2026, Ronan (✎ no título do Cartão Frota do Florestal 1246): "Quando clico
  // em salvar alteração ele fecha aba de cartão frota ao invés de voltar para pagina anterior". A janela era fechada ANTES de
  // recarregar, e a recarga refaz o período inteiro da tela (31 caixas = 176 consultas, ~17 s): a tela ficava no caixa, sem
  // janela nenhuma, até o balão reabrir. Agora o formulário fica aberto avisando que está atualizando e a recarga o troca pelo
  // balão de onde a pessoa veio (como nos outros lápis). Se a recarga falhar, a janela fecha (não fica presa).
  _fcToast('✔ Recebimento alterado — ' + forma + ' · ' + fcMoney(liqNovo));
  if (msg) { msg.style.color = '#7ee2a0'; msg.textContent = '✔ Alteração salva. Atualizando o caixa e voltando para a lista, aguarde…'; }
  if (avisos.length) alert('Recebimento alterado, mas: ' + avisos.join('; ') + '.');
  await fcRecarregar(window._fcNodeAtual || 'titulos');
  if (document.getElementById('fcte-ok')) fcModalFechar();
}

// CUPONS (15/08 — pedido Ronan): TODAS as vendas do turno — fila de transmissão
// + cupons transmitidos — com filtro de forma, ordenação (horário/cliente/valor/
// sequência), busca, coluna de desconto, conferência (☑/espaço) e clique para
// ABRIR a venda e ver os dados completos.
// ============================================================
// DESCONTOS E ACRÉSCIMOS (05/11/2026, Ronan: "embaixo de cupons fiscais, quero adicionar um campo que dá para ver essas
// vendas que tiveram o acréscimo e o desconto"). Item a item, com a MESMA régua das linhas do painel:
//   cupom: cheio = _totalOriginal › dados.valor_total › total (a régua da view oct_v_turno_venda); cobrado = total.
//   fila : desconto/acréscimo lançados no item da fila (produto sempre; combustível só pago e fora de turno TecnoX).
// Turno espelhado do TecnoX: a venda vem do TecnoX — os itens dos cupons ficam de fora (como no painel).
// ============================================================
function _fcDaValor(v) { return (v === null || v === undefined || v === '') ? null : Number(v); }
function _fcDaTipo(it, dif) {
  if (dif > 0) return it._descontoAppDevolvido ? 'desconto do app devolvido' : it._ajusteForma ? 'forma de pagamento' : 'tabela de preço (a prazo)';
  return it._ajusteForma ? 'forma de pagamento' : it._descontoTabela ? 'tabela de preço' : it._descontoDeclarado ? 'retaguarda' : 'manual (gerente)';
}
async function fcModalDescAcr(turnoId) {
  fcModalNav('🏷 Descontos e Acréscimos', '<p style="padding:20px;color:#888">Buscando...</p>');
  const d0 = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const { data: vendas, error } = await _fcTudo(() => sb.from('oct_pdv_vendas')
    .select('id,numero,valor_total,itens,pagamentos,status,vendedor,operador,cliente_nome,data_venda')
    .eq('turno_id', turnoId).order('id'));
  if (error) { fcModalNav('🏷 Descontos e Acréscimos', `<p style="padding:20px;color:#f87171">Não consegui buscar as vendas: ${fcEsc(error.message)}</p>`); return; }
  const vs = (vendas || []).filter(v => String(v.status || '').toLowerCase() !== 'cancelada');
  const tecnox = vs.some(v => String(v.status || '').toLowerCase() === 'tecnox');
  const linhas = [];
  // caixa espelhado do TecnoX: só os cupons do TecnoX, com a bomba casada no item (_bombaTecnox) — a régua do painel
  if (tecnox) vs.filter(v => String(v.status || '').toLowerCase() === 'tecnox').forEach(v => {
    (Array.isArray(v.itens) ? v.itens : []).forEach(it => {
      if (!it || _fcDaValor(it.total) === null || _fcDaValor(it._bombaTecnox) === null) return;
      const cobrado = Number(it.total || 0), cheio = Number(it._bombaTecnox);
      const dif = Math.round((cobrado - cheio) * 100) / 100;
      if (Math.abs(dif) < 0.005) return;
      linhas.push({ quando: v.data_venda, hora: _fcHora(v.data_venda), seq: v.numero ?? '', venda: v.id,
        cliente: v.cliente_nome || '—', forma: (v.pagamentos || []).map(p => p.nome || _fcFormaNome(p.forma)).join(' + ') || '—',
        item: it.desc || it.cod || 'item', qtd: Number(it.qtd || 0), un: 'L',
        cheio, cobrado, desconto: dif < 0 ? -dif : 0, acrescimo: dif > 0 ? dif : 0, tipo: 'cupom do TecnoX × bomba', origem: '🧾 TecnoX' });
    });
  });
  if (!tecnox) vs.forEach(v => {
    (Array.isArray(v.itens) ? v.itens : []).forEach(it => {
      if (!it || _fcDaValor(it.total) === null) return;   // item sem total: a view também não o conta
      const cobrado = Number(it.total || 0);
      const d = it.dados || {};
      let cheio = _fcDaValor(it._totalOriginal);
      if (cheio === null) cheio = _fcDaValor(d.valor_total);
      if (cheio === null) cheio = cobrado;
      const dif = Math.round((cobrado - cheio) * 100) / 100;
      if (Math.abs(dif) < 0.005) return;
      linhas.push({ quando: v.data_venda, hora: _fcHora(v.data_venda), seq: v.numero ?? '', venda: v.id,
        cliente: v.cliente_nome || '—', forma: (v.pagamentos || []).map(p => p.nome || _fcFormaNome(p.forma)).join(' + ') || '—',
        item: it.desc || it.cod || 'item', qtd: Number(it.qtd || 0), un: _fcItemLoja(it) ? 'un' : 'L',
        cheio, cobrado, desconto: dif < 0 ? -dif : 0, acrescimo: dif > 0 ? dif : 0, tipo: _fcDaTipo(it, dif), origem: '🧾 cupom' });
    });
  });
  const ehComb = f => (f.bico !== null && f.bico !== undefined && f.bico !== '') && Number(f.litros || 0) > 0;
  const filaVista = new Set();
  [...(d0.fila_itens || []), ...(d0.fila_sem_pgto_itens || [])].forEach(f => {
    if (!f || filaVista.has(f.id)) return; filaVista.add(f.id);
    const des = Number(f.desconto || 0), acr = Number(f.acrescimo || 0);
    if (des < 0.005 && acr < 0.005) return;
    if (ehComb(f) && (!f.recebido_em || tecnox || Math.abs(acr - des) <= 0.004)) return;   // a régua do painel
    linhas.push({ quando: f.ocorrido_em, hora: _fcHoraLocal(f.ocorrido_em), seq: '', venda: null,
      cliente: f.vendedor || '—', forma: (f.forma_nome || f.forma || '—') + (f.bandeira ? ' ' + f.bandeira : ''),
      item: f.descricao || (ehComb(f) ? 'combustível' : 'produto'), qtd: Number(f.litros || 0), un: ehComb(f) ? 'L' : 'un',
      cheio: Number(f.valor || 0), cobrado: Number(f.valor || 0) - des + acr, desconto: des, acrescimo: acr,
      tipo: 'lançado no retaguarda (fila)', origem: '⏳ fila' });
  });
  linhas.sort((a, b) => String(a.quando || '').localeCompare(String(b.quando || '')));
  window._fcDaDados = { linhas, tecnox, turnoId, painel: { desconto: Number(d0.desconto || 0), acrescimo: Number(d0.acrescimo || 0) } };
  window._fcDaFiltro = window._fcDaFiltro || 'todos';
  _fcDescAcrRender();
}
function _fcDescAcrRender() {
  const D = window._fcDaDados || { linhas: [] }, f = window._fcDaFiltro || 'todos';
  const lista = D.linhas.filter(x => f === 'todos' || (f === 'desc' ? x.desconto > 0 : x.acrescimo > 0));
  const tDes = lista.reduce((s, x) => s + x.desconto, 0), tAcr = lista.reduce((s, x) => s + x.acrescimo, 0);
  const allDes = D.linhas.reduce((s, x) => s + x.desconto, 0), allAcr = D.linhas.reduce((s, x) => s + x.acrescimo, 0);
  const confere = Math.abs(allDes - D.painel.desconto) < 0.01 && Math.abs(allAcr - D.painel.acrescimo) < 0.01;
  const corpo = lista.map(x => `<tr class="fc-tr"${x.venda ? ` style="cursor:pointer" onclick="fcCupomResumo('${x.venda}', &quot;fcNode('desc_acr')&quot;)" title="Abrir o cupom"` : ''}>
      <td class="fc-td">${x.hora || ''}</td><td class="fc-td">${x.seq || '—'}</td>
      <td class="fc-td">${fcEsc(x.cliente)}</td><td class="fc-td">${fcEsc(x.forma)}</td>
      <td class="fc-td">${fcEsc(x.item)}</td><td class="fc-td fc-r">${fcNum(x.qtd, x.un === 'L' ? 3 : 0)} ${x.un}</td>
      <td class="fc-td fc-r">${fcMoney(x.cheio)}</td><td class="fc-td fc-r">${fcMoney(x.cobrado)}</td>
      <td class="fc-td fc-r">${x.desconto > 0 ? '<span style="color:#7ee2a0">−' + fcMoney(x.desconto) + '</span>' : '—'}</td>
      <td class="fc-td fc-r">${x.acrescimo > 0 ? '<span style="color:#f0b45c">+' + fcMoney(x.acrescimo) + '</span>' : '—'}</td>
      <td class="fc-td" style="color:#9aa">${fcEsc(x.tipo)}</td><td class="fc-td">${x.origem}</td></tr>`).join('');
  const sel = (v, t) => `<option value="${v}" ${f === v ? 'selected' : ''}>${t}</option>`;
  fcModalNav(`🏷 Descontos e Acréscimos — ${lista.length} item(ns)`, `
    <p style="padding:6px 10px;color:#888;font-size:0.78rem">Item a item: o <b>valor cheio</b> (bomba / preço do cadastro) e o que o cupom <b>cobrou</b>. Desconto = cobrado abaixo do cheio (gerente, tabela, forma de pagamento); acréscimo = cobrado acima (tabela da nota a prazo, forma de pagamento). Clique na linha para abrir o cupom.${D.tecnox ? '<br><span style="color:#f0b45c">Caixa espelhado do TecnoX: cupom do TecnoX × valor da bomba casada (litros + combustível + horário). Item sem bomba casada não entra.</span>' : ''}</p>
    <table class="fc-grid"><thead><tr><th>Hora</th><th>Seq.</th><th>Cliente</th><th>Forma</th><th>Item</th><th>Qtd</th><th>Valor cheio</th><th>Cobrado</th><th>Desconto</th><th>Acréscimo</th><th>Tipo</th><th>Origem</th></tr></thead>
    <tbody>${corpo || '<tr><td class="fc-td" colspan="12" style="text-align:center;color:#888;padding:16px">Nenhuma venda com desconto ou acréscimo neste caixa.</td></tr>'}
      <tr><td class="fc-td" colspan="8"><b>Total</b></td><td class="fc-td fc-r"><b style="color:#7ee2a0">−${fcMoney(tDes)}</b></td><td class="fc-td fc-r"><b style="color:#f0b45c">+${fcMoney(tAcr)}</b></td><td class="fc-td" colspan="2"></td></tr></tbody></table>
    ${confere ? '' : `<p style="padding:6px 10px;color:#f87171;font-size:0.78rem">⚠ A lista (−${fcMoney(allDes)} / +${fcMoney(allAcr)}) não bate com o painel (−${fcMoney(D.painel.desconto)} / +${fcMoney(D.painel.acrescimo)}). Recarregue o caixa.</p>`}`,
    { topo: `<div class="fc-filtros"><label>Mostrar:</label><select class="fc-inp2" onchange="window._fcDaFiltro=this.value;_fcDescAcrRender()">${sel('todos', 'Descontos e acréscimos')}${sel('desc', 'Só descontos')}${sel('acr', 'Só acréscimos')}</select></div>`,
      rodape: `<div class="fc-filtros" style="justify-content:flex-end;gap:14px;border-top:1px solid #2a2d3e;border-bottom:none">
        <span>Descontos: <b style="color:#7ee2a0">−${fcMoney(tDes)}</b></span><span>Acréscimos: <b style="color:#f0b45c">+${fcMoney(tAcr)}</b></span>
        <span>Líquido: <b style="color:#e5e7eb">${fcMoney(tAcr - tDes)}</b></span></div>` });
}

// AFERIÇÕES do caixa (05/11/2026): o que a automação registrou como aferição na janela do turno — a mesma lista que
// soma na linha "Aferição" (dentro de Venda combustíveis, subtraída à parte).
function fcModalAfericao(turnoId) {
  const d0 = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const its = (d0.afericao_itens || []).slice().sort((a, b) => String(a.data_abast || '').localeCompare(String(b.data_abast || '')));
  const st = s => s === 'afericao_autorizada' ? '<span style="color:#7ee2a0">autorizada</span>' : fcEsc(s || '—');
  const corpo = its.map(a => `<tr class="fc-tr"><td class="fc-td">${_fcHoraLocal(a.data_abast)}</td><td class="fc-td">${a.bico ?? '—'}</td>
      <td class="fc-td">${fcEsc(a.combustivel || '—')}</td><td class="fc-td fc-r">${fcNum(a.litros, 3)} L</td>
      <td class="fc-td fc-r">${fcMoney(a.valor_total)}</td><td class="fc-td">${fcEsc(a.vendedor || '—')}</td><td class="fc-td">${st(a.status)}</td></tr>`).join('');
  fcModalNav(`🧪 Aferições — ${its.length}`, `
    <p style="padding:6px 10px;color:#888;font-size:0.78rem">Combustível que saiu da bomba para aferição e voltou para o tanque. Está dentro de <b>Venda combustíveis</b> (tudo o que a automação registrou) e sai na linha <b>Aferição</b> — não é venda, não entra no recebimento.</p>
    <table class="fc-grid"><thead><tr><th>Hora</th><th>Bico</th><th>Combustível</th><th>Litros</th><th>Valor</th><th>Frentista</th><th>Situação</th></tr></thead>
    <tbody>${corpo || '<tr><td class="fc-td" colspan="7" style="text-align:center;color:#888;padding:16px">Nenhuma aferição neste caixa.</td></tr>'}
      <tr><td class="fc-td" colspan="3"><b>Total</b></td><td class="fc-td fc-r"><b>${fcNum(d0.afericao_litros, 3)} L</b></td><td class="fc-td fc-r"><b>${fcMoney(d0.afericao)}</b></td><td class="fc-td" colspan="2"></td></tr></tbody></table>`);
}

// ============================================================
// CUPONS FISCAIS (05/11/2026, Ronan: "isso tá gerando muita confusão, nessa tela de cupons fiscais tem que aparecer
// apenas os cupons transmitidos e os cupons cancelados na sefaz, apenas essas informações"). A lista antiga misturava a
// fila de transmissão e a marca "✖ excluído" da conferência (o RECEBIMENTO do cupom trocado pelo extrato da
// maquininha) — parecia cupom que estava na SEFAZ e não no sistema. Agora é só o DOCUMENTO FISCAL, como está na SEFAZ:
//   - NFC-e das vendas do caixa (turno_id), inclusive as canceladas;
//   - + NFC-e emitidas no horário do caixa sem venda ligada (cupons do TecnoX importados);
//   - situação: transmitida (autorizada) ou cancelada na SEFAZ. Fila sem cupom, contingência ainda não transmitida e
//     rejeitada ficam fora. Valor = vNF do XML (view oct_v_nfce_resumo). A lista não mexe nas somas do caixa.
// ============================================================
const _FC_CUP_COLS = 'id,chave_nfe,numero,serie,modelo,status,ambiente,valor_total,vnf,ver_proc,data_emissao,forma_pagamento,cpf_consumidor';
async function _fcCupNfce(montar) {
  const r = await montar('oct_v_nfce_resumo', _FC_CUP_COLS);
  if (!r.error) return r.data || [];
  // sem a view (SQL-VIEW-NFCE-RESUMO.sql): o valor da linha da nuvem
  const r2 = await montar('oct_nfce', 'id,chave_nfe,numero,serie,modelo,status,ambiente,valor_total,data_emissao,forma_pagamento,cpf_consumidor');
  return r2.data || [];
}
async function fcModalCupons(turnoId) {
  fcModalNav('📑 Cupons Fiscais', '<p style="padding:20px;color:#888">Buscando os cupons na base fiscal...</p>');
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === turnoId) || {};
  const eid = window._fcEmpresaId;
  const { data: vendas } = await _fcTudo(() => sb.from('oct_pdv_vendas')
    .select('id,numero,valor_total,pagamentos,status,cliente_nome,data_venda,nfce_chave')
    .eq('turno_id', turnoId).order('id'));
  const porChave = {};
  (vendas || []).forEach(v => { if (v.nfce_chave) porChave[v.nfce_chave] = v; });
  const chaves = Object.keys(porChave);
  const notas = [];
  for (let i = 0; i < chaves.length; i += 80) {
    const lote = chaves.slice(i, i + 80);
    notas.push(...await _fcCupNfce((tab, cols) => sb.from(tab).select(cols).in('chave_nfe', lote)));
  }
  // NFC-e do horário do caixa que nenhuma venda do sistema aponta (TecnoX importado)
  if (eid && t.aberto_em) {
    const fim = t.fechado_em || new Date().toISOString();
    const soltas = await _fcCupNfce((tab, cols) => sb.from(tab).select(cols).eq('empresa_id', eid)
      .gte('data_emissao', t.aberto_em).lte('data_emissao', fim).in('status', ['autorizada', 'cancelada']).order('id').limit(5000));
    const cand = soltas.filter(n => n.chave_nfe && !porChave[n.chave_nfe]);
    const ligadas = new Set();
    for (let i = 0; i < cand.length; i += 80) {
      const { data } = await sb.from('oct_pdv_vendas').select('nfce_chave').in('nfce_chave', cand.slice(i, i + 80).map(n => n.chave_nfe));
      (data || []).forEach(v => ligadas.add(v.nfce_chave));
    }
    cand.forEach(n => { if (!ligadas.has(n.chave_nfe)) notas.push(Object.assign({}, n, { _solta: true })); });
  }
  const lista = [], vistas = new Set();
  notas.forEach(n => {
    if (!n || vistas.has(n.chave_nfe)) return;
    vistas.add(n.chave_nfe);
    const st = String(n.status || '').toLowerCase();
    if (st !== 'autorizada' && st !== 'cancelada' && st !== 'cancelamento_pendente') return;
    if (String(n.modelo || '65') !== '65') return;   // NF-e (55) do faturamento também mora no oct_nfce: não é cupom
    const v = porChave[n.chave_nfe] || null;
    const vp = String(n.ver_proc || '');
    // NFC-e AGRUPADA DO TECNOX (05/11/2026, Ronan, Florestal caixa 1206: 93902/93903 às 11:43, 56 abastecimentos em
    // "Dinheiro" p/ CPF 000…): veio da importação dos XML do TecnoX e nenhuma venda do Octano aponta para ela — a forma
    // é o padrão do TecnoX, não o pagamento. Fica oculta (botão no rodapé) e FORA das somas do rodapé.
    const oculta = !!n._solta && !!vp && !/^octano/i.test(vp);
    lista.push({
      oculta,
      numero: n.numero, serie: n.serie, quando: n.data_emissao || (v && v.data_venda),
      cliente: (v && v.cliente_nome) || (n.cpf_consumidor ? 'CPF/CNPJ ' + n.cpf_consumidor : 'Consumidor final'),
      forma: v ? ((v.pagamentos || []).map(p => p.nome || _fcFormaNome(p.forma)).join(' + ') || '—') : _fcFormaNome(n.forma_pagamento),
      valor: Number(n.vnf != null ? n.vnf : (n.valor_total != null ? n.valor_total : (v ? v.valor_total : 0))),
      cancelado: st === 'cancelada', cancelando: st === 'cancelamento_pendente',
      homolog: String(n.ambiente || '') === 'homologacao',
      tecnox: !!vp && !/^octano/i.test(vp),
      venda: v ? v.id : null,
    });
  });
  window._fcCuponsData = lista;
  window._fcCuponsFiltro = Object.assign({ forma: '', ordem: 'hora', busca: '', sit: '' }, window._fcCuponsFiltro || {});
  _fcCuponsRender();
}

function _fcCuponsRender() {
  const todos = window._fcCuponsData || [];
  const f = window._fcCuponsFiltro || { forma: '', ordem: 'hora', busca: '', sit: '' };
  const ocultas = todos.filter(x => x.oculta);
  const dados = f.verOcultas ? todos : todos.filter(x => !x.oculta);
  const formas = [...new Set(dados.map(x => x.forma).filter(x => x && x !== '—'))].sort();
  let lista = dados.filter(x =>
    (!f.forma || x.forma === f.forma) &&
    (!f.sit || (f.sit === 'canc' ? x.cancelado : !x.cancelado)) &&
    (!f.busca || String(x.cliente).toLowerCase().includes(f.busca.toLowerCase()) || String(x.numero).includes(f.busca)));
  const ord = {
    hora: (a, b) => String(a.quando || '').localeCompare(String(b.quando || '')),
    cliente: (a, b) => String(a.cliente).localeCompare(String(b.cliente)),
    valor: (a, b) => b.valor - a.valor,
    numero: (a, b) => (Number(a.numero) || 9e15) - (Number(b.numero) || 9e15),
  };
  lista = lista.slice().sort(ord[f.ordem] || ord.hora);
  const sit = x => x.cancelado ? '<span style="color:#f87171;font-weight:700">Cancelado na SEFAZ</span>'
    : `<span style="color:#7ee2a0;font-weight:700">Transmitido</span>${x.cancelando ? ' <span style="color:#f0b45c">(cancelamento pedido)</span>' : ''}`;
  const tags = x => (x.oculta ? ' <span style="color:#9aa;font-size:0.72rem">· nota agrupada do TecnoX (fora das somas)</span>'
      : x.tecnox ? ' <span style="color:#9aa;font-size:0.72rem">· emitido pelo TecnoX</span>' : '')
    + (x.homolog ? ' <span style="color:#f0b45c;font-size:0.72rem">· homologação (sem valor fiscal)</span>' : '');
  const linhas = lista.map(x => `<tr class="fc-tr"${x.venda ? ` style="cursor:pointer" onclick="fcCupomResumo('${x.venda}','_fcCuponsRender()')" title="Abrir o cupom"` : ''}>
      <td class="fc-td">${x.numero ?? '—'}${x.serie != null ? '<span style="color:#667"> / ' + x.serie + '</span>' : ''}</td>
      <td class="fc-td">${_fcHora(x.quando)}</td>
      <td class="fc-td">${fcEsc(x.cliente)}</td>
      <td class="fc-td">${fcEsc(x.forma)}</td>
      <td class="fc-td fc-r"${x.cancelado ? ' style="text-decoration:line-through;color:#888"' : ''}>${fcMoney(x.valor)}</td>
      <td class="fc-td">${sit(x)}${tags(x)}</td></tr>`);
  const transm = lista.filter(x => !x.cancelado && !x.oculta), canc = lista.filter(x => x.cancelado && !x.oculta);
  const soma = arr => arr.reduce((s, x) => s + x.valor, 0);
  const sel = (campo, v, txt) => `<option value="${v}" ${f[campo] === v ? 'selected' : ''}>${txt}</option>`;
  fcModalNav(`📑 Cupons Fiscais — ${transm.length} transmitido(s)${canc.length ? ', ' + canc.length + ' cancelado(s)' : ''}`, `
    <p style="padding:6px 10px;color:#888;font-size:0.78rem">Os cupons deste caixa como estão na SEFAZ: <b>transmitidos</b> (autorizados) e <b>cancelados</b>. Valor = o da nota fiscal. Cupom em contingência aparece aqui depois de transmitido. Clique para abrir o cupom.</p>
    <table class="fc-grid"><thead><tr><th>NFC-e / série</th><th>Hora</th><th>Cliente</th><th>Forma</th><th>Valor</th><th>Situação na SEFAZ</th></tr></thead>
    <tbody>${linhas.join('') || '<tr><td class="fc-td" colspan="6" style="text-align:center;color:#888;padding:16px">Nenhum cupom fiscal neste caixa.</td></tr>'}</tbody></table>`,
    { topo: `<div class="fc-filtros">
        <label>Situação:</label>
        <select class="fc-inp2" onchange="window._fcCuponsFiltro.sit=this.value;_fcCuponsRender()">${sel('sit', '', 'Todos')}${sel('sit', 'transm', 'Transmitidos')}${sel('sit', 'canc', 'Cancelados na SEFAZ')}</select>
        <label>Forma:</label>
        <select class="fc-inp2" onchange="window._fcCuponsFiltro.forma=this.value;_fcCuponsRender()">
          <option value="">Todas</option>${formas.map(x => `<option value="${fcEsc(x)}" ${f.forma === x ? 'selected' : ''}>${fcEsc(x)}</option>`).join('')}
        </select>
        <label>Ordenar:</label>
        <select class="fc-inp2" onchange="window._fcCuponsFiltro.ordem=this.value;_fcCuponsRender()">${sel('ordem', 'hora', 'Horário')}${sel('ordem', 'numero', 'Número')}${sel('ordem', 'cliente', 'Cliente')}${sel('ordem', 'valor', 'Valor')}</select>
        <input class="fc-inp2" placeholder="buscar cliente ou número..." value="${fcEsc(f.busca)}"
          oninput="window._fcCuponsFiltro.busca=this.value;clearTimeout(window._fcCupT);window._fcCupT=setTimeout(_fcCuponsRender,300)">
      </div>`,
      rodape: `<div class="fc-filtros" style="justify-content:flex-end;gap:14px;border-top:1px solid #2a2d3e;border-bottom:none">
        ${ocultas.length ? `<a href="#" style="margin-right:auto;color:#889;font-size:0.76rem" title="NFC-e agrupadas do TecnoX (importadas do XML), sem venda do Octano — ficam fora das somas"
          onclick="event.preventDefault();window._fcCuponsFiltro.verOcultas=!window._fcCuponsFiltro.verOcultas;_fcCuponsRender()">${f.verOcultas ? '🙈 esconder' : '👁 ver'} ${ocultas.length} nota(s) agrupada(s) do TecnoX (${fcMoney(ocultas.reduce((s, x) => s + x.valor, 0))})</a>` : ''}
        <span>Transmitidos: <b style="color:#7ee2a0">${transm.length} · ${fcMoney(soma(transm))}</b></span>
        <span>Cancelados na SEFAZ: <b style="color:#f87171">${canc.length} · ${fcMoney(soma(canc))}</b></span></div>` });
}

// abre UMA venda/abastecimento com os dados completos
function fcCupomVer(ref, id) {
  const x = (window._fcCuponsData || []).find(y => y.ref === ref && String(y.id) === String(id));
  if (!x) return;
  let corpo = '';
  if (ref === 'venda') { fcCupomResumo(x.obj.id || id, '_fcCuponsRender()'); return; }   // resumo completo (16/10/2026)
  if (ref === 'venda') {
    const v = x.obj;
    const its = (v.itens || []).map(it => `<tr><td class="fc-td">${fcEsc(it.desc || it.cod)}</td>
      <td class="fc-td fc-r">${fcNum(it.qtd, 3)}</td><td class="fc-td fc-r">${fcMoney(it.unit)}</td>
      <td class="fc-td fc-r">${fcMoney(it.total ?? (Number(it.qtd || 0) * Number(it.unit || 0)))}</td></tr>`).join('');
    const pags = (v.pagamentos || []).map(p => `<tr><td class="fc-td">${_fcFormaNome(p.forma)}</td>
      <td class="fc-td fc-r">${fcMoney(p.valor)}</td></tr>`).join('');
    corpo = `
      <p style="padding:6px 10px;color:#888;font-size:0.78rem">Cupom ${v.numero ?? ''} · ${v.data_venda ? new Date(v.data_venda).toLocaleString('pt-BR') : ''} · operador ${fcEsc(v.operador) || '—'}${v.cliente_nome ? ' · cliente ' + fcEsc(v.cliente_nome) : ''}</p>
      <div style="color:#f97316;font-weight:700;font-size:0.8rem;padding:4px 10px">Itens</div>
      <table class="fc-grid"><thead><tr><th>Item</th><th>Qtd</th><th>Unit.</th><th>Total</th></tr></thead><tbody>${its}</tbody></table>
      <div style="color:#f97316;font-weight:700;font-size:0.8rem;padding:10px 10px 4px">Pagamentos</div>
      <table class="fc-grid"><thead><tr><th>Forma</th><th>Valor</th></tr></thead><tbody>${pags}
        <tr><td class="fc-td"><b>Total</b></td><td class="fc-td fc-r"><b>${fcMoney(v.valor_total)}</b></td></tr></tbody></table>`;
  } else {
    const fila = x.obj;
    corpo = `
      <div style="padding:14px;font-size:0.85rem;color:#cdd6e0;line-height:2">
        <b style="color:#f0b45c">⏳ Abastecimento na fila de transmissão (sem NFC-e ainda)</b><br>
        Produto: <b>${fcEsc(fila.descricao) || '—'}</b><br>
        Bico: ${fila.bico ?? '—'} · Litros: ${fcNum(fila.litros, 3)} L<br>
        Horário: ${fila.ocorrido_em ? new Date(fila.ocorrido_em).toLocaleString('pt-BR') : '—'}<br>
        Forma: ${fcEsc(fila.forma_nome || fila.forma) || '—'}${fila.bandeira ? ' · ' + fcEsc(fila.bandeira) : ''}<br>
        Valor: <b>${fcMoney(fila.valor)}</b>${Number(fila.desconto || 0) ? ' · desconto ' + fcMoney(fila.desconto) : ''}${Number(fila.acrescimo || 0) ? ' · acréscimo ' + fcMoney(fila.acrescimo) : ''}<br>
        Pagamento confirmado em: ${fila.recebido_em ? new Date(fila.recebido_em).toLocaleString('pt-BR') : '<span style="color:#f87171">não confirmado</span>'}
      </div>`;
  }
  fcModal('🔎 Detalhe da venda', corpo + `
    <div style="padding:10px"><button class="fc-btn" onclick="_fcCuponsRender()">← Voltar para a lista</button></div>`);
}
// ============================================================
// RESUMO DO CUPOM (16/10/2026, pedido do Ronan: "temos que ter a opção de visualizar o cupom, não precisa ser a foto,
// mas pode ser um resumo dele" — modelo da tela Título > Nota / Itens da Nota do TecnoX). Lê o cupom e a nota a prazo
// dele direto do banco. Bruto = o que a bomba cobrou (_totalOriginal); líquido = o que o cupom cobrou (tabela de preço,
// desconto/acréscimo). Fechar volta ao balão; da lista de Cupons Fiscais, volta à lista.
// ============================================================
async function fcCupomResumo(vendaId, voltarJs) {
  const fechaVolta = () => { window._fcModalVolta = !voltarJs; };
  fcModal('🧾 Cupom', '<p style="padding:18px;color:#888">Carregando o cupom…</p>'); fechaVolta();
  const { data: v, error } = await sb.from('oct_pdv_vendas').select('*').eq('id', vendaId).maybeSingle();
  if (error || !v) {
    fcModal('🧾 Cupom', `<p style="padding:18px;color:#f87171">Não consegui abrir o cupom${error ? ': ' + fcEsc(error.message) : ''}.</p>`); fechaVolta();
    return;
  }
  // nota a prazo do cupom (pela chave da NFC-e; sem ela, pelo número dentro do turno)
  let np = null;
  try {
    const cols = 'numero_nfe,chave_nfe,vencimento,status,valor,valor_original,assinado_por,assinado_em,foto_url,fatura_id,forma_nome,registrado_em';
    let r = v.nfce_chave ? await sb.from('oct_pdv_notas_prazo').select(cols).eq('chave_nfe', v.nfce_chave).limit(1) : { data: [] };
    if (!(r.data || []).length && v.numero != null) {
      let q = sb.from('oct_pdv_notas_prazo').select(cols).eq('empresa_id', v.empresa_id).eq('numero_nfe', String(v.numero));
      if (v.turno_id) q = q.eq('turno_id', v.turno_id);
      r = await q.limit(1);
    }
    np = (r.data || [])[0] || null;
  } catch (e) { np = null; }
  const n3 = x => Number(x || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const dma = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; };
  const doc = s => { const d = String(s || '').replace(/\D/g, '');
    return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
      : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : (s || ''); };
  const campo = (rot, val) => `<div style="display:flex;gap:8px;padding:3px 0"><span style="color:#8892a0;min-width:120px">${rot}</span><b style="color:#e2e8f0">${val}</b></div>`;
  const its = Array.isArray(v.itens) ? v.itens : [];
  let tBruto = 0, tDesc = 0, tAcr = 0, tLiq = 0;
  const linhasIt = its.map(it => {
    const qtd = Number(it.qtd || 0);
    const liq = Number(it.total != null ? it.total : qtd * Number(it.unit || 0));
    const unitB = Number(it._unitOriginal || (it.dados && it.dados.preco_litro) || it.unit || 0);
    const bruto = Number(it._totalOriginal != null ? it._totalOriginal : (it.dados && it.dados.valor_total) || qtd * unitB);
    const dif = Math.round((liq - bruto) * 100) / 100;
    const desc = dif < 0 ? -dif : 0, acr = dif > 0 ? dif : 0;
    tBruto += bruto; tDesc += desc; tAcr += acr; tLiq += liq;
    return `<tr><td class="fc-td">${fcEsc(it.cod || '—')}</td><td class="fc-td">${fcEsc(it.desc || '—')}</td>
      <td class="fc-td fc-r">${it.tipo === 'abastecimento' ? n3(qtd) : fcNum(qtd, qtd % 1 ? 3 : 0)}</td>
      <td class="fc-td fc-r">${n3(unitB)}</td><td class="fc-td fc-r">${fcMoney(bruto)}</td>
      <td class="fc-td fc-r">${desc ? '<span style="color:#7ee2a0">' + fcMoney(desc) + '</span>' : '0,00'}</td>
      <td class="fc-td fc-r">${acr ? '<span style="color:#f0b45c">' + fcMoney(acr) + '</span>' : '0,00'}</td>
      <td class="fc-td fc-r"><b>${fcMoney(liq)}</b></td></tr>`;
  }).join('');
  const pags = (Array.isArray(v.pagamentos) ? v.pagamentos : []).map(p => `${fcEsc(p.nome || _fcFormaNome(p.forma))}${p.bandeira ? ' · ' + fcEsc(p.bandeira) : ''} ${fcMoney(p.valor)}`).join(' + ') || '—';
  const stNfce = String(v.nfce_status || v.status || '').toLowerCase();
  const nota = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:2px 24px;padding:12px 14px;font-size:0.82rem">
      ${campo('Cupom (NFC-e)', `nº ${fcEsc(v.numero ?? '—')} <span style="color:${stNfce === 'autorizada' ? '#7ee2a0' : '#f0b45c'};font-weight:500">· ${fcEsc(v.nfce_status || v.status || '—')}</span>`)}
      ${campo('Data / hora', v.data_venda ? new Date(v.data_venda).toLocaleString('pt-BR') : '—')}
      ${campo('Cliente', fcEsc(v.cliente_nome || 'Consumidor') + (v.cliente_cpf ? ' <span style="color:#8892a0;font-weight:400">· ' + doc(v.cliente_cpf) + '</span>' : ''))}
      ${campo('Operador', fcEsc(v.operador || '—') + (v.vendedor && v.vendedor !== v.operador ? ' <span style="color:#8892a0;font-weight:400">· vendedor ' + fcEsc(v.vendedor) + '</span>' : ''))}
      ${campo('Placa', fcEsc(v.placa || '—'))}${campo('KM', v.odometro ? fcNum(v.odometro, 0) : '—')}
      ${v.veiculo ? campo('Veículo', fcEsc(v.veiculo)) : ''}
      ${campo('Pagamento', pags)}
      ${np ? campo('Nota a prazo', `nº ${fcEsc(np.numero_nfe || '—')} · vence ${dma(np.vencimento)} · <span style="color:#f0b45c">${fcEsc(np.status || '—')}</span>${np.fatura_id ? ' · faturada' : ''}`) : ''}
      ${np && np.assinado_por ? campo('Assinada por', fcEsc(np.assinado_por) + (np.assinado_em ? ' · ' + new Date(np.assinado_em).toLocaleString('pt-BR') : '')) : ''}
      ${np && np.foto_url ? campo('Comprovante', `<a href="${fcEsc(np.foto_url)}" target="_blank" rel="noopener" style="color:#7ea8d8">ver foto</a>`) : ''}
    </div>
    ${v.nfce_chave ? `<div style="padding:0 14px 10px;font-size:0.72rem;color:#8892a0">Chave: <span style="font-family:Consolas,monospace;color:#cbd5e1">${fcEsc(String(v.nfce_chave).replace(/(\d{4})/g, '$1 ').trim())}</span></div>` : ''}`;
  const itens = `
    <div style="color:#f97316;font-weight:700;font-size:0.82rem;padding:8px 14px 4px">Itens da nota</div>
    <div style="overflow-x:auto;padding:0 8px"><table class="fc-grid"><thead><tr><th>Cód.</th><th>Item</th><th>Qtd</th><th>Val. unitário</th><th>Val. bruto</th><th>Desconto</th><th>Acréscimo</th><th>Val. líquido</th></tr></thead>
      <tbody>${linhasIt || '<tr><td class="fc-td" colspan="8" style="color:#888">Cupom sem itens gravados.</td></tr>'}
      <tr><td class="fc-td" colspan="4"><b>Total</b></td><td class="fc-td fc-r"><b>${fcMoney(tBruto)}</b></td><td class="fc-td fc-r"><b>${fcMoney(tDesc)}</b></td>
        <td class="fc-td fc-r"><b>${fcMoney(tAcr)}</b></td><td class="fc-td fc-r"><b style="color:#7ee2a0">${fcMoney(tLiq)}</b></td></tr></tbody></table></div>
    ${Math.abs(tLiq - Number(v.valor_total || 0)) > 0.009 ? `<p style="padding:6px 14px;color:#f0b45c;font-size:0.75rem">Total do cupom: ${fcMoney(v.valor_total)} (diferente da soma dos itens)</p>` : ''}
    ${tAcr > 0.009 ? `<p style="padding:4px 14px;color:#8892a0;font-size:0.72rem">Acréscimo = preço da tabela do cliente (ou da forma) sobre o valor da bomba.</p>` : ''}
    <div style="padding:10px 14px"><button class="fc-btn" onclick="${voltarJs ? fcEsc(voltarJs) : 'fcModalFechar()'}">← Voltar</button></div>`;
  fcModal(`🧾 Cupom nº ${v.numero ?? ''} — ${v.cliente_nome || 'Consumidor'}`, nota + itens); fechaVolta();
}
// PRODUTO DE LOJA NO CUPOM (19/10/2026, Florestal caixa 1206: "Venda produtos" 486,18 e o balão Itens Vendidos vazio):
// o produto marcado na lista de pendentes vai no cupom como linha 'abastecimento' com id 'prod-…' (dados.tipo 'produto').
// É loja — a mesma régua da view (loja_cupom) que soma a Venda produtos.
function _fcItemLoja(it) {
  if (!it) return false;
  if (it.tipo !== 'abastecimento' || it._loja) return true;
  const d = it.dados || {};
  return d.tipo === 'produto' || String(it.abastecimento_id || d.id || '').startsWith('prod-');
}
function fcModalItens(vs) {
  // (18/08 — pedido Ronan) SÓ PRODUTOS DE LOJA, lançamento a lançamento, com a
  // MESMA barra de ações dos outros balões (☑ espaço confere, ✎ altera, F9/F10).
  window._fcNodeAtual = 'itens';
  const d0 = ((window._fcCache || {}).porTurno || {})[window._fcTurnoAtual] || {};
  let linhas = ''; let n = 0, tot = 0;
  // 1) produtos em CUPONS transmitidos
  vs.forEach(v => {
    const its = (v.itens || []).filter(_fcItemLoja);
    if (!its.length) return;
    const val = its.reduce((s, it) => s + Number(it.total ?? (Number(it.qtd || 0) * Number(it.unit || 0))), 0);
    const qtd = its.reduce((s, it) => s + Number(it.qtd || 0), 0);
    window._fcLancBase['venda:' + v.id] = { rotulo: 'Cupom ' + (v.numero ?? ''), valor: val };
    linhas += _fcRow('venda', v.id, `<td class="fc-td">🧾 ${fcEsc(its.map(it => it.desc || it.cod).join(' + '))} <span style="color:#888;font-size:0.7rem">(cupom ${v.numero ?? ''})</span></td>
      <td class="fc-td fc-r">${fcNum(qtd, 3)}</td><td class="fc-td fc-r">${fcMoney(val)}</td>`, `fcCupomResumo('${v.id}')`);
    n++; tot += val;
  });
  // 2) produtos vendidos pela FILA (sem bico = produto)
  (d0.fila_itens || []).forEach(f => {
    if (f.bico !== null && f.bico !== undefined && f.bico !== '') return;
    const vf = Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
    window._fcLancBase['fila:' + f.id] = { rotulo: fcEsc(f.descricao) || 'Produto', valor: f.valor, forma_nome: f.forma_nome, bandeira: f.bandeira };
    linhas += _fcRow('fila', f.id, `<td class="fc-td">⏳ ${fcEsc(f.descricao) || '—'} <span style="color:#888;font-size:0.7rem">(${fcEsc(_fcRotForma(f.forma_nome, f.forma, f.bandeira)) || ''})</span></td>
      <td class="fc-td fc-r">${fcNum(f.litros || 1, 3)}</td><td class="fc-td fc-r">${fcMoney(vf)}</td>`);
    n++; tot += vf;
  });
  // 2b) produtos SEM pagamento confirmado — contam na venda (regra 19/08), só
  // não entram nos recebimentos; aqui aparecem marcados p/ fechar com o campo
  (d0.fila_sem_pgto_itens || []).forEach(f => {
    if (f.bico !== null && f.bico !== undefined && f.bico !== '') return;
    const vf = Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
    window._fcLancBase['fila:' + f.id] = { rotulo: fcEsc(f.descricao) || 'Produto', valor: f.valor, forma_nome: f.forma_nome, bandeira: f.bandeira };
    linhas += _fcRow('fila', f.id, `<td class="fc-td">⏳ ${fcEsc(f.descricao) || '—'} <span style="color:#f87171;font-size:0.7rem">(SEM pagamento confirmado)</span></td>
      <td class="fc-td fc-r">${fcNum(f.litros || 1, 3)}</td><td class="fc-td fc-r">${fcMoney(vf)}</td>`);
    n++; tot += vf;
  });
  // 3) itens lançados À MÃO (frentista esqueceu)
  (d0.manuais || []).filter(m => m.item_vendido).forEach(m => {
    window._fcLancBase['manual:' + m.id] = { rotulo: 'Item vendido — ' + (m.descricao || ''), valor: m.valor, forma_nome: m.forma_nome, secao: m.secao };
    linhas += _fcRow('manual', m.id, `<td class="fc-td">✍ ${fcEsc(m.descricao) || '—'} <span style="color:#888;font-size:0.72rem">(${fcEsc(m.forma_nome) || ''})</span></td>
      <td class="fc-td fc-r">${fcNum(m.qtd || 1, 3)}</td>
      <td class="fc-td fc-r">${fcMoney(m.valor)}</td>`);
    n++; tot += Number(m.valor || 0);
  });
  fcModalNav('📋 Itens Vendidos (produtos de loja)', `
    <div class="fc-filtros">
      <button class="fc-btn" style="color:#4ade80" onclick="fcItemVendidoForm()">➕ Lançar item vendido (esquecido)</button>
      <span style="color:#667">combustível fica na aba ⛽ Combustível Vendido · ☑ marca · ESPAÇO confere · ✎ altera</span>
    </div>
    <table class="fc-grid"><thead><tr><th></th><th>Item</th><th>Qtd</th><th>Valor</th><th></th></tr></thead>
    <tbody>${linhas || '<tr><td class="fc-td" colspan="5" style="color:#777">Nenhum produto vendido neste caixa.</td></tr>'}
    <tr><td class="fc-td" colspan="2"><b>Total</b></td><td class="fc-td"></td><td class="fc-td fc-r"><b>${fcMoney(tot)}</b></td><td class="fc-td"></td></tr></tbody></table>`
    , { topo: _fcToolbar(), rodape: _fcRodape(n, tot) });
}

// ---- LANÇAR ITEM VENDIDO ESQUECIDO (18/08): entra como venda de produto E
// como recebimento da forma escolhida — os dois lados do fechamento crescem
// juntos. Vira lançamento manual auditável (ajuste.item_vendido). ----
async function fcItemVendidoForm() {
  fcModal('➕ Lançar item vendido', '<p style="padding:20px;color:#888">Carregando produtos...</p>');
  let prods = [];
  try {
    const r = await sb.from('oct_produtos').select('id,nome,preco_venda_a')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true).order('nome');
    prods = r.data || [];
  } catch (e) {}
  window._fcProdsIV = prods;
  // VENDEDORES: a lista sai de quem REALMENTE vendeu (oct_fila_transmissao),
  // não do cadastro de pessoas. Dois motivos: a comissão casa o vendedor pelo
  // NOME, então tem de ser exatamente a mesma string que a pista grava
  // ("FULANO (POSTO)"); e o cadastro de funcionário está poluído de
  // fornecedores (BANCO INTER, distribuidoras) que nunca venderam nada.
  let vends = [];
  try {
    const de = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
    const r2 = await sb.from('oct_fila_transmissao').select('vendedor')
      .eq('empresa_id', window._fcEmpresaId).not('vendedor', 'is', null)
      .gte('criado_em', de).limit(4000);
    const vistos = new Set();
    (r2.data || []).forEach(x => {
      const v = String(x.vendedor || '').trim();
      if (v && !vistos.has(v)) { vistos.add(v); vends.push(v); }
    });
    vends.sort((x, y) => x.localeCompare(y, 'pt-BR'));
  } catch (e) {}
  fcModal('➕ Lançar item vendido', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0">
      <p style="color:#888;font-size:0.75rem;margin-bottom:10px">Produto que o frentista vendeu e esqueceu de registrar. Entra como VENDA e como RECEBIMENTO da forma escolhida (auditável como manual).</p>
      <label style="display:block;color:#9aa;font-size:0.75rem">Produto *</label>
      <select id="fciv-prod" class="fc-inp2" style="width:100%" onchange="fcIVPreco()">
        <option value="">— escolha —</option>
        ${prods.map(p => `<option value="${p.id}" data-preco="${p.preco_venda_a || 0}">${fcEsc(p.nome)}</option>`).join('')}
      </select>
      <div style="display:flex;gap:10px;margin-top:8px">
        <div><label style="display:block;color:#9aa;font-size:0.75rem">Qtd</label>
          <input id="fciv-qtd" type="number" step="0.001" value="1" class="fc-inp2" style="width:90px" oninput="fcIVPreco()"></div>
        <div><label style="display:block;color:#9aa;font-size:0.75rem">Valor total (R$) *</label>
          <input id="fciv-valor" type="number" step="0.01" class="fc-inp2" style="width:130px"></div>
        <div><label style="display:block;color:#9aa;font-size:0.75rem">Forma de pagamento</label>
          <select id="fciv-forma" class="fc-inp2" style="width:170px">
            ${['Dinheiro', 'Crédito', 'Débito', 'Pix', 'Cartão Frota', 'Nota a prazo'].map(f => `<option>${f}</option>`).join('')}
          </select></div>
      </div>
      <div style="margin-top:8px">
        <label style="display:block;color:#9aa;font-size:0.75rem">Vendedor * <span style="color:#666">(conta para a comissão)</span></label>
        <select id="fciv-vend" class="fc-inp2" style="width:100%">
          <option value="">— escolha o vendedor —</option>
          ${vends.map(v => `<option value="${fcEsc(v)}">${fcEsc(v)}</option>`).join('')}
        </select>
        ${vends.length ? '' : '<div style="color:#a63;font-size:0.72rem;margin-top:3px">⚠ nenhum vendedor encontrado nos últimos 120 dias — o item entra sem comissão</div>'}
      </div>
      <button class="fc-btn azul" data-fc-f1="1" style="width:100%;margin-top:14px" onclick="fcItemVendidoSalvar()">💾 Lançar (F1)</button>
      <div id="fciv-msg" style="margin-top:8px;font-size:0.78rem;color:#f87171"></div>
    </div>`);
}

function fcIVPreco() {
  const sel = document.getElementById('fciv-prod');
  const preco = Number((sel.selectedOptions[0] || {}).dataset?.preco || 0);
  const qtd = parseFloat(document.getElementById('fciv-qtd').value) || 0;
  if (preco > 0 && qtd > 0) document.getElementById('fciv-valor').value = (preco * qtd).toFixed(2);
}

async function fcItemVendidoSalvar() {
  // F1 = INCLUIR (v188): uma gravação por vez, como no Incluir lançamento
  if (window._fcIncluindo) return;
  window._fcIncluindo = true;
  try { return await _fcItemVendidoSalvar(); }
  finally { window._fcIncluindo = false; }
}
async function _fcItemVendidoSalvar() {
  if (!podeOuAvisa('fcaixa.item_vendido')) return;
  const sel = document.getElementById('fciv-prod');
  const nome = (sel.selectedOptions[0] || {}).textContent || '';
  const qtd = parseFloat(document.getElementById('fciv-qtd').value) || 1;
  const valor = parseFloat(document.getElementById('fciv-valor').value);
  const forma = document.getElementById('fciv-forma').value;
  const vendEl = document.getElementById('fciv-vend');
  const vendedor = vendEl ? String(vendEl.value || '').trim() : '';
  const msg = document.getElementById('fciv-msg');
  if (!sel.value) { msg.textContent = 'Escolha o produto.'; return; }
  if (isNaN(valor) || valor <= 0) { msg.textContent = 'Informe o valor.'; return; }
  // sem vendedor a venda entraria em "(sem vendedor)" na comissão e ninguém
  // receberia por ela -- que é justamente o que este lançamento quer consertar
  if (vendEl && vendEl.options.length > 1 && !vendedor) {
    msg.textContent = 'Escolha o vendedor — é ele quem recebe a comissão.'; return;
  }
  const secao = _fcGrupoNome(forma, '');
  const refId = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
  const { error } = await sb.from('oct_fc_lancamentos').insert({
    empresa_id: window._fcEmpresaId, turno_id: window._fcTurnoAtual,
    ref_tipo: 'manual', ref_id: refId, conferido: false,
    ajuste: { manual: true, item_vendido: true, secao, valor, qtd,
              forma_nome: forma, descricao: nome, produto_id: sel.value,
              vendedor: vendedor || null },
  });
  if (error) { msg.textContent = 'Erro: ' + error.message; return; }
  _fcToast('✔ Item vendido lançado');
  await fcRecarregar('itens');
}
// cupom pago (no todo ou em parte) com NOTA A PRAZO. No cupom emitido pelo Octano a forma vem
// no pagamento (05 / "NOTA A PRAZO"). No cupom espelhado do TecnoX o pagamento a prazo NÃO vem
// (o título mora em oct_pdv_notas_prazo), então o sinal é o cupom 'tecnox' sem pagamento com valor.
function _fcCupomAPrazo(v) {
  const pgs = Array.isArray(v.pagamentos) ? v.pagamentos : [];
  if (pgs.some(p => _fcGrupoNome(p.nome || p.forma_nome || p.forma, p.forma) === 'prazo')) return true;
  return String(v.status || '').toLowerCase() === 'tecnox' && !pgs.some(p => Number(p.valor || 0) > 0);
}

// COMBUSTÍVEL VENDIDO — com o filtro "Só a prazo" (06/10/2026, pedido do Ronan): litros e valor
// vendidos aos clientes de nota a prazo, por combustível e por cliente.
// Junto, três acertos da lista (turno 1188 do Florestal mostrava 2.231 L num turno de 1.559 L):
//  - cupom EXCLUÍDO do fechamento não é venda (o cupom do Octano que repete o do TecnoX somava
//    a mesma venda duas vezes); o que saiu pelo "Substituir pelo extrato" continua sendo venda;
//  - produto de loja lançado com item 'abastecimento' (PARAFLU) não é combustível;
//  - o valor é o total do item no cupom, quando o cupom traz (o arredondamento de litros × preço
//    somava centavos a mais).
function fcModalCombustivel(vs, soPrazo) {
  if (vs) window._fcComb = Object.assign(window._fcComb || {}, { vs });
  const st = window._fcComb || { vs: [] };
  soPrazo = !!soPrazo;
  const cliDaNota = {};
  (st.notas || []).forEach(n => { if (n.numero_nfe != null) cliDaNota[String(n.numero_nfe)] = n.cliente_nome; });
  // VENDIDO É IMUTÁVEL (v194) — 01/12/2026, Ronan (Florestal caixa 1250: o cupom 7963, diesel S-500 R$ 5,00, ✖ excluído
  // porque o Pix CNPJ não chegou, sumia daqui): "não pode sair de la não, la tem que ser imutável, fiel ao que realmente foi
  // vendido, não ao que foi recebido". O ✖ e o ✎ do fechamento mexem só no RECEBIDO; aqui conta todo cupom não cancelado,
  // e cada abastecimento uma vez só (cupom em dobro do mesmo abastecimento não dobra o litro). Só no turno ESPELHADO do
  // TecnoX o cupom excluído segue fora: lá ele era o cupom do Octano que repetia o do TecnoX (turno 1188, 06/10).
  const espelhado = (st.vs || []).some(v => String(v.status || '').toLowerCase() === 'tecnox');
  const excl = v => { const a = ((window._fcConf || {})['venda:' + v.id] || {}).ajuste; return !!(a && a.excluido && !a.extrato_lote); };
  const vale = (st.vs || []).filter(v => !(espelhado && excl(v)))
    .sort((a, b) => (excl(a) ? 1 : 0) - (excl(b) ? 1 : 0));   // o não excluído primeiro: no par em dobro, é ele que conta
  const usados = soPrazo ? vale.filter(_fcCupomAPrazo) : vale;
  const nExcl = usados.filter(excl).length;
  const map = {}, porCli = {}, abVisto = new Set();
  let totL = 0, totV = 0;
  usados.forEach(v => (v.itens || []).forEach(it => {
    if (_fcItemLoja(it)) return;
    const abId = String(it.abastecimento_id || (it.dados || {}).id || '');
    if (abId) { if (abVisto.has(abId)) return; abVisto.add(abId); }
    const k = it.desc || 'Combustível';
    const litros = Number(it.qtd || 0);
    const valor = it.total != null ? Number(it.total) : Math.round(litros * Number(it.unit || 0) * 100) / 100;
    if (!map[k]) map[k] = { desc: k, litros: 0, valor: 0 };
    map[k].litros += litros; map[k].valor += valor;
    totL += litros; totV += valor;
    if (soPrazo) {
      const cli = String(v.cliente_nome || cliDaNota[String(v.numero)] || '(cliente não informado)').trim();
      const c = porCli[cli] = porCli[cli] || { litros: 0, valor: 0, comb: {} };
      c.litros += litros; c.valor += valor;
      const cc = c.comb[k] = c.comb[k] || { litros: 0, valor: 0 };
      cc.litros += litros; cc.valor += valor;
    }
  }));
  const tot = (rot, l, v, col) => `<tr><td class="fc-td"${col ? ` colspan="${col}"` : ''}><b>${rot}</b></td>
    <td class="fc-td fc-r"><b>${fcNum(l, 3)} L</b></td><td class="fc-td fc-r"><b>${fcMoney(v)}</b></td></tr>`;
  const linhas = Object.values(map).map(m => `<tr><td class="fc-td">${fcEsc(m.desc)}</td>
    <td class="fc-td fc-r">${fcNum(m.litros, 3)} L</td><td class="fc-td fc-r">${fcMoney(m.valor)}</td></tr>`).join('');
  let html = linhas
    ? `<table class="fc-grid"><thead><tr><th>Combustível</th><th>Litros</th><th>Valor</th></tr></thead><tbody>${linhas}${tot('Total', totL, totV)}</tbody></table>`
    : `<p style="padding:14px;color:#888">${soPrazo ? 'Nenhum combustível vendido a prazo neste turno.' : 'Nenhum combustível em cupom neste turno.'}</p>`;
  if (soPrazo && linhas) {
    const clis = Object.keys(porCli).sort((a, b) => porCli[b].valor - porCli[a].valor);
    html += `<div style="color:#f97316;font-weight:700;font-size:0.8rem;margin:14px 0 4px">Por cliente — ${clis.length} cliente(s)</div>
      <table class="fc-grid"><thead><tr><th>Cliente</th><th>Combustível</th><th>Litros</th><th>Valor</th></tr></thead><tbody>${
        clis.map(cli => {
          const c = porCli[cli]; const ks = Object.keys(c.comb);
          return ks.map((k, i) => `<tr><td class="fc-td">${i === 0 ? fcEsc(cli) : ''}</td><td class="fc-td">${fcEsc(k)}</td>
            <td class="fc-td fc-r">${fcNum(c.comb[k].litros, 3)} L</td><td class="fc-td fc-r">${fcMoney(c.comb[k].valor)}</td></tr>`).join('')
            + (ks.length > 1 ? `<tr><td class="fc-td"></td><td class="fc-td" style="color:#9aa">total do cliente</td>
            <td class="fc-td fc-r" style="color:#9aa">${fcNum(c.litros, 3)} L</td><td class="fc-td fc-r" style="color:#9aa">${fcMoney(c.valor)}</td></tr>` : '');
        }).join('')}${tot('Total a prazo', totL, totV, 2)}</tbody></table>`;
  }
  const bt = (rot, ligado, arg) => `<button class="fc-btn mini" style="${ligado ? 'background:#f97316;border-color:#f97316;color:#111;font-weight:700' : ''}" onclick="fcModalCombustivel(null, ${arg})">${rot}</button>`;
  fcModalNav('Combustível Vendido', html, {
    topo: `<div class="fc-filtros" style="gap:5px">${bt('Todos', !soPrazo, 'false')}${bt('Só a prazo', soPrazo, 'true')}
      <span style="color:#667;font-size:0.72rem;margin-left:8px">${soPrazo ? 'cupons pagos com nota a prazo' : 'todos os cupons do turno'} — ${usados.length} cupom(ns)${nExcl ? ` · <span style="color:#f0b45c" title="O ✖ do fechamento tira o recebimento, não a venda: o combustível saiu da bomba e o cupom foi emitido">${nExcl} com recebimento excluído no fechamento — a venda conta</span>` : ''}</span></div>`,
  });
}
function fcModalVendedor(vs) {
  const map = {};
  vs.forEach(v => { const k = v.vendedor || v.operador || '—'; map[k] = (map[k] || 0) + Number(v.valor_total || 0); });
  const linhas = Object.entries(map).sort((a, b) => b[1] - a[1]).map(([k, val]) => `<tr>
    <td class="fc-td">${fcEsc(k)}</td><td class="fc-td fc-r">${fcMoney(val)}</td></tr>`).join('');
  fcModalNav('Demonstrativo por Vendedor', `<table class="fc-grid"><thead><tr><th>Vendedor</th><th>Total</th></tr></thead><tbody>${linhas}</tbody></table>`);
}
// ÁREA DO BALÃO (16/11/2026, Ronan: "quando abre uma aba dentro do fechamento de caixa ela abre muito alta, quero que ela
// abra no máximo nesse intervalo" — o quadro Recebimentos + Vendas/Saídas + painel, abaixo do cabeçalho do caixa e ao lado da
// árvore). Devolve o retângulo VISÍVEL dessa área na janela ({left, top, width, height} em px) ou null quando o detalhe do
// caixa não está na tela (lista, outro módulo) ou a área visível é pequena demais — aí vale o CSS de sempre (8vh / 88vh).
function _fcModalArea(rolar) {
  const corpo = document.querySelector('.fc-corpo');
  if (!corpo || !corpo.getBoundingClientRect) return null;
  const M = 6;   // respiro dentro da área
  const calc = () => {
    const rc = corpo.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth, vh = window.innerHeight || document.documentElement.clientHeight;
    let left = rc.left;
    const tree = corpo.querySelector('.fc-tree');
    if (tree) {   // ao lado da árvore (se ela estiver na lateral e sobrar largura — em tela estreita a árvore pode empilhar)
      const rt = tree.getBoundingClientRect();
      if (rt.width > 0 && rc.right - rt.right >= 400) left = rt.right;
    }
    return { l: Math.max(left, 0) + M, t: Math.max(rc.top, 0) + M, r: Math.min(rc.right, vw) - M, b: Math.min(rc.bottom, vh) - M, cheio: rc.height };
  };
  let a = calc();
  // TELA BAIXA (monitor do posto): o quadro começa no meio da janela e sobra pouca altura visível. Em vez de voltar a abrir
  // lá em cima, a página rola até o quadro encostar no topo da janela e o balão abre dentro dele.
  if (rolar !== false && a.b - a.t < 360 && a.cheio > (a.b - a.t) + 40 && corpo.scrollIntoView) {
    try { corpo.scrollIntoView({ block: 'start' }); } catch (e) { /* segue com o que der */ }
    a = calc();
  }
  if (a.r - a.l < 360 || a.b - a.t < 300) return null;
  return { left: Math.round(a.l), top: Math.round(a.t), width: Math.round(a.r - a.l), height: Math.round(a.b - a.t) };
}
function fcModal(titulo, html, opts) {
  window._fcModalVolta = false;   // editor de lançamento liga isto p/ voltar ao balão
  opts = opts || {};
  let m = document.getElementById('fc-modal');
  if (!m) { m = document.createElement('div'); m.id = 'fc-modal'; document.body.appendChild(m); }
  // topo (ações/filtros) e pé (somatório) FIXOS; só a lista rola (pedido 19/08)
  m.innerHTML = `<div class="fc-modal-bg" onclick="fcModalFechar()"></div>
    <div class="fc-modal-cx"><div class="fc-modal-tit">${fcEsc(titulo)}${opts.nav ? _fcModalNavHtml() : ''}<span onclick="fcModalFechar()" style="cursor:pointer;float:right">✕</span></div>
    ${opts.topo ? `<div class="fc-modal-topo">${opts.topo}</div>` : ''}
    ${opts.lado
      ? `<div class="fc-modal-corpo fc-corpo-flex"><div class="fc-corpo-scroll">${html}</div><div class="fc-corpo-lado">${opts.lado}</div></div>`
      : `<div class="fc-modal-corpo">${html}</div>`}
    ${opts.rodape ? `<div class="fc-modal-pe">${opts.rodape}</div>` : ''}</div>`;
  // arrastável pela barra do título + redimensionável (canto inferior direito)
  if (typeof octArrastavel === 'function')
    octArrastavel(m.querySelector('.fc-modal-cx'), m.querySelector('.fc-modal-tit'));
  // abre dentro da área das colunas do fechamento (16/11/2026): topo no topo da área, centrado nela, sem passar dela
  const _ar = _fcModalArea(), _cx0 = m.querySelector('.fc-modal-cx');
  // a janela de assunto (aberta pela árvore, opts.nav) já abre AMPLIADA (16/11/2026, Ronan: "quando a aba abrir, já abrir
  // ampliado, sem precisar ficar ampliando manualmente" — com 1020 px a lista ganhava barra horizontal e os botões da linha
  // ficavam cortados): largura toda da área. Formulário/detalhe (✎, ➕, 🗑, cupom) continua com até 1020 px.
  if (_ar && _cx0) Object.assign(_cx0.style, {
    top: _ar.top + 'px', left: (_ar.left + _ar.width / 2) + 'px', boxSizing: 'border-box',
    width: (opts.nav ? _ar.width : Math.min(1020, _ar.width)) + 'px', maxWidth: _ar.width + 'px', maxHeight: _ar.height + 'px',
  });
  // trocou de caixa pelas setas da janela: ela fica onde o usuário tinha arrastado
  if (opts.nav && window._fcNavPos) {
    const cx = m.querySelector('.fc-modal-cx');
    if (cx) Object.assign(cx.style, { position: 'fixed', margin: '0', transform: 'none' }, window._fcNavPos);
  }
}

// SETAS ENTRE CAIXAS NAS JANELAS DE ASSUNTO (19/10/2026, pedido do Ronan: "colocar essa mesma setinha em todas as
// telas que abrem, para facilitar a navegação entre os caixa no mesmo assunto"). Mesmas regras do ⏮◀▶⏭ do topo
// (fcNavTurno); a janela reabre o MESMO assunto (window._fcNodeAtual) no caixa novo.
function fcModalNav(titulo, html, opts) { return fcModal(titulo, html, Object.assign({}, opts || {}, { nav: true })); }
function _fcModalNavHtml() {
  const ts = _fcTurnosNav();
  const i = ts.findIndex(x => x.id === window._fcTurnoAtual);
  if (i < 0 || !window._fcNodeAtual) return '';
  const t = ts[i];
  let dia = '';
  const dt = new Date(t.aberto_em);
  if (!isNaN(dt)) dia = String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0');
  const op = String(t.operador || '').trim().split(/\s+/)[0] || '';
  const b = (onde, txt, tit, off) => `<button class="fc-btn mini" ${off ? 'disabled' : ''} title="${tit}" onclick="event.stopPropagation();fcNavTurnoNo(${typeof onde === 'string' ? "'" + onde + "'" : onde})">${txt}</button>`;
  return `<span class="fc-modal-nav">${b('first', '⏮', 'Primeiro caixa', i <= 0)}${b(-1, '◀', 'Caixa anterior', i <= 0)}`
    + `${b(1, '▶', 'Próximo caixa', i >= ts.length - 1)}${b('last', '⏭', 'Último caixa', i >= ts.length - 1)}`
    + `<span class="fc-modal-nav-txt">Caixa ${fcEsc(String(t.numero || ''))}${dia ? ' · ' + fcEsc(dia) : ''}${op ? ' · ' + fcEsc(op) : ''} · ${i + 1} de ${ts.length}</span></span>`;
}
async function fcNavTurnoNo(onde) {
  const tipo = window._fcNodeAtual, antes = window._fcTurnoAtual;
  const cx = document.querySelector('#fc-modal .fc-modal-cx');
  window._fcNavPos = cx && cx.style.position === 'fixed'
    ? { left: cx.style.left, top: cx.style.top, width: cx.style.width, height: cx.style.height } : null;
  fcNavTurno(onde);                          // troca o caixa da tela de trás (pelo cache, na hora)
  if (!tipo || window._fcTurnoAtual === antes) { window._fcNavPos = null; return; }
  window._fcSel.clear();                     // marcados de um caixa não vão para o outro
  try { await fcNode(tipo); } finally { window._fcNavPos = null; }
}

// fechar SEM salvar: se veio do editor (✎/➕), volta pra tela de conferência
// do balão em vez de cair na tela inicial do fechamento (pedido Ronan 19/08)
function fcModalFechar() {
  const volta = window._fcModalVolta;
  window._fcModalVolta = false;
  const m = document.getElementById('fc-modal');
  if (m) m.remove();
  if (volta && window._fcNodeAtual) fcNode(window._fcNodeAtual);
}
async function fcSalvarObs() {
  const turnoId = window._fcTurnoAtual; const txt = document.getElementById('fc-obs')?.value || '';
  let num = '';
  try {
    const { error } = await sb.from('oct_pdv_turnos').update({ observacao: txt }).eq('id', turnoId);
    if (error) throw error;
    // salvo: o rascunho sai e o cache já fica com o texto novo (o próximo redesenho mostra o salvo)
    delete (window._fcObsRasc || {})[turnoId];
    const tc = (((window._fcCache || {}).turnos) || []).find(x => x.id === turnoId);
    if (tc) tc.observacao = txt;
    num = tc && tc.numero != null ? String(tc.numero) : '';
  } catch (e) { alert('Não foi possível salvar a observação: ' + ((e && e.message) || e) + '\nO texto continua no campo.'); return; }
  // salvou: aviso com OK (v182) — fica na tela até o OK (antes era o balão verde, que sumia sozinho)
  await _fcAvisoOk('✔ Observação salva', [num ? 'Caixa ' + num : '', txt.trim() ? '' : 'A observação ficou em branco.'].filter(Boolean).join(String.fromCharCode(10)));
}

// confirma a conferência de caixa físico e persiste no turno (esperado, diferença,
// quem/quando conferiu). O gerente audita o dinheiro contado × esperado aqui.
// A DIFERENÇA JÁ FOI RESOLVIDA? Uma função só, porque o quadro (que zera o
// Resultado do Caixa) e o fechamento (que decide se pergunta o responsável)
// PRECISAM concordar. Enquanto cada um tinha a sua leitura, o quadro mostrava
// "Resultado 0,00 · Falta — Marlon" e o botão Confirmar pedia o responsável de
// novo, como se nada tivesse sido lançado (25/08).
//   FALTA -> resolvida quando tem responsável E título gerado (virou cobrança).
//   SOBRA -> não existe título a gerar; basta o responsável registrado.
//   O REGISTRO VALE PARA O VALOR LANÇADO (04/11/2026, AC caixas 840/841): reaberto e fechado de novo com outra
//   diferença, o caixa seguia "resolvido" pelo nome antigo e o título ficava com o valor da 1ª vez. Valor ou tipo
//   diferentes do apurado agora = não resolvida (pergunta de novo e o título acompanha).
function _fcDifStatus(turnoId, difApurada) {
  const a = ((window._fcConf || {})['diferenca:' + turnoId] || {}).ajuste;
  const respNome = (a && a.responsavel) ? String(a.responsavel) : '';
  const temTitulo = !!(a && a.titulo_gerado);
  const dif = Number(difApurada || 0);
  const confere = !!a && Math.abs(Number(a.valor || 0) - Math.abs(dif)) < 0.01 && a.tipo === (dif < 0 ? 'falta' : 'sobra');
  const resolvida = !!respNome && confere && (dif > 0 ? true : temTitulo);
  const mudou = !!respNome && !confere && Math.abs(dif) >= 0.01;
  return { respNome, temTitulo, resolvida, mudou, regTipo: (a && a.tipo) || '', regValor: Number((a && a.valor) || 0) };
}

async function fcConfirmarCaixa(turnoId) {
  if (!podeOuAvisa('fcaixa.fechar')) return;
  const d = (window._fcCache && window._fcCache.porTurno || {})[turnoId];
  if (!d) { alert('Dados do turno ainda carregando — tente de novo.'); return; }
  const dif = d.diferenca_caixa || 0;
  // FALTA/SOBRA apurada → antes de fechar, IDENTIFICA O RESPONSÁVEL (pedido
  // Ronan 19/08): a diferença fica em nome do funcionário, registrada no caixa.
  const st = _fcDifStatus(turnoId, dif);
  // CAIXA REABERTO (07/11/2026): o título da falta saiu do Faturar ao reabrir; se a falta continua a MESMA que foi lançada,
  // fecha sem perguntar de novo e o título volta para a mesma pessoa. Mudou o valor → pergunta (modal), como antes.
  const reg = ((window._fcConf || {})['diferenca:' + turnoId] || {}).ajuste;
  if (dif <= -0.01 && reg && reg.tipo === 'falta' && reg.pessoa_id && st.respNome && !st.temTitulo
      && Math.abs(Number(reg.valor || 0) - Math.abs(dif)) < 0.01 && !(await _fcTituloDifExistente(turnoId))) {
    const L0 = String.fromCharCode(10);
    if (!confirm('Confirmar a conferência deste caixa?' + L0 + L0 + 'Falta de ' + fcMoney(Math.abs(dif)) + ' já lançada para '
      + st.respNome + '.' + L0 + 'O título volta para o Faturar no nome dele.')) return;
    await _fcConfirmarGravar(turnoId, st.respNome, reg.pessoa_id);
    return;
  }
  // SÓ PERGUNTA SE AINDA NÃO FOI LANÇADA. Antes olhava só a diferença apurada,
  // que continua valendo -58,23 mesmo depois de resolvida — então o botão pedia
  // o responsável de novo, com a quebra já em nome do colaborador e o Resultado
  // do Caixa em 0,00 (Ronan 25/08).
  if (Math.abs(dif) >= 0.01 && !st.resolvida) { _fcModalResponsavel(turnoId, dif); return; }
  const L = String.fromCharCode(10);
  const linhaDif = st.resolvida
    ? L + (dif < 0 ? 'Falta' : 'Sobra') + ' de R$ ' + Math.abs(dif).toFixed(2).replace('.', ',')
      + ' já lançada para ' + st.respNome + (st.temTitulo ? ' (título gerado).' : '.')
      + L + 'Resultado do Caixa: 0,00.'
    : L + 'Caixa confere (sem diferença).';
  if (!confirm('Confirmar a conferência deste caixa?' + L + L
    + 'Esperado: R$ ' + Number(d.dinheiro_esperado || 0).toFixed(2).replace('.', ',')
    + L + 'Contado: R$ ' + Number(d.dinheiro_contado || 0).toFixed(2).replace('.', ',')
    + linhaDif)) return;
  await _fcConfirmarGravar(turnoId, null);
}

// modal de identificação do responsável pela falta/sobra
// nome "solto" (operador/vendedor) -> pessoa cadastrada. O turno guarda
// "marlon"/"LUAN" e o cadastro "Marlon de Souza Maia": compara sem acento,
// em minúsculas, e aceita quando um contém o primeiro nome do outro.
function _fcNorm(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
function _fcCasaPessoa(nome, pessoas) {
  const n = _fcNorm(nome);
  if (!n) return null;
  let p = pessoas.find(x => _fcNorm(x.nome) === n);
  if (p) return p;
  const p1 = n.split(' ')[0];
  p = pessoas.find(x => _fcNorm(x.nome).split(' ')[0] === p1);
  if (p) return p;
  return pessoas.find(x => _fcNorm(x.nome).indexOf(n) === 0 || n.indexOf(_fcNorm(x.nome).split(' ')[0]) === 0) || null;
}

async function _fcModalResponsavel(turnoId, dif) {
  const cache = window._fcCache || {};
  const t = (cache.turnos || []).find(x => x.id === turnoId) || {};
  const d = (cache.porTurno || {})[turnoId] || {};
  const nomes = new Set();
  if (t.operador) nomes.add(String(t.operador).trim());
  (d.fila_itens || []).concat(d.fila_sem_pgto_itens || []).forEach(f => {
    if (f.vendedor) nomes.add(String(f.vendedor).trim());
  });
  // funcionários cadastrados: é a eles que o vale pode ser lançado
  let pessoas = [];
  try {
    // CLASSIFICACOES, nao `tipo`: o frentista costuma ser tipo='cliente'
    // (compra fiado aqui) com 'funcionario' na classificacao. Mesmo criterio de
    // fcDifResponsavel.
    pessoas = await _fcFuncionariosDoPosto();   // do posto + compartilhados (30/10/2026)
  } catch (e) { /* segue sem cadastro: dá para registrar o nome mesmo assim */ }
  window._fcRespPessoas = pessoas;

  const tipo = dif < 0 ? 'FALTA' : 'SOBRA';
  const cor = dif < 0 ? '#e06c6c' : '#7ee2a0';
  // FALTA: o funcionário deve ao posto -> vale já vem marcado.
  // SOBRA: dinheiro a mais no caixa não é crédito dele por padrão.
  const marcado = dif < 0 ? 'checked' : '';
  const podeTitulo = dif < 0;   // só a falta gera título a receber
  // já lançada com outro valor (caixa reaberto e mexido): diz o que estava e já marca quem era (04/11/2026)
  const st = _fcDifStatus(turnoId, dif);
  const antes = st.mudou ? st.respNome : '';
  // NINGUÉM VEM MARCADO (05/11/2026, Ronan: "coloquei a falta de caixa em nome do everton e ficou registrada em nome do
  // estevão"): o caixa 1186 tinha falta de 51,47 lançada para o Estevão pelo espelho do TecnoX; refechado com 666,00, o
  // modal marcou o Estevão sozinho e o título nasceu no nome dele. O aviso abaixo diz quem era; quem escolhe é o gerente.
  const marcaAntes = () => '';
  const opcao = (n) => {
    const p = _fcCasaPessoa(n, pessoas);
    const tag = p ? '<span style="color:#7ee2a0;font-size:0.72rem"> · cadastrado</span>'
      : '<span style="color:#f0b45c;font-size:0.72rem"> · sem cadastro (não gera vale)</span>';
    return `<label style="display:flex;gap:8px;padding:6px 8px;border:1px solid #2a2d3e;border-radius:6px;margin-bottom:5px;cursor:pointer;align-items:center">
      <input type="radio" name="fcresp" value="${fcEsc(n)}" data-pid="${p ? p.id : ''}" ${marcaAntes(n)}>
      <span>${fcEsc(n)}${tag}</span></label>`;
  };
  const doTurno = [...nomes].sort();
  const outros = pessoas.filter(p => !doTurno.some(n => _fcCasaPessoa(n, [p])));
  const avisoAntes = antes ? `<p style="margin-bottom:12px;padding:8px 10px;border:1px solid #5a4a22;border-radius:6px;background:#1d1a10;color:#f0c674">
      Este caixa já tinha <b>${fcEsc(st.regTipo)} de ${fcMoney(st.regValor)}</b> lançada para <b>${fcEsc(antes)}</b> e mudou depois.
      ${dif < 0 ? 'O título dele no Faturar passa para ' + fcMoney(Math.abs(dif)) + '.' : 'O título de falta, se houver, sai do Faturar.'}</p>` : '';

  fcModal('👤 Responsável pela diferença de caixa', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0">
      <p style="margin-bottom:12px">Foi apurada <b style="color:${cor}">${tipo} de ${fcMoney(Math.abs(dif))}</b> neste caixa.
      Identifique o funcionário responsável para fechar a conferência:</p>
      ${avisoAntes}
      ${doTurno.map(opcao).join('')}
      ${outros.length ? `<div style="color:#8892a0;font-size:0.75rem;margin:8px 0 4px">outros funcionários</div>`
        + outros.map(p => `<label style="display:flex;gap:8px;padding:6px 8px;border:1px solid #2a2d3e;border-radius:6px;margin-bottom:5px;cursor:pointer">
            <input type="radio" name="fcresp" value="${fcEsc(p.nome)}" data-pid="${p.id}" ${marcaAntes(p.nome)}><span>${fcEsc(p.nome)}</span></label>`).join('') : ''}
      <label style="display:flex;gap:8px;padding:6px 8px;border:1px solid #2a2d3e;border-radius:6px;cursor:pointer;align-items:center">
        <input type="radio" name="fcresp" value="" data-pid="">
        <span>Outro:</span>
        <input id="fcresp-outro" class="fc-inp2" style="flex:1" placeholder="nome do funcionário"
          onfocus="this.closest('label').querySelector('input[type=radio]').checked=true">
      </label>

      ${podeTitulo ? `<label style="display:flex;gap:8px;align-items:flex-start;margin-top:14px;padding:10px;border:1px solid #3a4a2a;border-radius:6px;background:#131a12;cursor:pointer">
        <input type="checkbox" id="fcresp-vale" ${marcado} style="margin-top:2px">
        <span>Gerar <b>título a faturar</b> no nome dele
          <div style="color:#8892a0;font-size:0.75rem;margin-top:3px">
            ${dif < 0
              ? 'Entra no Faturar (Notas/Títulos em Aberto) como título de ' + fcMoney(Math.abs(dif)) + ' para descontar do colaborador.'
              : 'Sobra não vira título a receber — aqui o posto é que deve à pessoa. Só o responsável fica registrado.'}
          </div></span>
      </label>` : ''}

      <div style="display:flex;gap:8px;margin-top:14px">
        <button class="fc-btn" onclick="fcModalFechar()">Cancelar</button>
        <button class="fc-btn azul" style="flex:1" onclick="_fcRespSalvar('${turnoId}', ${dif})">✔ Registrar e fechar caixa</button>
      </div>
    </div>`);
}

async function _fcRespSalvar(turnoId, dif) {
  const sel = document.querySelector('input[name=fcresp]:checked');
  let nome = sel ? sel.value : '';
  let pid = sel ? (sel.dataset.pid || '') : '';
  if (sel && !nome) {
    nome = (document.getElementById('fcresp-outro') || {}).value || '';
    const p = _fcCasaPessoa(nome, window._fcRespPessoas || []);
    pid = p ? p.id : '';
  }
  nome = String(nome || '').trim();
  if (!nome) { alert('Informe o funcionário responsável pela diferença.'); return; }
  const querVale = !!(document.getElementById('fcresp-vale') || {}).checked;
  if (querVale && !pid) {
    if (!confirm('"' + nome + '" não está cadastrado como funcionário.' + N2
      + 'A diferença fica registrada no caixa, mas NÃO vai para a conta dele.' + N2
      + 'Cadastre em Pessoas (tipo funcionário) para poder descontar. Continuar assim?')) return;
  }
  fcModalFechar();
  await _fcConfirmarGravar(turnoId, nome, querVale ? pid : '');
}

// NOTA A PRAZO lançada à mão vira TÍTULO (29/10/2026, Ronan: "criei uma notinha do geraldo sebastiao que não estava
// dentro do octano, e ela não foi para fatura"): o ✍ ficava só no F.Caixa e o Faturar lê oct_pdv_notas_prazo. Data =
// a do caixa. A observação NÃO leva "do TecnoX": o F.Caixa soma só o ✍ (o título não entra em rec.prazo de novo).
// títulos e cupons do MESMO cliente, de um dia antes a um dia depois do caixa, com valor parecido (até 2% ou R$ 1,00)
async function _fcNpDuplicadas(turnoId, clienteId, valor) {
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId) || {};
  const base = new Date(t.aberto_em || Date.now()).getTime();
  const de = new Date(base - 86400000).toISOString(), ate = new Date(new Date(t.fechado_em || t.aberto_em || Date.now()).getTime() + 86400000).toISOString();
  const tol = Math.max(1, Math.abs(valor) * 0.02);
  const perto = v => Math.abs(Number(v || 0) - valor) <= tol;
  const dh = s => { try { return new Date(s).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
  const out = [];
  const { data: ts } = await sb.from('oct_pdv_notas_prazo').select('numero_nfe,valor,valor_original,registrado_em,status,fatura_id')
    .eq('empresa_id', window._fcEmpresaId).eq('cliente_id', clienteId).gte('registrado_em', de).lte('registrado_em', ate).neq('status', 'cancelado');
  (ts || []).filter(x => perto(x.valor) || perto(x.valor_original)).forEach(x =>
    out.push('título R$ ' + fcMoney(x.valor) + (x.numero_nfe ? ' (cupom ' + x.numero_nfe + ')' : ' (sem cupom)') + ' de ' + dh(x.registrado_em)
      + (x.status === 'faturado' ? ' — já está em fatura' : x.status === 'pago' ? ' — já pago' : '')));
  const { data: p } = await sb.from('oct_pessoas').select('documento').eq('id', clienteId).maybeSingle();
  const doc = String((p && p.documento) || '').replace(/\D/g, '');
  let q = sb.from('oct_pdv_vendas').select('numero,valor_total,data_venda,status').eq('empresa_id', window._fcEmpresaId)
    .gte('data_venda', de).lte('data_venda', ate).neq('status', 'cancelada');
  const fmt = doc.length === 14 ? doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
    : doc.length === 11 ? doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '';
  q = doc.length >= 11 ? q.or('cliente_id.eq.' + clienteId + ',cliente_cpf.eq.' + doc + (fmt ? ',cliente_cpf.eq."' + fmt + '"' : '')) : q.eq('cliente_id', clienteId);
  const { data: vs } = await q;
  (vs || []).filter(v => perto(v.valor_total)).forEach(v => out.push('cupom ' + v.numero + ' de R$ ' + fcMoney(v.valor_total) + ' em ' + dh(v.data_venda)));
  return out;
}
async function _fcTituloDoManual(turnoId, a) {
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId) || {};
  const valor = Math.round(Number(a.valor || 0) * 100) / 100;
  const obs = 'Nota a prazo lançada à mão no F.Caixa — caixa ' + (t.numero != null ? t.numero : '') + ' (' + (_fcData(t.aberto_em) || '') + ')'
    + (a.descricao && a.descricao !== a.cliente_nome ? ' — ' + a.descricao : '') + ' — por ' + (await _fcAutor());
  const { data, error } = await sb.from('oct_pdv_notas_prazo').insert({
    empresa_id: window._fcEmpresaId, turno_id: turnoId,
    cliente_id: a.cliente_id, cliente_nome: a.cliente_nome,
    valor, valor_original: valor, forma_nome: 'Nota a prazo', status: 'aberto',
    registrado_em: t.aberto_em || new Date().toISOString(), criado_em: new Date().toISOString(),
    observacao: obs,
  }).select('id').single();
  if (error) throw error;
  return data.id;
}
// CUPOM TROCADO PARA NOTA A PRAZO (03/11/2026): o ✎ da venda mostra o cliente quando a forma escolhida é a prazo
// campo da conta do Pix no ✎ (16/11/2026): aparece só quando a forma — a escolhida ou, em "(manter)", a do lançamento — é Pix CNPJ
function _fcPixContaMostrar(forma) {
  const box = document.getElementById('fcl-pix-conta-box'); if (!box || !box.style) return;
  const g = forma ? _fcGrupoNome(String(forma), '') : (window._fcLancGrupoBase || '');
  box.style.display = g === 'pix_cnpj' ? 'block' : 'none';
}
// conta escolhida no ✎: null quando o campo está escondido (a forma não é Pix CNPJ) ou não existe
function _fcPixContaDoForm() {
  const box = document.getElementById('fcl-pix-conta-box');
  if (box && box.style && box.style.display === 'none') return null;
  return _fcContaPixEscolhida('fcl-pix-conta');
}
// a forma foi TROCADA para outra que não é Pix CNPJ: a conta escolhida antes não vale mais (Pix da maquininha vai com os cartões)
function _fcPixContaLimpar(ajuste, formaNova) {
  if (!formaNova || _fcGrupoNome(String(formaNova), '') === 'pix_cnpj') return;
  delete ajuste.conta_id; delete ajuste.conta_nome;
}
function _fcNpCliMostrar(forma) {
  const el = document.getElementById('fcl-np-cli');
  if (el) el.style.display = window._fcNpPodeCriar && _fcGrupoNome(String(forma || ''), '') === 'prazo' ? 'block' : 'none';
}
// cliente do cupom para a nota a prazo: o do cadastro pelo id do cupom, senão pelo CPF/CNPJ (um só), senão só o nome
async function _fcClienteDaVenda(vendaId) {
  const { data: v } = await sb.from('oct_pdv_vendas').select('cliente_id,cliente_nome,cliente_cpf').eq('id', vendaId).maybeSingle();
  if (!v) return { id: '', nome: '' };
  if (v.cliente_id) return { id: v.cliente_id, nome: v.cliente_nome || '' };
  const d = String(v.cliente_cpf || '').replace(/\D/g, '');
  if (d.length === 11 || d.length === 14) {
    const { data: ps } = await sb.from('oct_pessoas').select('id,nome').eq('empresa_id', window._fcEmpresaId)
      .eq('ativo', true).eq('documento', d).limit(2);
    if ((ps || []).length === 1) return { id: ps[0].id, nome: ps[0].nome };
  }
  return { id: '', nome: v.cliente_nome || '' };
}
// título do cupom que virou nota a prazo: chave/número do cupom, data = a da venda. A observação NÃO leva "do TecnoX":
// o F.Caixa já conta o cupom como prazo pela troca da forma (o título não soma de novo em rec.prazo).
async function _fcTituloDaVenda(vendaId, turnoId, valor, cli, formaAntes) {
  const { data: v, error: eV } = await sb.from('oct_pdv_vendas').select('id,numero,nfce_chave,data_venda').eq('id', vendaId).maybeSingle();
  if (eV || !v) throw (eV || new Error('cupom não encontrado'));
  if (v.nfce_chave) {
    const { data: ja } = await sb.from('oct_pdv_notas_prazo').select('id').eq('empresa_id', window._fcEmpresaId)
      .eq('chave_nfe', v.nfce_chave).neq('status', 'cancelado').limit(1);
    if ((ja || []).length) return { id: ja[0].id, existente: true };
  }
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId) || {};
  const obs = 'Cupom ' + (v.numero != null ? v.numero : '') + ' saiu como ' + (formaAntes || 'outra forma')
    + ' e foi trocado para nota a prazo no F.Caixa — caixa ' + (t.numero != null ? t.numero : '') + ' (' + (_fcData(t.aberto_em) || '') + ')'
    + ' — por ' + (await _fcAutor());
  const { data, error } = await sb.from('oct_pdv_notas_prazo').insert({
    empresa_id: window._fcEmpresaId, turno_id: turnoId,
    cliente_id: cli.id, cliente_nome: cli.nome || null,
    chave_nfe: v.nfce_chave || null, numero_nfe: v.numero != null ? String(v.numero) : null,
    valor, valor_original: valor, forma_nome: 'Nota a prazo', status: 'aberto',
    registrado_em: v.data_venda || t.aberto_em || new Date().toISOString(), criado_em: new Date().toISOString(),
    observacao: obs,
  }).select('id').single();
  if (error) throw error;
  return { id: data.id };
}
// tira o título do cupom que deixou de ser prazo — só se ainda está livre; senão avisa e não deixa trocar
async function _fcTituloVendaTirar(id) {
  const lv = await _fcTituloManualLivre(id);
  if (!lv.livre) { alert('Não alterado: o título desta nota no Faturar ' + lv.motivo + '.' + N2 + 'Resolva no Faturar primeiro.'); return false; }
  if (lv.sumiu) return true;
  const { error } = await sb.from('oct_pdv_notas_prazo').delete().eq('id', id).eq('status', 'aberto');
  if (error) { alert('Não consegui tirar o título do Faturar: ' + error.message); return false; }
  return true;
}
// o título da nota manual ainda pode mudar/sair? (em aberto, sem fatura e sem recebimento parcial)
async function _fcTituloManualLivre(id) {
  const { data: n } = await sb.from('oct_pdv_notas_prazo').select('id,status,fatura_id,valor,valor_original').eq('id', id).maybeSingle();
  if (!n) return { livre: true, sumiu: true };
  if (n.status !== 'aberto' || n.fatura_id || Math.abs(Number(n.valor || 0) - Number(n.valor_original || 0)) > 0.004)
    return { livre: false, motivo: n.fatura_id || n.status === 'faturado' ? 'já está numa fatura' : (n.status !== 'aberto' ? 'está ' + n.status : 'tem recebimento parcial') };
  const { data: rec } = await sb.from('oct_recebimentos_titulo').select('id').eq('nota_prazo_id', id).limit(1);
  if ((rec || []).length) return { livre: false, motivo: 'tem recebimento' };
  return { livre: true };
}

// Gera o TÍTULO A FATURAR da diferença, no nome do funcionário responsável.
// Vai para oct_pdv_notas_prazo — a mesma tabela das notas a prazo de cliente —
// e aparece no Faturar › Notas/Títulos em Aberto para ser descontado dele.
// Só a FALTA vira título: na sobra é o posto que deve à pessoa.
async function _fcTituloDaDiferenca(turnoId, pessoaId, pessoaNome, dif) {
  if (!pessoaId || dif >= 0) return false;
  if (await _fcTituloDifExistente(turnoId)) return true;   // já existe: não duplica
  const t = ((window._fcCache || {}).turnos || []).find(x => x.id === turnoId) || {};
  const quando = _fcData(t.aberto_em) || '';
  const obs = 'Falta de caixa — turno ' + (t.numero != null ? t.numero : '') + ' (' + quando + ')'
    + ' — responsável: ' + pessoaNome;
  const { error } = await sb.from('oct_pdv_notas_prazo').insert({
    empresa_id: window._fcEmpresaId,
    turno_id: turnoId,
    cliente_id: pessoaId,
    cliente_nome: pessoaNome,
    valor: Math.round(Math.abs(dif) * 100) / 100,
    valor_original: Math.round(Math.abs(dif) * 100) / 100,
    forma_nome: 'Diferença de caixa',
    status: 'aberto',
    registrado_em: t.aberto_em || new Date().toISOString(),
    criado_em: new Date().toISOString(),
    observacao: obs,
  });
  if (error) { alert('Diferença registrada, mas o título falhou: ' + error.message); return false; }
  return true;
}

async function _fcConfirmarGravar(turnoId, responsavel, pessoaIdVale) {
  const d = (window._fcCache && window._fcCache.porTurno || {})[turnoId] || {};
  const dif = d.diferenca_caixa || 0;
  const resumo = Math.abs(dif) < 0.01 ? 'Caixa confere (sem diferença).'
    : (dif < 0 ? 'FALTA de R$ ' : 'SOBRA de R$ ') + Math.abs(dif).toFixed(2).replace('.', ',')
      + (responsavel ? ' — responsável: ' + responsavel : '');
  try {
    const session = await getSession();
    // o título da falta que já existe acompanha o apurado agora, ou sai — antes de gravar o resto (04/11/2026)
    const sinc = await _fcTituloDifSincronizar(turnoId, dif, responsavel ? pessoaIdVale : null, responsavel);
    if (!sinc.ok) { alert(sinc.msg); return; }
    const k = 'diferenca:' + turnoId;
    if (responsavel) {
      // registro auditável da diferença em nome do funcionário
      const cur = window._fcConf[k] = window._fcConf[k] || {};
      cur.ajuste = { responsavel, valor: Math.round(Math.abs(dif) * 100) / 100, tipo: dif < 0 ? 'falta' : 'sobra' };
      cur.conferido = true;
      await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: turnoId,
        ref_tipo: 'diferenca', ref_id: turnoId, conferido: true, ajuste: cur.ajuste,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
      // e vira dívida/crédito na conta corrente do funcionário, para descontar (o que já existia e foi acertado conta)
      if (dif < 0 && (sinc.titulo || (pessoaIdVale && await _fcTituloDaDiferenca(turnoId, pessoaIdVale, responsavel, dif)))) {
        cur.ajuste.titulo_gerado = true;
        cur.ajuste.pessoa_id = pessoaIdVale || sinc.titulo.cliente_id;
        await sb.from('oct_fc_lancamentos').upsert({
          empresa_id: window._fcEmpresaId, turno_id: turnoId,
          ref_tipo: 'diferenca', ref_id: turnoId, conferido: true, ajuste: cur.ajuste,
        }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
      }
    } else if (Math.abs(dif) < 0.01 && ((window._fcConf || {})[k] || {}).ajuste) {
      // fechou sem diferença: a falta/sobra lançada antes não existe mais
      window._fcConf[k].ajuste = null;
      await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: window._fcEmpresaId, turno_id: turnoId,
        ref_tipo: 'diferenca', ref_id: turnoId, conferido: true, ajuste: null,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
    }
    const { error } = await sb.from('oct_pdv_turnos').update({
      dinheiro_esperado: d.dinheiro_esperado,
      diferenca_caixa: dif,
      conferido_em: new Date().toISOString(),
      conferido_por: (session && session.user && session.user.email) || 'gerente',
    }).eq('id', turnoId);
    if (error) throw error;
    // o recebido por forma vai para a conta de cada forma (Formas de Pagamento › Conta onde entra)
    let liv = null;
    try { window._fcContasCache = await _fcContasDoPosto(); liv = await _fcLivroDoTurno(turnoId); }
    catch (e) { liv = { lancadas: [], mantidas: [], aviso: 'Livro financeiro: ' + (e.message || e) }; }
    _fcTurnoNaMemoria(turnoId, { conferido_em: new Date().toISOString(), conferido_por: (session && session.user && session.user.email) || 'gerente' });   // v200: a tela já mostra o caixa fechado
    alert('✔ Conferência confirmada. ' + resumo
      + (sinc.aviso ? String.fromCharCode(10, 10) + '📄 ' + sinc.aviso
        : pessoaIdVale && dif < 0 && !sinc.titulo
          ? String.fromCharCode(10, 10) + '📄 Título gerado no nome de ' + responsavel + ' (Faturar › Notas/Títulos em Aberto).'
          : '')
      + _fcLivroResumo(liv));
    fcRecarregar();
  } catch (e) {
    const m = String(e.message || e);
    alert('Erro ao confirmar: ' + m + (/conferido|diferenca_caixa|dinheiro_esperado/.test(m) ? '\n\n→ Rode antes o SQL-CONFERENCIA-CAIXA.sql (colunas novas no turno).' : ''));
  }
}

// ---------- estilo (tema DARK, padrão do octano) ----------
function _fcEstilo() {
  return `<style>
  .fc-janela{background:#0f1119;border:1px solid #2a2d3e;border-radius:12px;margin:16px;color:#dbe2ea;font-size:12px;overflow:hidden}
  .fc-titbar{background:#13151f;color:#f97316;padding:11px 16px;font-weight:600;font-size:15px;border-bottom:1px solid #2a2d3e}
  .fc-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 12px;background:#13151f;border-bottom:1px solid #2a2d3e}
  .fc-btn{background:#1b2130;border:1px solid #2f3446;border-radius:6px;padding:5px 10px;font-size:11px;color:#c7d0dc;cursor:pointer}
  .fc-btn:hover:not(:disabled){background:#242c3e;color:#fff}.fc-btn:disabled{color:#5a6472;cursor:default}
  .fc-btn.azul{background:#f97316;color:#fff;border-color:#f97316}
  .fc-btn.azul:hover{background:#ea6a0c}
  .fc-btn.mini{padding:3px 8px;font-size:10px}
  .fc-sep{width:1px;height:18px;background:#2a2d3e;margin:0 4px}
  .fc-count{font-size:11px;color:#f97316;font-weight:600;padding:0 6px}
  .fc-periodo{padding:9px 12px;background:#0f1119;border-bottom:1px solid #2a2d3e;display:flex;align-items:center;gap:8px;color:#9aa}
  .fc-inp{border:1px solid #2a2d3e;border-radius:6px;padding:5px 8px;font-size:11px;background:#0b0d14;color:#e5e7eb}
  .fc-gridwrap{overflow:auto;max-height:64vh;background:#0f1119}
  .fc-grid{width:100%;border-collapse:collapse;font-size:11px;color:#cdd6e0}
  .fc-grid th{background:#1a1d2e;color:#9fb0c4;text-align:left;padding:7px;border-bottom:1px solid #2a2d3e;position:sticky;top:0;white-space:nowrap}
  .fc-td{padding:6px 7px;border-bottom:1px solid #1c2130;white-space:nowrap}
  .fc-r{text-align:right;font-variant-numeric:tabular-nums}
  .fc-grid tbody tr:nth-child(even){background:#141824}
  .fc-cab{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 14px;background:#13151f;border-bottom:1px solid #2a2d3e}
  .fc-cab label{color:#8aa;font-weight:600;margin-right:5px;font-size:11px}
  .fc-inp2{border:1px solid #2a2d3e;border-radius:6px;padding:5px 8px;font-size:11px;background:#0b0d14;color:#e5e7eb;width:120px}
  .fc-inp2.mini{width:66px}.fc-inp2.data{width:92px}.fc-inp2.lg{width:240px}
  .fc-corpo{display:grid;grid-template-columns:220px 1fr 1fr 320px;gap:1px;background:#2a2d3e}
  /* TELA DO POSTO (15/08): sem rolagem interna na árvore (rolava dentro de
     rolagem = 3 barras) e, em tela menor, o painel desce pra baixo das colunas
     ocupando a largura toda — sem ele de "régua" na vertical, as colunas param
     de esticar e some o vão preto no fim da árvore. */
  @media (max-width:1500px){
    .fc-corpo{grid-template-columns:200px 1fr 1fr}
    .fc-painel{grid-column:1/-1;column-width:320px;column-gap:14px}
    .fc-painel>*{break-inside:avoid;margin-bottom:8px}
  }
  .fc-tree{background:#0f1119;padding:10px}
  .fc-tree ul{list-style:none;margin:0;padding-left:15px}
  .fc-tree>ul{padding-left:2px}
  .fc-tree li{padding:3px 0;color:#c1cad6;line-height:1.5}
  .fc-tree li:hover{color:#f97316}
  .fc-col{background:#0f1119;padding:12px 14px}
  .fc-coltit{text-align:center;color:#f97316;font-weight:700;border-bottom:1px solid #2a2d3e;padding-bottom:7px;margin-bottom:8px}
  .fc-lin{display:flex;justify-content:space-between;align-items:center;padding:4px 0}
  .fc-lbl{color:#aeb9c7}
  .fc-box{border:1px solid #2a2d3e;background:#0b0d14;border-radius:6px;padding:4px 9px;min-width:96px;text-align:right;font-variant-numeric:tabular-nums;color:#e5e7eb}
  .fc-box.forte{font-weight:700;background:#10231a;border-color:#245a35;color:#7ee2a0}
  .fc-box.azulf{background:#0f1c33;border-color:#274a7a;color:#93c0ff}
  .fc-box.ok{background:#10231a;border-color:#245a35;color:#7ee2a0;font-weight:700}
  .fc-box.alerta{background:#2a2012;border-color:#7a5a20;color:#f0b45c;font-weight:700}
  .fc-total{display:flex;justify-content:space-between;align-items:center;border-top:1px solid #2a2d3e;margin-top:8px;padding-top:8px;font-weight:600;color:#dbe2ea}
  .fc-litros{color:#6b7688;font-size:10px;margin-top:10px}
  .fc-painel{background:#0f1119;padding:12px}
  .fc-obscab{display:flex;justify-content:space-between;align-items:center;color:#f97316;font-weight:600;margin-bottom:5px}
  .fc-obs{width:100%;height:60px;border:1px solid #2a2d3e;border-radius:6px;font-size:11px;padding:6px;resize:vertical;box-sizing:border-box;background:#0b0d14;color:#e5e7eb}
  /* OBSERVAÇÃO DA IA SEPARADA (v191) */
  .fc-obsia-cab{color:#7ea8d8}
  .fc-obsia{white-space:pre-wrap;word-break:break-word;max-height:76px;overflow:auto;border:1px solid #2a4a6a;border-radius:6px;font-size:11px;line-height:1.45;padding:6px;box-sizing:border-box;background:#0b1420;color:#cfe0f2;margin-bottom:10px}
  .fc-obsia.aberta{max-height:none;overflow:visible}
  .fc-obsia-vazia{font-size:11px;color:#667;margin-bottom:10px}
  /* ITENS EXCLUÍDOS EM DESTAQUE (v193) */
  .fc-obsia-exc{color:#ff6b6b;font-weight:700}
  .fc-btn2{display:block;width:100%;text-align:left;margin-top:7px;background:#1b2130;border:1px solid #2f3446;border-radius:6px;padding:8px 11px;font-size:11px;color:#c7d0dc;cursor:pointer}
  .fc-btn2:hover:not(:disabled){background:#242c3e;color:#fff}.fc-btn2:disabled{color:#5a6472;cursor:default}
  .fc-adgrid{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:6px;align-items:center;margin-top:12px}
  .fc-adgrid label{color:#aeb9c7;font-size:11px;text-align:right}
  .fc-inp3{border:1px solid #2a2d3e;border-radius:6px;padding:4px 7px;font-size:11px;text-align:right;background:#0b0d14;color:#cdd6e0;width:100%;box-sizing:border-box}
  .fc-confrow{background:#3a2712 !important;outline:none}
  .fc-confrow td{color:#f0b45c !important}
  .fc-selrow{background:#12263d !important}
  .fc-selrow td{color:#9cc4f0}
  tr[data-fcref]:focus{outline:1px solid #f97316;outline-offset:-1px}
  .fc-filtros{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 10px;background:#141824;border-bottom:1px solid #2a2d3e;font-size:11px;color:#9aa}
  #fc-modal .fc-modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9998}
  #fc-modal .fc-modal-cx{position:fixed;top:8vh;left:50%;transform:translateX(-50%);width:min(1020px,94vw);height:auto;max-height:88vh;min-width:340px;min-height:180px;overflow:hidden;resize:both;display:flex;flex-direction:column;background:#13151f;border:1px solid #2a2d3e;border-radius:12px;z-index:9999;box-shadow:0 10px 40px rgba(0,0,0,.6)}
  #fc-modal .fc-modal-tit{background:#1a1d2e;color:#f97316;padding:10px 16px;font-weight:600;border-radius:12px 12px 0 0}
  #fc-modal .fc-modal-nav{display:inline-flex;align-items:center;gap:4px;margin-left:22px;vertical-align:middle}
  #fc-modal .fc-modal-nav .fc-btn{padding:2px 8px}
  #fc-modal .fc-modal-nav-txt{color:#9aa;font-size:0.78rem;font-weight:400;margin-left:8px}
  #fc-modal .fc-modal-corpo{padding:12px;flex:1 1 auto;overflow:auto;min-height:0}
  #fc-modal .fc-corpo-flex{display:flex;padding:0;overflow:hidden}
  #fc-modal .fc-corpo-scroll{flex:1 1 auto;overflow:auto;padding:12px;min-width:0}
  #fc-modal .fc-corpo-lado{flex:0 0 250px;border-left:1px solid #2a2d3e;background:#11131c;overflow:auto;padding:10px}
  #fc-modal .fc-modal-topo{flex:0 0 auto;border-bottom:1px solid #2a2d3e;background:#13151f}
  #fc-modal .fc-modal-pe{flex:0 0 auto;border-top:1px solid #2a2d3e;background:#13151f}
  </style>`;
}

// ============================================================
// SUBSTITUIR PELO EXTRATO (pedido Ronan 24/08)
// ------------------------------------------------------------
// Troca os lançamentos de cartão/Pix do turno pelo que a MAQUININHA reportou
// (EDI/e-mail do PagBank). Perde-se o vínculo abastecimento×recebimento, mas o
// caixa passa a fechar pelo dinheiro que REALMENTE caiu na conta.
//
// Não apaga nada: usa o mesmo overlay do resto da tela (oct_fc_lancamentos).
// Os originais ficam com ajuste.excluido e o lote é reversível pelo botão
// "↩ Desfazer substituição".
// ============================================================
const N1 = String.fromCharCode(10);        // quebra de linha
const N2 = N1 + N1;

function _fcTemLoteExtrato() {
  const t = window._fcTurnoAtual;
  return Object.values(window._fcConf || {}).some(c =>
    c && c.ajuste && c.ajuste.extrato_lote && c.ajuste.turno_ref === t);
}

// extrato exato (v186): no caixa trocado pelo extrato, o Cartão + Pix é SÓ o extrato — título ou crédito recebido em cartão/Pix
// (formas da maquininha) não soma na forma, casando ou não com uma transação. A baixa do título não tem nada com isso.
// Vale para a substituição feita a partir da v186 (as linhas do extrato levam ajuste.extrato_exato).
function _fcExtratoExato(trocado, grupo) { return !!trocado && (grupo === 'cartao' || grupo === 'pix'); }

// lançamentos de cartão/Pix do turno que serão substituídos
// LÊ DO BANCO, não da memória: o _fcConf do navegador fica velho entre a
// inclusão de um lançamento e a substituição, e foi assim que 5 lançamentos
// manuais de cartão sobreviveram e o caixa ficou com o valor DOBRADO (24/08).
// Devolve { alvos, overlay } — o overlay já lido serve para não reconsultar.
async function _fcExtratoAlvos(turnoId, d0) {
  const grupos = ['cartao', 'pix'];
  const alvos = [];
  const eid = window._fcEmpresaId;

  // 1) overlay atual do turno, direto da fonte
  const { data: ov } = await sb.from('oct_fc_lancamentos')
    .select('ref_tipo,ref_id,ajuste').eq('empresa_id', eid).eq('turno_id', turnoId);
  const aj = {};
  (ov || []).forEach(o => { aj[o.ref_tipo + ':' + o.ref_id] = o.ajuste || {}; });
  const vivo = (tipo, id) => {
    const a = aj[tipo + ':' + id];
    return !(a && (a.excluido || a.extrato_lote));
  };

  // 2) fila: vem do CACHE DA TELA, não de uma query por turno_id.
  //    101 dos 122 itens da fila têm turno_id NULO — a tela casa por JANELA DE
  //    HORÁRIO (com a folga e o acerto de fuso do _turnoFila). Filtrar por
  //    turno_id pegava só 23 itens e o resto ficava somando em dobro.
  (d0.fila_itens || []).forEach(f => {
    if (f._excluido) return;
    if (!vivo('fila', f.id)) return;
    const a = aj['fila:' + f.id] || {};
    const forma = a.forma_nome || f.forma_nome;
    if (!grupos.includes(_fcGrupoNome(forma, f.forma))) return;
    const v = a.valor != null ? Number(a.valor)
      : Number(f.valor || 0) - Number(f.desconto || 0) + Number(f.acrescimo || 0);
    alvos.push({ tipo: 'fila', id: f.id, valor: v, base: a });
  });

  // 3) cupons do turno
  const { data: vs } = await sb.from('oct_pdv_vendas')
    .select('id,pagamentos,status').eq('turno_id', turnoId);
  (vs || []).forEach(v => {
    if (!vivo('venda', v.id)) return;
    if (String(v.status || '').toLowerCase() === 'cancelada') return;
    let pgs = v.pagamentos;
    if (typeof pgs === 'string') { try { pgs = JSON.parse(pgs); } catch (e) { pgs = []; } }
    // MESMA classificação da soma do caixa: ajuste do gerente > NOME gravado > código.
    // Só pelo código, o cupom de CARTÃO FROTA espelhado do TecnoX (nome "Cartão Frota",
    // código 03) passava por cartão da maquininha e SAÍA do caixa na substituição —
    // 06/10/2026, turno 1188 do Florestal: R$ 1.570,19 de Fit Card/Prime e Ticket Log
    // sumiram, e o extrato do PagBank não tem frota para pôr no lugar.
    const ajV = aj['venda:' + v.id] || {};
    const grupoPg = p => p.haver ? 'haver'   // crédito do cliente não está no extrato: nunca sai na troca
      : ajV.forma_nome
      ? _fcGrupoNome(ajV.forma_nome, p.forma)
      : _fcGrupoNome(p.nome || p.forma_nome || p.forma, p.forma);
    const soma = (pgs || []).reduce((s, p, i) => grupos.includes(grupoPg(p)) ? s + _fcPagValor(pgs, p, i, ajV) : s, 0);   // valor editado (22/10/2026)
    if (soma > 0) alvos.push({ tipo: 'venda', id: v.id, valor: soma, base: aj['venda:' + v.id] || {} });
  });

  // 4) manuais desta seção (inclusive os lançados a partir da pista)
  (ov || []).forEach(o => {
    if (o.ref_tipo !== 'manual') return;
    const a = o.ajuste || {};
    if (a.excluido || a.extrato_lote) return;
    if ((a.secao === 'cartao' || a.secao === 'pix') && _fcGrupoNome(String(a.forma_nome || ''), '') !== 'pix_cnpj')   // Pix CNPJ fica
      alvos.push({ tipo: 'manual', id: o.ref_id, valor: Number(a.valor || 0), base: a });
  });

  // 5) recebimentos avulsos de cartão/Pix já lançados na seção
  (ov || []).forEach(o => {
    if (o.ref_tipo !== 'receb') return;
    const a = o.ajuste || {};
    if (a.excluido || a.extrato_lote || a.valor == null) return;
    if (grupos.includes(_fcGrupoNome(a.forma_nome || a.forma, '')))
      alvos.push({ tipo: 'receb', id: o.ref_id, valor: Number(a.valor || 0), base: a });
  });

  return alvos.filter(a => a.valor > 0);
}

// Turno atingido pela PAUSA do recebimento do PagBank: termina (ou segue aberto) DEPOIS que o recebimento foi
// desligado — o extrato dele só tem o que entrou antes. Devolve { desde } ou null.
function _fcPausaPagbank(turnoOuId) {
  const p = window._fcPagbankPausa;
  if (!p || !p.desde) return null;
  const t = (turnoOuId && typeof turnoOuId === 'object') ? turnoOuId
    : (((window._fcCache || {}).turnos) || []).find(x => x.id === turnoOuId);
  const fim = (t && t.fechado_em) || new Date().toISOString();
  return _fcTsUtc(fim) > _fcTsUtc(p.desde) ? p : null;
}

function _fcPausaQuando(p) {
  try {
    return new Date(p.desde).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return String(p.desde || ''); }
}

// A MESMA VENDA PELO E-MAIL E PELO EDI (26/10/2026, AC caixa 838: 186 linhas = 169 do e-mail + 17 repetidas do EDI,
// R$ 699,99 a mais que o app do PagBank). O núcleo reimportava o EDI sem o filtro de apelidos; a substituição somava as
// duas. Aqui a venda do EDI que tem par no e-mail (mesmo valor, cartão com cartão / Pix com Pix, até 2 min) sai — cada
// venda do e-mail absorve no máximo uma do EDI, para duas vendas iguais de verdade não virarem uma.
//
// EXTRATO SEM DOBRO PELO CÓDIGO (v189) — 24/11/2026, Ronan (Tijuco, caixa 213 de 09/11: extrato 2.185,92 (45) x PagBank
// 2.235,92 (46)). Duas vendas de R$ 50,00 DE VERDADE em 3 minutos — débito Elo 19:48 pelo e-mail e crédito Mastercard 19:51
// só pelo EDI — e a régua de valor/hora tirava a segunda como repetição da primeira. No cartão a repetição agora é pelo
// CÓDIGO: o e-mail traz o codigo_transacao da venda e a aba Cartões (oct_cartao_transacoes, mesmo id da linha do EDI) diz
// qual é o de cada venda do EDI. Venda do EDI com a transação conhecida e sem e-mail com esse código é venda que o e-mail
// não trouxe: fica. Pix (o e-mail não traz o código) e cartão sem a transação na aba Cartões seguem na régua de valor/hora,
// que deixa de casar débito com crédito. `codigos` = { id da linha do EDI: 'EDI-<CODIGO_TRANSACAO>' } (_fcExtratoCodigosEdi).
function _fcExtratoSemDobro(ext, codigos) {
  const grupo = r => /pix/i.test(String(r.forma || '') + ' ' + String(r.bandeira || '')) ? 'pix' : 'cartao';
  const ts = r => Date.parse(String(r.recebido_em || '').replace(/([+-]\d{2}:?\d{2}|Z)$/, ''));
  const tipo = r => { const f = String(r.forma || '').toLowerCase(); return /d[eé]b/.test(f) ? 'D' : /cr[eé]d/.test(f) ? 'C' : ''; };
  const emails = ext.filter(r => r.origem === 'pagbank_email').map(r => ({ r, t: ts(r), usado: false }));
  if (!emails.length) return ext;
  // 1) cartão com a transação conhecida: a repetição é o e-mail com o MESMO código (marcado antes da régua de valor/hora)
  const cod = codigos || {}, porId = {}, repetida = new Set(), propria = new Set();
  emails.forEach(e => { porId[String(e.r.id).toUpperCase()] = e; });
  ext.forEach(r => {
    if (r.origem !== 'pagbank_edi' || grupo(r) !== 'cartao') return;
    const k = cod[String(r.id)];
    if (!k) return;
    const e = porId[k];
    if (e) { e.usado = true; repetida.add(r); } else propria.add(r);
  });
  // 2) o resto: mesmo valor, cartão com cartão / Pix com Pix, até 2 min, 1 para 1 — e débito não casa com crédito
  return ext.filter(r => {
    if (r.origem !== 'pagbank_edi') return true;
    if (repetida.has(r)) return false;
    if (propria.has(r)) return true;
    const t = ts(r), v = Math.round(Number(r.valor || 0) * 100), g = grupo(r), tp = tipo(r);
    const par = emails.filter(e => !e.usado && Math.round(Number(e.r.valor || 0) * 100) === v && grupo(e.r) === g
      && !(tp && tipo(e.r) && tipo(e.r) !== tp) && Math.abs(e.t - t) <= 120e3)
      .sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
    if (!par) return true;
    par.usado = true;
    return false;
  });
}
// EXTRATO SEM DOBRO PELO CÓDIGO (v189): o código da transação de cada venda do EDI do extrato, lido da aba Cartões. Só
// consulta quando o extrato tem e-mail E EDI (só aí pode haver repetição). Sem resposta, fica a régua de valor/hora.
async function _fcExtratoCodigosEdi(ext) {
  const cod = {};
  if (!ext.some(r => r.origem === 'pagbank_email')) return cod;
  const ids = ext.filter(r => r.origem === 'pagbank_edi').map(r => String(r.id));
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await sb.from('oct_cartao_transacoes').select('id,codigo_transacao').in('id', ids.slice(i, i + 100));
      if (error) break;
      (data || []).forEach(c => {
        const k = String(c.codigo_transacao || '').replace(/-/g, '').toUpperCase();
        if (k) cod[String(c.id)] = 'EDI-' + k;
      });
    }
  } catch (e) { /* sem a aba Cartões: régua de valor/hora */ }
  return cod;
}
// REFAZER LIMPA PELO BANCO (v190) — 24/11/2026, Ronan (Tijuco, caixa 217 de 11/11: a pergunta do Refazer dizia 2.066,58 (45)
// e o balão ficava com 46 / 2.096,58). As linhas do extrato da troca anterior eram apagadas pela lista da MEMÓRIA
// (window._fcConf), que é por lançamento, sem o caixa: a venda que mudou de caixa (hora acertada) tinha linha nos dois, a do
// outro caixa ficava por cima na memória e a linha antiga deste sobrava. Aqui a lista vem do BANCO, só do caixa da tela — a
// mesma consulta do _fcExtratoAlvos. Devolve os ref_id ('ext-…') das linhas do extrato gravadas neste caixa.
async function _fcExtratoLinhasNoBanco(eid, turnoId) {
  const { data, error } = await sb.from('oct_fc_lancamentos')
    .select('ref_tipo,ref_id,ajuste').eq('empresa_id', eid).eq('turno_id', turnoId);
  if (error) throw new Error(error.message || String(error));
  return (data || []).filter(o => o.ref_tipo === 'manual' && String(o.ref_id || '').indexOf('ext-') === 0 && (o.ajuste || {}).extrato_lote)
    .map(o => String(o.ref_id));
}
async function fcExtratoSubstituir() {
  if (!podeOuAvisa('fcaixa.substituir_extrato')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual;
  const eid = window._fcEmpresaId;
  const cache = window._fcCache || {};
  const d0 = (cache.porTurno || {})[turnoId] || {};

  // TRAVA (16/10/2026): com o recebimento do PagBank DESLIGADO o extrato do turno está incompleto —
  // substituir zeraria o cartão/Pix e relançaria só o que entrou antes da pausa (falta falsa)
  const pausa = _fcPausaPagbank(turnoId);
  if (pausa) {
    alert('Substituição bloqueada: o recebimento automático do PagBank está DESLIGADO neste posto desde '
      + _fcPausaQuando(pausa) + '.' + N2
      + 'Depois disso nenhuma venda da maquininha chega ao sistema: o extrato deste turno está INCOMPLETO e trocaria' + N1
      + 'os lançamentos do caixa por uma lista que falta venda (falta de caixa falsa).' + N2
      + 'Confira o cartão/Pix pelos lançamentos do PDV ou religue em Parâmetros › Recebimentos.');
    return;
  }

  // EXTRATO SEM DOBRO PELO CÓDIGO (v189): repetição de cartão pelo código da transação, não por valor/hora
  const extTudo = (d0.receb_ext || []).filter(r => /pagbank/i.test(String(r.origem || '')));
  const ext = _fcExtratoSemDobro(extTudo, await _fcExtratoCodigosEdi(extTudo));
  if (!ext.length) {
    alert('Sem retorno da maquininha para este turno.' + N2
      + 'O EDI é D-1 e o e-mail depende da ingestão — se o turno é de hoje, o extrato pode ainda não ter chegado.');
    return;
  }
  const alvos = await _fcExtratoAlvos(turnoId, d0);
  const atual = alvos.reduce((s, a) => s + a.valor, 0);
  const novo = ext.reduce((s, r) => s + Number(r.valor || 0), 0);
  const refazendo = _fcTemLoteExtrato();
  // extrato exato (v186): títulos/créditos recebidos em cartão/Pix neste caixa deixam de somar no Cartão + Pix
  const titsMaq = (d0._titFora || []).filter(f => _fcExtratoExato(true, f.g));
  const titsMaqV = titsMaq.reduce((s, f) => s + Number(f.dinheiro || 0), 0);

  if (!confirm(
    (refazendo ? 'REFAZER a substituição pelo extrato?' : 'SUBSTITUIR os lançamentos de cartão/Pix pelo extrato?') + N2
    + 'Sai TUDO que é cartão/Pix do caixa — fila, cupom e lançamento manual —' + N1
    + 'e entra uma linha por transação do extrato. O caixa fica igual ao extrato.' + N2
    + 'Sai do caixa : ' + fcMoney(atual) + '  (' + alvos.length + ' lançamento(s))' + N1
    + 'Entra extrato: ' + fcMoney(novo) + '  (' + ext.length + ' transação(ões))' + N2
    + (titsMaq.length ? 'Título(s) recebido(s) em cartão/Pix: ' + fcMoney(titsMaqV) + '  (' + titsMaq.length + ')' + N1
      + 'Não somam mais no Cartão + Pix: fica só o extrato. A BAIXA NÃO MUDA: a nota/fatura' + N1
      + 'continua paga e o valor continua em Títulos Recebidos.' + N2 : '')
    + 'O DINHEIRO não é tocado (o extrato da maquininha não conhece espécie).' + N2
    + 'Nada é apagado de verdade: dá para desfazer depois.')) return;

  // 1) LIMPA o lote anterior: apaga as linhas do extrato que já estavam lá.
  //    Sem isto, refazer criaria uma segunda linha para a mesma transação.
  //    REFAZER LIMPA PELO BANCO (v190): a lista do que apagar vem do banco (o caixa da tela), mais o que a memória conhece.
  {
    const antigos = new Set(Object.keys(window._fcConf || {}).filter(k => {
      const a = (window._fcConf[k] || {}).ajuste || {};
      return k.indexOf('manual:ext-') === 0 && a.extrato_lote && a.turno_ref === turnoId;
    }).map(k => k.slice(7)));
    try { (await _fcExtratoLinhasNoBanco(eid, turnoId)).forEach(rid => antigos.add(rid)); }
    catch (e) { alert('Não consegui ler a substituição anterior deste caixa: ' + e.message + N2 + 'Nada foi alterado. Tente de novo.'); return; }
    for (const rid of antigos) {
      const { error: eDel } = await sb.from('oct_fc_lancamentos').delete()
        .eq('empresa_id', eid).eq('turno_id', turnoId).eq('ref_tipo', 'manual').eq('ref_id', rid);
      if (eDel) { alert('Erro ao limpar a substituição anterior: ' + eDel.message); return; }
      const k = 'manual:' + rid;
      if ((((window._fcConf || {})[k] || {}).ajuste || {}).turno_ref === turnoId) delete window._fcConf[k];
    }
  }

  const lote = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now());
  const linhas = [];

  // 2) ANULA todo lançamento de cartão/Pix do turno (overlay — o original fica)
  alvos.forEach(a => {
    const base = a.base || (window._fcConf[a.tipo + ':' + a.id] || {}).ajuste || {};
    linhas.push({
      empresa_id: eid, turno_id: turnoId, ref_tipo: a.tipo, ref_id: a.id,
      conferido: false,
      ajuste: Object.assign({}, base, {
        excluido: true, extrato_lote: lote, turno_ref: turnoId,
        motivo_extrato: 'substituído pelo extrato da maquininha',
      }),
    });
  });

  // 3) RELANÇA o extrato, uma linha por transação
  ext.forEach(r => {
    linhas.push({
      empresa_id: eid, turno_id: turnoId, ref_tipo: 'manual', ref_id: 'ext-' + String(r.id),
      conferido: false,
      ajuste: {
        manual: true, secao: 'cartao', valor: Number(r.valor || 0),
        forma_nome: _fcRotForma(null, r.forma, r.bandeira),
        bandeira: r.bandeira || null,
        descricao: '🏦 extrato ' + (r.origem || 'maquininha') + (Number(r.parcelas || 1) > 1 ? ' · ' + r.parcelas + 'x' : ''),
        recebido_em: r.recebido_em || null,
        extrato_lote: lote, turno_ref: turnoId, extrato_exato: true,
      },
    });
  });

  const { error } = await sb.from('oct_fc_lancamentos')
    .upsert(linhas, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
  if (error) { alert('Erro ao substituir: ' + error.message); return; }
  _fcToast('🏦 Caixa igual ao extrato: ' + ext.length + ' transação(ões), ' + fcMoney(novo));
  await _fcRecarregarNode();
}

async function fcExtratoDesfazer() {
  if (!podeOuAvisa('fcaixa.substituir_extrato')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual, eid = window._fcEmpresaId;
  const anulados = [], criados = [];
  Object.entries(window._fcConf || {}).forEach(([k, c]) => {
    const a = c && c.ajuste;
    if (!a || !a.extrato_lote || a.turno_ref !== turnoId) return;
    const i = k.indexOf(':');
    const tipo = k.slice(0, i), id = k.slice(i + 1);
    if (tipo === 'manual' && a.manual) criados.push(id); else anulados.push({ tipo, id, ajuste: a });
  });
  // REFAZER LIMPA PELO BANCO (v190): as linhas do extrato deste caixa que estão no banco saem todas, conheça a memória ou não
  try { (await _fcExtratoLinhasNoBanco(eid, turnoId)).forEach(rid => { if (!criados.includes(rid)) criados.push(rid); }); }
  catch (e) { alert('Não consegui ler a substituição deste caixa: ' + e.message + '\n\nNada foi alterado. Tente de novo.'); return; }
  if (!anulados.length && !criados.length) { alert('Nada para desfazer neste caixa.'); return; }
  if (!confirm('Desfazer a substituição?\n\n' + criados.length + ' lançamento(s) do extrato saem e '
    + anulados.length + ' lançamento(s) original(is) voltam.')) return;

  // some com as linhas criadas a partir do extrato
  for (const id of criados) {
    await sb.from('oct_fc_lancamentos').delete()
      .eq('empresa_id', eid).eq('turno_id', turnoId).eq('ref_tipo', 'manual').eq('ref_id', id);
    if ((((window._fcConf || {})['manual:' + id] || {}).ajuste || {}).turno_ref === turnoId) delete window._fcConf['manual:' + id];
  }
  // devolve os originais: tira só o que a substituição acrescentou
  for (const x of anulados) {
    const limpo = Object.assign({}, x.ajuste);
    delete limpo.excluido; delete limpo.extrato_lote;
    delete limpo.turno_ref; delete limpo.motivo_extrato;
    if (!Object.keys(limpo).length) {
      await sb.from('oct_fc_lancamentos').delete()
        .eq('empresa_id', eid).eq('turno_id', turnoId).eq('ref_tipo', x.tipo).eq('ref_id', x.id);
      delete window._fcConf[x.tipo + ':' + x.id];
    } else {
      await sb.from('oct_fc_lancamentos').upsert({
        empresa_id: eid, turno_id: turnoId, ref_tipo: x.tipo, ref_id: x.id,
        conferido: false, ajuste: limpo,
      }, { onConflict: 'empresa_id,turno_id,ref_tipo,ref_id' });
    }
  }
  _fcToast('↩ Substituição desfeita');
  await _fcRecarregarNode();
}

// ============================================================
// HAVER CRÉDITO — lançar / editar o crédito do cliente pelo F.Caixa (20/10/2026)
// Ronan: "no pdv e retaguarda quando lançarmos um vale haver para o cliente, no lançamento tem que perguntar a forma
// de pagamento (pdv); retaguarda pergunta forma de pagamento, data de pagamento e conta que foi pago, esse valor vai
// para o fechamento de caixa já com a forma de pagamento correta e espelhando no haver crédito (dando a opção de
// editar se necessário)". O crédito é uma linha de oct_vales (tipo credito_adiantado, valor +) com forma, pago_em e
// conta_id, no turno deste caixa. O saldo do cliente é a soma dos lançamentos dele: editar o valor muda o saldo.
// ============================================================
const _FC_HAVER_FORMAS = ['Dinheiro', 'Pix', 'Cartão de débito', 'Cartão de crédito', 'Cheque', 'Transferência'];
// HAVER INDEPENDENTE (v183, 17/11/2026): crédito lançado no F.Caixa SEM forma. É a regra de todo lançamento novo daqui.
// Crédito com forma (antigo ou do PDV) segue somando na linha dela; crédito do PDV sem forma segue só informativo.
function _fcHaverIndep(v) {
  return !!v && v.tipo === 'credito_adiantado' && !v.forma && v.origem === 'retaguarda';
}

async function fcNodeHaverCredito() {
  const turnoId = window._fcTurnoAtual; if (!turnoId) return;
  const d = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const vs = (d.vales_lst || []).filter(v => Number(v.valor || 0) > 0);
  const contas = await _fcContasDoPosto();
  window._fcHaverContas = contas;
  const nomeConta = id => { const c = contas.find(x => String(x.id) === String(id)); return c ? c.nome : (id ? '#' + id : '—'); };
  const dt = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '—';
  const linhas = vs.map(v => `<tr>
      <td class="fc-td">${_fcDataHoraLocal(v.criado_em)}</td>
      <td class="fc-td">${fcEsc(v.pessoa_nome) || '—'}</td>
      <td class="fc-td">${v.forma ? fcEsc(v.forma) : _fcHaverIndep(v) ? '<span style="color:#889" title="Não entra na linha da forma de pagamento: o dinheiro já está na forma em que o cliente pagou">independente</span>' : '<span style="color:#f0b45c">sem forma</span>'}</td>
      <td class="fc-td">${dt(v.pago_em)}</td>
      <td class="fc-td">${fcEsc(nomeConta(v.conta_id))}</td>
      <td class="fc-td" style="color:#889;font-size:0.72rem">${fcEsc(v.operador) || '—'}${v.descricao ? '<br>' + fcEsc(String(v.descricao).slice(0, 90)) : ''}</td>
      <td class="fc-td fc-r" style="color:#7ee2a0">${fcMoney(v.valor)}</td>
      <td class="fc-td" style="white-space:nowrap">${v.tipo === 'credito_adiantado' ? `<button class="fc-btn2" onclick="fcHaverForm('${v.id}')" title="Editar forma, data, conta ou valor">✎</button> <button class="fc-btn2" style="color:#f08080" onclick="fcHaverExcluir('${v.id}')" title="Excluir o crédito (apaga do caixa e da conta do cliente)">✖</button>` : ''}</td></tr>`);
  const tot = vs.reduce((s, v) => s + Number(v.valor || 0), 0);
  const btn = `<button class="fc-btn2" style="margin:10px;border-color:#2a5a3a;color:#7be0a0" onclick="fcHaverForm('')">➕ Lançar crédito do cliente</button>`;
  return fcModalNav('💰 Haver crédito — crédito pago pelo cliente neste caixa', `
    <p style="padding:8px 10px;color:#888;font-size:0.78rem">O cliente pagou a mais e ficou com crédito para abastecer depois. O crédito sai do total
      aqui — não é venda — e é lançado <b>independente</b>: não entra sozinho em nenhuma forma de pagamento. O dinheiro dele já está na forma em
      que o cliente pagou (ex.: o cheque lançado pelo valor cheio). O que ele abastecer com o crédito aparece em <b>Vale Haver</b>, no dia do
      abastecimento.${vs.some(v => v.forma) ? ' Os que mostram uma forma (lançados pelo PDV ou antes de 17/11/2026) continuam somando na linha dela.' : ''}</p>
    ${vs.length ? `<table class="fc-grid"><thead><tr><th>Lançado</th><th>Cliente</th><th>Forma</th><th>Pago em</th><th>Conta</th><th>Quem / obs.</th><th>Valor</th><th></th></tr></thead>
      <tbody>${linhas.join('')}<tr><td class="fc-td" colspan="6"><b>Total</b></td><td class="fc-td fc-r"><b>${fcMoney(tot)}</b></td><td></td></tr></tbody></table>`
      : '<p style="padding:16px 10px;color:#777">Nenhum crédito lançado neste caixa.</p>'}${btn}`);
}

async function fcHaverForm(id) {
  if (!podeOuAvisa(id ? 'fcaixa.lanc_alterar' : 'fcaixa.lanc_incluir')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual;
  // de onde veio (balão Haver crédito, ou o balão da forma — Cheque, Cartão + Pix... — pelo ✎ da linha "Crédito (haver) gerado")
  window._fcHaverVolta = window._fcNodeAtual || 'haver_credito';
  const d = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const t = (((window._fcCache || {}).turnos) || []).find(x => x.id === turnoId) || {};
  const v = id ? (d.vales_lst || []).find(x => String(x.id) === String(id)) : null;
  if (id && !v) { alert('Lançamento não encontrado — atualize a tela.'); return; }
  const contas = window._fcHaverContas || await _fcContasDoPosto();
  const diaCaixa = t.aberto_em ? _fcDiaLocal(t.aberto_em) : _fcDiaLocal();
  window._fcHaverSel = v ? { id: v.pessoa_id, nome: v.pessoa_nome } : null;
  // v183: o lançamento novo é independente (sem forma). A forma só aparece no ✎ de um crédito que TEM forma (antigo) ou
  // que veio do PDV; no lançado pelo retaguarda a 1ª opção passa para independente.
  const comForma = !!(v && (v.forma || v.origem !== 'retaguarda'));
  const podeIndep = !v || v.origem === 'retaguarda';
  const inp = 'style="width:100%;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"';
  const lab = txt => `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:10px">${txt}</label>`;
  fcModal(id ? '✎ Editar crédito do cliente' : '➕ Lançar crédito do cliente', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0;max-width:460px">
      ${lab('Cliente')}
      ${v ? `<div style="padding:8px;border:1px solid #2a2d3e;border-radius:6px;background:#0b0d14">${fcEsc(v.pessoa_nome)}</div>`
          : `<input id="fhc-busca" placeholder="Buscar por nome ou CPF/CNPJ..." oninput="fcHaverBuscar(this.value)" ${inp}>
             <div id="fhc-lista" style="max-height:150px;overflow:auto"></div>
             <div id="fhc-escolhido" style="margin-top:4px;color:#7ee2a0;font-size:0.8rem"></div>`}
      ${lab('Valor do crédito (R$)')}<input id="fhc-valor" type="number" step="0.01" min="0.01" value="${v ? Number(v.valor).toFixed(2) : ''}" ${inp}>
      ${comForma ? `${lab('Forma de pagamento')}
      <select id="fhc-forma" ${inp}><option value="">${podeIndep ? '— independente: não entra na forma de pagamento —' : '— como o cliente pagou? —'}</option>
        ${_FC_HAVER_FORMAS.map(f => `<option ${v && v.forma === f ? 'selected' : ''}>${f}</option>`).join('')}</select>` : ''}
      ${lab('Data do pagamento')}<input id="fhc-data" type="date" value="${(v && v.pago_em) || diaCaixa || ''}" ${inp}>
      ${comForma ? `${lab('Conta em que o dinheiro entrou')}
      <select id="fhc-conta" ${inp}><option value="">— (gaveta / não se aplica) —</option>
        ${contas.map(c => `<option value="${c.id}" ${v && String(v.conta_id) === String(c.id) ? 'selected' : ''}>${fcEsc(c.nome)}</option>`).join('')}</select>` : ''}
      ${lab('Observação')}<input id="fhc-obs" value="${v && v.descricao ? fcEsc(v.descricao) : ''}" placeholder="ex.: sobra do cheque 3192" ${inp}>
      ${comForma ? '' : '<p style="color:#9aa;font-size:0.74rem;margin-top:8px">Lançamento independente: sai do total em Haver crédito e não entra em nenhuma forma de pagamento. O dinheiro já está na forma em que o cliente pagou (ex.: o cheque lançado pelo valor cheio).</p>'}
      ${v ? '<p style="color:#f0b45c;font-size:0.74rem;margin-top:8px">Mudar o valor muda o saldo de crédito do cliente.</p>' : ''}
      <div id="fhc-msg" style="color:#f87171;font-size:0.78rem;min-height:16px;margin-top:8px"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fc-btn2" style="flex:1" onclick="fcNode(window._fcHaverVolta || 'haver_credito')">Voltar</button>
        <button class="fc-btn2" style="flex:2;border-color:#2a5a3a;color:#7be0a0" onclick="fcHaverSalvar('${id || ''}')">💾 Salvar</button>
      </div>
    </div>`);
}

let _fcHaverBuscaT = null;
function fcHaverBuscar(termo) {
  clearTimeout(_fcHaverBuscaT);
  _fcHaverBuscaT = setTimeout(async () => {
    const el = document.getElementById('fhc-lista'); if (!el) return;
    termo = String(termo || '').trim();
    if (termo.length < 2) { el.innerHTML = ''; return; }
    const limpo = termo.replace(/[,()]/g, ' ');
    const { data } = await sb.from('oct_pessoas').select('id,nome,documento,tecnox_cod')
      .eq('empresa_id', window._fcEmpresaId).eq('ativo', true)
      .or(`nome.ilike.%${limpo}%,documento.ilike.%${limpo}%`).order('nome').limit(20);
    el.innerHTML = (data || []).map(p => `<div onclick="fcHaverEscolher('${p.id}', ${JSON.stringify(String(p.nome || '')).replace(/"/g, '&quot;')})"
        style="padding:6px 8px;border-bottom:1px solid #1a1d2e;cursor:pointer;font-size:0.8rem"
        onmouseover="this.style.background='#141826'" onmouseout="this.style.background='transparent'">
        ${p.tecnox_cod ? fcEsc(p.tecnox_cod) + ' · ' : ''}${fcEsc(p.nome)} <span style="color:#667">${fcEsc(p.documento || '')}</span></div>`).join('')
      || '<div style="padding:6px 8px;color:#667;font-size:0.8rem">Nenhuma pessoa.</div>';
  }, 250);
}
function fcHaverEscolher(id, nome) {
  window._fcHaverSel = { id, nome };
  const el = document.getElementById('fhc-escolhido'); if (el) el.textContent = '✔ ' + nome;
  const l = document.getElementById('fhc-lista'); if (l) l.innerHTML = '';
  if (document.getElementById('fvh-saldo')) _fcVhMostrarSaldo();   // formulário do Vale Haver: mostra o crédito dele
}

async function fcHaverSalvar(id) {
  if (!podeOuAvisa(id ? 'fcaixa.lanc_alterar' : 'fcaixa.lanc_incluir')) return;
  if (_fcTravado()) return;
  const msg = document.getElementById('fhc-msg');
  const g = k => (document.getElementById(k) || {}).value || '';
  const valor = Math.round(parseFloat(g('fhc-valor').replace(',', '.')) * 100) / 100;
  const forma = g('fhc-forma'), data = g('fhc-data'), conta = g('fhc-conta'), obs = g('fhc-obs').trim();
  const pes = window._fcHaverSel;
  if (!pes || !pes.id) { msg.textContent = 'Escolha o cliente.'; return; }
  if (!(valor > 0)) { msg.textContent = 'Informe o valor do crédito.'; return; }
  // v183: o campo da forma só existe no ✎ de crédito com forma (antigo ou do PDV). Sem ele = independente.
  const temForma = !!document.getElementById('fhc-forma');
  const vAnt = id ? ((((window._fcCache || {}).porTurno || {})[window._fcTurnoAtual] || {}).vales_lst || []).find(x => String(x.id) === String(id)) : null;
  const podeIndep = !vAnt || vAnt.origem === 'retaguarda';
  if (temForma && !forma && !podeIndep) { msg.textContent = 'Escolha a forma de pagamento.'; return; }
  if (!data) { msg.textContent = 'Informe a data do pagamento.'; return; }
  if (temForma && ['Pix', 'Transferência'].includes(forma) && !conta) { msg.textContent = 'Pix / transferência: informe a conta em que o dinheiro entrou.'; return; }
  const dados = { valor, pago_em: data, descricao: obs || null };
  if (temForma) { dados.forma = forma || null; dados.conta_id = (forma && conta) ? Number(conta) : null; }
  else if (!id) { dados.forma = null; dados.conta_id = null; }   // lançamento novo: independente
  let r;
  if (id) {
    r = await sb.from('oct_vales').update(dados).eq('id', id).eq('tipo', 'credito_adiantado').select('id');
  } else {
    r = await sb.from('oct_vales').insert(Object.assign({
      empresa_id: window._fcEmpresaId, pessoa_id: pes.id, pessoa_nome: pes.nome, tipo: 'credito_adiantado',
      origem: 'retaguarda', turno_id: window._fcTurnoAtual, operador: await _fcAutor(),
    }, dados)).select('id');
  }
  if (r.error) {
    msg.innerHTML = /pago_em|conta_id|forma|column/i.test(r.error.message || '')
      ? 'Falta rodar <code>repo/sql/SQL-VALE-PAGAMENTO.sql</code> no Supabase.' : 'Erro: ' + fcEsc(r.error.message);
    return;
  }
  if (!r.data || !r.data.length) { msg.textContent = 'Nada foi gravado (sem permissão para alterar este lançamento?).'; return; }
  _fcToast(id ? '✔ Crédito alterado' : '✔ Crédito lançado');
  await fcRecarregar(window._fcHaverVolta || 'haver_credito');
}

// ✖ EXCLUIR o crédito (06/11/2026, Ronan: "tem que ter a opção de excluir também"). Como o ✎ mexe no lançamento real
// (oct_vales), o ✖ também: APAGA a linha — some do caixa (linha da forma + Haver crédito) e da conta do cliente. Os
// consumos (abastecido com o crédito) ficam: o saldo do cliente cai no valor do crédito. Não é o overlay do cupom.
async function fcHaverExcluir(id) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual;
  const d = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const v = (d.vales_lst || []).find(x => String(x.id) === String(id) && x.tipo === 'credito_adiantado');
  if (!v) { alert('Lançamento não encontrado — atualize a tela.'); return; }
  const val = Number(v.valor || 0);
  let saldo = null;   // saldo do cliente é sempre SOMADO da fonte
  try {
    const { data } = await sb.from('oct_vales').select('valor').eq('empresa_id', window._fcEmpresaId).eq('pessoa_id', v.pessoa_id);
    if (data) saldo = Math.round(data.reduce((s, x) => s + Number(x.valor || 0), 0) * 100) / 100;
  } catch (e) { /* sem saldo no aviso */ }
  const dt = s => s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + '/' + String(s).slice(0, 4) : '';
  const msg = `Excluir o crédito de R$ ${fcMoney(val)} de ${v.pessoa_nome || 'cliente'}${v.forma ? ' (' + v.forma + (v.pago_em ? ', pago em ' + dt(v.pago_em) : '') + ')' : ''}?\n\n`
    + `O lançamento é APAGADO: sai ${v.forma ? 'da linha da forma e ' : ''}do Haver crédito deste caixa e da conta do cliente`
    + (saldo != null ? ` — o saldo de crédito dele vai de R$ ${fcMoney(saldo)} para R$ ${fcMoney(saldo - val)}.` : '.')
    + `\nO que ele já abasteceu com o crédito continua lançado.\nNão dá para desfazer (para corrigir valor, forma ou data use o ✎).`;
  if (!confirm(msg)) return;
  const r = await sb.from('oct_vales').delete().eq('id', id).eq('tipo', 'credito_adiantado').select('id');
  if (r.error) { alert('Erro: ' + r.error.message); return; }
  if (!r.data || !r.data.length) { alert('Nada foi apagado (sem permissão para excluir este lançamento?).'); return; }
  _fcToast('✖ Crédito excluído');
  await fcRecarregar(window._fcNodeAtual);
}

// ============================================================
// VALE HAVER — lançar / editar / excluir o ABASTECIDO COM O CRÉDITO (09/11/2026, Ronan — Florestal caixa 1200: "o sistema
// não está deixando lançar o vale haver no retaguarda, tem que deixar criar, editar, excluir"). É uma linha de oct_vales
// tipo 'consumo' (valor NEGATIVO: sai do saldo do cliente), origem 'retaguarda', no turno deste caixa. Soma na linha
// Vale Haver (ver o laço dos vales em fcCarregarDados). O consumo do PDV (origem 'pdv') vem do cupom: só troca cliente/obs.
// ============================================================
function _fcNumNfce(chave) {
  const c = String(chave || '').replace(/\D/g, '');
  return c.length === 44 ? String(Number(c.slice(25, 34))) : '';
}
async function _fcSaldoPessoa(pessoaId) {   // saldo é sempre SOMADO da fonte (nunca guardado na pessoa)
  try {
    const { data, error } = await sb.from('oct_vales').select('valor').eq('empresa_id', window._fcEmpresaId).eq('pessoa_id', pessoaId);
    if (error || !data) return null;
    return Math.round(data.reduce((s, x) => s + Number(x.valor || 0), 0) * 100) / 100;
  } catch (e) { return null; }
}
async function _fcVhMostrarSaldo() {
  const el = document.getElementById('fvh-saldo'); if (!el) return;
  const pes = window._fcHaverSel;
  if (!pes || !pes.id) { el.innerHTML = ''; return; }
  el.textContent = 'Consultando o crédito...';
  const saldo = await _fcSaldoPessoa(pes.id);
  window._fcVhSaldo = saldo;
  if (saldo == null) { el.textContent = ''; return; }
  // na edição, o lançamento atual já está no saldo DESTE cliente: devolve ele para mostrar o crédito disponível
  const atual = String(pes.id) === String(window._fcVhPessoaOrig || '') ? Number(window._fcVhValorAtual || 0) : 0;
  const disp = Math.round((saldo + atual) * 100) / 100;
  el.innerHTML = `Crédito do cliente${atual ? ' (sem este lançamento)' : ''}: <b style="color:${disp > 0 ? '#7ee2a0' : '#f0b45c'}">R$ ${fcMoney(disp)}</b>`;
}

async function fcValeHaverForm(id) {
  if (!podeOuAvisa(id ? 'fcaixa.lanc_alterar' : 'fcaixa.lanc_incluir')) return;
  if (_fcTravado()) return;
  const turnoId = window._fcTurnoAtual;
  window._fcHaverVolta = 'vale_haver';
  const d = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const v = id ? (d.vales_lst || []).find(x => String(x.id) === String(id) && x.tipo === 'consumo') : null;
  if (id && !v) { alert('Lançamento não encontrado — atualize a tela.'); return; }
  const doPdv = !!(v && v.origem === 'pdv');
  window._fcHaverSel = v ? { id: v.pessoa_id, nome: v.pessoa_nome } : null;
  window._fcVhValorAtual = v ? Math.abs(Number(v.valor || 0)) : 0;
  window._fcVhPessoaOrig = v ? v.pessoa_id : null;
  window._fcVhSaldo = null;
  const inp = 'style="width:100%;padding:8px;border-radius:6px;border:1px solid #2a2d3e;background:#0b0d14;color:#fff"';
  const lab = txt => `<label style="display:block;color:#9aa;font-size:0.75rem;margin-top:10px">${txt}</label>`;
  const nf = v ? _fcNumNfce(v.nfce_chave) : '';
  fcModal(id ? '✎ Editar Vale Haver' : '➕ Lançar Vale Haver', `
    <div style="padding:16px;font-size:0.85rem;color:#cdd6e0;max-width:460px">
      <p style="color:#889;font-size:0.76rem;margin:0 0 4px">O cliente abasteceu pagando com o crédito dele. Soma em Vale Haver neste
        caixa e sai do saldo de crédito do cliente.</p>
      ${lab('Cliente')}
      ${v ? `<div style="padding:8px;border:1px solid #2a2d3e;border-radius:6px;background:#0b0d14"><span id="fhc-escolhido">✔ ${fcEsc(v.pessoa_nome)}</span>
               <a href="javascript:void(0)" onclick="document.getElementById('fvh-troca').style.display='block';this.style.display='none'" style="float:right;color:#7ea8d8;font-size:0.76rem">trocar</a></div>
             <div id="fvh-troca" style="display:none;margin-top:6px"><input id="fhc-busca" placeholder="Buscar outro cliente por nome ou CPF/CNPJ..." oninput="fcHaverBuscar(this.value)" ${inp}>
               <div id="fhc-lista" style="max-height:150px;overflow:auto"></div></div>`
          : `<input id="fhc-busca" placeholder="Buscar por nome ou CPF/CNPJ..." oninput="fcHaverBuscar(this.value)" ${inp}>
             <div id="fhc-lista" style="max-height:150px;overflow:auto"></div>
             <div id="fhc-escolhido" style="margin-top:4px;color:#7ee2a0;font-size:0.8rem"></div>`}
      <div id="fvh-saldo" style="margin-top:6px;color:#9aa;font-size:0.78rem"></div>
      ${lab('Valor abastecido com o crédito (R$)')}
      <input id="fvh-valor" type="number" step="0.01" min="0.01" value="${v ? Math.abs(Number(v.valor)).toFixed(2) : ''}" ${doPdv ? 'disabled' : ''} ${inp}>
      ${doPdv ? `<p style="color:#889;font-size:0.74rem;margin-top:4px">🔒 Valor do cupom${nf ? ' NFC-e ' + fcEsc(nf) : ''} pago com Crédito do cliente — é o cupom que soma no caixa.</p>` : ''}
      ${lab('Observação')}<input id="fvh-obs" value="${v && v.descricao ? fcEsc(v.descricao) : ''}" placeholder="ex.: cupom 932 (TecnoX), abastecido com o crédito do cheque 3192" ${inp}>
      <div id="fhc-msg" style="color:#f87171;font-size:0.78rem;min-height:16px;margin-top:8px"></div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="fc-btn2" style="flex:1" onclick="fcNode('vale_haver')">Voltar</button>
        <button class="fc-btn2" style="flex:2;border-color:#2a5a3a;color:#7be0a0" onclick="fcValeHaverSalvar('${id || ''}')">💾 Salvar</button>
      </div>
    </div>`);
  if (v) _fcVhMostrarSaldo();
}

async function fcValeHaverSalvar(id) {
  if (!podeOuAvisa(id ? 'fcaixa.lanc_alterar' : 'fcaixa.lanc_incluir')) return;
  if (_fcTravado()) return;
  const msg = document.getElementById('fhc-msg');
  const turnoId = window._fcTurnoAtual;
  const d = ((window._fcCache || {}).porTurno || {})[turnoId] || {};
  const t = (((window._fcCache || {}).turnos) || []).find(x => x.id === turnoId) || {};
  const v = id ? (d.vales_lst || []).find(x => String(x.id) === String(id) && x.tipo === 'consumo') : null;
  if (id && !v) { msg.textContent = 'Lançamento não encontrado — atualize a tela.'; return; }
  const doPdv = !!(v && v.origem === 'pdv');
  const pes = window._fcHaverSel;
  const obs = ((document.getElementById('fvh-obs') || {}).value || '').trim();
  const valor = doPdv ? Math.abs(Number(v.valor || 0))
    : Math.round(parseFloat(String((document.getElementById('fvh-valor') || {}).value || '').replace(',', '.')) * 100) / 100;
  if (!pes || !pes.id) { msg.textContent = 'Escolha o cliente.'; return; }
  if (!(valor > 0)) { msg.textContent = 'Informe o valor abastecido com o crédito.'; return; }
  // crédito insuficiente: avisa, mas deixa (o histórico do TecnoX pode estar sendo acertado fora de ordem)
  let saldo = window._fcVhSaldo;
  const trocouCliente = v && String(v.pessoa_id) !== String(pes.id);
  if (saldo == null || trocouCliente) saldo = await _fcSaldoPessoa(pes.id);
  if (saldo != null) {
    const disp = Math.round((saldo + (v && !trocouCliente ? Math.abs(Number(v.valor || 0)) : 0)) * 100) / 100;
    if (valor > disp + 0.004 && !confirm(`${pes.nome} tem R$ ${fcMoney(disp)} de crédito e o lançamento é de R$ ${fcMoney(valor)}.\n\n`
        + `O saldo dele fica NEGATIVO em R$ ${fcMoney(valor - disp)} (passa a dever ao posto). Lançar mesmo assim?`)) return;
  }
  let r;
  if (id) {
    const dados = { pessoa_id: pes.id, pessoa_nome: pes.nome, descricao: obs || null };
    if (!doPdv) dados.valor = -valor;
    r = await sb.from('oct_vales').update(dados).eq('id', id).eq('tipo', 'consumo').select('id');
  } else {
    // a data do consumo é a do CAIXA (não a de hoje): o extrato do cliente (Haver por cliente) fica na ordem certa
    const quando = t.fechado_em || t.aberto_em || new Date().toISOString();
    r = await sb.from('oct_vales').insert({
      empresa_id: window._fcEmpresaId, pessoa_id: pes.id, pessoa_nome: pes.nome, tipo: 'consumo', valor: -valor,
      descricao: obs || 'Vale Haver lançado no F.Caixa (caixa ' + (t.numero || '') + ')', origem: 'retaguarda',
      turno_id: turnoId, operador: await _fcAutor(), criado_em: quando,
    }).select('id');
  }
  if (r.error) { msg.textContent = 'Erro: ' + r.error.message; return; }
  if (!r.data || !r.data.length) { msg.textContent = 'Nada foi gravado (sem permissão para alterar este lançamento?).'; return; }
  _fcToast(id ? '✔ Vale Haver alterado' : '✔ Vale Haver lançado');
  await fcRecarregar('vale_haver');
}

async function fcValeHaverExcluir(id) {
  if (!podeOuAvisa('fcaixa.lanc_excluir')) return;
  if (_fcTravado()) return;
  const d = ((window._fcCache || {}).porTurno || {})[window._fcTurnoAtual] || {};
  const v = (d.vales_lst || []).find(x => String(x.id) === String(id) && x.tipo === 'consumo');
  if (!v) { alert('Lançamento não encontrado — atualize a tela.'); return; }
  if (v.origem === 'pdv') { alert('Este Vale Haver veio do cupom pago com Crédito do cliente. Para desfazer, cancele o cupom ou troque a forma de pagamento dele.'); return; }
  const val = Math.abs(Number(v.valor || 0));
  const saldo = await _fcSaldoPessoa(v.pessoa_id);
  if (!confirm(`Excluir o Vale Haver de R$ ${fcMoney(val)} de ${v.pessoa_nome || 'cliente'}?\n\n`
      + `Sai da linha Vale Haver deste caixa e o valor VOLTA para o crédito do cliente`
      + (saldo != null ? ` (saldo de R$ ${fcMoney(saldo)} para R$ ${fcMoney(saldo + val)}).` : '.')
      + `\nNão dá para desfazer (para corrigir cliente ou valor use o ✎).`)) return;
  const r = await sb.from('oct_vales').delete().eq('id', id).eq('tipo', 'consumo').or('origem.is.null,origem.neq.pdv').select('id');
  if (r.error) { alert('Erro: ' + r.error.message); return; }
  if (!r.data || !r.data.length) { alert('Nada foi apagado (sem permissão para excluir este lançamento?).'); return; }
  _fcToast('✖ Vale Haver excluído');
  await fcRecarregar('vale_haver');
}

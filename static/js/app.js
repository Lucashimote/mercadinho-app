/* =============================================
   MERCADINHO APP — JavaScript principal
   ============================================= */

const API = '';
let produtos = [];
let cart = [];
let payMethod = 'pix';
let reporProdId = null;
let editProdId = null;
let chartHora = null, chartSemana = null;

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
// Inicialização movida para o final do arquivo (com suporte a auth)

function setDate() {
  const d = new Date();
  document.getElementById('topbarDate').textContent =
    d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

// ---------------------------------------------------------------------------
// Navegação
// ---------------------------------------------------------------------------
function navTo(page, el) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  if (el) el.classList.add('active');
  const titles = { dashboard: 'Dashboard', pdv: 'PDV / Ponto de Venda', produtos: 'Cadastro de Produtos', estoque: 'Controle de Estoque', relatorios: 'Relatórios', usuarios: 'Usuários e Permissões', config: 'Configurações' };
  document.getElementById('pageTitle').textContent = titles[page] || page;
  if (page === 'dashboard') carregarDashboard();
  if (page === 'estoque') carregarEstoque();
  if (page === 'usuarios' && typeof carregarUsuarios === 'function') carregarUsuarios();
}

// ---------------------------------------------------------------------------
// Produtos
// ---------------------------------------------------------------------------
async function carregarProdutos() {
  const res = await fetch(API + '/api/produtos');
  produtos = await res.json();
}

function renderProdGrid(lista) {
  const g = document.getElementById('prodGrid');
  if (!lista.length) { g.innerHTML = '<div style="color:var(--text-3);font-size:13px;grid-column:span 3;padding:20px">Nenhum produto encontrado.</div>'; return; }
  g.innerHTML = lista.map(p => `
    <div class="prod-card" onclick="addToCart(${p.id})">
      <div class="pc-cat">${p.categoria}</div>
      <div class="pc-name">${p.nome}</div>
      <div class="pc-price">${fmtR(p.preco_venda)}</div>
      <div class="pc-stock">Estoque: ${p.estoque}</div>
    </div>`).join('');
}

function filtrarProd(q) {
  const r = produtos.filter(p => p.nome.toLowerCase().includes(q.toLowerCase()) || (p.codigo_barras||'').includes(q));
  renderProdGrid(r);
}

function renderProdTable(lista) {
  document.getElementById('tblProdutos').innerHTML = lista.map(p => {
    const margem = p.preco_custo > 0 ? Math.round((p.preco_venda - p.preco_custo) / p.preco_venda * 100) : null;
    const statusBadge = p.estoque > p.estoque_minimo ? '<span class="badge badge-green">Ativo</span>' : '<span class="badge badge-red">Baixo estoque</span>';
    return `<tr>
      <td><strong>${p.nome}</strong>${p.codigo_barras ? `<br><span style="font-size:11px;color:var(--text-3)">${p.codigo_barras}</span>` : ''}</td>
      <td>${p.categoria}</td>
      <td>${fmtR(p.preco_venda)}</td>
      <td>${p.preco_custo > 0 ? fmtR(p.preco_custo) : '—'}</td>
      <td>${margem !== null ? margem + '%' : '—'}</td>
      <td>${p.estoque}</td>
      <td>${statusBadge}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-sm" onclick="editarProduto(${p.id})" style="margin-right:4px"><i class="ti ti-edit"></i> Editar</button>
        <button class="btn btn-sm btn-danger" onclick="excluirProduto(${p.id})"><i class="ti ti-trash"></i> Excluir</button>
      </td>
    </tr>`;
  }).join('');
}

function filtrarProdTable(q) {
  const r = produtos.filter(p => p.nome.toLowerCase().includes(q.toLowerCase()));
  renderProdTable(r);
}

function abrirModalProduto() {
  editProdId = null;
  document.getElementById('modalProdTitle').textContent = 'Novo produto';
  ['prodId','prodNome','prodBarcode','prodPrecoVenda','prodPrecoCusto','prodEstoque'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('prodEstMin').value = 10;
  document.getElementById('prodEstMax').value = 100;
  document.getElementById('margemPreview').textContent = '';
  abrirModal('modalProduto');
}

function editarProduto(id) {
  const p = produtos.find(x => x.id === id);
  if (!p) return;
  editProdId = id;
  document.getElementById('modalProdTitle').textContent = 'Editar produto';
  document.getElementById('prodNome').value = p.nome;
  document.getElementById('prodBarcode').value = p.codigo_barras || '';
  document.getElementById('prodCategoria').value = p.categoria;
  document.getElementById('prodPrecoVenda').value = p.preco_venda;
  document.getElementById('prodPrecoCusto').value = p.preco_custo || '';
  document.getElementById('prodEstoque').value = p.estoque;
  document.getElementById('prodEstMin').value = p.estoque_minimo;
  document.getElementById('prodEstMax').value = p.estoque_maximo;
  calcMargem();
  abrirModal('modalProduto');
}

async function salvarProduto() {
  const nome = document.getElementById('prodNome').value.trim();
  const preco_venda = parseFloat(document.getElementById('prodPrecoVenda').value);
  if (!nome || !preco_venda) { toast('Preencha nome e preço de venda.', 'error'); return; }
  const body = {
    nome, preco_venda,
    categoria: document.getElementById('prodCategoria').value,
    preco_custo: parseFloat(document.getElementById('prodPrecoCusto').value) || 0,
    codigo_barras: document.getElementById('prodBarcode').value,
    estoque: parseInt(document.getElementById('prodEstoque').value) || 0,
    estoque_minimo: parseInt(document.getElementById('prodEstMin').value) || 10,
    estoque_maximo: parseInt(document.getElementById('prodEstMax').value) || 100,
  };
  const url = editProdId ? `/api/produtos/${editProdId}` : '/api/produtos';
  const method = editProdId ? 'PUT' : 'POST';
  await fetch(API + url, { method, headers: {'Content-Type':'application/json'}, body: JSON.stringify(body) });
  await carregarProdutos();
  renderProdGrid(produtos);
  renderProdTable(produtos);
  fecharModal('modalProduto');
  toast(editProdId ? 'Produto atualizado!' : 'Produto cadastrado!', 'success');
}

async function excluirProduto(id) {
  if (!confirm('Excluir este produto?')) return;
  await fetch(API + `/api/produtos/${id}`, { method: 'DELETE' });
  await carregarProdutos();
  renderProdGrid(produtos);
  renderProdTable(produtos);
  toast('Produto removido.', 'success');
}

function calcMargem() {
  const v = parseFloat(document.getElementById('prodPrecoVenda').value) || 0;
  const c = parseFloat(document.getElementById('prodPrecoCusto').value) || 0;
  const el = document.getElementById('margemPreview');
  if (v > 0 && c > 0) {
    const m = ((v - c) / v * 100).toFixed(1);
    el.textContent = `Margem de lucro: ${m}% — Lucro por unidade: ${fmtR(v - c)}`;
  } else { el.textContent = ''; }
}

// ---------------------------------------------------------------------------
// Estoque
// ---------------------------------------------------------------------------
async function carregarEstoque() {
  await carregarProdutos();
  const el = document.getElementById('tblEstoque');
  el.innerHTML = produtos.map(p => {
    const pct = Math.min(100, Math.round(p.estoque / p.estoque_maximo * 100));
    const status = p.estoque > p.estoque_minimo ? 'badge-green' : p.estoque > 0 ? 'badge-amber' : 'badge-red';
    const label = p.estoque > p.estoque_minimo ? 'OK' : p.estoque > 0 ? 'Baixo' : 'Zerado';
    const fillColor = p.estoque > p.estoque_minimo ? '#1D9E75' : p.estoque > 0 ? '#F59E0B' : '#DC2626';
    return `<tr>
      <td><strong>${p.nome}</strong></td>
      <td>
        <strong>${p.estoque}</strong>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${fillColor}"></div></div>
      </td>
      <td>${p.estoque_minimo}</td>
      <td>${p.estoque_maximo}</td>
      <td><span class="badge ${status}">${label}</span></td>
      <td><button class="btn btn-sm btn-primary" onclick="abrirRepor(${p.id})"><i class="ti ti-plus"></i> Repor</button></td>
    </tr>`;
  }).join('');

  const alertas = produtos.filter(p => p.estoque <= p.estoque_minimo);
  const banner = document.getElementById('alertasEstoque');
  if (alertas.length > 0) {
    banner.classList.remove('hidden');
    document.getElementById('alertaTexto').textContent =
      `${alertas.length} produto(s) abaixo do estoque mínimo: ${alertas.map(p=>p.nome).join(', ')}`;
  } else { banner.classList.add('hidden'); }
}

function abrirRepor(id) {
  reporProdId = id;
  const p = produtos.find(x => x.id === id);
  document.getElementById('reporInfo').innerHTML = `<strong>${p.nome}</strong><br>Estoque atual: ${p.estoque} un. — Mínimo: ${p.estoque_minimo} un.`;
  document.getElementById('reporQtd').value = '';
  abrirModal('modalRepor');
}

async function confirmarRepor() {
  const qtd = parseInt(document.getElementById('reporQtd').value);
  if (!qtd || qtd < 1) { toast('Informe uma quantidade válida.', 'error'); return; }
  await fetch(API + `/api/estoque/${reporProdId}`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({quantidade: qtd}) });
  fecharModal('modalRepor');
  await carregarEstoque();
  await verificarAlertas();
  toast('Estoque atualizado!', 'success');
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
async function carregarDashboard() {
  const res = await fetch(API + '/api/relatorios/dashboard');
  const d = await res.json();

  document.getElementById('mVendas').textContent = fmtR(d.vendas_hoje.receita || 0);
  document.getElementById('mTrans').textContent = d.vendas_hoje.qtd || 0;

  const pg = d.por_pagamento || [];
  const pixQ = pg.find(x=>x.pagamento==='pix');
  const stQ = pg.find(x=>x.pagamento==='stone');
  document.getElementById('mTransSub').textContent = `${pixQ ? pixQ.qtd : 0} Pix · ${stQ ? stQ.qtd : 0} Stone`;

  document.getElementById('mTicket').textContent = fmtR(d.ticket_medio || 0);
  document.getElementById('mAlertas').textContent = d.alertas_estoque;
  if (d.alertas_estoque > 0) document.getElementById('mAlertasSub').textContent = 'itens abaixo do mínimo';

  // Últimas vendas
  const tbody = document.querySelector('#tblUltimas tbody');
  tbody.innerHTML = (d.ultimas_vendas || []).map(v => `
    <tr><td>${v.hora}</td><td>${fmtR(v.total)}</td><td>${badgePag(v.pagamento)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--text-3);text-align:center">Sem vendas hoje</td></tr>';

  // Top produtos
  const tp = document.querySelector('#tblTopProd tbody');
  tp.innerHTML = (d.top_produtos || []).map(p => `
    <tr><td>${p.nome}</td><td>${p.qtd_vendida}</td><td>${fmtR(p.receita)}</td><td>${p.estoque}</td></tr>`).join('') || '<tr><td colspan="4" style="color:var(--text-3);text-align:center">Sem dados</td></tr>';

  // Gráfico por hora
  const hours = Array.from({length:12}, (_,i) => String(i+8).padStart(2,'0'));
  const vals = hours.map(h => { const f = (d.por_hora||[]).find(x=>x.hora===h); return f ? f.total : 0; });
  renderChartHora(hours.map(h=>h+'h'), vals);
}

async function verificarAlertas() {
  const res = await fetch(API + '/api/estoque/alertas');
  const data = await res.json();
  const badge = document.getElementById('alertaBadge');
  if (data.length > 0) {
    badge.classList.remove('hidden');
    document.getElementById('alertaCount').textContent = data.length;
  } else { badge.classList.add('hidden'); }
}

// ---------------------------------------------------------------------------
// Relatórios
// ---------------------------------------------------------------------------
async function carregarRelatorio(dias, el) {
  document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  if (el) el.classList.add('active');
  const res = await fetch(API + `/api/relatorios/periodo?dias=${dias}`);
  const d = await res.json();

  document.getElementById('rReceita').textContent = fmtR(d.totais.receita);
  document.getElementById('rTrans').textContent = d.totais.transacoes;
  document.getElementById('rTicket').textContent = fmtR(d.totais.ticket_medio || 0);

  // Tabela histórico
  document.getElementById('tblRelatorio').innerHTML = (d.por_dia||[]).reverse().map(r => `
    <tr>
      <td>${fmtData(r.dia)}</td>
      <td>${r.transacoes}</td>
      <td><strong>${fmtR(r.receita)}</strong></td>
      <td>${fmtR(r.pix||0)}</td>
      <td>${fmtR(r.stone||0)}</td>
    </tr>`).join('') || '<tr><td colspan="5" style="color:var(--text-3);text-align:center;padding:20px">Sem dados no período</td></tr>';

  // Gráfico
  const labels = (d.por_dia||[]).map(r => fmtData(r.dia, true));
  const values = (d.por_dia||[]).map(r => r.receita);
  renderChartSemana(labels, values);

  // Por categoria
  const cats = d.por_categoria || [];
  const maxCat = cats.length > 0 ? Math.max(...cats.map(c=>c.receita)) : 1;
  document.getElementById('catList').innerHTML = cats.map(c => `
    <div class="cat-row">
      <span style="font-size:13px;min-width:80px">${c.categoria}</span>
      <div class="cat-bar-wrap"><div class="cat-bar" style="width:${Math.round(c.receita/maxCat*100)}%"></div></div>
      <span style="font-size:13px;font-weight:600">${fmtR(c.receita)}</span>
    </div>`).join('') || '<div style="color:var(--text-3);font-size:13px;padding:12px">Sem dados</div>';

  // Guardar para exportação
  window._relData = d;
}

function exportarCSV() {
  const d = window._relData;
  if (!d || !d.por_dia.length) { toast('Sem dados para exportar.', 'error'); return; }
  const linhas = ['Data,Transações,Receita,Pix,Stone',
    ...d.por_dia.map(r => `${r.dia},${r.transacoes},${(r.receita||0).toFixed(2)},${(r.pix||0).toFixed(2)},${(r.stone||0).toFixed(2)}`)
  ];
  const blob = new Blob([linhas.join('\n')], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `relatorio_${new Date().toISOString().slice(0,10)}.csv`;
  a.click(); URL.revokeObjectURL(url);
  toast('CSV exportado!', 'success');
}

// ---------------------------------------------------------------------------
// PDV / Carrinho
// ---------------------------------------------------------------------------
function addToCart(id) {
  const p = produtos.find(x => x.id === id);
  if (!p) return;
  if (p.estoque <= 0) { toast('Produto sem estoque!', 'error'); return; }
  const ex = cart.find(x => x.id === id);
  if (ex) {
    if (ex.qty >= p.estoque) { toast('Estoque insuficiente!', 'error'); return; }
    ex.qty++;
  } else {
    cart.push({...p, qty: 1});
  }
  renderCart();
  if (payMethod === 'pix') atualizarPixQR();
}

function renderCart() {
  const el = document.getElementById('cartItems');
  if (!cart.length) {
    el.innerHTML = '<div class="cart-empty"><i class="ti ti-mood-empty"></i><br>Nenhum item adicionado</div>';
  } else {
    el.innerHTML = cart.map((item, i) => `
      <div class="cart-item">
        <span class="ci-name">${item.nome}</span>
        <div class="ci-qty">
          <button class="qty-btn" onclick="changeQty(${i},-1)">−</button>
          <span class="ci-qty-num">${item.qty}</span>
          <button class="qty-btn" onclick="changeQty(${i},1)">+</button>
        </div>
        <span class="ci-total">${fmtR(item.preco_venda * item.qty)}</span>
        <span class="ci-del" onclick="removeItem(${i})"><i class="ti ti-x"></i></span>
      </div>`).join('');
  }
  const total = cart.reduce((s, x) => s + x.preco_venda * x.qty, 0);
  document.getElementById('cartSubtotal').textContent = fmtR(total);
  document.getElementById('cartTotal').textContent = fmtR(total);
  document.getElementById('cartCount').textContent = cart.reduce((s,x)=>s+x.qty,0) + ' itens';
  if (payMethod === 'pix') atualizarPixQR();
}

function changeQty(i, d) {
  cart[i].qty += d;
  if (cart[i].qty <= 0) cart.splice(i, 1);
  renderCart();
}

function removeItem(i) {
  cart.splice(i, 1);
  renderCart();
}

// ---------------------------------------------------------------------------
// Pagamento
// ---------------------------------------------------------------------------
function selectPay(m) {
  payMethod = m;
  document.querySelectorAll('.pay-tab').forEach(t => t.classList.remove('active'));
  document.getElementById('tab-' + m).classList.add('active');
  ['pix-panel','stone-panel','dinheiro-panel'].forEach(id => document.getElementById(id).classList.add('hidden'));
  document.getElementById(m + '-panel').classList.remove('hidden');
  if (m === 'pix') atualizarPixQR();
}

async function atualizarPixQR() {
  const total = cart.reduce((s,x) => s + x.preco_venda * x.qty, 0);
  const qrEl = document.getElementById('pixQR');
  const chaveEl = document.getElementById('pixKeyDisplay');
  if (total <= 0 || !cart.length) {
    qrEl.innerHTML = '<i class="ti ti-qrcode"></i>';
    chaveEl.textContent = '—';
    return;
  }
  try {
    const res = await fetch(API + '/api/pix/gerar', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({valor: total})
    });
    const data = await res.json();
    if (data.erro) { chaveEl.textContent = 'Configure a chave Pix nas configurações'; return; }
    chaveEl.textContent = data.chave;
    // Gerar QR Code
    const canvas = document.createElement('canvas');
    canvas.width = 72; canvas.height = 72;
    qrEl.innerHTML = '';
    qrEl.appendChild(canvas);
    QRCode.toCanvas(canvas, data.payload, {width:72, margin:1, color:{dark:'#111827',light:'#ffffff'}}, err => {
      if (err) { qrEl.innerHTML = '<i class="ti ti-qrcode"></i>'; }
    });
  } catch(e) {
    qrEl.innerHTML = '<i class="ti ti-qrcode"></i>';
  }
}

function calcTroco() {
  const total = cart.reduce((s,x) => s + x.preco_venda * x.qty, 0);
  const recebido = parseFloat(document.getElementById('valorRecebido').value) || 0;
  const el = document.getElementById('trocoInfo');
  if (recebido >= total && total > 0) {
    el.textContent = `Troco: ${fmtR(recebido - total)}`;
  } else if (recebido > 0 && recebido < total) {
    el.style.color = 'var(--red)';
    el.textContent = `Faltam: ${fmtR(total - recebido)}`;
  } else { el.textContent = ''; }
}

async function finalizarVenda() {
  if (!cart.length) { toast('Adicione produtos ao carrinho.', 'error'); return; }
  const total = cart.reduce((s,x) => s + x.preco_venda * x.qty, 0);
  const itens = cart.map(x => ({
    produto_id: x.id, nome_produto: x.nome,
    quantidade: x.qty, preco_unitario: x.preco_venda
  }));
  await fetch(API + '/api/vendas', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({pagamento: payMethod, itens})
  });

  const labels = {pix: 'Pix', stone: 'Maquininha Stone', dinheiro: 'Dinheiro'};
  document.getElementById('successMsg').textContent = `${fmtR(total)} via ${labels[payMethod]}`;

  cart = [];
  renderCart();
  await carregarProdutos();
  renderProdGrid(produtos);
  await verificarAlertas();
  abrirModal('modalSucesso');
  navTo('pdv', document.querySelector('[data-page=pdv]'));
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
async function carregarConfig() {
  const res = await fetch(API + '/api/config');
  const cfg = await res.json();
  Object.entries(cfg).forEach(([k,v]) => {
    const el = document.getElementById('cfg_' + k);
    if (el) el.value = v || '';
  });
  if (cfg.nome_mercadinho) {
    document.getElementById('brandName').textContent = cfg.nome_mercadinho;
  }
  if (cfg.pix_chave) document.getElementById('pixKeyDisplay').textContent = cfg.pix_chave;
}

async function salvarConfig(campos) {
  const body = {};
  campos.forEach(c => {
    const el = document.getElementById('cfg_' + c);
    if (el) body[c] = el.value;
  });
  await fetch(API + '/api/config', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify(body)
  });
  await carregarConfig();
  toast('Configurações salvas!', 'success');
}

// ---------------------------------------------------------------------------
// Gráficos
// ---------------------------------------------------------------------------
function renderChartHora(labels, data) {
  const ctx = document.getElementById('chartHora').getContext('2d');
  if (chartHora) chartHora.destroy();
  chartHora = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: data.map((v,i) => i === data.length-1 ? '#1D9E75' : '#9FE1CB'),
        borderRadius: 5, borderSkipped: false
      }]
    },
    options: {
      plugins: {legend:{display:false}, tooltip:{callbacks:{label:c=>`R$ ${c.raw.toFixed(2).replace('.',',')}`}}},
      scales: {
        y: {ticks:{callback:v=>`R$${v}`}, grid:{color:'rgba(0,0,0,0.04)'}},
        x: {grid:{display:false}}
      },
      responsive: true, maintainAspectRatio: false
    }
  });
}

function renderChartSemana(labels, data) {
  const ctx = document.getElementById('chartSemana').getContext('2d');
  if (chartSemana) chartSemana.destroy();
  chartSemana = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data,
        borderColor: '#1D9E75',
        backgroundColor: 'rgba(29,158,117,0.08)',
        fill: true, tension: 0.4, pointRadius: 4,
        pointBackgroundColor: '#1D9E75'
      }]
    },
    options: {
      plugins: {legend:{display:false}, tooltip:{callbacks:{label:c=>`R$ ${c.raw.toFixed(2).replace('.',',')}`}}},
      scales: {
        y: {ticks:{callback:v=>`R$${v}`}, grid:{color:'rgba(0,0,0,0.04)'}},
        x: {grid:{display:false}}
      },
      responsive: true, maintainAspectRatio: false
    }
  });
}

// ---------------------------------------------------------------------------
// Modais
// ---------------------------------------------------------------------------
function abrirModal(id) { document.getElementById(id).classList.remove('hidden'); }
function fecharModal(id) { document.getElementById(id).classList.add('hidden'); }

// Fechar modal clicando fora
document.querySelectorAll('.modal-overlay').forEach(el => {
  el.addEventListener('click', e => { if (e.target === el) fecharModal(el.id); });
});

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------
function fmtR(v) {
  return 'R$ ' + (v||0).toFixed(2).replace('.', ',');
}

function fmtData(iso, curto=false) {
  if (!iso) return '—';
  const [y,m,d] = iso.split('-');
  return curto ? `${d}/${m}` : `${d}/${m}/${y}`;
}

function badgePag(p) {
  const map = { pix: 'badge-green', stone: 'badge-amber', dinheiro: 'badge-blue' };
  const label = { pix: 'Pix', stone: 'Stone', dinheiro: 'Dinheiro' };
  return `<span class="badge ${map[p]||'badge-blue'}">${label[p]||p}</span>`;
}

function toast(msg, type='') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  document.getElementById('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ---------------------------------------------------------------------------
// Auth / sessão
// ---------------------------------------------------------------------------
let perfilAtual = '';

async function carregarUsuarioAtual() {
  const r = await fetch('/api/auth/me');
  const u = await r.json();
  if (!u.logado) { window.location.href = '/login'; return; }
  perfilAtual = u.perfil;
  document.getElementById('topbarUserNome').textContent = u.nome;
  document.getElementById('brandPerfil').textContent = u.perfil === 'administrador' ? 'Administrador' : 'Repositor';
  const pill = document.getElementById('perfilPill');
  pill.textContent = u.perfil === 'administrador' ? 'Admin' : 'Repositor';
  if (u.perfil === 'repositor') pill.classList.add('repositor');
  // Esconder itens de menu admin
  if (u.perfil !== 'administrador') {
    document.querySelectorAll('.admin-only').forEach(el => el.style.display = 'none');
    navTo('estoque', document.querySelector('[data-page=estoque]'));
  }
}

async function sair() {
  await fetch('/api/auth/logout', {method:'POST'});
  window.location.href = '/login';
}

// ---------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------
let editUserId = null;

async function carregarUsuarios() {
  const r = await fetch('/api/usuarios');
  if (!r.ok) return;
  const users = await r.json();
  document.getElementById('tblUsuarios').innerHTML = users.map(u => `
    <tr>
      <td><strong>${u.nome}</strong></td>
      <td><code style="font-size:12px;background:var(--bg);padding:2px 6px;border-radius:4px">${u.login}</code></td>
      <td>${u.perfil === 'administrador'
        ? '<span class="badge badge-green"><i class="ti ti-shield-check" style="font-size:11px"></i> Admin</span>'
        : '<span class="badge badge-blue"><i class="ti ti-package" style="font-size:11px"></i> Repositor</span>'}</td>
      <td>${u.ativo ? '<span class="badge badge-green">Ativo</span>' : '<span class="badge badge-red">Inativo</span>'}</td>
      <td style="font-size:12px;color:var(--text2)">${fmtData(u.criado_em ? u.criado_em.slice(0,10) : '')}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-sm" onclick="editarUsuario(${u.id})" style="margin-right:4px"><i class="ti ti-edit"></i> Editar</button>
        ${u.ativo
          ? `<button class="btn btn-sm btn-danger" onclick="toggleUsuario(${u.id},0)"><i class="ti ti-user-off"></i> Desativar</button>`
          : `<button class="btn btn-sm" onclick="toggleUsuario(${u.id},1)"><i class="ti ti-user-check"></i> Ativar</button>`}
      </td>
    </tr>`).join('');
}

function abrirModalUsuario() {
  editUserId = null;
  document.getElementById('modalUserTitle').textContent = 'Novo usuário';
  document.getElementById('userId').value = '';
  document.getElementById('inputUserNome').value = '';
  document.getElementById('userLogin').value = '';
  document.getElementById('userSenha').value = '';
  document.getElementById('userPerfil').value = 'repositor';
  document.getElementById('userLogin').readOnly = false;
  document.getElementById('senhaHint').textContent = '(mínimo 4 caracteres)';
  mostrarPermissoes();
  abrirModal('modalUsuario');
}

function editarUsuario(id) {
  // Buscar na tabela renderizada não é ideal, mas funcional aqui
  editUserId = id;
  document.getElementById('modalUserTitle').textContent = 'Editar usuário';
  document.getElementById('userId').value = id;
  document.getElementById('userLogin').readOnly = true;
  document.getElementById('senhaHint').textContent = '(deixe em branco para não alterar)';
  document.getElementById('userSenha').value = '';
  // Buscar dados
  fetch('/api/usuarios').then(r=>r.json()).then(users => {
    const u = users.find(x=>x.id===id);
    if (!u) return;
    document.getElementById('inputUserNome').value = u.nome;
    document.getElementById('userLogin').value = u.login;
    document.getElementById('userPerfil').value = u.perfil;
    mostrarPermissoes();
  });
  abrirModal('modalUsuario');
}

async function salvarUsuario() {
  const nome = document.getElementById('inputUserNome').value.trim();
  const login = document.getElementById('userLogin').value.trim();
  const senha = document.getElementById('userSenha').value;
  const perfil = document.getElementById('userPerfil').value;
  if (!nome) { toast('Informe o nome.', 'error'); return; }
  if (!editUserId && !login) { toast('Informe o login.', 'error'); return; }
  if (!editUserId && senha.length < 4) { toast('Senha deve ter ao menos 4 caracteres.', 'error'); return; }
  const body = {nome, perfil};
  if (!editUserId) { body.login = login; body.senha = senha; }
  else if (senha) body.senha = senha;
  const url = editUserId ? `/api/usuarios/${editUserId}` : '/api/usuarios';
  const method = editUserId ? 'PUT' : 'POST';
  const r = await fetch(url, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const d = await r.json();
  if (d.ok) { fecharModal('modalUsuario'); carregarUsuarios(); toast(editUserId?'Usuário atualizado!':'Usuário criado!','success'); }
  else toast(d.erro || 'Erro ao salvar.', 'error');
}

async function toggleUsuario(id, ativo) {
  const r = await fetch(`/api/usuarios/${id}`, {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ativo})});
  const d = await r.json();
  if (d.ok) { carregarUsuarios(); toast(ativo?'Usuário reativado!':'Usuário desativado!','success'); }
  else toast(d.erro,'error');
}

function mostrarPermissoes() {
  const perfil = document.getElementById('userPerfil').value;
  const perms = {
    administrador: [
      {ok:true,  label:'Dashboard completo com métricas de vendas'},
      {ok:true,  label:'PDV — registrar vendas manualmente'},
      {ok:true,  label:'Cadastrar, editar e excluir produtos'},
      {ok:true,  label:'Repor e ajustar estoque'},
      {ok:true,  label:'Relatórios de vendas e exportação'},
      {ok:true,  label:'Gerenciar usuários e permissões'},
      {ok:true,  label:'Configurações do sistema e integrações'},
    ],
    repositor: [
      {ok:true,  label:'Dashboard básico'},
      {ok:false, label:'PDV — sem acesso'},
      {ok:false, label:'Cadastro de produtos — somente leitura'},
      {ok:true,  label:'Repor estoque (apenas adicionar)'},
      {ok:false, label:'Relatórios — sem acesso'},
      {ok:false, label:'Usuários — sem acesso'},
      {ok:false, label:'Configurações — sem acesso'},
    ]
  };
  document.getElementById('permissoesBox').innerHTML =
    `<div style="font-size:12px;font-weight:600;color:var(--text2);text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px">Permissões deste perfil</div>` +
    perms[perfil].map(p => `<div class="perm-row">
      <i class="ti ${p.ok?'ti-circle-check perm-icon-ok':'ti-circle-x perm-icon-no'}"></i>
      <span style="font-size:13px;color:${p.ok?'var(--text)':'var(--text3)'}">${p.label}</span>
    </div>`).join('');
}

async function trocarSenha() {
  const atual = document.getElementById('senhaAtual').value;
  const nova = document.getElementById('senhaNova').value;
  const confirma = document.getElementById('senhaConfirma').value;
  if (!atual || !nova) { toast('Preencha todos os campos.', 'error'); return; }
  if (nova !== confirma) { toast('Nova senha e confirmação não coincidem.', 'error'); return; }
  if (nova.length < 4) { toast('Nova senha deve ter ao menos 4 caracteres.', 'error'); return; }
  const r = await fetch('/api/usuarios/trocar-senha', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({senha_atual:atual, nova_senha:nova})});
  const d = await r.json();
  if (d.ok) { toast('Senha alterada com sucesso!','success'); ['senhaAtual','senhaNova','senhaConfirma'].forEach(id=>document.getElementById(id).value=''); }
  else toast(d.erro,'error');
}

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------
async function uploadLogo(input) {
  const file = input.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { toast('Arquivo muito grande. Máximo 2MB.', 'error'); return; }
  const form = new FormData();
  form.append('logo', file);
  const r = await fetch('/api/logo', {method:'POST', body: form});
  const d = await r.json();
  if (d.ok) {
    toast('Logo enviado!', 'success');
    mostrarLogoPreview(d.url);
    atualizarLogoSidebar(d.url);
  } else { toast(d.erro || 'Erro ao enviar logo.', 'error'); }
  input.value = '';
}

function mostrarLogoPreview(url) {
  document.getElementById('logoPreviewWrap').innerHTML =
    `<img src="${url}?t=${Date.now()}" class="logo-preview-img" alt="Logo"><div style="font-size:12px;color:var(--text2);margin-top:4px">Logo atual</div>`;
  document.getElementById('btnRemoverLogo').style.display = '';
}

function atualizarLogoSidebar(url) {
  const el = document.getElementById('sidebarLogo');
  if (url) el.innerHTML = `<img src="${url}?t=${Date.now()}" style="max-width:130px;max-height:40px;object-fit:contain;border-radius:6px" alt="Logo">`;
  else el.innerHTML = '<div class="brand-icon"><i class="ti ti-shopping-cart"></i></div>';
}

async function removerLogo() {
  if (!confirm('Remover o logo?')) return;
  await fetch('/api/logo', {method:'DELETE'});
  toast('Logo removido.', 'success');
  document.getElementById('logoPreviewWrap').innerHTML =
    `<i class="ti ti-cloud-upload" style="font-size:36px;color:var(--text3)"></i><div style="font-size:13px;color:var(--text2);margin-top:8px">Clique para escolher o arquivo</div><div style="font-size:11px;color:var(--text3);margin-top:4px">PNG, JPG, SVG ou WEBP · máx. 2MB</div>`;
  document.getElementById('btnRemoverLogo').style.display = 'none';
  atualizarLogoSidebar('');
}

// ---------------------------------------------------------------------------
// Sobrescrever inicialização para incluir auth
// ---------------------------------------------------------------------------
const _origDOMLoaded = window._domLoaded;
document.addEventListener('DOMContentLoaded', async () => {
  await carregarUsuarioAtual();
  setDate();
  await carregarProdutos();
  await carregarDashboard();
  await carregarConfig();
  await verificarAlertas();
  renderProdGrid(produtos);
  renderProdTable(produtos);
  await carregarEstoque();
  await carregarRelatorio(7, document.querySelector('.period-btn'));
  if (perfilAtual === 'administrador') await carregarUsuarios();
  // Logo config painel
  const cfg_r = await fetch('/api/config', {credentials:'include'}).then(r=>r.json());
  if (cfg_r.logo_path) {
    mostrarLogoPreview(cfg_r.logo_path);
    atualizarLogoSidebar(cfg_r.logo_path);
  }
  // Config totem (carrega ao abrir a aba)
  await carregarConfigTotem();
});



// ---------------------------------------------------------------------------
// Totem — upload de logo, fundo e cor
// ---------------------------------------------------------------------------
function previewCorTexto(cor) {
  document.getElementById('cfg_totem_cor_texto').value = cor;
  // Update preview texts
  const nome = document.getElementById('tpNome');
  const msg = document.getElementById('tpMsg');
  if (nome) nome.style.color = cor;
  if (msg) msg.style.color = cor;
}
function setCorTexto(cor) { previewCorTexto(cor); }

async function uploadTotemAsset(tipo, input) {
  const file = input.files[0];
  if (!file) return;
  const maxMb = tipo === 'bg' ? 5 : 2;
  if (file.size > maxMb * 1024 * 1024) { toast(`Arquivo muito grande. Máximo ${maxMb}MB.`, 'error'); input.value=''; return; }
  const form = new FormData();
  form.append(tipo === 'bg' ? 'bg' : 'logo', file);
  const url = tipo === 'bg' ? '/api/totem/bg' : '/api/totem/logo';
  const r = await fetch(url, {method:'POST', body: form});
  const d = await r.json();
  if (d.ok) {
    toast(tipo === 'bg' ? 'Plano de fundo enviado!' : 'Logo do totem enviado!', 'success');
    if (tipo === 'logo') {
      document.getElementById('totemLogoPreview').innerHTML =
        `<img src="${d.url}?t=${Date.now()}" style="max-width:120px;max-height:60px;object-fit:contain;border-radius:6px;margin-bottom:4px" alt="Logo totem"><div style="font-size:11px;color:var(--text2)">Logo atual</div>`;
      document.getElementById('btnRemoverTotemLogo').style.display = '';
      // Atualizar preview
      document.getElementById('tpLogo').innerHTML = `<img src="${d.url}?t=${Date.now()}" style="max-width:90px;max-height:50px;object-fit:contain;filter:drop-shadow(0 1px 4px rgba(0,0,0,0.2))">`;
    } else {
      document.getElementById('totemBgPreview').innerHTML =
        `<img src="${d.url}?t=${Date.now()}" class="bg-thumb" alt="Fundo"><div style="font-size:11px;color:var(--text2)">Fundo atual</div>`;
      document.getElementById('btnRemoverTotemBg').style.display = '';
      const bgUrl = `${d.url}?t=${Date.now()}`;
      ['tpBg','tpBgPDV'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.style.backgroundImage = `url('${bgUrl}')`; el.style.backgroundSize='cover'; el.style.backgroundPosition='center'; }
      });
      ['tpOverlay','tpOverlayPDV'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.background = 'rgba(0,0,0,0.35)';
      });
      // Remove gradient from welcome preview
      const prev = document.getElementById('totemPreview');
      if (prev) prev.style.background = 'transparent';
    }
  } else { toast(d.erro || 'Erro ao enviar.', 'error'); }
  input.value = '';
}

async function removerTotemAsset(tipo) {
  if (!confirm(`Remover ${tipo === 'bg' ? 'o plano de fundo' : 'o logo'} do totem?`)) return;
  const url = tipo === 'bg' ? '/api/totem/bg' : '/api/totem/logo';
  await fetch(url, {method:'DELETE'});
  if (tipo === 'logo') {
    document.getElementById('totemLogoPreview').innerHTML =
      `<i class="ti ti-photo" style="font-size:32px;color:var(--text3)"></i><div style="font-size:13px;color:var(--text2);margin-top:8px">Clique para escolher</div><div style="font-size:11px;color:var(--text3);margin-top:3px">PNG, JPG, SVG · máx. 2MB</div>`;
    document.getElementById('btnRemoverTotemLogo').style.display = 'none';
    document.getElementById('tpLogo').innerHTML = '<i class="ti ti-shopping-cart"></i>';
  } else {
    document.getElementById('totemBgPreview').innerHTML =
      `<i class="ti ti-image" style="font-size:32px;color:var(--text3)"></i><div style="font-size:13px;color:var(--text2);margin-top:8px">Clique para escolher</div><div style="font-size:11px;color:var(--text3);margin-top:3px">JPG, PNG, WEBP · máx. 5MB</div>`;
    document.getElementById('btnRemoverTotemBg').style.display = 'none';
    ['tpBg','tpBgPDV'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.backgroundImage = '';
    });
    ['tpOverlay','tpOverlayPDV'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.background = '';
    });
    // Restore gradient
    const cor = document.getElementById('cfg_totem_cor') ? document.getElementById('cfg_totem_cor').value : '#1D9E75';
    previewCorTotem(cor);
  }
  toast('Removido!', 'success');
}

function previewCorTotem(cor) {
  document.getElementById('cfg_totem_cor').value = cor;
  if (document.getElementById('corPreviewBtn')) document.getElementById('corPreviewBtn').style.background = cor;
  const btn = document.getElementById('tpBtn');
  if (btn) btn.style.background = cor;
  // Update gradient only when no bg image is set
  const hasBg = document.getElementById('tpBg') && document.getElementById('tpBg').style.backgroundImage;
  if (!hasBg) {
    const dark = shadeColor(cor, -25);
    const light = lightenColor(cor, 20);
    ['totemPreview'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.background = `linear-gradient(160deg,${dark},${cor} 60%,${light})`;
    });
  }
  // PDV preview accent (border color hint)
  document.querySelectorAll('.green-light,.tp-accent').forEach(el => { el.style.color = cor; });
}

function setCorTotem(cor) { previewCorTotem(cor); }

function shadeColor(hex, pct) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n>>16) + pct*2.5|0));
  const g = Math.max(0, Math.min(255, ((n>>8)&0xff) + pct*2.5|0));
  const b = Math.max(0, Math.min(255, (n&0xff) + pct*2.5|0));
  return '#' + ((1<<24)|(r<<16)|(g<<8)|b).toString(16).slice(1);
}
function lightenColor(hex, pct) { return shadeColor(hex, pct); }

// Carregar config totem na aba de config
async function carregarConfigTotem() {
  const r = await fetch('/api/config', {credentials:'include'});
  const cfg = await r.json();
  // Logo totem
  if (cfg.totem_logo_path) {
    document.getElementById('totemLogoPreview').innerHTML =
      `<img src="${cfg.totem_logo_path}?t=${Date.now()}" style="max-width:120px;max-height:60px;object-fit:contain;border-radius:6px;margin-bottom:4px"><div style="font-size:11px;color:var(--text2)">Logo atual</div>`;
    document.getElementById('btnRemoverTotemLogo').style.display = '';
    document.getElementById('tpLogo').innerHTML =
      `<img src="${cfg.totem_logo_path}?t=${Date.now()}" style="max-width:90px;max-height:50px;object-fit:contain;filter:drop-shadow(0 1px 4px rgba(0,0,0,0.2))">`;
  }
  // Fundo totem
  if (cfg.totem_bg_path) {
    document.getElementById('totemBgPreview').innerHTML =
      `<img src="${cfg.totem_bg_path}?t=${Date.now()}" class="bg-thumb"><div style="font-size:11px;color:var(--text2)">Fundo atual</div>`;
    document.getElementById('btnRemoverTotemBg').style.display = '';
    document.getElementById('tpBg').style.backgroundImage = `url('${cfg.totem_bg_path}?t=${Date.now()}')`;
  }
  // Cor de destaque
  if (cfg.totem_cor) {
    if (document.getElementById('cfg_totem_cor')) document.getElementById('cfg_totem_cor').value = cfg.totem_cor;
    previewCorTotem(cfg.totem_cor);
  }
  // Cor das letras
  const corTexto = cfg.totem_cor_texto || '#ffffff';
  if (document.getElementById('cfg_totem_cor_texto')) document.getElementById('cfg_totem_cor_texto').value = corTexto;
  previewCorTexto(corTexto);

  // Msg e nome
  if (cfg.totem_msg && document.getElementById('cfg_totem_msg')) document.getElementById('cfg_totem_msg').value = cfg.totem_msg;
  const tpNome = document.getElementById('tpNome');
  if (tpNome && cfg.nome_mercadinho) { tpNome.textContent = cfg.nome_mercadinho; }
  const tpPDVNome = document.getElementById('tpPDVNome');
  if (tpPDVNome && cfg.nome_mercadinho) tpPDVNome.textContent = cfg.nome_mercadinho;
  // Timeout
  if (cfg.totem_timeout && document.getElementById('cfg_totem_timeout')) document.getElementById('cfg_totem_timeout').value = cfg.totem_timeout;

  // Sincronizar fundo no preview do PDV também
  const tpBgPDV = document.getElementById('tpBgPDV');
  const tpOverlayPDV = document.getElementById('tpOverlayPDV');
  if (tpBgPDV && cfg.totem_bg_path) {
    tpBgPDV.style.backgroundImage = `url('${cfg.totem_bg_path}?t=${Date.now()}')`;
    tpBgPDV.style.backgroundSize = 'cover';
    tpBgPDV.style.backgroundPosition = 'center';
    if (tpOverlayPDV) tpOverlayPDV.style.background = 'rgba(0,0,0,0.32)';
  }
}

// Atualizar preview ao digitar msg e nome
document.addEventListener('DOMContentLoaded', () => {
  // Hooks para preview ao vivo
  const msgInput = document.getElementById('cfg_totem_msg');
  const nomeInput = document.getElementById('cfg_nome_mercadinho');
  if (msgInput) msgInput.addEventListener('input', e => {
    const el = document.getElementById('tpMsg');
    if (el) el.textContent = e.target.value || 'Autoatendimento 24h';
  });
  if (nomeInput) nomeInput.addEventListener('input', e => {
    const el = document.getElementById('tpNome');
    if (el) el.textContent = e.target.value || 'Mercadinho';
  });
});

// ---------------------------------------------------------------------------
// SheetJS — carregado sob demanda
// ---------------------------------------------------------------------------
async function carregarSheetJS() {
  if (window.XLSX) return window.XLSX;
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => resolve(window.XLSX);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

// ---------------------------------------------------------------------------
// PRODUTOS — Exportar XLS
// ---------------------------------------------------------------------------
async function exportarProdutosXLS() {
  const XLSX = await carregarSheetJS();
  const dados = produtos.map(p => ({
    'Nome':            p.nome,
    'Categoria':       p.categoria,
    'Código Barras':   p.codigo_barras || '',
    'Preço Venda':     p.preco_venda,
    'Preço Custo':     p.preco_custo || 0,
    'Margem %':        p.preco_custo > 0 ? +((p.preco_venda - p.preco_custo) / p.preco_venda * 100).toFixed(1) : '',
    'Estoque':         p.estoque,
    'Estoque Mínimo':  p.estoque_minimo,
    'Estoque Máximo':  p.estoque_maximo,
  }));
  const ws = XLSX.utils.json_to_sheet(dados);
  // Larguras das colunas
  ws['!cols'] = [30,16,18,14,14,10,10,14,14].map(w => ({wch:w}));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Produtos');
  XLSX.writeFile(wb, `produtos_${hoje()}.xlsx`);
  toast('Exportado com sucesso!', 'success');
}

// ---------------------------------------------------------------------------
// PRODUTOS — Importar XLS
// ---------------------------------------------------------------------------
async function importarProdutosXLS(input) {
  const file = input.files[0];
  if (!file) return;
  const infoEl = document.getElementById('importInfo');
  infoEl.className = 'import-info';
  infoEl.classList.remove('hidden');
  infoEl.innerHTML = '<i class="ti ti-loader" style="animation:spin 1s linear infinite;font-size:16px"></i> Lendo planilha...';

  try {
    const XLSX = await carregarSheetJS();
    const data = await file.arrayBuffer();
    const wb   = XLSX.read(data, {type:'array'});
    const ws   = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, {defval:''});

    if (!rows.length) { showImportInfo('Planilha vazia ou sem dados.', 'error'); input.value=''; return; }

    // Mapear colunas flexíveis (aceita nomes em PT ou EN)
    const col = (row, ...keys) => {
      for (const k of keys) {
        const found = Object.keys(row).find(c => c.trim().toLowerCase() === k.toLowerCase());
        if (found !== undefined) return row[found];
      }
      return '';
    };

    let criados = 0, atualizados = 0, erros = [];
    for (const [i, row] of rows.entries()) {
      const nome       = String(col(row,'Nome','name') || '').trim();
      const preco      = parseFloat(String(col(row,'Preço Venda','preco_venda','price','preco') || '0').replace(',','.'));
      const barcode    = String(col(row,'Código Barras','codigo_barras','barcode','ean') || '').trim();
      const categoria  = String(col(row,'Categoria','category') || 'Geral').trim();
      const custo      = parseFloat(String(col(row,'Preço Custo','preco_custo','cost','custo') || '0').replace(',','.'));
      const estoque    = parseInt(col(row,'Estoque','stock','qty') || '0');
      const estMin     = parseInt(col(row,'Estoque Mínimo','estoque_minimo','min') || '10');
      const estMax     = parseInt(col(row,'Estoque Máximo','estoque_maximo','max') || '100');

      if (!nome) { erros.push(`Linha ${i+2}: nome obrigatório`); continue; }
      if (!preco || isNaN(preco)) { erros.push(`Linha ${i+2}: preço inválido para "${nome}"`); continue; }

      // Verificar se produto já existe pelo código de barras ou nome
      const existente = produtos.find(p =>
        (barcode && p.codigo_barras === barcode) ||
        p.nome.toLowerCase() === nome.toLowerCase()
      );

      const body = {nome, categoria, preco_venda: preco, preco_custo: custo||0,
                    codigo_barras: barcode, estoque, estoque_minimo: estMin, estoque_maximo: estMax};

      if (existente) {
        await fetch(`/api/produtos/${existente.id}`, {method:'PUT', headers:{'Content-Type':'application/json'}, credentials:'same-origin', body:JSON.stringify(body)});
        atualizados++;
      } else {
        await fetch('/api/produtos', {method:'POST', headers:{'Content-Type':'application/json'}, credentials:'same-origin', body:JSON.stringify(body)});
        criados++;
      }
    }

    await carregarProdutos();
    renderProdGrid(produtos);
    renderProdTable(produtos);
    await carregarEstoque();

    let msg = `✅ Importação concluída: ${criados} criados, ${atualizados} atualizados.`;
    if (erros.length) msg += ` ${erros.length} linha(s) ignorada(s): ${erros.slice(0,3).join('; ')}`;
    showImportInfo(msg, erros.length ? '' : 'success');
    toast(`${criados + atualizados} produtos importados!`, 'success');
  } catch(e) {
    showImportInfo('Erro ao ler planilha: ' + e.message, 'error');
  }
  input.value = '';
}

function showImportInfo(msg, tipo) {
  const el = document.getElementById('importInfo');
  el.className = 'import-info' + (tipo ? ' ' + tipo : '');
  el.classList.remove('hidden');
  el.innerHTML = msg;
  setTimeout(() => el.classList.add('hidden'), 8000);
}

// ---------------------------------------------------------------------------
// ESTOQUE — Tabs e exportação
// ---------------------------------------------------------------------------
let _estoqueFiltro = 'todos';

function filtrarEstoqueTab(filtro, el) {
  _estoqueFiltro = filtro;
  document.querySelectorAll('.estoque-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderEstoqueTabela(filtro);
}

function renderEstoqueTabela(filtro) {
  const lista = filtro === 'todos'   ? produtos
    : filtro === 'baixo'  ? produtos.filter(p => p.estoque > 0 && p.estoque <= p.estoque_minimo)
    : filtro === 'zerado' ? produtos.filter(p => p.estoque <= 0)
    : produtos.filter(p => p.estoque > p.estoque_minimo);

  const el = document.getElementById('tblEstoque');
  const info = document.getElementById('estCountInfo');
  if (info) info.textContent = `${lista.length} produto(s)`;

  el.innerHTML = lista.map(p => {
    const pct = Math.min(100, Math.round(p.estoque / Math.max(p.estoque_maximo,1) * 100));
    const status = p.estoque <= 0 ? 'badge-red' : p.estoque <= p.estoque_minimo ? 'badge-amber' : 'badge-green';
    const label  = p.estoque <= 0 ? 'Zerado'    : p.estoque <= p.estoque_minimo ? 'Baixo'       : 'OK';
    const fill   = p.estoque <= 0 ? '#DC2626'   : p.estoque <= p.estoque_minimo ? '#F59E0B'     : '#1D9E75';
    return `<tr>
      <td><strong>${p.nome}</strong></td>
      <td>${p.categoria}</td>
      <td><strong>${p.estoque}</strong>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${fill}"></div></div>
      </td>
      <td>${p.estoque_minimo}</td>
      <td>${p.estoque_maximo}</td>
      <td><span class="badge ${status}">${label}</span></td>
      <td><button class="btn btn-sm btn-primary" onclick="abrirRepor(${p.id})"><i class="ti ti-plus"></i> Repor</button></td>
    </tr>`;
  }).join('') || `<tr><td colspan="7" style="text-align:center;color:var(--text2);padding:20px">Nenhum produto nesta categoria</td></tr>`;
}

async function exportarEstoqueXLS(filtro) {
  const XLSX = await carregarSheetJS();
  const lista = filtro === 'todos'   ? produtos
    : filtro === 'baixo'  ? produtos.filter(p => p.estoque > 0 && p.estoque <= p.estoque_minimo)
    : produtos.filter(p => p.estoque <= 0);

  if (!lista.length) { toast('Nenhum produto nesta categoria.', 'error'); return; }

  const dados = lista.map(p => ({
    'Produto':         p.nome,
    'Categoria':       p.categoria,
    'Código Barras':   p.codigo_barras || '',
    'Estoque Atual':   p.estoque,
    'Estoque Mínimo':  p.estoque_minimo,
    'Estoque Máximo':  p.estoque_maximo,
    'Status':          p.estoque <= 0 ? 'ZERADO' : p.estoque <= p.estoque_minimo ? 'BAIXO' : 'OK',
    'Preço Venda':     p.preco_venda,
  }));

  const ws = XLSX.utils.json_to_sheet(dados);
  ws['!cols'] = [28,14,16,13,13,13,10,13].map(w => ({wch:w}));

  // Colorir linhas críticas (header row = 1, data starts at 2)
  dados.forEach((row, i) => {
    const r = i + 2;
    if (row['Status'] === 'ZERADO') {
      ['A','B','C','D','E','F','G','H'].forEach(c => {
        if (ws[`${c}${r}`]) ws[`${c}${r}`].s = {fill:{fgColor:{rgb:'FEE2E2'}}};
      });
    } else if (row['Status'] === 'BAIXO') {
      ['A','B','C','D','E','F','G','H'].forEach(c => {
        if (ws[`${c}${r}`]) ws[`${c}${r}`].s = {fill:{fgColor:{rgb:'FEF3C7'}}};
      });
    }
  });

  const wb = XLSX.utils.book_new();
  const nomes = {todos:'estoque_completo', baixo:'estoque_baixo', zerado:'estoque_zerado'};
  XLSX.utils.book_append_sheet(wb, ws, 'Estoque');
  XLSX.writeFile(wb, `${nomes[filtro]}_${hoje()}.xlsx`);
  toast('Relatório exportado!', 'success');
}

// ---------------------------------------------------------------------------
// RELATÓRIOS — Download vendas XLS/CSV e estoque
// ---------------------------------------------------------------------------
async function baixarRelatorioVendas(formato) {
  const d = window._relData;
  if (!d || !d.por_dia || !d.por_dia.length) { toast('Sem dados no período.', 'error'); return; }

  if (formato === 'csv') {
    const linhas = ['Data,Transações,Receita,Pix,Stone,Ticket Médio',
      ...d.por_dia.map(r =>
        `${r.dia},${r.transacoes},${(r.receita||0).toFixed(2)},${(r.pix||0).toFixed(2)},${(r.stone||0).toFixed(2)},${r.transacoes > 0 ? ((r.receita||0)/r.transacoes).toFixed(2) : '0.00'}`
      )
    ];
    const blob = new Blob(['\uFEFF' + linhas.join('\n')], {type:'text/csv;charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vendas_${hoje()}.csv`;
    a.click();
    toast('CSV exportado!', 'success');
    return;
  }

  // XLS com abas: Resumo por dia + Mais vendidos
  const XLSX = await carregarSheetJS();
  const wb = XLSX.utils.book_new();

  // Aba 1: vendas por dia
  const vendas = d.por_dia.map(r => ({
    'Data':         r.dia,
    'Transações':   r.transacoes,
    'Receita (R$)': +(r.receita||0).toFixed(2),
    'Pix (R$)':     +(r.pix||0).toFixed(2),
    'Stone (R$)':   +(r.stone||0).toFixed(2),
    'Ticket Médio': r.transacoes > 0 ? +((r.receita||0)/r.transacoes).toFixed(2) : 0,
  }));
  // Linha de totais
  vendas.push({
    'Data': 'TOTAL',
    'Transações':   d.totais.transacoes,
    'Receita (R$)': +(d.totais.receita||0).toFixed(2),
    'Pix (R$)':     '',
    'Stone (R$)':   '',
    'Ticket Médio': +(d.totais.ticket_medio||0).toFixed(2),
  });
  const ws1 = XLSX.utils.json_to_sheet(vendas);
  ws1['!cols'] = [14,13,14,12,12,14].map(w => ({wch:w}));
  XLSX.utils.book_append_sheet(wb, ws1, 'Vendas por Dia');

  // Aba 2: por categoria
  if (d.por_categoria && d.por_categoria.length) {
    const cats = d.por_categoria.map(c => ({
      'Categoria':    c.categoria,
      'Receita (R$)': +(c.receita||0).toFixed(2),
    }));
    const ws2 = XLSX.utils.json_to_sheet(cats);
    ws2['!cols'] = [{wch:18},{wch:14}];
    XLSX.utils.book_append_sheet(wb, ws2, 'Por Categoria');
  }

  XLSX.writeFile(wb, `relatorio_vendas_${hoje()}.xlsx`);
  toast('Relatório XLS exportado!', 'success');
}

async function baixarRelatorioEstoque(filtro) {
  await carregarProdutos();
  await exportarEstoqueXLS(filtro);
}

// ---------------------------------------------------------------------------
// RELATÓRIOS — Tabela mais vendidos
// ---------------------------------------------------------------------------
function renderMaisVendidos(dados) {
  const el = document.getElementById('tblRelMaisVendidos');
  if (!el) return;
  el.innerHTML = (dados || []).map(p => `
    <tr>
      <td><strong>${p.nome || '—'}</strong></td>
      <td>${p.categoria || '—'}</td>
      <td>${p.qtd_vendida || 0}</td>
      <td>${fmtR(p.receita || 0)}</td>
    </tr>`).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--text2);padding:16px">Sem dados no período</td></tr>';
}

// ---------------------------------------------------------------------------
// ESTOQUE — sobrescrever carregarEstoque para usar tabs
// ---------------------------------------------------------------------------
const _origCarregarEstoque = carregarEstoque;
carregarEstoque = async function() {
  await carregarProdutos();
  renderEstoqueTabela(_estoqueFiltro || 'todos');

  const alertas = produtos.filter(p => p.estoque <= p.estoque_minimo);
  const banner  = document.getElementById('alertasEstoque');
  if (alertas.length > 0) {
    banner.classList.remove('hidden');
    const zerados = alertas.filter(p => p.estoque <= 0);
    const baixos  = alertas.filter(p => p.estoque > 0);
    let msg = '';
    if (zerados.length) msg += `${zerados.length} zerado(s): ${zerados.map(p=>p.nome).join(', ')}. `;
    if (baixos.length)  msg += `${baixos.length} baixo(s): ${baixos.map(p=>p.nome).join(', ')}`;
    document.getElementById('alertaTexto').textContent = msg;
  } else {
    banner.classList.add('hidden');
  }
};

// ---------------------------------------------------------------------------
// Atualizar carregarRelatorio para incluir mais vendidos
// ---------------------------------------------------------------------------
const _origCarregarRelatorio = carregarRelatorio;
carregarRelatorio = async function(dias, el) {
  await _origCarregarRelatorio(dias, el);
  // Buscar mais vendidos do período
  try {
    const inicio = new Date();
    inicio.setDate(inicio.getDate() - dias);
    const isoInicio = inicio.toISOString().slice(0,10);
    const r = await fetch(`/api/relatorios/mais-vendidos?inicio=${isoInicio}`, {credentials:'same-origin'});
    if (r.ok) renderMaisVendidos(await r.json());
  } catch(e) {}
  // Atualizar linha de ticket médio na tabela
  const d = window._relData;
  if (d) {
    document.getElementById('tblRelatorio').innerHTML = (d.por_dia||[]).reverse().map(r => `
      <tr>
        <td>${fmtData(r.dia)}</td>
        <td>${r.transacoes}</td>
        <td><strong>${fmtR(r.receita)}</strong></td>
        <td>${fmtR(r.pix||0)}</td>
        <td>${fmtR(r.stone||0)}</td>
        <td>${fmtR(r.transacoes > 0 ? (r.receita||0)/r.transacoes : 0)}</td>
      </tr>`).join('') || '<tr><td colspan="6" style="color:var(--text2);text-align:center;padding:20px">Sem dados no período</td></tr>';
  }
};

// ---------------------------------------------------------------------------
// Atualizar renderProdTable para incluir código de barras
// ---------------------------------------------------------------------------
const _origRenderProdTable = renderProdTable;
renderProdTable = function(lista) {
  document.getElementById('tblProdutos').innerHTML = lista.map(p => {
    const margem = p.preco_custo > 0 ? Math.round((p.preco_venda - p.preco_custo) / p.preco_venda * 100) : null;
    const statusBadge = p.estoque > p.estoque_minimo
      ? '<span class="badge badge-green">Ativo</span>'
      : p.estoque > 0 ? '<span class="badge badge-amber">Baixo</span>'
      : '<span class="badge badge-red">Zerado</span>';
    return `<tr>
      <td><strong>${p.nome}</strong></td>
      <td>${p.categoria}</td>
      <td><code style="font-size:11px;background:var(--bg);padding:2px 5px;border-radius:4px">${p.codigo_barras || '—'}</code></td>
      <td>${fmtR(p.preco_venda)}</td>
      <td>${p.preco_custo > 0 ? fmtR(p.preco_custo) : '—'}</td>
      <td>${margem !== null ? margem + '%' : '—'}</td>
      <td>${p.estoque}</td>
      <td>${statusBadge}</td>
      <td style="white-space:nowrap">
        <button class="btn btn-sm" onclick="editarProduto(${p.id})" style="margin-right:4px"><i class="ti ti-edit"></i> Editar</button>
        <button class="btn btn-sm btn-danger" onclick="excluirProduto(${p.id})"><i class="ti ti-trash"></i> Excluir</button>
      </td>
    </tr>`;
  }).join('');
};

// ---------------------------------------------------------------------------
// Utilidade — data de hoje para nomes de arquivo
// ---------------------------------------------------------------------------
function hoje() {
  return new Date().toISOString().slice(0,10);
}

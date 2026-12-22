(function () {
  'use strict';

  // Se o config.js não carregou (rede ruim no celular, bloqueador, cache velho), vale o endereço de sempre do sistema:
  // sem isso o envio caía em "o formulário ainda não está conectado" mesmo com o sistema no ar.
  var SISTEMA_PADRAO = 'https://app.dominiopesquisas.com.br';
  var CONFIG = window.DP_CONFIG || {
    sistema: SISTEMA_PADRAO,
    endpoint: SISTEMA_PADRAO + '/api/publico/cadastro',
    projeto: SISTEMA_PADRAO + '/api/publico/projeto/',
    continuar: SISTEMA_PADRAO + '/api/publico/continuar',
    formulario: SISTEMA_PADRAO + '/api/publico/formulario',
    grupoWhatsapp: '../grupowhatsapp/',
  };
  var BAIRROS = window.BAIRROS || {};
  var form = document.getElementById('form-cadastro');
  if (!form) return;
  var $ = function (id) { return document.getElementById(id); };

  var ESTADOS = [
    ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'],
    ['CE', 'Ceará'], ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'],
    ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'],
    ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'],
    ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'], ['RS', 'Rio Grande do Sul'],
    ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'],
    ['SE', 'Sergipe'], ['TO', 'Tocantins'],
  ];

  /* ---------- Ativar/desativar campos ----------
     Um campo só é validado e enviado se estiver habilitado. Ele fica desabilitado quando
     está escondido (seção condicional fechada), quando a equipe tirou a pergunta do formulário
     (data-desligado) ou quando o próprio script não o quer ativo. */
  function apply(el) {
    var box = el.closest('.reveal-box');
    var visible = !el.hidden && !(box && !box.classList.contains('is-shown')) && !el.closest('[data-desligado], [data-escondido]');
    el.disabled = !(visible && el._want !== false);
  }
  function setActive(el, want) { el._want = want; apply(el); }

  function fillSelect(sel, items, placeholder) {
    var html = '<option value="">' + placeholder + '</option>';
    items.forEach(function (it) {
      var v = Array.isArray(it) ? it[0] : it;
      var l = Array.isArray(it) ? it[1] : it;
      html += '<option value="' + DP.esc(v) + '">' + DP.esc(l) + '</option>';
    });
    sel.innerHTML = html;
  }

  /* ---------- Cidades (lista oficial do IBGE guardada no próprio site: assets/cidades/<UF>.json, já em ordem;
     vem de sistema/src/municipios.json, atualizada por sistema/scripts/baixar-municipios.mjs) ---------- */
  var cacheCidades = {};
  function carregarCidades(uf) {
    if (cacheCidades[uf]) return Promise.resolve(cacheCidades[uf]);
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 12000);
    return fetch('../assets/cidades/' + uf + '.json?v=2026-12-22', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (nomes) {
        if (!Array.isArray(nomes) || !nomes.length) throw new Error('lista vazia');
        cacheCidades[uf] = nomes;
        return nomes;
      })
      .finally(function () { clearTimeout(timer); });
  }

  /** Liga um combo de Estado a um combo de Cidade (com campo de texto reserva se a lista não vier). */
  function cascata(estadoSel, cidadeSel, cidadeTxt, aoMudarCidade) {
    var token = 0;
    var field = cidadeSel.closest('.field');
    function modo(texto) {
      cidadeSel.hidden = texto;
      cidadeTxt.hidden = !texto;
      apply(cidadeSel); apply(cidadeTxt);
    }
    estadoSel.addEventListener('change', function () {
      var uf = estadoSel.value;
      var meu = ++token;
      cidadeTxt.value = '';
      modo(false);
      if (!uf) {
        fillSelect(cidadeSel, [], 'Escolha o estado');
        setActive(cidadeSel, false); setActive(cidadeTxt, false);
        aoMudarCidade();
        return;
      }
      fillSelect(cidadeSel, [], 'Carregando cidades…');
      setActive(cidadeSel, false);
      field.classList.add('is-loading');
      aoMudarCidade();
      carregarCidades(uf).then(function (nomes) {
        if (meu !== token) return;
        fillSelect(cidadeSel, nomes, 'Selecione a cidade');
        setActive(cidadeSel, true); setActive(cidadeTxt, false);
      }).catch(function () {
        if (meu !== token) return;
        // Lista não veio (sem internet): deixa a pessoa digitar a cidade.
        setActive(cidadeSel, false); setActive(cidadeTxt, true);
        modo(true);
        cidadeTxt.placeholder = 'Digite o nome da cidade';
      }).finally(function () {
        if (meu === token) { field.classList.remove('is-loading'); aoMudarCidade(); }
      });
    });
    cidadeSel.addEventListener('change', aoMudarCidade);
    cidadeTxt.addEventListener('input', aoMudarCidade);
  }

  /* ---------- Bairro ---------- */
  var estado = $('estado'), cidade = $('cidade'), cidadeTxt = $('cidade_texto');
  var bairro = $('bairro'), bairroTxt = $('bairro_texto');
  var ultimaChaveBairro = null;

  function cidadeAtual() {
    if (!cidade.disabled && cidade.value) return cidade.value;
    if (!cidadeTxt.disabled && cidadeTxt.value.trim()) return cidadeTxt.value.trim();
    return '';
  }
  function atualizarBairro() {
    var uf = estado.value, c = cidadeAtual();
    var chave = uf + '|' + c;
    var lista = BAIRROS[chave];
    if (chave === ultimaChaveBairro) return;
    ultimaChaveBairro = chave;
    if (!c) {
      bairro.hidden = false; bairroTxt.hidden = true;
      fillSelect(bairro, [], 'Escolha a cidade');
      setActive(bairro, false); setActive(bairroTxt, false);
    } else if (lista) {
      bairro.hidden = false; bairroTxt.hidden = true;
      fillSelect(bairro, lista.concat([['__outro', 'Outro (não está na lista)']]), 'Selecione o bairro');
      setActive(bairro, true); setActive(bairroTxt, false);
    } else {
      bairro.hidden = true; bairroTxt.hidden = false;
      bairroTxt.value = '';
      setActive(bairro, false); setActive(bairroTxt, true);
    }
    atualizarCondicionais();
  }

  /* ---------- Campos condicionais (data-show-if="campo=valor") ---------- */
  function valorDe(name) {
    var els = form.querySelectorAll('[name="' + name + '"]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.disabled) continue;
      if (el.type === 'radio' || el.type === 'checkbox') { if (el.checked) return el.value; }
      else return el.value;
    }
    return '';
  }
  function atualizarCondicionais() {
    form.querySelectorAll('.reveal-box').forEach(function (box) {
      var cond = box.getAttribute('data-show-if').split('=');
      var show = valorDe(cond[0]) === cond[1];
      box.classList.toggle('is-shown', show);
      box.querySelectorAll('input, select').forEach(apply);
      if (!show) box.classList.remove('is-invalid');
    });
    // perguntas criadas pela equipe com "Mostrar só se…": aparecem só para quem deu uma das respostas na pergunta de cima.
    // Na ordem da página: se a de cima está escondida, as respostas dela não contam e a de baixo some também.
    form.querySelectorAll('[data-extra]').forEach(function (f) {
      var c = f._cond;
      if (!c) return;
      var marcadas = Array.prototype.filter.call(form.querySelectorAll('[name="extra_' + c.pergunta + '"]'), function (x) { return !x.disabled && x.checked; })
        .map(function (x) { return x.value; });
      var show = marcadas.some(function (v) { return c.respostas.indexOf(v) >= 0; });
      if (show) f.removeAttribute('data-escondido'); else { f.setAttribute('data-escondido', ''); f.classList.remove('is-invalid'); }
      f.hidden = !show || f.hasAttribute('data-desligado');
      f.querySelectorAll('input, select').forEach(apply);
    });
    atualizarIdades();
  }

  /* ---------- Idades dos filhos ---------- */
  var idadesBox = $('idades'), fIdades = $('f-idades'), qtd = $('qtd_filhos');
  function atualizarIdades() {
    var n = (!qtd.disabled && parseInt(qtd.value, 10)) || 0;
    var antigos = Array.prototype.map.call(idadesBox.querySelectorAll('input'), function (i) { return i.value; });
    if (idadesBox.children.length !== n) {
      var html = '';
      for (var i = 1; i <= n; i++) {
        html += '<label class="sr-only" for="idade_' + i + '">Idade do filho ' + i + '</label>' +
          '<input class="input" type="number" inputmode="numeric" min="0" max="80" id="idade_' + i + '" name="idade_' + i +
          '" placeholder="Filho ' + i + '" required data-msg="Informe a idade de cada filho." value="' + (antigos[i - 1] || '') + '">';
      }
      idadesBox.innerHTML = html;
    }
    fIdades.hidden = n === 0;
    idadesBox.querySelectorAll('input').forEach(function (el) { el.disabled = n === 0; });
  }

  /* ---------- Máscara de telefone ---------- */
  var tel = $('telefone');
  tel.addEventListener('input', function () {
    var d = tel.value.replace(/\D/g, '').slice(0, 11);
    var out = d;
    if (d.length > 2) out = '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length > 6) {
      var corpo = d.slice(2);
      var meio = corpo.length > 8 ? 5 : 4;
      out = '(' + d.slice(0, 2) + ') ' + corpo.slice(0, meio) + '-' + corpo.slice(meio);
    }
    tel.value = out;
  });

  /* ---------- Data de nascimento: só digitar (sem o calendário do celular), as barras entram sozinhas ---------- */
  var nasc = $('nascimento');
  nasc.addEventListener('input', function () {
    var v = nasc.value;
    var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); // preenchimento automático do navegador pode vir assim
    if (iso) v = iso[3] + iso[2] + iso[1];
    var d = v.replace(/\D/g, '').slice(0, 8);
    nasc.value = d.length > 4 ? d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4) : d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
  });
  /* "25/03/1980" → "1980-03-25"; data que não existe, antes de 1920 ou no futuro → '' */
  function nascimentoISO(v) {
    var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((v || '').trim());
    if (!m) return '';
    var dt = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
    if (dt.getUTCDate() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1) return ''; // ex.: 31/02
    if (+m[3] < 1920 || dt.getTime() > Date.now()) return '';
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  /* ---------- Validação ---------- */

  function fieldDe(el) { return el.closest('.field'); }
  function marcar(el, ok) {
    var f = fieldDe(el);
    if (!f) return;
    f.classList.toggle('is-invalid', !ok);
    var msg = f.querySelector('.error-msg');
    if (msg) msg.textContent = ok ? '' : (el.getAttribute('data-msg') || f.querySelector('[data-msg]') && f.querySelector('[data-msg]').getAttribute('data-msg') || 'Preencha este campo.');
    var alvo = el.type === 'radio' ? form.querySelectorAll('[name="' + el.name + '"]') : [el];
    Array.prototype.forEach.call(alvo, function (x) { x.setAttribute('aria-invalid', ok ? 'false' : 'true'); });
  }
  function valido(el) {
    if (el.name === 'nome') el.value = el.value.replace(/\s+/g, ' ').trimStart();
    if (!el.checkValidity()) return false;
    if (el.name === 'nome' && el.value.trim().split(' ').length < 2) return false;
    if (el.name === 'nascimento' && !nascimentoISO(el.value)) return false;
    return true;
  }
  function controlesAtivos() {
    return Array.prototype.filter.call(form.elements, function (el) {
      return (el.tagName === 'INPUT' || el.tagName === 'SELECT') && !el.disabled && el.name && el.name !== 'website';
    });
  }
  function validarTudo() {
    var primeiro = null, vistos = {}, idadeRuim = null, idadeAlguma = null;
    controlesAtivos().forEach(function (el) {
      if (el.type === 'radio') { if (vistos[el.name]) return; vistos[el.name] = true; }
      var ok = valido(el);
      if (/^idade_/.test(el.name)) {
        // as idades dos filhos são validadas como um bloco só
        idadeAlguma = idadeAlguma || el;
        if (!ok && !idadeRuim) idadeRuim = el;
      } else {
        marcar(el, ok);
      }
      if (!ok && !primeiro) primeiro = el;
    });
    if (idadeAlguma) marcar(idadeRuim || idadeAlguma, !idadeRuim);
    // perguntas de várias respostas obrigatórias: pelo menos uma marcada
    form.querySelectorAll('[data-multipla][data-obrigatoria]').forEach(function (f) {
      var caixas = f.querySelectorAll('input[type="checkbox"]');
      if (!caixas.length || caixas[0].disabled) return;
      var ok = grupoMarcado(f);
      marcar(caixas[0], ok);
      if (!ok && !primeiro) primeiro = caixas[0];
    });
    return primeiro;
  }
  function grupoMarcado(f) { return !!f.querySelector('input[type="checkbox"]:checked'); }
  form.addEventListener('input', revalidar);
  form.addEventListener('change', revalidar);
  function revalidar(e) {
    var el = e.target;
    if (!el.name || el.disabled) return;
    var f = fieldDe(el);
    if (f && f.classList.contains('is-invalid')) {
      if (/^idade_/.test(el.name)) {
        var todos = Array.prototype.every.call(idadesBox.querySelectorAll('input'), valido);
        marcar(el, todos);
      } else if (f.hasAttribute('data-multipla')) {
        marcar(el, !f.hasAttribute('data-obrigatoria') || grupoMarcado(f));
      } else {
        marcar(el, valido(el));
      }
    }
  }

  /* ---------- Alerta ---------- */
  var alerta = $('alerta'), alertaTxt = $('alerta-texto');
  function mostrarAlerta(html) { alertaTxt.innerHTML = html; alerta.classList.add('is-shown'); alerta.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  function esconderAlerta() { alerta.classList.remove('is-shown'); }

  /* ---------- Projeto (vindo do link ?projeto=...) ---------- */
  var params = new URLSearchParams(location.search);
  var projetoId = params.get('projeto') || '';
  var projeto = null, pedidoProjeto = null;
  var comEtapas = false, etapa = 0, conferindo = false, ultimoFormulario = null; // as 3 etapas (ligarEtapas)
  var SETA = '<svg aria-hidden="true"><use href="../assets/img/icons.svg#i-arrow-right"></use></svg>';
  var folhas = null; // "Em quais datas você pode?" (pesquisa por telefone): folhinhas servidas pelo sistema
  function mostrarBanner() {
    if (projeto && !form.hidden) {
      $('nome-projeto').textContent = projeto.titulo + (projeto.local ? ' (' + projeto.local + ')' : '');
      $('banner-projeto').hidden = false;
      // etapas só na pesquisa com as perguntas pelo link (o sistema manda comQuestionario)
      $('aviso-inscricao').hidden = projeto.comQuestionario !== true;
    }
  }
  /* O componente das folhinhas mora no sistema (o mesmo do convite): carrega o estilo e o script de lá, só quando precisa. */
  function carregarFolhinhas(pronto) {
    if (window.Folhinhas) { pronto(); return; }
    var css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = CONFIG.sistema + '/assets/css/folhinhas.css';
    document.head.appendChild(css);
    var js = document.createElement('script');
    js.src = CONFIG.sistema + '/assets/js/folhinhas.js';
    js.onload = function () { if (window.Folhinhas) pronto(); }; // sem o script, o envio segue sem as datas (o convite pede depois)
    document.body.appendChild(js);
  }
  function mostrarDatas(sessoes) {
    carregarFolhinhas(function () {
      if (form.hidden) return;
      // o bloco é "várias respostas, obrigatória" (data-multipla data-obrigatoria): pelo menos uma data, como as outras perguntas
      folhas = window.Folhinhas.montar($('folhinhas'), sessoes, { nome: '__datas' });
      // grupo online: quem está em outro fuso precisa saber que o horário é o de Brasília (o convite do sistema diz o mesmo)
      var dica = $('campo-datas').querySelector('.hint');
      if (dica && sessoes.some(function (g) { return g.lugar === 'Online' && g.inicio; })) dica.textContent += ' Os horários são os de Brasília.';
      $('secao-datas').hidden = false;
      numerarDatas();
    });
  }
  // o bloco das datas é sempre o último: o número vem depois das partes que estão à vista
  function numerarDatas() {
    $('num-datas').textContent = form.querySelectorAll('[data-secao]:not([hidden])').length + 1;
  }
  if (projetoId && CONFIG.projeto && window.fetch) {
    // etapa 1 já na abertura; se a pesquisa não tiver perguntas pelo link (ou o sistema não responder), volta o formulário inteiro
    ligarEtapas();
    pedidoProjeto = fetch(CONFIG.projeto + encodeURIComponent(projetoId))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || !d.ok || !d.projeto || !d.projeto.aberta) { desligarEtapas(); return; }
        projeto = d.projeto;
        if (projeto.comQuestionario !== true) desligarEtapas();
        mostrarBanner();
        if (projeto.porTelefone && projeto.sessoes && projeto.sessoes.length) mostrarDatas(projeto.sessoes);
      })
      .catch(desligarEtapas); // sem o sistema, o formulário segue normal, inteiro
  } else if (projetoId && window.carregarProjetos) {
    window.carregarProjetos().then(function (lista) {
      projeto = lista.filter(function (p) { return p.id === projetoId; })[0] || null;
      mostrarBanner();
    });
  }

  /* ---------- As 3 etapas (pesquisa com as perguntas pelo link) ----------
     1. nome, WhatsApp e nascimento: o sistema confere se a pessoa já tem cadastro (os dois últimos precisam bater) e,
        se tiver, manda direto para as perguntas que faltam ou para a situação dela;
     2. o resto dos dados, com "Concordo e continuar" (é esse toque que grava);
     3. as perguntas da pesquisa, aqui mesmo (abrirPerguntas). Só depois delas aparece "Inscrição completa!".
     Quem não bate com nenhum cadastro segue como pessoa nova, sem aviso (a página não conta se um telefone tem cadastro). */
  function moverCampos(destino, ids) {
    for (var i = ids.length - 1; i >= 0; i--) {
      var bloco = form.querySelector('[data-bloco="' + ids[i] + '"]');
      destino.insertBefore(bloco, destino.firstChild);
    }
  }
  function ligarEtapas() {
    if (!CONFIG.continuar || etapa) return;
    comEtapas = true;
    form.classList.add('com-etapas');
    camposDaEtapa1();
    $('meta-tempo').textContent = 'São 3 etapas';
    irPara(1, true);
  }
  // o formulário definido pela equipe devolve cada pergunta à parte dela: os três voltam para a etapa 1
  function camposDaEtapa1() {
    moverCampos($('etapa-1-campos'), ['nome', 'telefone', 'nascimento']);
    var leg = form.querySelector('[data-secao="sobre"] legend');
    leg.lastChild.nodeValue = 'Contato';
  }
  function desligarEtapas() {
    if (!comEtapas) return;
    comEtapas = false; etapa = 0;
    form.classList.remove('com-etapas');
    form.removeAttribute('data-etapa');
    btn.innerHTML = btnHTML = btnOriginal;
    $('meta-tempo').textContent = 'Cerca de 3 minutos';
    moverCampos(form.querySelector('[data-secao="sobre"] .grid'), ['nome', 'telefone']);
    moverCampos(form.querySelector('[data-secao="nasceu"] .grid'), ['nascimento']);
    form.querySelector('[data-secao="sobre"] legend').lastChild.nodeValue = 'Nome e contato';
    ['etapas', 'etapa-1', 'resumo-etapa'].forEach(function (id) { $(id).hidden = true; });
    if (ultimoFormulario) aplicarFormulario(ultimoFormulario); // a ordem de cada parte, como a equipe definiu
  }
  function mostrarEtapa(n, nome) {
    etapa = n;
    $('etapas').hidden = false;
    $('etapas').setAttribute('data-etapa', n);
    $('etapas-num').textContent = 'Etapa ' + n + ' de 3';
    $('etapas-nome').textContent = nome;
  }
  function irAoTopo() {
    $(etapa === 3 ? 'etapas' : 'card').scrollIntoView({ block: 'start' });
    $('etapas-texto').focus({ preventScroll: true });
  }
  function irPara(n, semFoco) {
    mostrarEtapa(n, n === 1 ? 'Vamos começar' : 'Seus dados');
    form.setAttribute('data-etapa', n);
    $('etapa-1').hidden = n !== 1;
    $('resumo-etapa').hidden = n !== 2;
    esconderAlerta();
    if (n === 2) {
      $('resumo-texto').textContent = [$('nome').value.trim(), $('telefone').value, $('nascimento').value].join(' · ');
      btn.innerHTML = 'Concordo e continuar ' + SETA;
      btnHTML = btn.innerHTML;
      $('dica-enviar').textContent = 'Ainda falta a etapa 3, com as perguntas da inscrição.';
    }
    if (!semFoco) irAoTopo();
  }
  function avancar() {
    if (conferindo) return;
    var ruim = null;
    ['nome', 'telefone', 'nascimento'].forEach(function (id) {
      var ok = valido($(id));
      marcar($(id), ok);
      if (!ok && !ruim) ruim = $(id);
    });
    if (ruim) { ruim.focus(); return; }
    var b = $('btn-continuar'), original = b.innerHTML;
    conferindo = true; b.disabled = true; b.textContent = 'Só um momento…';
    var espera = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
    // sem resposta em 12 s, segue como pessoa nova: o sistema confere de novo quando os dados chegam
    Promise.race([Promise.resolve(pedidoProjeto).then(conferirCadastro), espera(12000)])
      .catch(function () { return null; })
      .then(function (res) {
        conferindo = false; b.disabled = false; b.innerHTML = original;
        if (!comEtapas) { // a pesquisa não tem perguntas pelo link: o formulário inteiro já está à vista
          var proximo = $('email'); fieldDe(proximo).scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        if (res && res.ok && res.convite) return abrirPerguntas(res, $('nome').value, $('telefone').value, true);
        if (res && res.ok && res.situacao) return concluir($('nome').value, $('telefone').value, { novo: false }, res);
        irPara(2);
      });
  }
  function conferirCadastro() {
    if (!comEtapas) return null;
    return fetch(CONFIG.continuar, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ projeto: projetoId, telefone: $('telefone').value.replace(/\D/g, ''), nascimento: nascimentoISO($('nascimento').value) }) })
      .then(function (r) { return r.json(); });
  }
  $('btn-continuar').addEventListener('click', avancar);
  $('btn-corrigir').addEventListener('click', function () { irPara(1); });

  /* Etapa 3: as perguntas são desenhadas pelo sistema (o mesmo arquivo do convite). Se não carregarem, abre o convite. */
  function carregarPerguntas(pronto, falhou) {
    var acabou = false, relogio = setTimeout(falha, 15000);
    function falha() { if (!acabou) { acabou = true; clearTimeout(relogio); falhou(); } }
    function script(src, depois) {
      var js = document.createElement('script');
      js.src = CONFIG.sistema + src; js.onload = depois; js.onerror = falha;
      document.body.appendChild(js);
    }
    ['/assets/css/folhinhas.css', '/convite/perguntas.css'].forEach(function (x) {
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = CONFIG.sistema + x;
      document.head.appendChild(css);
    });
    script('/assets/js/folhinhas.js', function () {
      script('/convite/convite.js', function () {
        if (acabou) return;
        if (!window.Folhinhas || !window.ConviteDominio) return falha();
        acabou = true; clearTimeout(relogio); pronto();
      });
    });
  }
  function abrirPerguntas(res, nome, telefone, continuou) {
    form.hidden = true;
    $('resumo-etapa').hidden = true;
    esconderAlerta();
    $('banner-projeto').hidden = true; // as perguntas sobem: a primeira aparece sem rolar
    mostrarEtapa(3, 'Perguntas da inscrição');
    var caixa = $('etapa-3');
    caixa.hidden = false;
    caixa.innerHTML = '<div class="state-msg"><span class="spinner"></span><p>Abrindo as perguntas…</p></div>';
    irAoTopo();
    carregarPerguntas(function () {
      window.ConviteDominio.montar(caixa, {
        base: CONFIG.sistema,
        token: String(res.convite).split('/c/')[1],
        continuou: continuou,
        aoTerminar: function (fim) { concluir(nome, telefone, { novo: continuou ? false : res.novo, app: res.app }, fim); },
      });
    }, function () { location.assign(res.convite); });
  }
  /* O fim de verdade. fim.situacao = o texto do sistema, o mesmo do app ("Obrigado pelo interesse! …"). */
  function concluir(nome, telefone, res, fim) {
    $('etapas').hidden = true;
    $('etapa-3').hidden = true;
    sucesso(nome, res, telefone);
    var sit = fim.situacao || {};
    $('sucesso-titulo').textContent = fim.status === 'interessado' ? 'Inscrição completa!' : sit.titulo || 'Inscrição recebida!';
    $('msg-sucesso').textContent = sit.texto || 'A nossa equipe avisa você se tiver uma vaga.';
    if (fim.status === 'recusou') $('passo-avisos').hidden = true;
    else if (!$('passo-avisos').hidden && res.novo !== false) $('msg-sucesso').textContent += '\n\n' + CHAMADA_AVISOS;
  }

  /* ---------- Montagem dos dados ---------- */
  function dados() {
    var fd = new FormData(form);
    var g = function (k) { return (fd.get(k) || '').toString().trim(); };
    var outro = function (k, marcador, kOutro) { return g(k) === marcador ? g(kOutro) : g(k); };
    var idades = [];
    for (var i = 1; i <= 10; i++) if (fd.has('idade_' + i)) idades.push(g('idade_' + i));
    // "Sim, na cidade onde moro": repete a cidade e o estado de "Onde você mora", sem perguntar de novo
    var mesmaCidade = g('nasceu_brasil') === 'Mesma', nasceuBR = mesmaCidade || g('nasceu_brasil') === 'Sim';
    var moraEm = g('cidade') || g('cidade_texto');
    var uf = g('estado');
    return {
      // o sistema acha a pesquisa pelo código do link (?projeto=); o título não serve para isso
      projeto: projetoId,
      nome: g('nome'),
      nascimento: nascimentoISO(g('nascimento')),
      genero: outro('genero', '__outro', 'genero_outro'),
      cor_raca: g('cor_raca'),
      religiao: outro('religiao', '__outra', 'religiao_outra'),
      escolaridade: g('escolaridade'),
      situacao_trabalho: g('situacao_trabalho'),
      profissao: g('profissao'),
      estado: uf,
      cidade: moraEm,
      bairro: g('bairro') === '__outro' ? g('bairro_outro') : (g('bairro') || g('bairro_texto')),
      nasceu_no_brasil: mesmaCidade ? 'Sim' : g('nasceu_brasil'),
      naturalidade_cidade: mesmaCidade ? moraEm : nasceuBR ? (g('nat_cidade') || g('nat_cidade_texto')) : g('nat_cidade_ext'),
      naturalidade_estado: mesmaCidade ? uf : nasceuBR ? g('nat_estado') : '',
      naturalidade_pais: nasceuBR ? 'Brasil' : g('nat_pais'),
      tem_filhos: g('tem_filhos'),
      qtd_filhos: g('tem_filhos') === 'Sim' ? g('qtd_filhos') : '0',
      idades_filhos: idades.join(', '),
      renda: g('renda'),
      telefone: g('telefone'),
      email: g('email').toLowerCase(),
      consentimento: g('consentimento') === 'Sim' ? 'Sim' : 'Não',
      // a versão do texto que a pessoa leu e marcou (o sistema guarda junto do aceite)
      termo: $('consentimento').getAttribute('data-termo') || undefined,
      website: (document.getElementById('website').value || ''),
      origem: location.href,
      // pesquisa por telefone: as datas em que a pessoa pode (sem o bloco, o campo não vai e o convite pede as datas)
      disponibilidade: folhas && !$('secao-datas').hidden ? folhas.marcadas() : undefined,
      extras: extrasPreenchidos(fd),
      formularioVersao: versaoAplicada,
    };
  }

  /* ---------- Envio ---------- */
  var btn = $('btn-enviar');
  var btnHTML = btn.innerHTML;
  var btnOriginal = btnHTML;
  var UA = navigator.userAgent || '';
  var IPHONE = /iphone|ipad|ipod/i.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
  var CELULAR = IPHONE || /android|mobi/i.test(UA);
  var CHAMADA_AVISOS = 'Falta só um passo: ligue os avisos para saber na hora se tiver uma vaga para você.';
  /**
   * O botão dos avisos no fim do cadastro (nada pendente na pesquisa). Cadastro novo: o link pessoal do app, na mesma aba
   * (o app mostra o pedido antes de tudo); no computador, a pessoa manda o link para o próprio WhatsApp. Quem já tinha
   * cadastro não recebe o link (pode ser outra pessoa com o telefone): o botão abre o app sem ele, que só reconhece o
   * celular onde o app já foi aberto; senão, oferece pedir o link pelo WhatsApp. "de=site" é só para a contagem.
   */
  function mostrarAvisos(res, telefone) {
    var passo = $('passo-avisos');
    if (!passo || res.convite || (res.novo !== false && !res.app)) return false;
    if (res.novo === false && (!CELULAR || !CONFIG.sistema)) return false;
    var link = $('link-avisos'), dica = $('dica-avisos');
    if (res.novo === false) {
      link.href = CONFIG.sistema + '/app/?de=site';
      dica.textContent = 'Se o app não reconhecer este celular, peça o seu link pelo WhatsApp.';
    } else if (CELULAR) {
      link.href = res.app + '&de=site';
      dica.textContent = IPHONE ? 'Abre o app da Domínio, que mostra como ligar: são 3 toques.' : 'Abre o app da Domínio nesta mesma página. Não precisa instalar nada.';
    } else {
      var fone = String(telefone || '').replace(/\D/g, '');
      if (fone.length <= 11) fone = '55' + fone;
      var mensagem = 'Meu link do app da Domínio Pesquisas (é só meu): ' + res.app + '&de=site\n\nAbra este link no celular e toque em "Ligar os avisos".';
      link.href = 'https://api.whatsapp.com/send?phone=' + fone + '&text=' + encodeURIComponent(mensagem);
      link.target = '_blank'; link.rel = 'noopener';
      $('rotulo-avisos').textContent = 'Mandar o link para o meu celular';
      $('icone-avisos').setAttribute('href', '../assets/img/icons.svg#i-whatsapp');
      dica.textContent = 'Abre o WhatsApp com a mensagem para ' + telefone + ': confira o número e envie. Depois, abra o link no celular e toque em "Ligar os avisos".';
    }
    passo.hidden = false;
    return true;
  }

  function sucesso(nome, res, telefone) {
    res = res || {};
    form.hidden = true;
    $('banner-projeto').hidden = true;
    $('quem-somos').hidden = true; // o "recebida" fica logo no alto, sem nada antes
    esconderAlerta();
    var primeiro = (nome || '').split(' ')[0] || '';
    var msg = $('msg-sucesso');
    $('secao-datas').hidden = true;
    var obrigado = 'Obrigado' + (primeiro ? ', ' + primeiro : '') + '! ';
    if (res.projeto) $('sucesso-titulo').textContent = 'Inscrição recebida!';
    // já tinha cadastro: o cadastro não é trocado sozinho (a equipe confere o que veio diferente); sem links pessoais na tela
    if (res.novo === false) {
      var jaTinha = obrigado + 'Você já tinha cadastro com a gente; se algum dado mudou, a nossa equipe confere. ';
      if (res.situacao) {
        // pesquisa por telefone, com as datas marcadas: "Inscrição recebida", o mesmo texto do app
        $('sucesso-titulo').textContent = res.situacao.titulo;
        msg.textContent = jaTinha + res.situacao.texto;
      } else if (res.projeto) {
        // (também para quem já estava na pesquisa: o sistema não conta isso, porque pode ser outra pessoa com o telefone)
        msg.textContent = jaTinha + 'Sua inscrição nesta pesquisa foi registrada. '
          + (res.porTelefone ? 'Se o seu perfil combinar, a nossa equipe entra em contato.' : 'Vamos te mandar pelo WhatsApp o link para responder as perguntas.');
      } else {
        msg.textContent = jaTinha + 'Vamos entrar em contato quando houver uma pesquisa para você.';
      }
    } else if (res.situacao) {
      // pesquisa por telefone, com as datas já no formulário: "Inscrição recebida" direto (texto do sistema, o mesmo do app)
      $('sucesso-titulo').textContent = res.situacao.titulo;
      msg.textContent = 'Obrigado' + (primeiro ? ', ' + primeiro : '') + '! ' + res.situacao.texto;
    } else if (res.convite && res.porTelefone) {
      // pesquisa em que as perguntas são feitas pela equipe, por telefone: o link pede só as datas
      msg.textContent = 'Obrigado' + (primeiro ? ', ' + primeiro : '') + '! Agora falta pouco: diga em quais datas você pode participar da pesquisa.';
    } else if (res.convite) {
      msg.textContent = 'Obrigado' + (primeiro ? ', ' + primeiro : '') + '! Agora falta pouco: responda as perguntas da inscrição' + (res.projeto ? ' em "' + res.projeto + '"' : '') + ' para a equipe ver se o seu perfil combina.';
    } else {
      $('primeiro-nome').textContent = primeiro || 'pelo cadastro';
    }
    if (res.convite) {
      $('link-convite').href = res.convite;
      if (res.porTelefone) {
        $('rotulo-convite').textContent = 'Informar as datas';
        $('icone-convite').setAttribute('href', '../assets/img/icons.svg#i-calendar');
      }
      $('passo-pesquisa').hidden = false;
    }
    if (mostrarAvisos(res, telefone) && res.novo !== false) {
      // cadastro novo: a chamada para os avisos entra no texto (depois do que o sistema disse sobre a inscrição, se disse)
      msg.textContent = res.situacao ? msg.textContent + '\n\n' + CHAMADA_AVISOS : CHAMADA_AVISOS;
    }
    if (CONFIG.grupoWhatsapp) $('link-grupo').href = CONFIG.grupoWhatsapp;
    var s = $('sucesso');
    s.hidden = false;
    $('card').scrollIntoView({ behavior: 'smooth', block: 'start' });
    s.focus({ preventScroll: true });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (etapa === 1) { avancar(); return; } // Enter no teclado
    esconderAlerta();
    // na etapa 2 o botão já diz "Concordo e continuar": o toque vale pela caixinha
    if (etapa === 2) $('consentimento').checked = true;
    var d = dados();
    if (d.website) { sucesso(d.nome); return; } // robô de spam: finge que deu certo

    var invalido = validarTudo();
    if (invalido) {
      mostrarAlerta('Alguns campos precisam de atenção. Confira os itens destacados em vermelho.');
      setTimeout(function () {
        (invalido.type === 'radio' ? invalido : invalido).focus({ preventScroll: true });
        fieldDe(invalido).scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 350);
      return;
    }
    if (!CONFIG.endpoint) {
      mostrarAlerta('O formulário ainda não está conectado à planilha. Fale com a gente pelo WhatsApp <a href="https://wa.me/5541997526552?text=Ol%C3%A1!%20Tentei%20fazer%20meu%20cadastro%20no%20site%20da%20Dom%C3%ADnio%20Pesquisas%2C%20mas%20n%C3%A3o%20consegui%20enviar.">(41) 99752-6552</a>.');
      return;
    }

    btn.disabled = true;
    btn.innerHTML = 'Enviando…';
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 70000); // servidor gratuito pode levar ~50 s para acordar
    fetch(CONFIG.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(d),
      redirect: 'follow',
      signal: ctrl ? ctrl.signal : undefined,
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok) { var erro = new Error((res && res.erro) || 'Falha no envio'); erro.doSistema = !!(res && res.erro); throw erro; }
        // faltam as perguntas: nada de "recebido" ainda, elas abrem aqui mesmo
        if (res.comQuestionario === true && res.convite) abrirPerguntas(res, d.nome, d.telefone, false);
        else if (res.comQuestionario === true && res.situacao) concluir(d.nome, d.telefone, { novo: res.novo }, res);
        else sucesso(d.nome, res, d.telefone);
      })
      .catch(function (e) {
        // o sistema disse o que falta (ex.: "Marque pelo menos uma data"): mostra a frase dele
        if (e && e.doSistema) { mostrarAlerta(''); alertaTxt.textContent = e.message; return; }
        mostrarAlerta('Não conseguimos enviar seu cadastro agora. Verifique sua internet e tente de novo. Se o problema continuar, fale com a gente pelo WhatsApp <a href="https://wa.me/5541997526552?text=Ol%C3%A1!%20Tentei%20fazer%20meu%20cadastro%20no%20site%20da%20Dom%C3%ADnio%20Pesquisas%2C%20mas%20n%C3%A3o%20consegui%20enviar.">(41) 99752-6552</a>.');
      })
      .finally(function () {
        clearTimeout(timer);
        btn.disabled = false;
        btn.innerHTML = btnHTML;
      });
  });

  /* ---------- Formulário definido pela equipe no sistema ("Formulário do site") ----------
     A página já traz o formulário completo; se o sistema responder, aplicamos por cima: textos e ajuda,
     ordem dentro de cada parte, perguntas tiradas e perguntas novas. Se não responder, fica o formulário de sempre.
     Aplicar é seguro de repetir (mantém o que a pessoa já digitou). */
  var versaoAplicada = null;
  var CHAVE_CACHE = 'dp_formulario_v2';

  function el(tag, attrs, texto) {
    var e = document.createElement(tag);
    for (var k in attrs) if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    if (texto != null) e.textContent = texto;
    return e;
  }
  function blocoDe(id) { return form.querySelectorAll('[data-bloco="' + id + '"]'); }

  /* texto e ajuda de uma pergunta padrão (guardamos o original para poder voltar) */
  function aplicarTexto(principal, texto, ajuda) {
    var rot = principal.querySelector('label, .field-label');
    if (rot && texto) {
      if (rot._orig == null) rot._orig = rot.textContent;
      var opt = rot.querySelector('.opt'); // "(opcional)" continua depois do texto definido pela equipe
      rot.textContent = texto;
      if (opt) { rot.appendChild(document.createTextNode(' ')); rot.appendChild(opt); }
    }
    var hint = principal.querySelector('.hint');
    if (ajuda) {
      if (!hint) { hint = el('p', { 'class': 'hint' }); rot ? rot.insertAdjacentElement('afterend', hint) : principal.prepend(hint); }
      hint.textContent = ajuda; hint.hidden = false;
    } else if (hint) hint.hidden = true;
  }

  /* pergunta nova criada pela equipe */
  function criarExtra(q) {
    var nome = 'extra_' + q.id;
    var escolha = q.tipo === 'unica' || q.tipo === 'multipla';
    var f = el('div', { 'class': 'field span-2', 'data-bloco': q.id, 'data-principal': true, 'data-extra': q.id,
      'data-multipla': q.tipo === 'multipla', 'data-obrigatoria': q.tipo === 'multipla' && q.obrigatoria,
      role: escolha ? (q.tipo === 'unica' ? 'radiogroup' : 'group') : null, 'aria-labelledby': escolha ? 'lbl-' + nome : null });
    var rot = escolha ? el('span', { 'class': 'field-label', id: 'lbl-' + nome }, q.texto) : el('label', { 'for': nome }, q.texto);
    if (!q.obrigatoria) { rot.appendChild(document.createTextNode(' ')); rot.appendChild(el('span', { 'class': 'opt' }, '(opcional)')); }
    f.appendChild(rot);
    if (q.ajuda) f.appendChild(el('p', { 'class': 'hint' }, q.ajuda));
    if (escolha) {
      var box = el('div', { 'class': 'choices' });
      q.opcoes.forEach(function (o, i) {
        var lab = el('label', { 'class': 'choice' });
        lab.appendChild(el('input', { type: q.tipo === 'unica' ? 'radio' : 'checkbox', name: nome, value: o,
          required: q.tipo === 'unica' && q.obrigatoria && i === 0, 'data-msg': q.tipo === 'unica' ? 'Selecione uma opção.' : 'Marque pelo menos uma opção.' }));
        lab.appendChild(el('span', null, o));
        box.appendChild(lab);
      });
      f.appendChild(box);
    } else {
      f.appendChild(el('input', { 'class': 'input', id: nome, name: nome, type: q.tipo === 'numero' ? 'number' : 'text',
        inputmode: q.tipo === 'numero' ? 'numeric' : null, maxlength: q.tipo === 'numero' ? null : '1000',
        required: q.obrigatoria, 'data-msg': q.tipo === 'numero' ? 'Informe um número.' : 'Preencha este campo.' }));
    }
    f.appendChild(el('span', { 'class': 'error-msg' }));
    f._assinatura = JSON.stringify(q);
    f._cond = q.mostrarSe || null; // "Mostrar só se…" (atualizarCondicionais)
    return f;
  }

  function aplicarFormulario(def) {
    if (!def || !def.secoes) return;
    ultimoFormulario = def;
    var foco = document.activeElement;
    var ids = {};
    def.secoes.forEach(function (s) { s.itens.forEach(function (q) { ids[q.id] = true; }); });
    // perguntas novas que saíram
    form.querySelectorAll('[data-extra]').forEach(function (f) { if (!ids[f.getAttribute('data-extra')]) f.remove(); });
    def.secoes.forEach(function (s) {
      var fs = form.querySelector('[data-secao="' + s.id + '"]');
      var grade = fs && fs.querySelector('.grid');
      if (!grade) return;
      s.itens.forEach(function (q) {
        var els;
        if (q.propria) {
          var atual = form.querySelector('[data-extra="' + q.id + '"]');
          if (atual && atual._assinatura !== JSON.stringify(q)) { atual.remove(); atual = null; }
          els = [atual || criarExtra(q)];
        } else {
          els = Array.prototype.slice.call(blocoDe(q.id));
          if (els.length) aplicarTexto(els[0], q.texto, q.ajuda);
        }
        els.forEach(function (e) {
          grade.appendChild(e); // na ordem definida (move o que já existe, sem perder o que foi digitado)
          if (q.ligada === false) { e.setAttribute('data-desligado', ''); e.hidden = true; }
          else if (e.hasAttribute('data-desligado')) { e.removeAttribute('data-desligado'); e.hidden = false; }
        });
      });
    });
    // partes sem nenhuma pergunta somem; a numeração acompanha
    var n = 0;
    form.querySelectorAll('[data-secao]').forEach(function (fs) {
      var tem = fs.querySelector('[data-principal]:not([data-desligado])');
      fs.hidden = !tem;
      if (tem) { n++; var num = fs.querySelector('legend .num'); if (num) num.textContent = n; }
    });
    if (comEtapas) camposDaEtapa1();
    numerarDatas();
    form.querySelectorAll('input, select').forEach(apply);
    atualizarCondicionais();
    if (foco && foco !== document.activeElement && document.contains(foco)) { try { foco.focus({ preventScroll: true }); } catch (e) { /* ignora */ } }
    versaoAplicada = def.versao;
  }

  function extrasPreenchidos(fd) {
    var saida = {};
    form.querySelectorAll('[data-extra]').forEach(function (f) {
      if (f.hasAttribute('data-desligado') || f.hasAttribute('data-escondido')) return;
      var id = f.getAttribute('data-extra');
      var v = f.hasAttribute('data-multipla') ? fd.getAll('extra_' + id) : (fd.get('extra_' + id) || '').toString().trim();
      if (v && v.length) saida[id] = v;
    });
    return saida;
  }

  /* autocompletar da profissão: as profissões que outras pessoas já escreveram (aprovadas pela equipe).
     Se o sistema não responder, o campo continua livre, sem sugestões. */
  function carregarProfissoes() {
    var lista = $('lista-profissoes');
    if (!lista || !window.fetch) return;
    var url = CONFIG.profissoes || ((CONFIG.sistema || SISTEMA_PADRAO) + '/api/publico/profissoes');
    fetch(url)
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.ok || !Array.isArray(res.profissoes)) return;
        var frag = document.createDocumentFragment();
        res.profissoes.forEach(function (n) { if (typeof n === 'string' && n) frag.appendChild(el('option', { value: n })); });
        lista.textContent = '';
        lista.appendChild(frag);
      })
      .catch(function () { /* sem sugestões */ });
  }
  carregarProfissoes();

  function carregarFormulario() {
    var usar = function (def) { try { if (def && def.versao !== versaoAplicada) aplicarFormulario(def); } catch (e) { /* fica o formulário de sempre */ } };
    try { usar(JSON.parse(localStorage.getItem(CHAVE_CACHE) || 'null')); } catch (e) { /* sem cópia guardada */ }
    if (!CONFIG.formulario || !window.fetch) return;
    fetch(CONFIG.formulario, { cache: 'no-cache' })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r || !r.ok || !r.formulario) return;
        if (form.hidden) return; // já enviou
        usar(r.formulario);
        try { localStorage.setItem(CHAVE_CACHE, JSON.stringify(r.formulario)); } catch (e) { /* ignora */ }
      })
      .catch(function () { /* sistema fora do ar: fica o formulário de sempre */ });
  }

  /* ---------- Inicialização ---------- */
  // "Acorda" o servidor (plano gratuito dorme sem uso) enquanto a pessoa preenche o formulário.
  if (CONFIG.endpoint) {
    try { fetch(CONFIG.endpoint.replace(/\/api\/.*$/, '/saude'), { mode: 'no-cors', cache: 'no-store' }).catch(function () {}); } catch (e) { /* ignora */ }
  }
  fillSelect(estado, ESTADOS.map(function (e) { return [e[0], e[1]]; }), 'Selecione');
  fillSelect($('nat_estado'), ESTADOS.map(function (e) { return [e[0], e[1]]; }), 'Selecione');
  cascata(estado, cidade, cidadeTxt, atualizarBairro);
  cascata($('nat_estado'), $('nat_cidade'), $('nat_cidade_texto'), function () {});
  setActive(cidade, false); setActive(cidadeTxt, false);
  setActive(bairro, false); setActive(bairroTxt, false);
  setActive($('nat_cidade'), false); setActive($('nat_cidade_texto'), false);
  form.addEventListener('change', function (e) {
    if (e.target.type === 'radio' || e.target.type === 'checkbox' || e.target.tagName === 'SELECT') atualizarCondicionais();
  });
  atualizarCondicionais();
  carregarFormulario();
})();

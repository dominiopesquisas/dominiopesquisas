// Teste de câmera e microfone (página avulsa, fora do sistema).
// Grava ~10 s pelo navegador e manda para o "carteiro" (Apps Script), que guarda no Google Drive da Domínio.

// >>> COLE AQUI o endereço que o Google mostrar ao "Implantar" o carteiro (termina em /exec) <<<
const ENDERECO_CARTEIRO = 'https://script.google.com/macros/s/AKfycbxpG4iqs1OqPN7tTnttDDEmPTysEefqeUpUkudfjDEpl3vq3j5vCY8sBqtgmg6PyumtXA/exec';

const SEGUNDOS = 10;
const $ = (id) => document.getElementById(id);

let fluxo = null;          // câmera + microfone ligados
let gravador = null;
let pedacos = [];
let videoGravado = null;   // Blob
let tipoVideo = '';
let audioCtx = null;
let maiorVolume = 0;       // 0 a 1, maior volume durante a gravação
let brilhos = [];          // brilho médio da imagem durante a gravação
let gravando = false;

function mostrar(passo) {
  for (const id of ['passo-dados', 'passo-gravar', 'passo-conferir', 'passo-pronto', 'passo-problema']) {
    $(id).hidden = id !== passo;
  }
  // gravar e conferir ocupam a tela inteira, sem rolar
  document.body.classList.toggle('cheia', passo === 'passo-gravar' || passo === 'passo-conferir');
  window.scrollTo(0, 0);
}

function celular() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Enquanto o carteiro não estiver ligado, a página só avisa que está em preparo
if (!ENDERECO_CARTEIRO.startsWith('https://')) {
  $('em-preparo').hidden = false;
  $('passo-dados').hidden = true;
}

// Nome vindo no link (?nome=Maria) já preenche o campo
const params = new URLSearchParams(location.search);
if (params.get('nome')) $('nome').value = params.get('nome');
if (params.get('tel')) $('telefone').value = params.get('tel');

// "Tentar de novo" depois de a permissão ser negada recarrega a página (no iPhone, só assim o navegador
// pergunta de novo). Os dados digitados voltam preenchidos e a pessoa só toca em "Ligar câmera e microfone".
const CHAVE_TENTAR = 'dp-camera-tentar';
try {
  const guardado = JSON.parse(sessionStorage.getItem(CHAVE_TENTAR) || 'null');
  sessionStorage.removeItem(CHAVE_TENTAR);
  if (guardado) {
    $('nome').value = guardado.nome || '';
    $('telefone').value = guardado.telefone || '';
    $('concordo').checked = !!guardado.concordo;
    $('dica-permitir').hidden = false;
    $('ligar').focus();
  }
} catch { /* sem sessionStorage: a pessoa digita de novo */ }

$('ligar').addEventListener('click', async () => {
  const nome = $('nome').value.trim();
  const tel = $('telefone').value.replace(/\D/g, '');
  const erro = $('erro-dados');
  $('dica-permitir').hidden = true;
  erro.hidden = true;
  if (nome.length < 3) { erro.textContent = 'Escreva o seu nome completo.'; erro.hidden = false; return; }
  if (tel.length < 10) { erro.textContent = 'Escreva o seu WhatsApp com DDD.'; erro.hidden = false; return; }
  if (!$('concordo').checked) { erro.textContent = 'Marque que concorda em enviar o vídeo.'; erro.hidden = false; return; }
  await ligarCamera();
});

let permissaoNegada = false;

$('tentar').addEventListener('click', () => {
  if (!permissaoNegada) return ligarCamera();
  try {
    sessionStorage.setItem(CHAVE_TENTAR, JSON.stringify({
      nome: $('nome').value, telefone: $('telefone').value, concordo: $('concordo').checked,
    }));
  } catch { /* segue sem guardar */ }
  location.reload();
});

// Onde liberar a câmera, conforme o aparelho e o navegador da pessoa
function passosLiberar() {
  const ua = navigator.userAgent;
  const iphone = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const dentroDeApp = /FBAN|FBAV|Instagram|Line\//i.test(ua);
  const tentar = 'Toque em "Tentar de novo", logo abaixo. Quando o aparelho perguntar, toque em "Permitir".';
  if (dentroDeApp) {
    return ['Esta página abriu dentro de outro aplicativo, que não deixa usar a câmera. Toque nos três pontinhos '
      + 'e escolha "Abrir no navegador" (' + (iphone ? 'Safari' : 'Chrome') + ').', tentar];
  }
  if (iphone) {
    const app = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : 'Safari';
    const ajustes = app === 'Safari'
      ? 'Se não perguntar: toque em "aA" ao lado do endereço, depois em "Ajustes do Site", e escolha "Permitir" '
        + 'em Câmera e em Microfone. Depois toque em "Tentar de novo".'
      : 'Se não perguntar: abra os Ajustes do iPhone (a engrenagem), toque em Apps e depois em ' + app
        + ', e ligue Câmera e Microfone. Volte para esta página e toque em "Tentar de novo".';
    return [tentar, ajustes];
  }
  if (/Android/i.test(ua)) {
    return [tentar, 'Se não perguntar: toque no ícone à esquerda do endereço da página, depois em "Permissões", '
      + 'e ligue Câmera e Microfone. Depois toque em "Tentar de novo".'];
  }
  return ['Clique no cadeado (ou no ícone) ao lado do endereço da página e permita a câmera e o microfone.',
    'Depois clique em "Tentar de novo".'];
}

async function ligarCamera() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return problema('Este navegador não consegue gravar vídeo. Abra este link no Chrome (Android ou computador) ou no Safari (iPhone).');
  }
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (e) {
    const nome = e && e.name;
    if (nome === 'NotAllowedError' || nome === 'SecurityError') {
      permissaoNegada = true;
      return problema('O aparelho não deixou usar a câmera ou o microfone. Para liberar:', passosLiberar());
    }
    if (nome === 'NotFoundError' || nome === 'OverconstrainedError') {
      return problema('Não encontramos câmera ou microfone neste aparelho. Tente por outro aparelho (por exemplo, o celular).');
    }
    if (nome === 'NotReadableError') {
      return problema('A câmera está sendo usada por outro programa (como WhatsApp, Zoom ou Meet). Feche-o e tente de novo.');
    }
    return problema('Algo deu errado ao ligar a câmera (' + (nome || 'erro') + '). Tente de novo ou use outro aparelho.');
  }
  $('previa').srcObject = fluxo;
  ligarMedidor();
  mostrar('passo-gravar');
}

function problema(texto, passos = []) {
  $('motivo-problema').textContent = texto;
  const lista = $('passos-problema');
  lista.innerHTML = '';
  for (const p of passos) {
    const li = document.createElement('li');
    li.textContent = p;
    lista.appendChild(li);
  }
  lista.hidden = !passos.length;
  mostrar('passo-problema');
}

// Barra de volume do microfone
function ligarMedidor() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume?.();
    const fonte = audioCtx.createMediaStreamSource(fluxo);
    const analisador = audioCtx.createAnalyser();
    analisador.fftSize = 512;
    fonte.connect(analisador);
    const dados = new Uint8Array(analisador.fftSize);
    const passo = () => {
      if (!fluxo) return;
      analisador.getByteTimeDomainData(dados);
      let soma = 0;
      for (const v of dados) { const x = (v - 128) / 128; soma += x * x; }
      const volume = Math.min(1, Math.sqrt(soma / dados.length) * 4);
      $('nivel').style.width = Math.round(volume * 100) + '%';
      if (gravando) maiorVolume = Math.max(maiorVolume, volume);
      requestAnimationFrame(passo);
    };
    passo();
  } catch { /* sem medidor: a gravação continua funcionando */ }
}

// Brilho médio da imagem (para saber se a câmera não ficou preta)
function medirBrilho() {
  const v = $('previa');
  if (!v.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 24;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, 32, 24);
  const px = ctx.getImageData(0, 0, 32, 24).data;
  let soma = 0;
  for (let i = 0; i < px.length; i += 4) soma += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  brilhos.push(soma / (px.length / 4));
}

function escolherTipo() {
  const opcoes = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return opcoes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

const BOTAO_GRAVAR = '● Gravar 10 segundos';

// Antes de gravar: 3, 2, 1 (para a pessoa não começar a falar no meio)
$('gravar').addEventListener('click', () => {
  const botao = $('gravar');
  const preparar = $('preparar');
  botao.disabled = true;
  let n = 3;
  const mostrarN = () => {
    preparar.innerHTML = 'Prepare-se…<b>' + n + '</b>';
    botao.textContent = 'Começa em ' + n + '…';
    $('aviso-gravacao').textContent = 'A gravação começa em ' + n;
  };
  preparar.hidden = false;
  mostrarN();
  const relogio = setInterval(() => {
    n--;
    if (n > 0) return mostrarN();
    clearInterval(relogio);
    preparar.hidden = true;
    comecarGravacao();
  }, 1000);
});

function comecarGravacao() {
  pedacos = []; maiorVolume = 0; brilhos = [];
  tipoVideo = escolherTipo();
  const opcoes = { videoBitsPerSecond: 600000, audioBitsPerSecond: 64000 };
  if (tipoVideo) opcoes.mimeType = tipoVideo;
  try {
    gravador = new MediaRecorder(fluxo, opcoes);
  } catch {
    gravador = new MediaRecorder(fluxo);
  }
  tipoVideo = (gravador.mimeType || tipoVideo || 'video/webm').split(';')[0];
  gravador.ondataavailable = (e) => { if (e.data && e.data.size) pedacos.push(e.data); };
  gravador.onstop = terminouGravacao;
  gravador.start(1000);
  gravando = true;

  const botao = $('gravar');
  const contagem = $('contagem');
  const barra = $('barra');
  contagem.hidden = false;
  let falta = SEGUNDOS;
  const mostrarFalta = () => {
    contagem.textContent = '● Gravando · faltam ' + falta + ' s';
    botao.textContent = 'Gravando… faltam ' + falta + ' s';
  };
  mostrarFalta();
  $('aviso-gravacao').textContent = 'Gravando. ' + SEGUNDOS + ' segundos.';
  // barra vermelha enche em 10 s, embaixo do vídeo
  barra.style.transition = 'none';
  barra.style.width = '0';
  void barra.offsetWidth;
  barra.style.transition = 'width ' + SEGUNDOS + 's linear';
  barra.style.width = '100%';
  const relogio = setInterval(() => {
    falta--;
    medirBrilho();
    mostrarFalta();
    if (falta <= 0) {
      clearInterval(relogio);
      gravando = false;
      contagem.hidden = true;
      botao.textContent = 'Terminando…';
      if (gravador.state !== 'inactive') gravador.stop();
    }
  }, 1000);
}

function terminouGravacao() {
  const botao = $('gravar');
  botao.disabled = false;
  botao.textContent = BOTAO_GRAVAR;
  $('barra').style.transition = 'none';
  $('barra').style.width = '0';
  $('aviso-gravacao').textContent = 'Gravação terminada. Assista e envie.';
  videoGravado = new Blob(pedacos, { type: tipoVideo });
  const v = $('gravado');
  v.src = URL.createObjectURL(videoGravado);

  const lista = $('checagens');
  lista.innerHTML = '';
  const item = (ok, texto) => {
    const li = document.createElement('li');
    li.className = ok ? 'ok' : 'ruim';
    li.textContent = (ok ? '✓ ' : '! ') + texto;
    lista.appendChild(li);
  };
  const brilho = brilhos.length ? brilhos.reduce((a, b) => a + b, 0) / brilhos.length : 0;
  item(brilho > 25, brilho > 25 ? 'Câmera mostrando imagem' : 'A imagem parece muito escura. Procure um lugar com mais luz.');
  item(maiorVolume > 0.08, maiorVolume > 0.08 ? 'Microfone captando a voz' : 'Quase não captamos som. Fale mais alto ou confira o microfone.');
  mostrar('passo-conferir');
}

$('regravar').addEventListener('click', () => mostrar('passo-gravar'));

function paraBase64(blob) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = falha;
    r.readAsDataURL(blob);
  });
}

$('enviar').addEventListener('click', async () => {
  const botao = $('enviar');
  const erro = $('erro-envio');
  erro.hidden = true;
  botao.disabled = true; $('regravar').disabled = true;
  botao.textContent = 'Enviando…';
  $('enviando').textContent = 'Enviando o vídeo. Não feche esta página.';
  const inicio = Date.now();
  try {
    const brilho = brilhos.length ? brilhos.reduce((a, b) => a + b, 0) / brilhos.length : 0;
    const corpo = {
      nome: $('nome').value.trim(),
      telefone: $('telefone').value.replace(/\D/g, ''),
      tipo: tipoVideo,
      video: await paraBase64(videoGravado),
      cameraOk: brilho > 25,
      microfoneOk: maiorVolume > 0.08,
      aparelho: celular() ? 'celular' : 'computador',
      navegador: navigator.userAgent.slice(0, 200),
      internet: navigator.connection?.downlink ? navigator.connection.downlink + ' Mbps (estimado pelo navegador)' : '',
      tamanhoKB: Math.round(videoGravado.size / 1024),
      consentimento: $('concordo').checked,
    };
    // text/plain evita a "consulta prévia" do navegador, que o Apps Script não aceita
    const resp = await fetch(ENDERECO_CARTEIRO, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(corpo),
    });
    const res = await resp.json();
    if (!res.ok) throw new Error(res.erro || 'resposta inesperada');
    console.log('Enviado em ' + ((Date.now() - inicio) / 1000).toFixed(1) + ' s');
    fluxo?.getTracks().forEach((t) => t.stop());
    fluxo = null;
    $('lembrete-meet').hidden = !celular();
    mostrar('passo-pronto');
  } catch (e) {
    erro.textContent = 'Não deu para enviar o vídeo. Confira a internet e toque em "Enviar vídeo" de novo.';
    erro.hidden = false;
    console.error(e);
  } finally {
    botao.disabled = false; $('regravar').disabled = false;
    botao.textContent = 'Enviar vídeo';
    $('enviando').textContent = '';
  }
});

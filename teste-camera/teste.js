// Teste de câmera e microfone (página avulsa, fora do sistema).
// Grava ~30 s pelo navegador e manda para o "carteiro" (Apps Script), que guarda no Google Drive da Domínio.

// >>> COLE AQUI o endereço que o Google mostrar ao "Implantar" o carteiro (termina em /exec) <<<
const ENDERECO_CARTEIRO = 'https://script.google.com/macros/s/AKfycbxpG4iqs1OqPN7tTnttDDEmPTysEefqeUpUkudfjDEpl3vq3j5vCY8sBqtgmg6PyumtXA/exec';

const SEGUNDOS = 30;
const $ = (id) => document.getElementById(id);

let fluxo = null;          // câmera + microfone ligados
let gravador = null;
let pedacos = [];
let videoGravado = null;   // Blob
let tipoVideo = '';
let audioCtx = null;
let analisador = null;     // ouve o microfone (barra de volume e pré-avaliação)
let somGravado = { rms: [], picos: [] };   // volume a cada 50 ms durante a gravação (0 a 1)
let imagens = [];          // brilho da imagem a cada meio segundo durante a gravação
let quadroAnterior = null;
let avaliacao = null;      // { alertas, medidas, cameraOk, microfoneOk }: sugestão, não impede de enviar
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
    analisador = audioCtx.createAnalyser();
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
      requestAnimationFrame(passo);
    };
    passo();
  } catch { /* sem medidor: a gravação continua funcionando */ }
}

// Volume do microfone agora: média (rms) e pico, de 0 a 1
const bufSom = { f: null, b: null };
function medirSom() {
  if (!analisador) return;
  let rms = 0, pico = 0;
  if (analisador.getFloatTimeDomainData) {
    const d = bufSom.f || (bufSom.f = new Float32Array(analisador.fftSize));
    analisador.getFloatTimeDomainData(d);
    for (const x of d) { rms += x * x; pico = Math.max(pico, Math.abs(x)); }
    rms = Math.sqrt(rms / d.length);
  } else {
    const d = bufSom.b || (bufSom.b = new Uint8Array(analisador.fftSize));
    analisador.getByteTimeDomainData(d);
    for (const v of d) { const x = (v - 128) / 128; rms += x * x; pico = Math.max(pico, Math.abs(x)); }
    rms = Math.sqrt(rms / d.length);
  }
  somGravado.rms.push(rms);
  somGravado.picos.push(pico);
}

// Imagem numa grade de 32 x 24: brilho médio, do meio e das bordas (contraluz) e quanto mudou desde a última (imagem parada)
function medirImagem() {
  const v = $('previa');
  if (!v.videoWidth) return;
  const c = medirImagem.c || (medirImagem.c = document.createElement('canvas'));
  c.width = 32; c.height = 24;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(v, 0, 0, 32, 24);
  const px = ctx.getImageData(0, 0, 32, 24).data;
  const luz = new Float32Array(32 * 24);
  let soma = 0, meio = 0, nMeio = 0, dif = 0;
  for (let i = 0; i < luz.length; i++) {
    luz[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    soma += luz[i];
    const x = i % 32, y = Math.floor(i / 32);
    if (x >= 8 && x < 24 && y >= 6 && y < 18) { meio += luz[i]; nMeio++; }
    if (quadroAnterior) dif += Math.abs(luz[i] - quadroAnterior[i]);
  }
  imagens.push({ brilho: soma / luz.length, meio: meio / nMeio, borda: (soma - meio) / (luz.length - nMeio), dif: quadroAnterior ? dif / luz.length : 0 });
  quadroAnterior = luz;
}

function escolherTipo() {
  const opcoes = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return opcoes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

const BOTAO_GRAVAR = '● Gravar 30 segundos';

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
  pedacos = []; somGravado = { rms: [], picos: [] }; imagens = []; quadroAnterior = null;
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
  const relogioSom = setInterval(medirSom, 50);
  const relogioImagem = setInterval(medirImagem, 500);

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
  // barra vermelha enche em 30 s, embaixo do vídeo
  barra.style.transition = 'none';
  barra.style.width = '0';
  void barra.offsetWidth;
  barra.style.transition = 'width ' + SEGUNDOS + 's linear';
  barra.style.width = '100%';
  const relogio = setInterval(() => {
    falta--;
    mostrarFalta();
    if (falta <= 0) {
      clearInterval(relogio); clearInterval(relogioSom); clearInterval(relogioImagem);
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

  avaliacao = avaliar();
  const lista = $('checagens');
  lista.innerHTML = '';
  const item = (ok, texto) => {
    const li = document.createElement('li');
    li.className = ok ? 'ok' : 'ruim';
    li.textContent = (ok ? '✓ ' : '! ') + texto;
    lista.appendChild(li);
  };
  const A = window.AnaliseCamera;
  const [img] = avaliacao.imagem;
  const [som] = avaliacao.som;
  item(!img, img ? A.PARA_PESSOA[img] : 'Imagem boa');
  item(!som, som ? A.PARA_PESSOA[som] : 'Som bom');
  $('pode-enviar').hidden = !img && !som;
  mostrar('passo-conferir');
}

// Pré-avaliação (analise.js). Sem ela (arquivo não carregou), segue sem alertas.
function avaliar() {
  const A = window.AnaliseCamera;
  const v = $('previa');
  const microfone = fluxo?.getAudioTracks()[0]?.label || '';
  let som = { alertas: [], medidas: {} }, imagem = { alertas: [], medidas: {} };
  try {
    som = A.avaliarSom({ ...somGravado, passoMs: 50, microfone });
    imagem = A.avaliarImagem({ amostras: imagens, largura: v.videoWidth, altura: v.videoHeight });
  } catch (e) { console.error(e); }
  return { som: som.alertas, imagem: imagem.alertas, medidas: { ...som.medidas, ...imagem.medidas } };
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
    const corpo = {
      nome: $('nome').value.trim(),
      telefone: $('telefone').value.replace(/\D/g, ''),
      tipo: tipoVideo,
      video: await paraBase64(videoGravado),
      cameraOk: !avaliacao.imagem.length,
      microfoneOk: !avaliacao.som.length,
      alertas: [...avaliacao.som, ...avaliacao.imagem],
      medidas: avaliacao.medidas,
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

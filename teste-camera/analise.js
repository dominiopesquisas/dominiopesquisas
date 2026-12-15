// Pré-avaliação do teste de câmera: com as medidas tiradas durante a gravação, aponta problemas comuns de som e imagem.
// É só uma sugestão: a pessoa pode enviar assim mesmo e quem decide é a equipe.
// Os códigos dos alertas (voz-baixa, contraluz…) são os mesmos no carteiro.gs e na tela do sistema da equipe.
// Os limites abaixo são um primeiro chute; as medidas vão junto com o vídeo para ajustar depois.
(function () {
  const LIMITES = {
    mudo: 0.003,          // som mais alto do vídeo inteiro abaixo disso = microfone mudo
    fala: 0.01,           // volume mínimo para contar como voz (ou 3x o barulho de fundo, o que for maior)
    poucaFala: 0.15,      // menos de 15% do tempo com voz (uns 4 s em 30 s)
    vozBaixa: 0.03,       // volume típico da voz abaixo disso (cerca de -30 dB)
    barulho: 0.01,        // barulho de fundo acima disso (cerca de -40 dB), já depois da supressão de ruído
    vozSobreBarulho: 3,   // voz menos de 3x mais alta que o fundo
    estourado: 0.05,      // mais de 5% da fala no volume máximo
    cortes: 3,            // mais de 3 sumiços curtos da voz por segundo de fala
    escura: 35, clara: 215, contraluz: 45, parada: 0.6, pixels: 320 * 240,
  };
  const FONE = /bluetooth|airpods|buds|headset|hands-?free|headphone|earphone|fone|jbl|\bbt\b/i;

  const ordenar = (a) => a.slice().sort((x, y) => x - y);
  const percentil = (a, p) => (a.length ? ordenar(a)[Math.min(a.length - 1, Math.floor(p * a.length))] : 0);
  const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const arred = (x, casas) => Math.round(x * 10 ** casas) / 10 ** casas;

  // rms e picos: um valor a cada passoMs durante a gravação (0 a 1); microfone = nome do microfone que o navegador dá
  function avaliarSom({ rms = [], picos = [], passoMs = 50, microfone = '' }) {
    const alertas = [];
    if (FONE.test(microfone)) alertas.push('fone');
    if (rms.length < 20) return { alertas, medidas: { somMedido: 0 } };
    const ruido = percentil(rms, 0.1);
    const limiar = Math.max(LIMITES.fala, ruido * 3);
    const comVoz = rms.map((r) => r > limiar);
    const vozes = rms.filter((r, i) => comVoz[i]);
    const fala = vozes.length / rms.length;
    const voz = percentil(vozes, 0.5);
    const estouro = vozes.length ? picos.filter((p, i) => comVoz[i] && p >= 0.99).length / vozes.length : 0;
    // sumiços curtos (até 200 ms) no meio da fala: a supressão de ruído "comendo" a voz, ou fone sem fio falhando
    let cortes = 0;
    for (let i = 1; i < comVoz.length; i++) {
      if (comVoz[i] || !comVoz[i - 1]) continue;
      let j = i;
      while (j < comVoz.length && !comVoz[j]) j++;
      if (j < comVoz.length && (j - i) * passoMs <= 200) cortes++;
      i = j;
    }
    const segundosFala = (vozes.length * passoMs) / 1000;
    const cortesPorSeg = segundosFala ? cortes / segundosFala : 0;
    const maior = Math.max(...rms);
    if (maior < LIMITES.mudo) alertas.unshift('mudo');
    else {
      const novos = [];
      if (fala < LIMITES.poucaFala) novos.push('pouca-fala');
      if (vozes.length && voz < LIMITES.vozBaixa) novos.push('voz-baixa');
      if (fala >= LIMITES.poucaFala && cortesPorSeg > LIMITES.cortes) novos.push('voz-cortando');
      if (ruido > LIMITES.barulho || (vozes.length && voz < ruido * LIMITES.vozSobreBarulho)) novos.push('barulho');
      if (estouro > LIMITES.estourado) novos.push('estourado');
      alertas.unshift(...novos);
    }
    return {
      alertas,
      medidas: {
        somMedido: 1, fala: arred(fala, 2), voz: arred(voz, 4), ruido: arred(ruido, 4), maior: arred(maior, 4),
        estouro: arred(estouro, 3), cortesPorSeg: arred(cortesPorSeg, 2),
      },
    };
  }

  // cada amostra (uma a cada meio segundo): brilho médio, do meio e das bordas (0 a 255) e a diferença para a anterior
  function avaliarImagem({ amostras = [], largura = 0, altura = 0 }) {
    const alertas = [];
    if (!amostras.length) return { alertas, medidas: { imagemMedida: 0 } };
    const brilho = media(amostras.map((a) => a.brilho));
    const meio = media(amostras.map((a) => a.meio));
    const borda = media(amostras.map((a) => a.borda));
    const difs = amostras.slice(1).map((a) => a.dif);
    const mexe = difs.length ? media(difs) : 99;
    if (difs.length >= 4 && mexe < LIMITES.parada) alertas.push('parada');
    if (brilho < LIMITES.escura) alertas.push('escura');
    else if (borda - meio > LIMITES.contraluz && borda > 120) alertas.push('contraluz');
    else if (brilho > LIMITES.clara) alertas.push('clara');
    if (largura && altura && largura * altura < LIMITES.pixels) alertas.push('baixa-qualidade');
    return {
      alertas,
      medidas: { imagemMedida: 1, brilho: Math.round(brilho), meio: Math.round(meio), borda: Math.round(borda), mexe: arred(mexe, 2), largura, altura },
    };
  }

  // o que a pessoa lê antes de enviar (um por tipo: o mais importante)
  const PARA_PESSOA = {
    mudo: 'Não captamos som. Confira se o microfone não está desligado ou sendo usado por outro aplicativo.',
    'pouca-fala': 'Captamos pouca fala. Fale durante o vídeo, lendo o texto da tela.',
    'voz-baixa': 'Sua voz ficou baixa. Fale mais perto do aparelho e um pouco mais alto.',
    'voz-cortando': 'Sua voz pode ter chegado cortando. Grave num lugar mais silencioso e, se usar fone sem fio, tente sem ele.',
    barulho: 'Há barulho no fundo. Procure um lugar mais silencioso.',
    estourado: 'O som ficou estourado. Fale um pouco mais longe do microfone.',
    fone: 'Parece que você está com fone sem fio, que pode abafar a voz. Se puder, use o microfone do próprio aparelho.',
    parada: 'A imagem ficou parada. Confira se a câmera não está sendo usada por outro aplicativo.',
    escura: 'A imagem ficou escura. Procure um lugar com mais luz, de frente para a luz.',
    contraluz: 'Há luz forte atrás de você. Fique de frente para a janela ou a lâmpada.',
    clara: 'A imagem ficou clara demais. Saia da luz direta.',
    'baixa-qualidade': 'A imagem chegou com pouca qualidade. Se puder, grave pelo celular.',
  };

  window.AnaliseCamera = { avaliarSom, avaliarImagem, PARA_PESSOA, LIMITES };
})();

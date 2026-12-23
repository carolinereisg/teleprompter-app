// Teste automático do programa (câmera e microfone simulados).
// Uso: xvfb-run node test/app.test.js
//   TP_TEST_AUDIO=arquivo.wav TP_EXPECT="palavra1,palavra2"  → também testa a transcrição de verdade
//   (com voz sintética, 40% das palavras-chave já indica que o motor funciona; voz humana acerta bem mais)
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execSync } = require('child_process');

const appDir = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-test-'));
const videos = path.join(work, 'Videos', 'Teleprompter');
let failures = 0;
const check = (ok, msg) => { console.log((ok ? 'OK   ' : 'FALHA ') + msg); if (!ok) failures++; };
const probe = f => { try { return execSync(`ffprobe -v error -show_entries format=duration:stream=codec_name,sample_rate,channels,bits_per_sample -of json "${f}"`).toString(); } catch (e) { return ''; } };

(async () => {
  const app = await electron.launch({
    executablePath: require('electron'),
    args: [appDir, '--no-sandbox'],
    env: { ...process.env, TP_FAKE_MEDIA: '1', HOME: work, XDG_CONFIG_HOME: path.join(work, 'config') }
  });
  const page = await app.firstWindow();
  const logs = [];
  page.on('pageerror', e => logs.push('ERRO NA PÁGINA: ' + e.message));
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1200);
  check(await page.evaluate(() => !!window.tpDesktop), 'programa carregou com acesso à pasta');
  check(await page.evaluate(() => self.crossOriginIsolated), 'isolamento ativo (transcrição pode usar vários núcleos)');
  if (await page.isChecked('#optCount')) await page.click('#optCount');

  async function record(label, seconds, pauseMid) {
    await page.click('#openStudio'); await page.waitForTimeout(1800);
    await page.click('#closePanel').catch(() => {});
    await page.click('#rec'); await page.waitForTimeout(300);
    await page.click('#mNormal');
    await page.waitForTimeout(seconds * 500);
    if (pauseMid) { await page.click('#pauseBtn'); await page.waitForTimeout(1000); await page.click('#pauseBtn'); }
    await page.waitForTimeout(seconds * 500);
    const meter = await page.$eval('#meterFill', e => parseFloat(e.style.width) || 0);
    check(meter > 0, `${label}: medidor de volume reage ao microfone (${meter.toFixed(0)}%)`);
    await page.click('#rec'); await page.waitForTimeout(2500);
    const toast = await page.textContent('#toast');
    await page.click('#backBtn'); await page.waitForTimeout(500);
    return toast;
  }

  // 1) Só áudio em WAV, com pausa
  await page.click('#modeChips button[data-v="audio"]');
  await page.click('#afChips button[data-v="wav"]');
  check(await page.isHidden('#camField'), 'modo só áudio esconde a escolha de câmera');
  let t = await record('WAV', 4, true);
  check(/Áudio salvo: Audio_.*\.wav/.test(t), 'WAV salvo: ' + t);
  let wav = fs.readdirSync(videos).find(f => f.endsWith('.wav'));
  const pw = wav ? JSON.parse(probe(path.join(videos, wav)) || '{}') : {};
  const ws = (pw.streams || [])[0] || {};
  const dur = parseFloat((pw.format || {}).duration || 0);
  check(ws.codec_name === 'pcm_s24le', `WAV em PCM 24-bit (${ws.codec_name}, ${ws.sample_rate} Hz, ${ws.channels} canal/is)`);
  check(dur > 2.5 && dur < 5, `duração do WAV sem o trecho pausado: ${dur.toFixed(2)} s`);

  // 2) Só áudio compacto
  await page.click('#afChips button[data-v="m4a"]');
  t = await record('Compacto', 3, false);
  const comp = fs.readdirSync(videos).find(f => /\.(m4a|webm)$/.test(f));
  check(!!comp, 'áudio compacto salvo: ' + t);
  if (comp) check(/opus|aac/.test(probe(path.join(videos, comp))), 'áudio compacto tem codec de áudio válido');

  // 3) Vídeo continua funcionando
  await page.click('#modeChips button[data-v="video"]');
  t = await record('Vídeo', 3, false);
  check(/Vídeo salvo: .*\.mp4/.test(t), 'vídeo salvo: ' + t);

  // 3b) Câmera de lado: vídeo girado 90° sai em pé
  await page.click('#rotChips button[data-v="90"]');
  t = await record('Vídeo girado', 3, false);
  const mp4s = fs.readdirSync(videos).filter(f => f.endsWith('.mp4')).sort();
  const rotFile = mp4s[mp4s.length - 1];
  const pr = JSON.parse(probe(path.join(videos, rotFile)) || '{}');
  const vs = (pr.streams || []).find(x => x.codec_name && /264|vp|av1/.test(x.codec_name)) || {};
  const dims = JSON.parse(execSync(`ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of json "${path.join(videos, rotFile)}"`).toString()).streams[0];
  check(dims.height > dims.width, `vídeo girado saiu em pé (${dims.width}×${dims.height})`);
  await page.click('#rotChips button[data-v="0"]');

  // 4) Transcrição
  const audio = process.env.TP_TEST_AUDIO || path.join(videos, wav);
  await page.click(`#tqChips button[data-v="${process.env.TP_TEST_Q || 'base'}"]`);
  await page.setInputFiles('#trFile', audio);
  let status = '';
  const t0 = Date.now();
  while (Date.now() - t0 < (process.env.TP_TEST_AUDIO ? 600000 : 60000)) {
    await page.waitForTimeout(2000);
    status = await page.textContent('#trStatus');
    if (/Pronto|Erro|Não consegui/.test(status)) break;
  }
  console.log('     transcrição → ' + status);
  if (process.env.TP_TEST_AUDIO) {
    const text = await page.inputValue('#trOut');
    console.log('     texto: ' + text);
    check(/plant|amanh|obrigad/i.test(text), 'transcrição simples não perde o que vem depois da pausa');
    const want = (process.env.TP_EXPECT || '').split(',').filter(Boolean);
    const hits = want.filter(w => text.toLowerCase().includes(w.toLowerCase()));
    check(/Pronto/.test(status) && hits.length >= Math.ceil(want.length * 0.4), `transcrição reconheceu ${hits.length}/${want.length} palavras-chave`);
    await page.click('#trSrt'); await page.waitForTimeout(800);
    const srt = fs.readdirSync(videos).find(f => f.endsWith('.srt'));
    check(!!srt && /-->/.test(fs.readFileSync(path.join(videos, srt), 'utf8')), 'legenda .srt salva');
  } else {
    check(/Pronto|Erro|precisa de internet/.test(status), 'transcrição leu o arquivo e respondeu (sem internet aqui, erro esperado no download)');
  }

  // 5) Transcrição SRT detalhada (4 palavras por trecho, tempo de cada palavra, pausas)
  if (process.env.TP_TEST_AUDIO) {
    await page.click('#trModeChips button[data-v="srt"]');
    await page.setInputFiles('#trFile', audio);
    const t1 = Date.now();
    while (Date.now() - t1 < 600000) {
      await page.waitForTimeout(2000);
      status = await page.textContent('#trStatus');
      if (/Pronto|Erro|Não consegui/.test(status)) break;
    }
    console.log('     detalhada → ' + status);
    const out = await page.inputValue('#trOut');
    console.log(out.split('\n').map(l => '     | ' + l).join('\n'));
    const cues = out.split('TEMPO DE CADA PALAVRA')[0].trim().split(/\n\n+/).map(b => b.split('\n').slice(2).join(' '));
    const maxWords = Math.max(0, ...cues.map(c => c.split(/\s+/).filter(w => w && w !== '[?]').length));
    check(/Pronto/.test(status) && /-->/.test(out), 'transcrição detalhada gerou SRT');
    check(maxWords <= 4, `nenhum trecho passa de 4 palavras (maior: ${maxWords})`);
    check(/TEMPO DE CADA PALAVRA\n\d+:\d\d\.\d\d \S+ \| /.test(out), 'lista com o tempo de cada palavra no formato 0:00.56 Palavra |');
    check(/\[PAUSA \d+,\d s\]/.test(out), 'pausas acima de meio segundo marcadas');
    console.log('     tempo por palavra: ' + (/aproximados/.test(status) ? 'APROXIMADO (modelo sem tempo por palavra)' : 'MEDIDO pelo modelo'));
  }

  console.log('Arquivos: ' + fs.readdirSync(videos).join(', '));
  if (logs.length) { console.log(logs.join('\n')); failures += logs.length; }
  await app.close();
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FALHA GERAL', e); process.exit(1); });

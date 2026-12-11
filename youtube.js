// Live op YouTube: de server maakt zelf beeld (youtube.png + titel) en stuurt de radio mee.
// Er hoeft geen pc aan te staan. Nodig: YT_STREAM_KEY (uit YouTube Studio) op de server.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { PassThrough } = require('stream');

const KEY = process.env.YT_STREAM_KEY || '';
const URL_BASE = process.env.YT_URL || 'rtmp://a.rtmp.youtube.com/live2';
const FONT = process.env.FONT_FILE || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

module.exports = function createYouTube({ ffmpeg, station, getTitle, onChange,
  dir = process.env.DATA_DIR || path.join(os.tmpdir(), 'kersfm-data') }) {
  const flag = path.join(dir, 'youtube-aan');
  // niet elke ffmpeg kan tekst tekenen; dan alleen het plaatje
  const canDraw = / drawtext /.test(spawnSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout || '');
  const textFile = path.join(dir, 'youtube-titel.txt');
  let wanted = false, proc = null, tap = null, retry = null, textTimer = null, error = '';

  const state = () => ({ type: 'youtube', ready: !!KEY, on: wanted, error });

  function writeTitle() {
    // eerst naar een tijdelijk bestand, zodat ffmpeg nooit een half bestand leest
    fs.writeFileSync(textFile + '.nieuw', String(getTitle()).slice(0, 60) || 'KersFM');
    fs.renameSync(textFile + '.nieuw', textFile);
  }

  function run() {
    if (!wanted) return;
    writeTitle();
    const filters = canDraw && fs.existsSync(FONT)
      ? ['-vf', `drawtext=fontfile=${FONT}:textfile=${textFile}:reload=1:expansion=none:fontsize=36:fontcolor=white:x=(w-text_w)/2:y=h-90`]
      : [];
    const child = proc = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error',
      '-re', '-loop', '1', '-framerate', '10', '-i', path.join(__dirname, 'youtube.png'),
      '-thread_queue_size', '1024', '-f', 'mp3', '-i', 'pipe:0',
      '-map', '0:v', '-map', '1:a', ...filters,
      '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-pix_fmt', 'yuv420p',
      '-r', '10', '-g', '20', '-b:v', '800k', '-maxrate', '800k', '-bufsize', '1600k',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-f', 'flv', URL_BASE.includes('://') ? `${URL_BASE}/${KEY}` : URL_BASE]);
    // de YouTube-stroom luistert mee, maar telt niet als luisteraar
    tap = new PassThrough();
    tap.writeHead = () => {};
    tap.hidden = true;
    tap.pipe(child.stdin);
    child.stdin.on('error', () => {});
    station.addListener(tap);
    child.stderr.on('data', d => console.error('YouTube:', d.toString().replaceAll(KEY, '***').trim()));
    child.on('error', () => {});
    const started = tap;
    child.on('close', () => {
      started.emit('close');
      if (proc !== child) return;
      proc = null;
      if (!wanted) return;
      error = 'Verbinding met YouTube viel weg, ik probeer het opnieuw. Klopt de streamsleutel?';
      onChange(state());
      retry = setTimeout(run, 10000);
    });
  }

  function start() {
    if (!KEY) return;
    if (wanted) return;
    wanted = true;
    error = '';
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(flag, ''); } catch {}
    textTimer = setInterval(writeTitle, 3000);
    textTimer.unref();
    run();
    onChange(state());
  }

  function stop() {
    wanted = false;
    error = '';
    clearTimeout(retry);
    clearInterval(textTimer);
    fs.rmSync(flag, { force: true });
    const old = proc;
    proc = null;
    tap?.emit('close');
    old?.kill('SIGKILL');
    onChange(state());
  }

  // na een herstart van de server gaat de uitzending vanzelf weer aan
  if (KEY && fs.existsSync(flag)) setTimeout(start, 3000);

  return { start, stop, state };
};

'use strict';
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const video = document.querySelector('video');
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const duration = () => clips.reduce((total, c) => total + c.end - c.start, 0);
const pretty = (t) => new Date(Math.max(0, t) * 1000).toISOString().slice(t >= 3600 ? 11 : 14, 22);
const el = (tag, cls = '', text = '') => {
  const item = document.createElement(tag);
  item.className = cls;
  item.textContent = text;
  return item;
};
function icon(button, name) {
  button.querySelector('svg')?.remove();
  button.insertAdjacentHTML(
    'afterbegin',
    '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">' +
      icons[name] +
      '</svg>',
  );
}
all('[data-icon]').forEach((item) => icon(item, item.dataset.icon));
let file,
  clips = [],
  cues = [],
  regions = [],
  levels,
  selected = -1,
  playing = 0,
  historyBack = [],
  historyNext = [],
  toastTimer;
function notice(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5500);
}
function requireVideo() {
  if (file) return true;
  notice('Import a video or open the demo first.');
  return false;
}
let job;
async function run(title, action) {
  if (job) return;
  video.pause();
  job = new AbortController();
  $('task').textContent = title;
  progress('Preparing…');
  $('busy').showModal();
  try {
    await action(job.signal);
  } catch (error) {
    if (error.name !== 'AbortError') {
      console.error(error);
      notice(error.message || String(error));
    }
  } finally {
    $('busy').close();
    job = null;
  }
}
function progress(message, value) {
  $('status').textContent = message;
  const bar = document.querySelector('progress');
  if (value == null) bar.removeAttribute('value');
  else bar.value = value;
}
$('cancel').onclick = () => {
  job?.abort();
  progress('Stopping…');
};
$('busy').oncancel = (e) => {
  e.preventDefault();
  $('cancel').click();
};
$('keys').onclick = () => $('help').showModal();
$('rename').onclick = () => $('project').select();
all('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
all('[data-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      all('[data-tab]').forEach((other) => other.classList.toggle('active', other === b));
      all('section').forEach((panel) => (panel.hidden = panel.id !== b.dataset.tab));
      document.querySelector('aside').scrollTop = 0;
    }),
);
function range(r) {
  r.style.setProperty('--fill', (100 * (r.value - r.min)) / (r.max - r.min) + '%');
  const label = $(r.id + 'Value');
  if (label) label.textContent = r.value + { db: ' dB', gap: ' s', pad: ' s', size: '%' }[r.id];
}
all('input[type=range]').forEach((r) => {
  range(r);
  r.addEventListener('input', () => range(r));
});
function resize() {
  const box = $('stage').getBoundingClientRect();
  const ratio = file ? video.videoWidth / video.videoHeight : 16 / 9;
  const w = Math.min(box.width, box.height * ratio) * (file ? Number($('zoom').value) : 1);
  $('frame').style.width = w + 'px';
  $('frame').style.height = w / ratio + 'px';
}
new ResizeObserver(resize).observe($('stage'));
$('zoom').onchange = resize;
$('full').onclick = async () =>
  document.fullscreenElement ? document.exitFullscreen() : $('stage').requestFullscreen();
function remember() {
  historyBack.push(structuredClone({ clips, cues }));
  if (historyBack.length > 50) historyBack.shift();
  historyNext = [];
  updateButtons();
}
function restore(from, to) {
  if (!from.length) return;
  to.push(structuredClone({ clips, cues }));
  ({ clips, cues } = from.pop());
  refresh();
}
$('undo').onclick = () => restore(historyBack, historyNext);
$('redo').onclick = () => restore(historyNext, historyBack);
function updateButtons() {
  $('undo').disabled = !historyBack.length;
  $('redo').disabled = !historyNext.length;
  $('remove').disabled = selected < 0 || clips.length < 2;
}
function refresh() {
  video.pause();
  selected = -1;
  regions = [];
  $('results').hidden = true;
  updateButtons();
  renderCues();
  timeline();
  seek(0);
}
async function load(input, demo = false) {
  if (!input || job) return;
  await run('Opening video', async (signal) => {
    const source = demo
      ? new File([await (await fetch('sunset.mp4', { signal })).blob()], 'Sunset.mp4')
      : input;
    const url = URL.createObjectURL(source);
    const test = document.createElement('video');
    try {
      await new Promise((resolve, reject) => {
        test.onloadedmetadata = resolve;
        test.onerror = () =>
          reject(new Error('Chrome could not open this video. Try H.264 MP4 or WebM.'));
        signal.onabort = () => reject(signal.reason);
        test.preload = 'metadata';
        test.src = url;
      });
      if (!test.videoWidth || !Number.isFinite(test.duration) || test.duration <= 0)
        throw Error('A playable video with a valid duration is required.');
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    if (
      file &&
      (historyBack.length || cues.length || clips.length > 1) &&
      !confirm('Replace this project and discard its edits?')
    ) {
      URL.revokeObjectURL(url);
      return;
    }
    URL.revokeObjectURL(video.src);
    file = source;
    clips = [{ start: 0, end: test.duration }];
    levels = null;
    historyBack = [];
    historyNext = [];
    cues = demo
      ? [
          { start: 0, end: 3.18, text: 'As the sun goes down, the mountains turn to gold.' },
          { start: 5.7, end: 8.35, text: 'For a few moments, the world stands still.' },
          { start: 10.44, end: 11.95, text: 'And then the stars come out.' },
        ]
      : [];
    $('project').value = file.name.replace(/\.[^.]*$/, '');
    $('details').textContent = test.videoWidth + ' × ' + test.videoHeight;
    $('zoom').value = '1';
    $('frame').classList.add('loaded');
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(Error('Video decoding failed.'));
      video.src = url;
    });
    video.playbackRate = parseFloat($('speed').value);
    test.removeAttribute('src');
    test.load();
    $('overlay').width = video.videoWidth;
    $('overlay').height = video.videoHeight;
    setScale(1);
    resize();
    refresh();
  });
}
all('[data-open]').forEach((b) => (b.onclick = () => $('file').click()));
$('file').onchange = (e) => {
  load(e.target.files[0]);
  e.target.value = '';
};
$('demo').onclick = () => load(true, true);
window.ondragover = (e) => {
  e.preventDefault();
  document.body.classList.add('drop');
};
window.ondragleave = () => document.body.classList.remove('drop');
window.ondrop = (e) => {
  e.preventDefault();
  window.ondragleave();
  load(e.dataTransfer.files[0]);
};
function at(time) {
  let offset = 0;
  for (let i = 0; i < clips.length; i++) {
    const { start, end } = clips[i];
    if (time < offset + end - start || i === clips.length - 1)
      return { index: i, source: clamp(start + time - offset, start, end) };
    offset += end - start;
  }
}
function current() {
  if (!file) return 0;
  const c = clips[playing];
  return (
    clips.slice(0, playing).reduce((n, s) => n + s.end - s.start, 0) +
    clamp(video.currentTime, c.start, c.end) -
    c.start
  );
}
function seek(t) {
  if (!file) return;
  const position = at(t);
  playing = position.index;
  video.currentTime = position.source;
  updateTime();
}
function toggle() {
  if (!requireVideo()) return;
  if (!video.paused) return video.pause();
  if (current() >= duration() - 0.02) seek(0);
  video.play().catch((e) => notice(e.message));
}
$('frame').onclick = () => {
  if (file) toggle();
};
$('play').onclick = toggle;
$('start').onclick = () => seek(0);
$('end').onclick = () => {
  video.pause();
  seek(duration());
};
$('speed').onchange = (e) => (video.playbackRate = parseFloat(e.target.value));
$('mute').onclick = () => {
  video.muted = !video.muted;
  icon($('mute'), video.muted ? 'volume-x' : 'volume-2');
};
let animation;
function tick() {
  if (video.paused) return;
  if (!video.seeking && video.currentTime >= clips[playing].end) {
    if (playing + 1 < clips.length) video.currentTime = clips[++playing].start;
    else return $('end').click();
  }
  updateTime();
  animation = requestAnimationFrame(tick);
}
video.onplay = () => {
  icon($('play'), 'pause');
  cancelAnimationFrame(animation);
  tick();
};
video.onpause = () => {
  icon($('play'), 'play');
  updateTime();
};
video.onseeked = () => updateTime();
function updateTime() {
  const t = current();
  $('now').textContent = pretty(t);
  const x = (t / (duration() || 1)) * ($('timeline').clientWidth - 10) + 5;
  $('head').style.left = x + 'px';
  const scroll = $('scroll');
  if (!video.paused && (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth))
    scroll.scrollLeft = x - 20;
  if (file && typeof previewCaption === 'function') previewCaption();
}
$('split').onclick = () => {
  if (!requireVideo()) return;
  const t = current(),
    { source, index } = at(t),
    c = clips[index];
  if (Math.min(source - c.start, c.end - source) < 0.05)
    return notice('Move the playhead inside a clip to split it.');
  remember();
  clips.splice(index, 1, { start: c.start, end: source }, { start: source, end: c.end });
  refresh();
  seek(t);
};
$('remove').onclick = () => {
  if (selected < 0 || clips.length < 2) return;
  const t = current();
  remember();
  clips.splice(selected, 1);
  refresh();
  seek(Math.min(t, duration()));
};
function projectIntervals(items) {
  const result = [];
  let offset = 0;
  for (const clip of clips) {
    for (const item of items) {
      const start = Math.max(clip.start, item.start),
        end = Math.min(clip.end, item.end);
      if (end > start)
        result.push({ ...item, start: start - clip.start + offset, end: end - clip.start + offset });
    }
    offset += clip.end - clip.start;
  }
  return result.sort((a, b) => a.start - b.start);
}
function block(parent, cls, start, end, text) {
  const b = el('div', cls, text);
  b.style.left = (start / duration()) * 100 + '%';
  b.style.width = ((end - start) / duration()) * 100 + '%';
  $(parent).append(b);
  return b;
}
function timeline() {
  $('total').textContent = pretty(duration());
  ticks();
  if (!file) return;
  $('clips').replaceChildren();
  $('subtrack').replaceChildren();
  let offset = 0;
  clips.forEach((c, i) => {
    const length = c.end - c.start;
    const b = block('clips', 'clip', offset, offset + length, file.name);
    b.classList.toggle('selected', selected === i);
    b.onclick = () => {
      selected = i;
      all('.clip').forEach((clip, n) => clip.classList.toggle('selected', n === i));
      updateButtons();
    };
    if (levels) {
      const wave = el('canvas');
      wave.width = Math.min(4096, Math.max(1, Math.round((2000 * length) / duration())));
      wave.height = 60;
      const ctx = wave.getContext('2d');
      ctx.fillStyle = '#84ddbb';
      for (let x = 0; x < wave.width; x += 3) {
        const start = Math.floor((c.start + (length * x) / wave.width) * 50);
        const end = Math.ceil((c.start + (length * (x + 3)) / wave.width) * 50);
        let peak = 0;
        for (let j = start; j < Math.min(end, levels.length); j++) peak = Math.max(peak, levels[j]);
        const h = 1 + Math.min(59, peak * 240);
        ctx.fillRect(x, 30 - h / 2, 2, h);
      }
      b.append(wave);
    }
    offset += length;
  });
  for (const r of projectIntervals(regions.filter((r) => r.enabled)))
    block('clips', 'cut', r.start, r.end);
  for (const cue of projectIntervals(cues))
    block('subtrack', 'caption', cue.start, cue.end, cue.text).onclick = () => {
      document.querySelector('[data-tab=captions]').click();
    };
  updateTime();
}
function ticks() {
  const canvas = $('ticks');
  const width = $('scroll').clientWidth;
  canvas.width = width;
  canvas.height = 30;
  const ctx = canvas.getContext('2d');
  const span = duration() || 60,
    pixels = ($('timeline').clientWidth - 10) / span;
  const step =
    [
      0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600, 7200, 14400, 86400,
    ].find((n) => n * pixels >= 80) || 86400;
  ctx.fillStyle = '#9598a3';
  ctx.font = '11px Consolas, monospace';
  const left = $('scroll').scrollLeft;
  const first = Math.floor(left / (step * pixels));
  for (let n = first; n * step <= span && n * step * pixels - left <= width; n++) {
    const x = n * step * pixels - left;
    ctx.fillText(pretty(n * step).slice(0, step < 1 ? undefined : -3), x + 7, 19);
    for (let k = 1; k < 5; k++) ctx.fillRect(x + (k * step * pixels) / 5, 22, 1, 5);
  }
}
$('scroll').onscroll = ticks;
new ResizeObserver(() => {
  ticks();
  updateTime();
}).observe($('scroll'));
$('timeline').onpointerdown = (e) => {
  if (!file) return;
  const rect = $('timeline').getBoundingClientRect();
  const move = (event) =>
    seek(clamp((event.clientX - rect.left - 5) / (rect.width - 10), 0, 1) * duration());
  move(e);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
    once: true,
  });
};
function setScale(n) {
  $('scale').value = n;
  range($('scale'));
  $('timeline').style.width = $('scale').value * 100 + '%';
  $('scroll').scrollLeft =
    (current() / (duration() || 1)) * $('timeline').clientWidth - $('scroll').clientWidth / 2;
  timeline();
}
$('scale').oninput = (e) => setScale(e.target.value);
$('less').onclick = () => setScale(Number($('scale').value) - 1);
$('more').onclick = () => setScale(Number($('scale').value) + 1);
$('fit').onclick = () => setScale(1);
document.onkeydown = (e) => {
  if (e.target.matches('input,textarea,select') || document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey && !['z', 'y'].includes(key)) return;
  const action = e.ctrlKey
    ? { z: 'undo', y: 'redo' }[key]
    : { ' ': 'play', s: 'split', delete: 'remove' }[key];
  if (action) {
    e.preventDefault();
    $(action).click();
  }
  if (key === 'arrowleft' || key === 'arrowright') {
    e.preventDefault();
    seek(current() + (key === 'arrowleft' ? -5 : 5));
  }
};

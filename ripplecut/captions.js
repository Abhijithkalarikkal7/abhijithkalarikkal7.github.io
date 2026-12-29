'use strict';
const languages =
  'en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su'.split(
    ' ',
  );
const names = new Intl.DisplayNames('en', { type: 'language' });
languages
  .map((code) => [names.of(code), code])
  .sort()
  .forEach(([name, code]) => $('language').add(new Option(name, code)));
function refreshFonts(list) {
  $('fonts').replaceChildren(...[...new Set(list)].sort().map((f) => new Option(f, f)));
}
refreshFonts([
  'Arial',
  'Impact',
  'Calibri',
  'Georgia',
  'Segoe UI',
  'Nirmala UI',
  'Verdana',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Courier New',
]);
$('system').onclick = async () => {
  try {
    if (!window.queryLocalFonts) throw Error('Type an installed font name in the font field.');
    const fonts = await window.queryLocalFonts();
    if (!fonts.length) throw Error('Font permission is required. You can also type a font name.');
    refreshFonts(fonts.map((f) => f.family));
    $('font').select();
    if (navigator.userActivation.isActive) $('font').showPicker?.();
    notice($('fonts').options.length + ' font families loaded. Clear the field to browse.');
  } catch (error) {
    notice(error.message);
  }
};
function drawText(ctx, text) {
  if (!text) return;
  const { width, height } = ctx.canvas;
  const max = width * 0.88;
  let size = Math.round((height * Number($('size').value)) / 100),
    lines;
  const font = JSON.stringify($('font').value || 'Arial');
  ctx.save();
  do {
    ctx.font = ($('bold').checked ? 'bold ' : '') + size + 'px ' + font + ', sans-serif';
    lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const part of paragraph.split(/(\s+)/)) {
        if (line && ctx.measureText(line + part).width > max) {
          lines.push(line.trim());
          line = '';
        }
        if (ctx.measureText(part).width > max) {
          for (const { segment } of new Intl.Segmenter().segment(part)) {
            if (line && ctx.measureText(line + segment).width > max) {
              lines.push(line);
              line = '';
            }
            line += segment;
          }
        } else line += part;
      }
      if (line.trim()) lines.push(line.trim());
    }
    if (lines.length * size * 1.35 < height * 0.8 || size <= 8) break;
    size = Math.floor(size * 0.88);
  } while (size > 0);
  const step = size * 1.35;
  const top = {
    Bottom: height * 0.91 - step * lines.length,
    Middle: (height - step * lines.length) / 2,
    Top: height * 0.09,
  }[$('position').value];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const y = top + i * step,
      w = Math.min(width, ctx.measureText(line).width + size * 0.72);
    if ($('back').checked) {
      ctx.fillStyle = 'rgba(0,0,0,.75)';
      ctx.beginPath();
      ctx.roundRect((width - w) / 2, y, w, step, size * 0.15);
      ctx.fill();
    }
    ctx.fillStyle = $('color').value;
    ctx.shadowColor = '#000b';
    ctx.shadowBlur = size * 0.08;
    ctx.shadowOffsetY = size * 0.04;
    ctx.fillText(line, width / 2, y + step * 0.5, max);
    ctx.shadowColor = 'transparent';
  });
  ctx.restore();
}
function textAt(t) {
  return cues
    .filter((c) => c.start <= t && c.end > t)
    .map((c) => c.text)
    .join('\n');
}
let lastCaption;
function previewCaption(force = false) {
  const text = file ? textAt(video.currentTime) : '';
  if (force || lastCaption !== text) {
    lastCaption = text;
    const ctx = $('overlay').getContext('2d');
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    drawText(ctx, text);
  }
}
function stylePreview() {
  const ctx = $('sample').getContext('2d');
  ctx.drawImage($('art'), 0, 0, 640, 300);
  drawText(ctx, cues[0]?.text || 'Your captions here');
  previewCaption(true);
}
$('style').oninput = stylePreview;
stylePreview();
function renderCues() {
  stylePreview();
  $('cues').replaceChildren();
  for (const cue of cues) {
    const box = el('div', 'cue'),
      row = el('div', 'row');
    const jump = el('button');
    jump.title = 'Go to caption';
    icon(jump, 'play');
    jump.onclick = () => {
      const first = projectIntervals([cue])[0];
      if (first) seek(first.start + 0.001);
      else notice('This caption was cut from the timeline.');
    };
    row.append(jump);
    for (const field of ['start', 'end']) {
      const input = el('input');
      input.type = 'number';
      input.step = '.01';
      input.min = 0;
      input.title = field + ' in seconds';
      input.value = Number(cue[field].toFixed(3));
      input.onchange = () => {
        const time = input.valueAsNumber;
        if (!(
          time >= 0 &&
          time <= video.duration &&
          (field === 'start' ? time < cue.end : time > cue.start)
        )) {
          input.value = cue[field];
          return notice('Use a valid start and end within the video.');
        }
        remember();
        cue[field] = time;
        timeline();
      };
      row.append(input);
    }
    const remove = el('button');
    remove.title = 'Delete caption';
    icon(remove, 'x');
    remove.onclick = () => {
      remember();
      cues.splice(cues.indexOf(cue), 1);
      renderCues();
      timeline();
    };
    row.append(remove);
    const edit = el('textarea');
    edit.value = cue.text;
    edit.dir = 'auto';
    edit.placeholder = 'Caption text';
    let changed = false;
    edit.oninput = () => {
      if (!changed) remember();
      changed = true;
      cue.text = edit.value;
      stylePreview();
      timeline();
    };
    edit.onblur = () => (changed = false);
    box.append(row, edit);
    $('cues').append(box);
  }
}
$('add').onclick = () => {
  if (!requireVideo()) return;
  const start = video.currentTime;
  if (start >= video.duration - 0.01) return notice('Move the playhead before the end.');
  remember();
  cues.push({ start, end: Math.min(start + 2, video.duration), text: '' });
  renderCues();
  timeline();
  $('cues').lastChild.querySelector('textarea').focus();
};
$('importSubs').onclick = () => {
  if (requireVideo()) $('subs').click();
};
$('subs').onchange = async (e) => {
  const chosen = e.target.files[0];
  e.target.value = '';
  if (!chosen) return;
  const raw = await chosen.text();
  const seconds = (s) =>
    s
      .replace(',', '.')
      .split(':')
      .reduce((total, n) => total * 60 + Number(n), 0);
  const parsed = [];
  for (const blockText of raw.trim().split(/\r?\n\s*\r?\n/)) {
    const lines = blockText.split(/\r?\n/);
    const index = lines.findIndex((l) => l.includes('-->'));
    const times = lines[index]?.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
    if (!times) continue;
    const start = seconds(times[1]),
      end = Math.min(seconds(times[2]), video.duration);
    const text = lines
      .slice(index + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (start >= 0 && end > start && text) parsed.push({ start, end, text });
  }
  if (!parsed.length) return notice('No valid cues within the video duration.');
  remember();
  cues = parsed;
  renderCues();
  timeline();
};
function saveBlob(blob, name) {
  const a = el('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function projectName() {
  return (
    $('project')
      .value.trim()
      .replace(/[\\/:*?"<>|]/g, '-') || 'Ripplecut'
  );
}
for (const format of ['srt', 'vtt']) {
  $(format).onclick = () => {
    const list = projectIntervals(cues).filter((c) => c.text.trim());
    if (!list.length) return notice('Add captions to the timeline first.');
    const vtt = format === 'vtt';
    const stamp = (t) =>
      new Date(Math.round(t * 1000))
        .toISOString()
        .slice(11, 23)
        .replace('.', vtt ? '.' : ',');
    let text = vtt ? 'WEBVTT\n\n' : '';
    list.forEach(
      (c, i) =>
        (text += i + 1 + '\n' + stamp(c.start) + ' --> ' + stamp(c.end) + '\n' + c.text + '\n\n'),
    );
    saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), projectName() + '.' + format);
  };
}

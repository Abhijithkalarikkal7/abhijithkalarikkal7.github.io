'use strict';
async function mediaInput(action) {
  const m =
    await import('https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs');
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const audio = await input.getPrimaryAudioTrack();
    if (audio && !(await audio.canDecode())) throw Error('Chrome cannot decode the audio in this file.');
    const origin = Math.max(0, await input.getFirstTimestamp());
    await action(m, input, audio, origin);
  } finally {
    input.dispose();
  }
}
async function scan(signal) {
  if (levels) return;
  await mediaInput(async (m, input, audio, origin) => {
    if (!audio) throw Error('This video has no audio track.');
    const bins = new Float32Array(Math.ceil(video.duration * 50));
    const sink = new m.AudioBufferSink(audio);
    let prev = -1;
    for await (const { timestamp, buffer } of sink.buffers()) {
      signal.throwIfAborted();
      const time = timestamp - origin;
      const channelCount = buffer.numberOfChannels;
      for (let channel = 0; channel < channelCount; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
          const bin = Math.floor((time + i / buffer.sampleRate) * 50);
          if (bin >= 0 && bin < bins.length)
            bins[bin] += (data[i] * data[i] * 50) / (buffer.sampleRate * channelCount);
        }
      }
      if (Math.floor(time) !== prev) {
        prev = Math.floor(time);
        progress(
          'Scanning audio · ' + pretty(time) + ' / ' + pretty(video.duration),
          time / video.duration,
        );
      }
    }
    levels = bins.map(Math.sqrt);
  });
}
function detect() {
  const threshold = 10 ** (Number($('db').value) / 20),
    gap = Number($('gap').value),
    pad = Number($('pad').value);
  regions = [];
  for (const clip of clips) {
    let begin = null;
    const endIndex = Math.ceil(clip.end * 50);
    for (let i = Math.floor(clip.start * 50); i <= endIndex; i++) {
      const quiet = i < endIndex && levels[i] < threshold;
      if (quiet && begin === null) begin = Math.max(clip.start, i / 50);
      if (!quiet && begin !== null) {
        const finish = Math.min(clip.end, i / 50);
        const start = begin + (begin === clip.start ? 0 : pad),
          end = finish - (finish === clip.end ? 0 : pad);
        if (finish - begin >= gap - 0.00001 && end - start > 0.01)
          regions.push({ start, end, enabled: true });
        begin = null;
      }
    }
  }
  $('results').hidden = false;
  $('regions').replaceChildren();
  regions.forEach((r) => {
    const label = el('label');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = true;
    check.onchange = () => {
      r.enabled = check.checked;
      stats();
    };
    const jump = el('button', '', pretty(r.start) + ' – ' + pretty(r.end));
    jump.onclick = (e) => {
      e.preventDefault();
      seek(projectIntervals([r])[0].start);
    };
    label.append(check, jump);
    $('regions').append(label);
  });
  stats();
}
function stats() {
  const cuts = regions.filter((r) => r.enabled);
  const amount = cuts.reduce((n, r) => n + r.end - r.start, 0);
  $('stats').textContent = regions.length
    ? cuts.length + ' selected · ' + amount.toFixed(2) + ' s to remove'
    : 'No gaps found. Try a shorter minimum silence.';
  $('apply').hidden = !regions.length;
  $('apply').disabled = !cuts.length || duration() - amount < 0.05;
  $('apply').textContent =
    duration() - amount < 0.05 ? 'Keep at least one segment' : 'Remove selected silence';
  timeline();
}
$('analyze').onclick = () => {
  if (requireVideo())
    run('Detecting silence', async (signal) => {
      await scan(signal);
      signal.throwIfAborted();
      detect();
      $('apply').scrollIntoView({ block: 'nearest' });
    });
};
$('apply').onclick = () => {
  const kept = [];
  const cuts = regions.filter((r) => r.enabled);
  for (const clip of clips) {
    let start = clip.start;
    for (const r of cuts) {
      if (r.start < start || r.end > clip.end) continue;
      if (r.start - start > 0.00001) kept.push({ start, end: r.start });
      start = r.end;
    }
    if (clip.end - start > 0.00001) kept.push({ start, end: clip.end });
  }
  if (!kept.length) return;
  remember();
  clips = kept;
  refresh();
  notice('Silence removed. Play to review the edit.');
};
function resetDetection() {
  regions = [];
  $('results').hidden = true;
  timeline();
}
const sliders = ['db', 'gap', 'pad'];
sliders.forEach(
  (id) =>
    ($(id).oninput = () => {
      all('.segments button').forEach((b) => b.classList.remove('active'));
      resetDetection();
    }),
);
const presets = [
  [-43, 0.85, 0.2],
  [-35, 0.5, 0.1],
  [-28, 0.3, 0.05],
];
all('.segments button').forEach(
  (button, i) =>
    (button.onclick = () => {
      all('.segments button').forEach((b) => b.classList.toggle('active', b === button));
      sliders.forEach((id, index) => {
        $(id).value = presets[i][index];
        range($(id));
      });
      resetDetection();
    }),
);
$('reset').onclick = () => all('.segments button')[1].click();

// Build bounded PCM blocks in source time, filling timestamp gaps with silence.
async function* audioBlocks(sink, spans, origin, rate, channels, seconds, signal) {
  let written = 0,
    elapsed = 0;
  for (const span of spans) {
    elapsed += span.end - span.start;
    const length = Math.round(elapsed * rate) - written;
    let offset = 0;
    const allocate = () =>
      new AudioBuffer({
        sampleRate: rate,
        numberOfChannels: channels,
        length: Math.min(rate * seconds, length - offset),
      });
    if (length <= 0) continue;
    let block = allocate();
    for await (const { timestamp, buffer } of sink.buffers(origin + span.start, origin + span.end)) {
      signal.throwIfAborted();
      const start = Math.round((timestamp - origin - span.start) * rate);
      while (block && start >= offset + block.length) {
        yield block;
        offset += block.length;
        block = offset < length ? allocate() : null;
      }
      let pos = Math.max(start, offset);
      while (block && pos < Math.min(length, start + buffer.length)) {
        const end = Math.min(offset + block.length, start + buffer.length);
        for (let i = 0; i < channels; i++) {
          const channel = buffer.getChannelData(Math.min(i, buffer.numberOfChannels - 1));
          block.copyToChannel(channel.subarray(pos - start, end - start), i, pos - offset);
        }
        pos = end;
        if (pos === offset + block.length) {
          yield block;
          offset = pos;
          block = offset < length ? allocate() : null;
        }
      }
      if (!block) break;
    }
    while (block) {
      signal.throwIfAborted();
      yield block;
      offset += block.length;
      block = offset < length ? allocate() : null;
    }
    written += length;
  }
}
$('generate').onclick = () => {
  if (!requireVideo()) return;
  run('Generating captions', (signal) =>
    mediaInput(async (m, input, audio, origin) => {
      if (!audio) throw Error('This video has no audio track.');
      const worker = new Worker('whisper.js', { type: 'module' });
      const send = (data) =>
        new Promise((resolve, reject) => {
          signal.throwIfAborted();
          signal.onabort = () => reject(signal.reason);
          worker.onerror = (e) => reject(Error(e.message || 'Unable to start transcription.'));
          worker.onmessage = (e) => {
            if (e.data.error) reject(Error(e.data.error));
            else if (e.data.status) progress(e.data.status);
            else resolve(e.data);
          };
          worker.postMessage(data, data.audio ? [data.audio.buffer] : []);
        });
      try {
        progress('Loading multilingual Whisper…');
        await send({});
        const rate = await audio.getSampleRate();
        const spans = [{ start: 0, end: video.duration }];
        const list = [];
        let time = 0;
        for await (const block of audioBlocks(
          new m.AudioBufferSink(audio),
          spans,
          origin,
          rate,
          Math.min(2, await audio.getNumberOfChannels()),
          25,
          signal,
        )) {
          progress(
            'Transcribing · ' + pretty(time) + ' / ' + pretty(video.duration),
            time / video.duration,
          );
          const context = new OfflineAudioContext(1, Math.ceil(block.duration * 16000), 16000);
          const source = context.createBufferSource();
          source.buffer = block;
          source.connect(context.destination);
          source.start();
          const samples = (await context.startRendering()).getChannelData(0);
          if (samples.some((s) => Math.abs(s) > 0.003)) {
            const { chunks } = await send({ audio: samples, language: $('language').value });
            for (const { timestamp, text } of chunks) {
              const start = time + (timestamp[0] ?? 0),
                end = Math.min(
                  video.duration,
                  time + Math.min(block.duration, timestamp[1] ?? block.duration),
                );
              if (end > start && text.trim()) list.push({ start, end, text: text.trim() });
            }
          }
          time += block.duration;
        }
        signal.throwIfAborted();
        if (!list.length) throw Error('No speech recognized. Try choosing the spoken language.');
        remember();
        cues = list;
        renderCues();
        timeline();
      } finally {
        worker.terminate();
      }
    }),
  );
};
function dimensions() {
  const w = video.videoWidth,
    h = video.videoHeight;
  const limit = Number($('resolution').value) || 2160;
  if ($('resolution').value !== '0' && Math.abs(Math.max(w, h) / Math.min(w, h) - 16 / 9) < 0.002) {
    const long = Math.round((limit * 8) / 9) * 2;
    return w > h ? { width: long, height: limit } : { width: limit, height: long };
  }
  const scale = Math.min(
    limit / Math.min(w, h),
    Math.round((limit * 16) / 9) / Math.max(w, h),
    $('resolution').value === '0' ? 1 : Infinity,
  );
  const even = (n) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(w), height: even(h) };
}
function summary() {
  const { width, height } = dimensions();
  $('summary').textContent =
    width + ' × ' + height + ' · ' + pretty(duration()) + ' · ' + $('fps').value + ' fps';
}
$('export').onclick = () => {
  if (requireVideo()) {
    summary();
    $('settings').showModal();
  }
};
$('settings').onchange = summary;
$('render').onclick = async () => {
  const mp4 = $('format').value === 'MP4';
  const ext = mp4 ? 'mp4' : 'webm';
  const name = projectName() + '-edit.' + ext;
  let handle;
  try {
    if (window.showSaveFilePicker) {
      handle = await showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'Video', accept: { ['video/' + ext]: ['.' + ext] } }],
      });
      if (
        handle.name === file.name &&
        !confirm('The output has the same name as your source. Save to this location?')
      )
        return;
    }
  } catch (e) {
    $('settings').close();
    if (e.name !== 'AbortError') notice(e.message);
    return;
  }
  $('settings').close();
  await run('Exporting video', (signal) =>
    mediaInput(async (m, input, audio, origin) => {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode()))
        throw Error('This video codec cannot be decoded by your browser.');
      const { width, height } = dimensions(),
        fps = Number($('fps').value);
      const codec = mp4 ? 'avc' : 'vp9',
        audioCodec = mp4 ? 'aac' : 'opus';
      const bitrate = Math.round(clamp(width * height * fps * 0.115, 2000000, 65000000));
      const rate = audio ? await audio.getSampleRate() : 0,
        channels = audio ? Math.min(2, await audio.getNumberOfChannels()) : 0;
      if (!(await m.canEncodeVideo(codec, { width, height, bitrate, frameRate: fps })))
        throw Error(
          'Video encoding unavailable for these settings. Try another format or lower resolution.',
        );
      if (
        audio &&
        !(await m.canEncodeAudio(audioCodec, {
          sampleRate: rate,
          numberOfChannels: channels,
          bitrate: 160000,
        }))
      )
        throw Error('Audio encoder unavailable. Try the other export format.');
      if (!handle && (duration() * bitrate) / 8 > 400e6)
        throw Error('For large exports open the site in desktop Chrome with file saving enabled.');
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      const sink = new m.CanvasSink(track, { width, height, fit: 'contain', poolSize: 2 });
      const stream = handle ? await handle.createWritable() : null;
      let output;
      try {
        const target = stream
          ? new m.StreamTarget(new WritableStream({ write: (chunk) => stream.write(chunk) }), {
              chunked: true,
              chunkSize: 4194304,
            })
          : new m.BufferTarget();
        output = new m.Output({
          format: mp4 ? new m.Mp4OutputFormat({ fastStart: false }) : new m.WebMOutputFormat(),
          target,
        });
        const pictures = new m.CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 });
        output.addVideoTrack(pictures, { frameRate: fps });
        const sound = audio ? new m.AudioBufferSource({ codec: audioCodec, bitrate: 160000 }) : null;
        if (sound) output.addAudioTrack(sound);
        await output.start();
        const total = duration(),
          frames = Math.ceil(total * fps);
        function* timestamps() {
          let index = 0,
            offset = 0;
          for (let i = 0; i < frames; i++) {
            const t = i / fps;
            while (index < clips.length - 1 && t >= offset + clips[index].end - clips[index].start) {
              offset += clips[index].end - clips[index].start;
              index++;
            }
            yield t - offset + clips[index].start + origin;
          }
        }
        async function writeVideo() {
          let i = 0;
          const captions = $('burn').checked ? projectIntervals(cues) : [];
          let next = 0,
            active = [];
          for await (const frame of sink.canvasesAtTimestamps(timestamps())) {
            signal.throwIfAborted();
            const time = i / fps;
            ctx.fillStyle = 'black';
            ctx.fillRect(0, 0, width, height);
            if (frame) ctx.drawImage(frame.canvas, 0, 0, width, height);
            while (next < captions.length && captions[next].start <= time) active.push(captions[next++]);
            if (active.length) {
              active = active.filter((c) => c.end > time);
              drawText(ctx, active.map((c) => c.text).join('\n'));
            }
            await pictures.add(time, Math.min(1 / fps, total - time));
            if (++i % 10 === 0)
              progress(
                'Rendering ' + width + ' × ' + height + ' · ' + Math.round((i / frames) * 100) + '%',
                i / frames,
              );
          }
          pictures.close();
        }
        async function writeAudio() {
          if (!audio) return;
          for await (const block of audioBlocks(
            new m.AudioBufferSink(audio),
            clips,
            origin,
            rate,
            channels,
            0.25,
            signal,
          )) {
            signal.throwIfAborted();
            await sound.add(block);
          }
          sound.close();
        }
        await Promise.all([writeVideo(), writeAudio()]);
        signal.throwIfAborted();
        progress('Finalizing video…', 1);
        await output.finalize();
        signal.throwIfAborted();
        if (stream) await stream.close();
        else saveBlob(new Blob([target.buffer], { type: 'video/' + ext }), name);
        notice('Export complete · ' + (handle?.name || name));
      } catch (e) {
        if (output?.state === 'started') await output.cancel().catch(() => {});
        if (stream) await stream.abort().catch(() => {});
        throw e;
      }
    }),
  );
};

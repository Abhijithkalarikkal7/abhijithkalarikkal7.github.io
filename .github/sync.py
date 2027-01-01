from pathlib import Path
import json
import re
import html
import time
import urllib.request
import shutil
import subprocess
import tempfile

FOLDER = '1dh1l7VaN_6PujGSD4ELkN_VF2IKmdoCj'
INDEX = Path('index.html')
STATE = Path('.github/projects.json')


def read_listing(source):
    # Cross-check the embedded file metadata against the rendered folder rows.
    count = int(re.search(r'aria-rowcount="(\d+)"', source)[1])
    raw = source.split("window['_DRIVE_ivd'] = '", 1)[1].split("';", 1)[0]
    decoded = re.sub(r'\\x([a-fA-F0-9]{2})', lambda m: chr(int(m[1], 16)), raw)
    data = json.loads(decoded.replace(r'\\', '\\').replace(r"\'", "'"))
    rows = data[0]
    visible = set(re.findall(r'data-id="([A-Za-z0-9_-]+)"[^>]*role="row"', source))
    if data[1] or len(rows) != count or len(visible) != count or visible != {r[0] for r in rows}:
        raise ValueError('Incomplete Drive listing')
    videos = {}
    for row in rows:
        key, parents, filename, mime = row[:4]
        if FOLDER not in parents or not re.fullmatch(r'[A-Za-z0-9_-]{10,100}', key):
            raise ValueError('Unexpected folder or file ID')
        if not mime.startswith('video/'):
            continue
        if not all(isinstance(row[i], int) and row[i] > 0 for i in (9,10,13)):
            raise ValueError('Missing video metadata')
        videos[key] = dict(filename=filename, revision=[row[10], row[13]], created=row[9])
    if not videos:
        raise ValueError('Empty folder or inaccessible videos. Keeping current portfolio.')
    return videos


def encode(key, directory, version, expected_size):
    source = directory / 'original'
    url = f'https://drive.usercontent.google.com/download?id={key}&export=download&confirm=t'
    with urllib.request.urlopen(url, timeout=120) as response, source.open('wb') as output:
        if 'text/html' in response.headers.get('Content-Type', ''):
            raise ValueError('Drive download unavailable')
        shutil.copyfileobj(response, output)
    if source.stat().st_size != expected_size:
        raise ValueError('Incomplete or changed Drive download')
    clip = directory / f'{version}.mp4'
    cover = directory / f'{version}.jpg'
    subprocess.run([
        'ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-i', str(source),
        '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1',
        '-vf', 'fps=30,scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(clip)
    ], check=True, timeout=900)
    if clip.stat().st_size > 95 * 1024**2:
        raise ValueError('Encoded file exceeds repository file budget')
    subprocess.run([
        'ffmpeg', '-nostdin', '-v', 'error', '-i', str(clip), '-frames:v', '1',
        '-vf', 'thumbnail=60,scale=480:-2', '-q:v', '3', str(cover)
    ], check=True)
    if not cover.is_file():
        raise ValueError('No video frames')
    for asset in (clip, cover):
        shutil.move(asset, Path('media') / asset.name)


def render(page, projects):
    entries = []
    for key, item in projects.items():
        name, kind, caption = (html.escape(item[field]) for field in ('name','kind','caption'))
        entries.append(f'''<a href="https://drive.google.com/file/d/{key}/view" data-name="{name}" data-kind="{kind}"
 data-video="media/{item['clip']}" aria-label="Preview {name} â€” {kind}">
 <img alt="" src="media/{item['cover']}"><span class="caption">{caption} â†—</span>
</a>''')
    before, after = page.split('<template id="uploads">')
    return before + '<template id="uploads">\n' + '\n'.join(entries) + '\n</template>' + after.split('</template>',1)[1]


def reconcile(projects, videos, now):
    additions = {}
    for key, video in sorted(videos.items(), key=lambda pair: -pair[1]['created']):
        item = projects.get(key, {})
        if item.get('revision') != video['revision']:
            version = key + '-' + str(video['revision'][0]) + '-' + str(video['revision'][1])
            with tempfile.TemporaryDirectory() as folder:
                encode(key, Path(folder), version, video['revision'][1])
            item.update(clip=version + '.mp4', cover=version + '.jpg')
        if item.get('filename') != video['filename']:
            name = Path(video['filename']).stem.replace('_', ' ').strip() or 'Video'
            item.update(name=name, caption=name, kind='Video edit')
        item.update(video)
        item.pop('missing', None)
        if key not in projects:
            additions[key] = item

    missing = projects.keys() - videos.keys()
    required = 3 if len(missing) * 2 >= len(projects) else 2
    for key in missing:
        check = projects[key].setdefault('missing', {'count': 0, 'last': 0})
        if now - check['last'] >= 2700:
            check.update(count=check['count'] + 1, last=now)
        if check['count'] >= required:
            del projects[key]
    return {**additions, **projects}


def sync():
    with urllib.request.urlopen(f'https://drive.google.com/drive/folders/{FOLDER}?hl=en', timeout=60) as response:
        videos = read_listing(response.read().decode())
    projects = json.loads(STATE.read_text(encoding='utf8'))
    assets = {item[k] for item in projects.values() for k in ('clip','cover')}
    updated = reconcile(projects, videos, int(time.time()))
    for item in updated.values():
        for field in ('clip','cover'):
            path = Path('media') / item[field]
            if not path.is_file():
                raise ValueError(f'Missing asset {path}')
            assets.discard(item[field])
    INDEX.write_text(render(INDEX.read_text(encoding='utf8'), updated), encoding='utf8')
    STATE.write_text(json.dumps(updated, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
    for asset in assets:
        if re.fullmatch(r'[A-Za-z0-9_-]+\.(mp4|jpg)', asset):
            (Path('media') / asset).unlink(missing_ok=True)
    print(f'{len(videos)} Drive videos, {len(updated)} published including pending removals')


if __name__ == '__main__':
    sync()

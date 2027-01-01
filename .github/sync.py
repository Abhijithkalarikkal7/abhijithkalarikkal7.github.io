"""Import new videos from the public Projects folder, keeping curated work intact."""
import html
from html.parser import HTMLParser
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import urllib.request

FOLDER = '1dh1l7VaN_6PujGSD4ELkN_VF2IKmdoCj'
INDEX = Path('index.html')


class Listing(HTMLParser):
    def __init__(self):
        super().__init__()
        self.key = None
        self.videos = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get('role') == 'row':
            self.key = attrs.get('data-id', '')
        label = attrs.get('aria-label', '')
        if self.key and re.fullmatch(r'[\w-]{10,100}', self.key, re.ASCII):
            match = re.match(r'(.+?)\.(mp4|mov|m4v|webm|mkv|avi)(?: Video.*)?$', label, re.I)
            if match:
                self.videos[self.key] = match[1]
                self.key = None


def encode(key, directory):
    source = directory / 'original'
    url = f'https://drive.usercontent.google.com/download?id={key}&export=download&confirm=t'
    with urllib.request.urlopen(url, timeout=120) as response, source.open('wb') as output:
        if 'text/html' in response.headers.get('Content-Type', ''):
            raise ValueError('Drive download unavailable')
        shutil.copyfileobj(response, output)
    clip = directory / f'{key}.mp4'
    cover = directory / f'{key}.jpg'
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


def sync():
    listing = Listing()
    with urllib.request.urlopen(f'https://drive.google.com/drive/folders/{FOLDER}?hl=en', timeout=60) as response:
        listing.feed(response.read().decode())
    if not listing.videos:
        raise RuntimeError('No visible videos. Check Drive sharing and listing format.')
    page = INDEX.read_text(encoding='utf8')
    marker = '<template id="uploads">'
    assert page.count(marker) == 1
    failures = []
    print(f'Found {len(listing.videos)} public videos')
    for key, title in listing.videos.items():
        if f'/file/d/{key}/' in page:
            continue
        try:
            with tempfile.TemporaryDirectory() as folder:
                encode(key, Path(folder))
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(f'::warning::Could not process {key}: {error}')
            failures.append(key)
            continue
        name = html.escape(title.replace('_', ' ').strip() or 'Video')
        entry = f'''
<a href="https://drive.google.com/file/d/{key}/view" data-name="{name}" data-kind="Video edit"
 data-video="media/{key}.mp4" aria-label="Preview {name}">
 <img alt="" src="media/{key}.jpg"><span class="caption">{name} ↗</span>
</a>'''
        page = page.replace(marker, marker + entry, 1)
        INDEX.write_text(page, encoding='utf8')
    if failures:
        raise RuntimeError('Failed videos will retry on the next run')


if __name__ == '__main__':
    sync()

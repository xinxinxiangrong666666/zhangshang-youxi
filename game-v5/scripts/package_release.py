"""Create verified, independently named release archives for the game.

Run after `npm run build && npm run verify`:
    python -B scripts/package_release.py

Each invocation writes to a new directory under release/. Source material is
included from an explicit allowlist so old archives and temporary output do
not accidentally become part of the new package.
"""
from __future__ import annotations

import hashlib
import json
import re
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / 'release'
SOURCE_DIRS = ('assets', 'docs', 'scripts', 'src', 'tests')
SOURCE_FILES = ('README.md', 'FINAL-QA-REPORT.md', 'package.json')
EXCLUDED_DIRS = {'.git', '__pycache__', 'node_modules'}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def collect_source_files() -> list[Path]:
    files = []
    for folder in SOURCE_DIRS:
        base = ROOT / folder
        if not base.is_dir():
            raise FileNotFoundError(f'Required source directory is missing: {base}')
        for path in base.rglob('*'):
            if path.is_symlink():
                raise ValueError(f'Symbolic link in source tree: {path}')
            if path.is_file() and not EXCLUDED_DIRS.intersection(path.relative_to(ROOT).parts):
                if path.suffix != '.pyc':
                    files.append(path)
    for name in SOURCE_FILES:
        path = ROOT / name
        if not path.is_file():
            raise FileNotFoundError(f'Required source file is missing: {path}')
        files.append(path)
    return sorted(files, key=lambda path: path.relative_to(ROOT).as_posix())


def verify_archive(archive: Path, expected: dict[str, str]) -> dict[str, object]:
    with ZipFile(archive, 'r') as zf:
        names = zf.namelist()
        if len(names) != len(set(names)) or set(names) != set(expected):
            raise ValueError(f'Unexpected archive content in {archive}')
        bad = zf.testzip()
        if bad:
            raise ValueError(f'Corrupt archive member: {bad}')
        for name, digest in expected.items():
            if sha256(zf.read(name)) != digest:
                raise ValueError(f'Content mismatch in archive member: {name}')
    return {'path': str(archive), 'bytes': archive.stat().st_size,
            'sha256': sha256(archive.read_bytes()), 'files': len(expected)}


def main() -> None:
    manifest = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    version = manifest['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError(f'Invalid package version: {version!r}')
    html = ROOT / 'dist' / 'index.html'
    if not html.is_file():
        raise FileNotFoundError('Build dist/index.html before packaging')
    source_files = collect_source_files()
    source_paths = {p.relative_to(ROOT).as_posix() for p in source_files}
    levels = json.loads((ROOT / 'assets' / 'levels.json').read_text(encoding='utf-8'))
    for song in levels:
        audio = song['audio'].removeprefix('tracks/')
        if f'assets/tracks/{audio}' not in source_paths:
            raise FileNotFoundError(f"Missing embedded audio for {song['id']}: {song['audio']}")
    if 'assets/levels.json' not in source_paths or 'assets/characters.json' not in source_paths:
        raise FileNotFoundError('Level or character manifest is missing')

    RELEASE.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix=f'{version}-', dir=RELEASE))
    playable = output / f'zhangshang-youxi-{version}-playable.zip'
    source = output / f'zhangshang-youxi-{version}-source.zip'
    instruction = (
        f'掌上有戏 {version}\n\n'
        '先解压，再用浏览器打开 index.html。\n'
        '电脑操作 D、F、J、K，触屏点击四轨，长条按住并按提示松手。\n'
        f'六首曲目采用用户提供的本地音频（其中两首取自抖音短视频/原曲源）。公开发布或商业使用前请确认各曲目的授权。\n'
        '源代码包提供构建与测试命令，详见源码内的 README.md。\n'
    ).encode('utf-8')

    with ZipFile(playable, 'x', ZIP_DEFLATED, compresslevel=6) as zf:
        zf.write(html, 'index.html')
        zf.writestr('打开说明.txt', instruction)
    playable_expected = {'index.html': sha256(html.read_bytes()), '打开说明.txt': sha256(instruction)}

    source_expected = {}
    prefix = f'zhangshang-youxi-{version}'
    with ZipFile(source, 'x', ZIP_DEFLATED, compresslevel=6) as zf:
        for path in source_files:
            name = f'{prefix}/{path.relative_to(ROOT).as_posix()}'
            source_expected[name] = sha256(path.read_bytes())
            zf.write(path, name)

    result = {'version': version, 'output': str(output),
              'playable': verify_archive(playable, playable_expected),
              'source': verify_archive(source, source_expected)}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()

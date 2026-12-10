"""Regenerate the served music from audio-source/ and the original synth."""

from pathlib import Path
import argparse
import os
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'audio-source'
PUBLIC = ROOT / 'public/audio'
COMPARE = ROOT / 'docs/audio-compare/AUD1'
FFMPEG = os.environ.get('FFMPEG', 'ffmpeg')  # 系統沒有 ffmpeg 時用 FFMPEG=<執行檔路徑> 指定


def encode(source, target, *options):
    target.parent.mkdir(parents=True, exist_ok=True)
    # Stage on the project filesystem outside public/, then publish atomically.
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        output = Path(tmp) / target.name
        subprocess.run([FFMPEG, '-v', 'error', '-nostdin', '-i', source, '-map', '0:a:0',
                        '-map_metadata', '-1', '-fflags', '+bitexact', *options, output], check=True)
        output.replace(target)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--compare', action='store_true', help='write the AUD1 listening excerpts')
    opts = cli.parse_args()
    masters = sorted(SOURCE.glob('*/*.mp3'))
    if not masters:
        raise SystemExit(f'No MP3 masters in {SOURCE}')
    for master in masters:
        mp3 = PUBLIC / master.relative_to(SOURCE)
        # Restore Avgvsta's mono in Opus at the original level. Stereo MP3 keeps
        # WebKit's gapless decoder path for the fallback.
        mono = ('-af', 'pan=mono|c0=0.5*c0+0.5*c1') if master.stem.startswith('avgvsta-') else ()
        encode(master, mp3.with_suffix('.ogg'), *mono, '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'constrained')
        encode(master, mp3, '-c:a', 'libmp3lame', '-b:a', '64k', '-write_xing', '1')

    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['node', ROOT / 'scripts/chiptune.mjs', tmp], check=True, stdout=subprocess.DEVNULL)
        for master in sorted(Path(tmp).glob('*.wav')):
            if master.stem == 'travel-loop':
                shutil.copyfile(master, PUBLIC / 'original' / master.name)
            else:
                encode(master, PUBLIC / 'original' / master.with_suffix('.flac').name,
                       '-c:a', 'flac', '-compression_level', '8')
        if opts.compare:
            for name in ('cc0/junkala-stage-select', 'ccby/peritune-oboro2-loop'):
                stem = name.replace('/', '-')
                # Keep the decoded excerpts lossless and cut at precisely 20 s.
                encode(SOURCE / f'{name}.mp3', COMPARE / f'{stem}-before.flac', '-t', '20', '-c:a', 'flac')
                encode(PUBLIC / f'{name}.ogg', COMPARE / f'{stem}-after.flac', '-t', '20', '-c:a', 'flac')
            shutil.copyfile(Path(tmp) / 'intro-noir.wav', COMPARE / 'original-intro-noir-before.wav')
            shutil.copyfile(PUBLIC / 'original/intro-noir.flac', COMPARE / 'original-intro-noir-after.flac')


if __name__ == '__main__':
    main()

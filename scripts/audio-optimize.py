"""Regenerate the served music from audio-source/ and the original synth."""

from pathlib import Path
import argparse
import os
import struct
import subprocess
import tempfile
import wave

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'audio-source'
PUBLIC = ROOT / 'public/audio'
COMPARE = ROOT / 'docs/audio-compare'
FFMPEG = os.environ.get('FFMPEG', 'ffmpeg')  # 系統沒有 ffmpeg 時用 FFMPEG=<執行檔路徑> 指定
OPUS_RATE = 48000
PREROLL_MS = 100
POSTROLL_MS = 20


def encode(source, target, *options, finish=None):
    target.parent.mkdir(parents=True, exist_ok=True)
    # Stage on the project filesystem outside public/, then publish atomically.
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        output = Path(tmp) / target.name
        subprocess.run([FFMPEG, '-v', 'error', '-nostdin', '-i', source, '-map', '0:a:0',
                        '-map_metadata', '-1', '-fflags', '+bitexact', *options, output], check=True)
        if finish:
            finish(output)
        output.replace(target)


def wrap_loop(source, target):
    # Give the encoder the audio on both sides of the real loop boundary.
    with wave.open(str(source), 'rb') as wav:
        params = wav.getparams()
        pcm = wav.readframes(params.nframes)
    frame_size = params.nchannels * params.sampwidth
    lead = params.framerate * PREROLL_MS // 1000 * frame_size
    tail = params.framerate * POSTROLL_MS // 1000 * frame_size
    with wave.open(str(target), 'wb') as wav:
        wav.setparams(params)
        wav.writeframes(pcm[-lead:] + pcm + pcm[:tail])


def ogg_checksum(data, start, end):
    # Ogg uses a non-reflected CRC-32 over the page with a zeroed checksum.
    struct.pack_into('<I', data, start + 22, 0)
    crc = 0
    for byte in data[start:end]:
        crc ^= byte << 24
        for _ in range(8):
            crc = ((crc << 1) ^ (0x04C11DB7 if crc & 0x80000000 else 0)) & 0xffffffff
    struct.pack_into('<I', data, start + 22, crc)


def trim_opus_wrap(path):
    # Opus pre-skip and Ogg's final granule position are in 48 kHz samples.
    # Keep the warm-up and tail packets for decoding, and trim them from presentation.
    data = bytearray(path.read_bytes())
    pages = []
    offset = 0
    while offset < len(data):
        if data[offset:offset + 4] != b'OggS':
            raise ValueError('Invalid Ogg page')
        pages.append(offset)
        table_end = offset + 27 + data[offset + 26]
        offset = table_end + sum(data[offset + 27:table_end])
    header = 27 + data[26]
    last = pages[-1]
    if data[header:header + 8] != b'OpusHead' or not data[last + 5] & 4 or offset != len(data):
        raise ValueError('Expected an Ogg Opus bitstream')
    preskip = struct.unpack_from('<H', data, header + 10)[0]
    final = struct.unpack_from('<Q', data, last + 6)[0] - OPUS_RATE * POSTROLL_MS // 1000
    if final <= struct.unpack_from('<Q', data, pages[-2] + 6)[0]:
        raise ValueError('Opus end trim must fit within the final page')
    struct.pack_into('<H', data, header + 10, preskip + OPUS_RATE * PREROLL_MS // 1000)
    struct.pack_into('<Q', data, last + 6, final)
    ogg_checksum(data, 0, pages[1])
    ogg_checksum(data, last, len(data))
    path.write_bytes(data)


def encode_original(master):
    target = PUBLIC / 'original' / master.name
    opus = target.with_suffix('.ogg')
    if master.stem == 'devroom-candle':
        wrapped = master.with_name('candle-wrapped.pcm.wav')
        wrap_loop(master, wrapped)
        encode(wrapped, opus, '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'constrained', finish=trim_opus_wrap)
    else:
        profile = ('-application', 'lowdelay') if master.stem == 'travel-loop' else ()
        # The investigation draft overshoots full scale at 80k.
        opus_bitrate = '96k' if master.stem == 'reject-intro-a-investigation' else '80k'
        encode(master, opus, '-c:a', 'libopus', '-b:a', opus_bitrate, '-vbr', 'constrained', *profile)
    # Duplicate mono at unity gain. Stereo uses WebKit's gapless MP3 path.
    bitrate = '128k' if master.stem in ('devroom-candle', 'travel-loop') else '112k'
    encode(master, target.with_suffix('.mp3'), '-af', 'pan=stereo|c0=c0|c1=c0',
           '-c:a', 'libmp3lame', '-b:a', bitrate, '-write_xing', '1')
    return opus


def excerpt(source, target):
    # Cut the decoded audio without another lossy encode.
    encode(source, target, '-t', '20', '-c:a', 'flac')


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--compare', action='store_true', help='write lossless listening excerpts for the masters and originals')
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
            opus = encode_original(master)
            if opts.compare:
                excerpts = COMPARE / 'original'
                excerpt(master, excerpts / f'{master.stem}-before.flac')
                excerpt(opus, excerpts / f'{master.stem}-after.flac')
                excerpt(opus.with_suffix('.mp3'), excerpts / f'{master.stem}-after-mp3.flac')
        if opts.compare:
            for name in ('cc0/junkala-stage-select', 'ccby/peritune-oboro2-loop'):
                stem = name.replace('/', '-')
                excerpt(SOURCE / f'{name}.mp3', COMPARE / 'AUD1' / f'{stem}-before.flac')
                excerpt(PUBLIC / f'{name}.ogg', COMPARE / 'AUD1' / f'{stem}-after.flac')


if __name__ == '__main__':
    main()

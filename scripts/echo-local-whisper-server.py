#!/usr/bin/env python3
"""Local OpenAI-compatible Whisper HTTP server for Study Parlor Echo testing (no API key required).

Serves POST {base}/audio/transcriptions with multipart/form-data and returns OpenAI verbose_json
({ text, duration, segments: [{ start, end, text }] }) using local mlx-whisper on Apple Silicon.

Usage:
  FFMPEG_BIN=$HOME/.studyparlor/bin/ffmpeg \
  MODEL_DIR=$HOME/.studyparlor/models/whisper-large-v3-turbo \
  ~/.studyparlor/local-asr-venv/bin/python scripts/echo-local-whisper-server.py --port 18765
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = os.path.expanduser('~')
DEFAULT_FFMPEG_DIR = os.path.join(HOME, '.studyparlor', 'bin')
if os.path.isdir(DEFAULT_FFMPEG_DIR):
    os.environ['PATH'] = DEFAULT_FFMPEG_DIR + os.pathsep + os.environ.get('PATH', '')

MODEL_DIR = os.environ.get('MODEL_DIR', os.path.join(HOME, '.studyparlor', 'models', 'whisper-large-v3-turbo'))
FFMPEG_BIN = os.environ.get('FFMPEG_BIN', os.path.join(DEFAULT_FFMPEG_DIR, 'ffmpeg'))
LANGUAGE = os.environ.get('WHISPER_LANGUAGE', 'zh')

import numpy as np  # noqa: E402
import mlx_whisper  # noqa: E402

_infer_lock = threading.Lock()


def probe_duration(path: str) -> float:
    """Sample-exact duration via decoded 16kHz mono s16le PCM (matches mlx_whisper input)."""
    try:
        p = subprocess.run(
            [FFMPEG_BIN, '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'],
            capture_output=True, timeout=120,
        )
        if p.stdout:
            return len(p.stdout) / (2 * 16000)
    except Exception:
        pass
    return 0.0


def parse_multipart(body: bytes, boundary: str) -> dict[str, tuple[str | None, bytes]]:
    out: dict[str, tuple[str | None, bytes]] = {}
    delim = b'--' + boundary.encode('utf-8')
    for part in body.split(delim):
        part = part.strip(b'\r\n')
        if not part or part == b'--':
            continue
        if b'\r\n\r\n' not in part:
            continue
        raw_headers, content = part.split(b'\r\n\r\n', 1)
        headers = raw_headers.decode('utf-8', 'replace')
        name_m = re.search(r'name="([^"]+)"', headers)
        if not name_m:
            continue
        filename_m = re.search(r'filename="([^"]*)"', headers)
        out[name_m.group(1)] = (filename_m.group(1) if filename_m else None, content)
    return out


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt: str, *args) -> None:
        print('[local-whisper]', fmt % args, flush=True)

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip('/') in ('/health', '/v1/health'):
            self._send_json(200, {'ok': True, 'model': MODEL_DIR})
            return
        self._send_json(404, {'error': 'not found'})

    def do_POST(self) -> None:  # noqa: N802
        if not self.path.endswith('/audio/transcriptions'):
            self._send_json(404, {'error': 'only /audio/transcriptions is supported'})
            return
        ctype = self.headers.get('Content-Type', '')
        m = re.search(r'boundary=([^;]+)', ctype)
        if 'multipart/form-data' not in ctype or not m:
            self._send_json(400, {'error': 'expected multipart/form-data'})
            return
        boundary = m.group(1).strip().strip('"')
        length = int(self.headers.get('Content-Length') or 0)
        t_recv = time.time()
        body = self.rfile.read(length)
        fields = parse_multipart(body, boundary)
        file_entry = fields.get('file')
        if not file_entry:
            self._send_json(400, {'error': 'missing file field'})
            return
        filename, content = file_entry
        ext = os.path.splitext(filename or 'audio.mp3')[1] or '.mp3'
        lang = fields.get('language', (None, LANGUAGE.encode()))[1].decode('utf-8', 'replace') or LANGUAGE

        tmp_path = ''
        try:
            with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tf:
                tf.write(content)
                tmp_path = tf.name
            with _infer_lock:
                t0 = time.time()
                print(f'[local-whisper] start {filename}: {len(content)/1024/1024:.1f}MB, lang={lang}', flush=True)
                res = mlx_whisper.transcribe(
                    tmp_path,
                    path_or_hf_repo=MODEL_DIR,
                    language=lang,
                    temperature=0.0,
                    condition_on_previous_text=False,
                    word_timestamps=True,
                    verbose=False,
                )
                dt = time.time() - t0
            duration = probe_duration(tmp_path)
            segs_in = res.get('segments', [])
            if not duration and segs_in:
                duration = float(segs_in[-1]['end'])
            raw_segments = [
                {'start': float(s['start']), 'end': float(s['end']), 'text': str(s['text']).strip()}
                for s in segs_in if str(s.get('text', '')).strip()
            ]
            # Collapse Whisper greedy-decoding repetition loops (3+ identical consecutive segments -> keep first).
            segments = []
            run = []
            for seg in raw_segments + [{'text': None}]:
                if run and seg.get('text') == run[-1]['text']:
                    run.append(seg)
                    continue
                if run:
                    keep_n = 1 if len(run) >= 3 else len(run)
                    segments.extend(run[:keep_n])
                run = [seg] if seg.get('text') is not None else []
            for i, seg in enumerate(segments):
                seg['id'] = i
            text = ''.join(s['text'] for s in segments)
            print(
                f'[local-whisper] done {filename}: audio={duration:.1f}s ({duration/max(dt,0.01):.1f}x), '
                f'infer={dt:.1f}s, segs={len(segments)}, chars={len(text)}',
                flush=True,
            )
            self._send_json(200, {'text': text, 'duration': round(duration, 2), 'segments': segments})
        except Exception as e:  # pragma: no cover - server runtime guard
            self._send_json(500, {'error': str(e)})
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=18765)
    args = parser.parse_args()
    # Warm up model weights once so first user request is fast and memory is allocated up front.
    t0 = time.time()
    mlx_whisper.transcribe(np.zeros(16000, dtype='float32'), path_or_hf_repo=MODEL_DIR, language=LANGUAGE)
    print(f'[local-whisper] model warmed in {time.time()-t0:.1f}s, serving on http://{args.host}:{args.port}', flush=True)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    server.serve_forever()


if __name__ == '__main__':
    main()

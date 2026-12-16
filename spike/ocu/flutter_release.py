"""Windows에서 캡처 시험을 켠 Flutter Release 앱을 띄워 두 프레임을 확인한다."""

import base64
import os
from pathlib import Path
import queue
import subprocess
import sys
import tempfile
import threading
import time


def frames(executable):
    # 직접 실행한 자식 하나와만 통신한다. 실패해도 바탕화면을 읽지 않는다.
    images = queue.Queue(maxsize=2)

    def read(pipe):
        prefix = b"office-test-frame "
        while line := pipe.readline(32 << 20):
            if not line.endswith(b"\n"):
                break
            if line.startswith(prefix):
                images.put_nowait(line[len(prefix):].strip())

    with tempfile.TemporaryDirectory() as work, subprocess.Popen(
        [str(Path(executable).resolve(strict=True))], cwd=work,
        env=dict(os.environ, OFFICE_CAPTURE_TEST="1"),
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    ) as app:
        try:
            threading.Thread(target=read, args=(app.stdout,), daemon=True).start()
            result = []
            for _ in range(2):
                time.sleep(2.6)
                app.stdin.write(b"capture\n")
                app.stdin.flush()
                try:
                    png = base64.b64decode(images.get(timeout=6), validate=True)
                except queue.Empty:
                    raise RuntimeError("캡처 응답이 없습니다. 시험 빌드 설정을 확인하세요.") from None
                if app.poll() is not None or not png.startswith(b"\x89PNG\r\n\x1a\n"):
                    raise RuntimeError("유효한 시험 화면을 받지 못했습니다.")
                result.append(png)
            return result
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)


if __name__ == "__main__":
    _, exe, destination = sys.argv
    first, second = frames(exe)
    target = Path(destination)
    target.mkdir()
    (target / "first.png").write_bytes(first)
    (target / "second.png").write_bytes(second)
    print("두 화면이 다릅니다." if first != second else "두 화면이 같습니다. 실제 내용을 확인하세요.")

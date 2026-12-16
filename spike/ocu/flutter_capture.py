"""0단계. 직접 띄운 Windows Flutter 디버그 시험 앱의 단일 View를 PNG로 읽는다."""

import base64
import http.client
import json
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlencode


def capture(process, output):
    # 다른 앱의 디버그 주소를 찾지 않는다. 이 자식이 알린 로컬 주소만 쓴다.
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("시험 앱이 종료됐습니다.")
        output.seek(0)
        service = re.search(
            rb"The Dart VM service is listening on http://127\.0\.0\.1:(\d+)(/[\w=-]+/)",
            output.read(65536),
        )
        if service:
            break
        time.sleep(0.1)
    else:
        raise RuntimeError("디버그 서비스가 준비되지 않았습니다.")

    def call(method, **params):
        conn = http.client.HTTPConnection("127.0.0.1", int(service[1]), timeout=6)
        try:
            query = "?" + urlencode(params) if params else ""
            conn.request("GET", service[2].decode("ascii") + method + query)
            response = conn.getresponse()
            if response.status != 200:
                raise RuntimeError(f"{method} 실패 ({response.status})")
            return json.loads(response.read(16 << 20))["result"]
        finally:
            conn.close()

    if call("getVM")["pid"] != process.pid:
        raise RuntimeError("시험 앱이 일치하지 않습니다.")
    view, = call("_flutter.listViews")["views"]
    isolate = view["isolate"]["id"]
    tree = call("ext.flutter.inspector.getRootWidgetTree", isolateId=isolate,
                groupName="office-probe", isSummaryTree="false", withPreviews="false")
    root, = tree["result"]["children"]
    if root["description"] != "View":
        raise RuntimeError("단일 Flutter View를 찾지 못했습니다.")
    result = call("ext.flutter.inspector.screenshot", isolateId=isolate,
                  id=root["valueId"], width=4096, height=4096, maxPixelRatio=1)
    png = base64.b64decode(result["result"], validate=True)
    if process.poll() is not None or not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError("현재 화면을 읽지 못했습니다.")
    return png


def main(executable, destination):
    with tempfile.TemporaryDirectory() as work, tempfile.TemporaryFile() as log:
        app = subprocess.Popen([str(Path(executable).resolve(strict=True))], cwd=work,
                               stdout=log, stderr=subprocess.STDOUT)
        try:
            time.sleep(3)  # 시험 창의 첫 화면을 기다린다.
            png = capture(app, log)
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=5)
    with open(destination, "xb") as file:
        file.write(png)


if __name__ == "__main__":
    main(*sys.argv[1:])

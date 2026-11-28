# op-openpencil

OpenPencil CLI를 창 없이 돌릴 때 한글이 빈칸으로 나오는 문제를 푸는 래퍼다. 맥의 시스템 글꼴(Apple SD Gothic Neo 등)을 미리 올린 뒤 `openpencil`을 실행한다. 글꼴 파일은 들어 있지 않고, 그 기기의 시스템 글꼴을 읽는다. 맥 전용이다.

| 파일 | 무엇 |
| --- | --- |
| `op.sh` | `op-openpencil` 명령의 본체. 인자는 `openpencil`과 같다 |
| `ttcfaces.mjs` | 글꼴 모음(.ttc)을 메모리에서 나눠 등록하는 미리 불러오기 스크립트 |
| `SKILL.md` | Claude Code용 사용 안내(스킬) |
| `install.sh` | 위 셋을 이 기기에 설치한다 |

## 설치

```bash
tools/op-openpencil/install.sh
```

`@open-pencil/cli`가 없으면 함께 설치한다. 설치하지 않아도 `design/build.sh`는 이 폴더의 `op.sh`를 직접 쓴다(단, `openpencil` CLI는 있어야 한다).

OpenPencil이나 Node를 올린 뒤 한글이 다시 빈칸으로 나오면 `OP_FONT_DEBUG=1 op-openpencil fonts <파일>`로 글꼴이 등록되는지 본다.

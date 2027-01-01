# 개발과 검증

[Framecut](../README.md) · [구현 안내](ENGINE.md)

저장소 루트에서 `npm ci`를 마친 뒤 진행하세요.

`npm run check`는 린트, 단위 테스트, 타입 검사, 빌드, FFmpeg 테스트 소재 생성, Chrome 브라우저 과제를 순서대로 실행합니다. Google Chrome과 PATH에 있는 ffmpeg, ffprobe가 필요합니다. 테스트는 독립된 브라우저 컨텍스트를 사용합니다. 모델 요청은 모의 서버를 씁니다.

```sh
RUN=local npm run check
# macOS Yuna와 로컬 Whisper 모델이 있는 경우 첫 줄을 다음 명령으로 대체할 수 있습니다.
# FRAMECUT_TEST_WHISPER=1 RUN=local npm run check
RUN=local npm run bench:smoke
RUN=local npm run bench:full
RUN=local npm run report
```

테스트 산출물은 `.loop/evidence` 아래에 저장됩니다. 위 명령을 마치면 `.loop/evidence/local/performance.html`에서 결과를 볼 수 있습니다. 특정 과제만 다시 실행하려면 `npm run test:browser -- commands mcp agent`처럼 이름을 지정하세요. 전체 결과를 보존하려면 매번 다른 RUN 이름을 사용하세요. 성능 결과를 비교할 때는 다른 테스트를 동시에 실행하지 마세요. `bench:full`은 전용 개발 서버에서 2개의 1080p 영상과 오디오, 자막을 60초씩 3회 합성합니다. 캔버스에 프레임을 제출한 시점을 측정합니다. 실제 디스플레이 표시와 스피커 출력은 별도 계측이 필요합니다.

## ZIP과 결과 검수

전체 검사와 성능 보고서를 마친 동일 회차에서 다음 명령을 실행합니다. Python 3과 Chrome을 사용합니다. 5198번 포트에 임시 로컬 서버를 열어 정적 웹 ZIP에서 복원한 예제 프로젝트를 재생하고 성능 그래프의 세 회차를 확인합니다. 검사 후 임시 서버와 압축을 푼 검사 사본을 정리합니다.

```sh
python3 scripts/package_release.py local
node scripts/verify_release.mjs local
```

## 개별 회귀 검사

`npm run fixtures`를 마친 뒤 필요한 묶음에 새 `RUN` 이름을 지정합니다.

| 확인할 작업 | 실행 명령 |
| --- | --- |
| 트랙 추가·세로 이동·원본 포함 백업과 OTIO | `RUN=tracks npm run test:browser -- tracks track-move exchange` |
| 타임라인과 원본 프레임 양방향 검사, 속도 램프와 MCP | `RUN=sources npm run test:browser -- source match retime mcp` |
| 트랙별 구간 편집과 두 MP4의 프레임 번호, 독립 오디오 비교 | `RUN=zone npm run test:browser -- zone` |
| 게인, 페이드, 정규화, 덕킹과 내장 음향 분리 | `RUN=sound npm run test:browser -- detach normalize volume duck mixer fades` |
| 재생 중 선택·분할·취소와 네 화면 탐색 | `RUN=playback npm run test:browser -- live live-cuts layers` |

OpenTimelineIO와 CMX 3600 어댑터가 설치된 Python 환경에서는 `python3 scripts/verify_exchange.py .loop/evidence/tracks`로 독립 검사를 실행할 수 있습니다. 540프레임의 OTIO와 EDL, 세 영상과 연결된 오디오가 있는 300프레임 OTIO의 순서·이름·소스 참조를 비교합니다.

`npm run report`의 오디오 그래프는 10개 신호를 측정한 값입니다. 덕킹 전 탭이 입력 기준선입니다. 테스트 신호를 들을 때 낮은 음량에서 시작하세요. ZIP 검사에서도 그래프 탭과 오디오 파일, 청취 위치 유지를 확인합니다.

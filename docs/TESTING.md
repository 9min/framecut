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
RUN=local npm run bench:preview
RUN=local npm run bench:grade
RUN=local npm run report
```

테스트 산출물은 `.loop/evidence` 아래에 저장됩니다. 위 명령을 마치면 `.loop/evidence/local/performance.html`에서 결과를 볼 수 있습니다. 특정 과제만 다시 실행하려면 `npm run test:browser -- commands mcp agent agent-stream`처럼 이름을 지정하세요. 전체 결과를 보존하려면 매번 다른 RUN 이름을 사용하세요. 성능 결과를 비교할 때는 다른 테스트를 동시에 실행하지 마세요. `bench:full`은 전용 개발 서버에서 2개의 1080p 영상과 오디오, 자막을 60초씩 3회 합성합니다. 캔버스에 프레임을 제출한 시점을 측정합니다. 실제 디스플레이 표시와 스피커 출력은 별도 계측이 필요합니다.

`agent-stream`은 모의 응답으로 중단 신호, 잘못된 제안 거절, 명시적 승인과 되돌리기, 기존 JSON 통신을 확인합니다. 단위 검사에는 UTF-8을 한 바이트씩 나눈 응답과 도중에 끊긴 이벤트도 포함됩니다.

`RUN=proxy npm run test:browser -- proxy-batch`는 A와 B의 화면 번호와 클릭음을 유지한 UHD 테스트 영상을 만듭니다. 두 번째 변환 직전 중지한 뒤 재시도해서 작업자가 동시에 하나만 실행되는지, 완료한 사본을 재생성하지 않는지 검사합니다. 재접속 후 빠른 명령으로 관리 창을 열어 상태를 확인합니다.

### 배포 빌드에서 재생하기

`npm run fixtures && npm run build && RUN=grade npm run bench:grade`는 두 영상 위에 V3 조정 레이어를 올리고 색온도·색조·노출·어두운 영역·밝은 영역과 17³ 3D LUT를 함께 적용합니다. 보정된 픽셀을 확인한 뒤 `bench:preview`와 같은 조건으로 측정합니다. `-- --single-trial`은 한 번만 실행하고 `-- --sixty`는 60fps 미리보기를 검사합니다. 파일명은 `grade-30` 또는 `grade-60`으로 시작합니다. 한 번만 실행한 결과에는 `-trial`이 붙습니다.

60fps 미리보기는 `npm run fixtures && npm run build && RUN=dual60 npm run bench:preview60`으로 측정합니다. 화면 번호가 든 영상 A와 B를 각각 두 번 이어 60fps로 변환하고 FFprobe로 1920×1080 H.264 600장과 AAC 트랙을 확인합니다. 정적 편집기에 원본 포함 백업을 열어 50곳 탐색과 1분 재생을 세 차례 실시합니다. 전체 화면 3,600장 중 누락률 0.5% 이하, 최장 간격 100ms 미만, 오디오 예약 지연 0건, 탐색 p95 120ms 이하를 확인합니다. `sixty.json`과 `sixty-checks.json`은 기존 30fps 결과와 따로 저장됩니다. `-- --single-trial`로 한 번만 측정할 수 있습니다.

`bench:preview`는 `npm run build`로 만든 정적 파일을 로컬 5194번 포트에서 엽니다. 테스트 원본 A와 B로 60초 백업을 만들고 복원합니다. 개발 서버와 같은 12개 구간, 두 영상 트랙, 음향과 자막을 사용합니다. 세 번의 재생마다 새 창에서 50곳을 탐색합니다. 재생을 끝낸 뒤 **재생 상태**의 실제 표시와 탐색 결과를 `preview.json`에 기록합니다. 프레임 간격은 화면 표시 단위인 0.1ms로 읽습니다. 미리보기와 개발 서버의 결과는 보고서에서 분리합니다.

## 음량 자동화 계산 비교

`RUN=levels npm run test:browser -- audio-levels`는 12초, 48kHz, 네 트랙의 키프레임과 페이드 곡선, 상위 배치의 레벨을 곱한 2,304,000개 계수를 비교합니다. Chrome에서 원래 계산과 블록 계산을 한 번씩 확인한 뒤 순서를 바꿔 가며 여섯 번씩 실행합니다. 각 회차와 최대 절대 오차는 `audio-levels.json`에 기록합니다. 코덱, 출력 파일 쓰기, 재생 지연은 별도로 측정합니다.

## 회차별 성능 비교

같은 컴퓨터에서 새 빌드의 전체 검사와 연속 재생을 마쳤다면 이전 회차를 명시해 비교할 수 있습니다. 아래 예에서 `before`와 `after`는 각각 이전 회차와 현재 회차 폴더 이름입니다.

```sh
BASE_RUN=before RUN=after npm run report
```

같은 `RUN`에서 `bench:preview`와 `bench:grade`를 실행하면 보고서에서 일반 재생과 색 보정 후의 결과를 각각 3회씩 볼 수 있습니다. 전체 검사를 마쳤다면 5트랙 9,000컷의 확대와 키보드 선택도 나옵니다. `Framecut-report.zip`에 표의 원자료가 들어가며 `scripts/verify_release.mjs`가 각 행과 압축한 JSON의 수치를 대조합니다. 같은 폴더에 `paused-paired.json`이 있으면 정지 화면의 원본 요청 횟수와 응답 시간 비교표도 포함합니다. 검증 시 ZIP에서 푼 원자료가 원본과 일치하는지, 두 버전의 커밋과 수치가 각각 맞는지 확인합니다.

보고서와 `comparison.json`에 세 번의 탐색 p95·p99 중앙값, 최장 제출 간격, 재생 직후 JS 힙 중앙값, 제출 누락률과 음향·영상 대기열 상태가 표시됩니다. CPU, RAM, 운영체제, Chrome 버전, 시험 종류와 모드가 다르면 비교를 보류합니다. 해당 조건이 같아도 백그라운드 작업의 영향을 받을 수 있습니다. 지연 또는 메모리가 10% 이상 늘거나 제출 누락률이 0.2%p 이상 증가하면 두 빌드를 번갈아 다시 측정합니다. 오디오 예약 지연과 영상 대기열 고갈 증가, 회차별 허용 범위 초과도 따로 표시합니다.

### 같은 환경에서 두 커밋 번갈아 재측정하기

한 번의 비교에서 지연이 커졌다면 신뢰하는 Framecut의 이전 커밋 해시를 `BASE_REF`에 넣습니다. 현재 작업은 먼저 커밋합니다. 두 커밋에 같은 의존성과 테스트를 쓸 수 있어야 합니다. 다음 예시는 이전 커밋 `35217e1`과 현재 HEAD를 비교합니다. `RUN`은 지금 전체 검사를 마친 폴더 이름입니다.

```sh
BASE_REF=35217e1 RUN=local npm run bench:recheck
BASE_RUN=local-base BENCH_RUN=local-current RUN=local npm run report
```

현재 작업 폴더를 유지한 채 각 버전의 소스를 따로 추출해 이전 → 현재 → 현재 → 이전 → 이전 → 현재 순서로 실행합니다. 각 실행은 새 Chrome에서 50회 탐색 후 60초 재생을 마쳐야 합니다. 이어서 다른 창에서 재생 중 100회 클립 선택을 측정합니다. 보고서의 세 차트는 현재 버전에서 측정한 값입니다. 이전·현재의 원본은 `local-base/full.json`과 `local-current/full.json`에 기록하며 각 실행과 커밋, 순서와 변화량은 `local/recheck*.json`으로 남깁니다. 다른 지연 측정이나 빌드를 동시에 실행하지 마세요.

### 메모리 확인

`BASE_RUN`에 **직접 만든** 이전 웹 ZIP이 있고 `dist`에 지금 검사하려는 빌드가 있을 때 실행합니다. 이 검사는 브라우저의 가비지 컬렉션을 강제로 실행하므로 지연 시간 측정과 동시 실행하지 마세요.

```sh
BASE_RUN=before RUN=after node tests/retention.mjs
BASE_REF=37f8c19 RUN=dev-memory npm run bench:recheck -- retained
```

`bench:recheck -- retained`는 지정한 커밋과 HEAD의 개발 서버를 번갈아 세 번씩 엽니다. 일반 재생 검사와 같은 1080p 2트랙 60초 시퀀스에서 매번 12곳 탐색, 짧은 재생과 첫 프레임 복귀를 8회 반복합니다. 각 반복 후 Chrome에서 메모리를 정리합니다. 앞 2회는 예열이며 남은 6회 중 앞뒤 3회의 힙 중앙값과 DOM 노드·리스너 수를 `retained-paired.json`에서 확인합니다. 지연 측정과 따로 실행하세요.

`tests/retention.mjs`는 이전·현재 정적 빌드를 각각 세 번씩 번갈아 엽니다. 매번 여행 필름에서 6개 클립을 탐색하고 잠시 재생한 뒤 첫 프레임에서 멈춥니다. 2회 예열하고 6회 측정해 앞뒤 세 번의 중앙값과 DOM 노드 수를 남깁니다. 결과는 `retention-before-after.json`에 기록됩니다. JS 힙이 안정적이어도 디코더나 GPU 메모리의 누수까지 판정할 수는 없습니다.

## ZIP과 결과 검수

전체 검사에 `montage-preview`가 있으면 보고서에 32초짜리 음악 편집본 `Altitude.mp4`와 다시 열 수 있는 `Altitude.framecut`이 들어갑니다. ZIP 검수는 두 파일과 `montage-preview.json`을 원자료와 대조한 뒤 정적 편집기에서 프로젝트를 복원해 컷 8개의 시작 위치와 마커 8개를 확인합니다.

정지 화면과 프레임 이동 외에 `startup-paired.json`과 `dense-markers-paired.json`이 같은 결과 폴더에 있으면 첫 화면을 그리는 시간과 마커가 밀집된 타임라인의 확대 지연 표도 포함합니다. 표의 커밋과 실제 수치를 해당 비교 파일과 대조하세요. 각 표는 해당 커밋 쌍에서 따로 측정한 결과입니다.

#### 대량 선택과 출력 화면 확인 비교하기

`BASE_REF=9bfd447 RUN=bin-compare npm run bench:recheck -- sequence-bin`으로 검색과 전체 복원 22회를 비교합니다. 비교 대상은 6ecbe13입니다. `sequence-bin-paired.json`을 보고서 폴더에 넣으면 [회차 중앙값](PERFORMANCE.md#시퀀스-목록-검색과-복원)이 표시됩니다.

`BASE_REF=b7a08dc RUN=mask npm run bench:recheck -- mask-rate`로 그라데이션 합성 192장을 비교합니다. 비교 대상은 272cb3b입니다. `mask-rate-paired.json`을 보고서 폴더에 넣으면 첫 묶음의 버전별 세 회 중앙값이 표시됩니다. [회차별 합계와 재측정](PERFORMANCE.md#페더와-고정-그라데이션-겹치기)도 함께 확인하세요.

`dense-selection-paired.json`과 `inspect-cache-paired.json`을 같은 보고서 폴더에 넣으면 대량 선택 30회와 출력 프레임 이동 30회의 결과가 각각 표시됩니다. 전자는 adbaf7d와 10d1947, 후자는 470b61d와 9e47326에서 같은 시험을 반복한 자료입니다. 검수 스크립트는 각 표의 커밋 번호와 측정값, 원자료가 일치하는지 확인합니다.

#### 소리 전환 측정 비교하기

`BASE_REF=52a3d1a RUN=mix npm run bench:recheck -- live-mix`로 해당 커밋과 현재 HEAD를 세 번씩 번갈아 측정합니다. 각 실행에서 음소거를 여섯 번 전환합니다. 앞서 기록한 두 커밋을 정확히 재현하려면 해당 비교의 두 번째 커밋에서 실행합니다. 다른 Chrome 검사를 동시에 돌리지 마세요.

같은 측정 스크립트를 사용한 아래 세 실험의 `live-mix-paired.json`을 각각 다음 이름으로 보고서 결과 폴더에 복사한 뒤 `npm run report`를 실행합니다. 표에는 해당 실험의 커밋 번호가 표시됩니다. ZIP 검사는 커밋 번호, 표의 수치와 포함된 JSON 파일을 대조합니다.

| 비교 | 커밋 순서 | 보고서 원자료 파일명 |
| --- | --- | --- |
| 영상 디코더 재사용 | 78c3149 → 50b7a7c | `live-mix-paired.json` |
| 소리 전환 중 화면 간격 보정 | 50b7a7c → 4e6f2dc | `mic-pacing-paired.json` |
| 늦게 도착한 소리 처리 | 52a3d1a → a1dc544 | `audio-wait-paired.json` |

#### ZIP 만들기와 검수

전체 검사와 성능 보고서를 마친 동일 회차에서 다음 명령을 실행합니다. Python 3, Chrome과 FFmpeg를 사용합니다. 소스 ZIP, 정적 웹 ZIP과 결과 보고서 ZIP을 만듭니다. `Framecut-report.zip`은 폴더째 압축을 풀고 `performance.html`을 열면 동영상 및 음량 비교를 포함한 결과를 볼 수 있습니다. 검수 스크립트는 5197·5198번 포트에 임시 로컬 서버를 열어 구간 편집 영상 두 개의 같은 4초 지점과 성능 그래프의 세 회차를 확인합니다. 웹 ZIP에서는 예제 프로젝트를 복원하고 다시 열어 재생합니다. 전체 검사에 `studio`가 포함되면 보고서 ZIP의 실습 MP4와 백업을 원본 바이트와 대조합니다. 정적 편집기에서 이 백업을 열어 활성 언어와 중첩 시퀀스 안의 컷 5개를 확인합니다. 전체 검사에 `postflight`가 포함되면 복원한 30초 필름을 WAV와 MP4로 다시 내보냅니다. 검수 창의 통합 음량과 트루 피크를 FFmpeg 결과와 대조하고 `release.json`에 기록합니다. 검사 후 임시 서버와 압축을 푼 검사 사본을 정리합니다.

```sh
python3 scripts/package_release.py local
node scripts/verify_release.mjs local
```

## 개별 회귀 검사

`npm run fixtures`를 마친 뒤 필요한 묶음에 새 `RUN` 이름을 지정합니다.

| 확인할 작업 | 실행 명령 |
| --- | --- |
| 정적 빌드 첫 화면과 편집기 갱신 후 React 캐시 재사용 | `npm run build && RUN=static npm run test:browser -- startup runtime-cache panels production` |
| 9,000컷과 135,000개 마커의 전송 범위, 메모 제외 및 모의 요청 최종 승인 | `RUN=agent-scope npm run test:browser -- agent-context agent agent-stream` |
| 큰 프로젝트의 MCP 페이지 읽기, 미리보기, 승인, 버전 변경과 재조회 | `RUN=pages npm run test:browser -- mcp-pages mcp connection` |
| MCP 연결 창과 외부 도구의 첫 전송 실패·재시도, 대기 중 취소·프로젝트 교체 시 연결 해제 | `npm run build && RUN=connect npm run test:browser -- connection mcp host` |
| 다중 트랙 빈 구간 닫기, 실행 취소, MP4 프레임과 WAV 샘플 비교 | `RUN=spaces npm run test:browser -- gaps zone navigation mcp` |
| 트랙별 이진 탐색, 마커 이동, 컷과 선택 항목에서 IN·OUT 지정 | `RUN=nav npm run test:browser -- navigation dense-timeline mcp` |
| 트랙 전후 선택, 단일 트랙·잠금·그룹, 빈 위치, 선택 이동과 실행 취소 | `RUN=track npm run test:browser -- track-select group track-move` |
| 단축키와 키 조합 검색, 그룹 속성·화면 도구 첫 요청 실패 및 복구 | `npm run build && RUN=keys npm run test:browser -- shortcuts panels overlay group` |
| 배포용 빌드에서 속성 5종의 첫 요청 실패, 재시도 중 선택 변경과 입력 유지 | `npm run build && RUN=fields npm run test:browser -- inspector-bundle inspector panels` |
| 소스 모니터에서 배치 전 영상과 사진의 보정, IN·OUT과 위치 유지 | `RUN=media-color npm run test:browser -- source-monitor-color source mcp` |
| 선택한 컷과 같은 색상과 LUT만 원본으로 이동, 미리보기·실행 취소와 MCP | `RUN=grade npm run test:browser -- promote-color source-color mcp` |
| 카메라별 원본 보정, 중첩, 프리셋 삭제 후 복원, MP4와 지연 로딩 복구 | `npm run build && RUN=original npm run test:browser -- source-color presets multicam-grid inspector-bundle` |
| 혼합 모드 16종, 중첩, 조정 레이어와 60fps 디졸브의 RGB 대조 | `RUN=mix npm run test:browser -- blends adjustment nested-transition mcp` |
| 정지 화면에서 색온도 33회 변경, 원본 요청과 입력 반응 조사 | `RUN=redraw npm run test:browser -- paused` 및 `BASE_REF=이전커밋 RUN=pair npm run bench:recheck -- paused` |
| 색상 프리셋 파일과 LUT, 프로젝트 이동, 여러 컷 적용과 실행 취소, 재생 통계 지연 로딩 | `npm run build && RUN=looks npm run test:browser -- presets panels health mcp` |
| 두 장면의 색 맞추기, 밝은 영역 보호, 390px 화면, 작업 취소와 정적 빌드 복구 | `npm run build && RUN=match npm run test:browser -- match-color match-build mcp` |
| 회색 표본, 보정 전후, 잘린 신호 판별·레이어·명령·좁은 화면 | `RUN=neutral npm run test:browser -- balance mcp` |
| SDR 5개 항목, CPU와 WebGL 2, LUT·조정 레이어·중첩·MP4 150장 대조 | `RUN=tone npm run test:browser -- tone color-engine mcp` |
| 수동 경로와 키 이동·추가·삭제, 두 번 복원, MP4에서 세 키의 위치 대조 | `RUN=path npm run test:browser -- mask-keys track-polygon track-mask` |
| 마름모 안쪽만 추적, MCP와 편집 창의 경로 대조, MP4 120프레임의 내부·모서리 확인 | `RUN=follow npm run test:browser -- track-polygon track-mask polygon` |
| 다각형 그리기·점 이동·반전·페더·작은 창, 복원 후 MP4의 60프레임과 MCP | `RUN=outline npm run test:browser -- polygon soft-mask track-mask mcp` |
| 보정 전후·중첩·MP4 픽셀 대조, 크로마 키·마스크·모자이크 유지 | `RUN=color npm run test:browser -- preview-color grade mosaic mcp` |
| 비교 화면 세 방식의 표시 픽셀·분할선 조작·해상도 전환·출력 600장 확인 | `RUN=compare npm run test:browser -- reference mcp` |
| 영상 스코프 네 종류, 좁은 창, 작업 스레드 종료와 배포용 파일 복구 | `npm run build && RUN=scope npm run test:browser -- scopes mcp` |
| 5개 화면 폭에서 미리보기·소스 모니터·구간 편집 폭 확인 | `RUN=layout npm run test:browser -- screens` |
| 2단계 중첩과 공유 배치, 트림, 내부 컷 변경, 복원 후 MP4 240장·음향 비교 | `RUN=nested npm run test:browser -- nested-otio tracks exchange` |
| 트랙 추가·세로 이동·원본 포함 백업과 OTIO | `RUN=tracks npm run test:browser -- tracks track-move exchange` |
| Y와 Ctrl 드래그, 양 끝 고정·제한·취소·다시 실행, 600프레임 MP4 대조 | `RUN=stretch npm run test:browser -- stretch-edge paired-rate fine-speed mcp` |
| 연결된 영상과 분리 오디오 동시 배속, 역재생·재결합 WAV 대조 | `RUN=pair npm run test:browser -- paired-rate pair fine-speed mcp` |
| 소수점 배속과 길이 지정, 역재생·가속 MP4의 전체 원본 번호 대조 | `RUN=rate npm run test:browser -- fine-speed retime pitch rate-export mcp` |
| 원본 교체와 헤드 맞춤, 300프레임 MP4와 교체 음향 주파수 확인 | `RUN=swap npm run test:browser -- replace-source fit-source match takes mcp` |
| 3점·4점 편집, 120→90프레임, 두 WAV와 MP4 원본 위치 확인 | `RUN=fit npm run test:browser -- fit-source source patch mcp` |
| 타임라인과 원본 프레임 양방향 검사, 속도 램프와 MCP | `RUN=sources npm run test:browser -- source match retime mcp` |
| 트랙별 구간 편집과 두 MP4의 프레임 번호, 독립 오디오 비교 | `RUN=zone npm run test:browser -- zone` |
| 8초 실사 영상의 비트레이트와 MP4·ZIP의 차이, 작은 저장 창에서의 조작 | `RUN=size npm run test:browser -- bitrate editions` |
| 재생 우선으로 시작·정지한 1080p 60fps 출력 1,200장 확인 | `RUN=render npm run test:browser -- render-playback` |
| 재생 중 출력도 계속하는 설정 비교 | `FRAMECUT_RENDER_CONCURRENT=1 RUN=parallel npm run test:browser -- render-playback` |
| 미리 렌더 60fps 경계 번호와 영상 읽기 경로, 반복·소리·보정 우회와 삭제 | `RUN=prerender npm run test:browser -- preview-cache preview-rate health mcp` |
| 대기열의 실제 MP4 재생·반복, 구간 59.94fps 컷 경계와 편집 위치, 이전 버전 보호, MCP 23.976fps | `RUN=proof npm run test:browser -- movie-proof queue mcp` |
| 렌더 대기열에서 순서 변경·정지·재시도, 출력 중 컷 삭제와 MP4·PNG·WAV·ZIP 확인 | `RUN=queue npm run test:browser -- queue queue-recovery mcp postflight bitrate` |
| 출력 확인 중 여섯 장을 30번 오갈 때 번호와 합성 요청 수, 속도 변경·닫기 때 자원 해제 | `RUN=frameback npm run test:browser -- inspect-cache inspect-output` |
| 출력 전 원본 합성, 8종의 속도와 중첩 컷, 자막 유무, 59.94fps MP4 및 MCP | `RUN=inspect npm run test:browser -- inspect-output rate-export editions mcp` |
| MP4 프레임 속도 8종, 60fps 원본의 화면 번호, 역재생, AAC, 자막 ZIP | `RUN=rates npm run test:browser -- rate-export view-commands mcp` |
| 두 버전에서 1시간 시퀀스의 12,000개 마커 표시, 확대 지연 비교 | `BASE_REF=a3bce9d RUN=marks npm run bench:recheck -- dense-markers` |
| 마커 목록 범위 이동, 간격 정리, 위치 충돌과 실행 취소, MCP | `RUN=markers npm run test:browser -- marker-list dense-markers mcp` |
| 5시간 135,000개 마커의 표시, 키보드 이동, 확대와 6px 오차에서 맞춤 | `RUN=marks npm run test:browser -- dense-markers navigation gestures` |
| 9,000컷에서 이전 클립 선택 30회, 한 트랙과 연결된 오디오 2,800개 | `RUN=select npm run test:browser -- dense-selection track-select` |
| 같은 클립으로 포인터 입력부터 다음 화면 콜백까지 두 버전 비교 | `BASE_REF=adbaf7d RUN=select npm run bench:recheck -- dense-selection` |
| 1시간 5트랙 9,000컷에서 확대, 키보드 포커스, 다중 선택, 드래그와 취소 | `RUN=dense npm run test:browser -- dense-timeline large group` |
| 중첩 시퀀스 경계 전환 5종, 30·60fps와 겹친 내부 레이어 색상·음향, 펼치기 보호 | `RUN=seams npm run test:browser -- nested-transition transition unpack` |
| 9,000클립에서 480회 탐색과 MP4 두 편의 전환 전후 픽셀 비교 | `RUN=seek npm run test:browser -- frame-index large sequence-layers transition` |
| 메모에 답글 쓰기, 수정·검색·해결·삭제 후 복구, CSV와 MCP 전송 범위 | `RUN=thread npm run test:browser -- replies notes mcp agent` |
| 검토 메모의 시점 고정, 필터·한글 CSV, 저장·복원과 선택 전송 | `RUN=feedback npm run test:browser -- notes mcp agent` |
| 양방향 영역 추적, 수동 보정, 재시작, MCP 경로와 출력 대조 | `RUN=paths npm run test:browser -- track-mask mosaic adjustment` |
| 페더와 그라데이션의 캐시와 직접 합성 비교, 27개 화면 알파 전수 검사, 8장씩 24회 | `RUN=mask-rate npm run test:browser -- mask-rate` |
| 화면 위 두 지점 및 선 이동, 취소·실행 취소, 키 보간과 90° 회전 | `RUN=handles npm run test:browser -- gradient-handles overlay` |
| 그라데이션 위치 키와 보간, 분할 후 시퀀스 중첩·복원, 60fps에서 120장 위치 대조 | `RUN=grad-keys npm run test:browser -- gradient-keys gradient` |
| 비네팅과 선형 마스크, 좌표 이동과 반전, 다각형을 겹친 MP4 60장과 상위 트랙 확인 | `RUN=gradient npm run test:browser -- gradient adjustment polygon` |
| 일반 클립과 조정 레이어의 반전·페더 경계, 다시 열기와 60프레임 출력 | `RUN=edges npm run test:browser -- soft-mask track-mask mosaic` |
| 조정 레이어 안팎의 모자이크와 120프레임 MP4 세부 무늬 변화 | `RUN=pixels npm run test:browser -- mosaic grade adjustment` |
| 중첩과 메인의 같은 장면 비교, 상위 흑백 레이어와 잘라낸 경계, 이동·취소와 MCP | `RUN=compare npm run test:browser -- path-preview sequence-nav sequence` |
| 세 번 배치한 시퀀스의 잘린 구간 제외, 내부 장면의 사용 위치, 메인 이동·취소와 MCP | `RUN=uses npm run test:browser -- sequence-uses sequence-nav path-preview` |
| 시퀀스 3,000개에서 검색과 전체 복원 22회, 키보드 탐색과 목록 끝 진입 | `RUN=seq-bin npm run test:browser -- sequence-bin` |
| 시퀀스 이름 변경과 하위 사본 독립 복제, 미사용 제거·취소 및 MP4 240장 | `RUN=catalog npm run test:browser -- sequence-catalog independent sequence-source mcp` |
| 중첩 내부를 4초→2초→5초로 바꾼 뒤 한 배치의 길이 맞추기, 충돌·복원·MP4 210장 | `RUN=seq-fit npm run test:browser -- fit-sequence sequence-source mcp` |
| 시퀀스 원본 모니터의 I/O, 33프레임 삽입·덮어쓰기, 재진입 위치, MP4 180장 대조 | `RUN=partial npm run test:browser -- sequence-source sequence sequence-nav mcp` |
| 같은 시퀀스의 두 번째 배치, 깊이 두 단계에서 이동·트림·복원, 채팅과 MCP의 재생 위치 | `RUN=nav npm run test:browser -- sequence-nav sequence independent mcp` |
| 중첩 시퀀스 하나만 펼치고 저장·복원 후 240프레임과 스테레오 오디오 대조 | `RUN=expand npm run test:browser -- unpack sequence-volume sequence transition` |
| 중첩 시퀀스의 페이드·음량 키, 공유 배치와 분할 후 WAV·AAC 대비 | `RUN=nested npm run test:browser -- sequence-volume sequence independent` |
| 앞·중간·뒤 음향 비교로 +3→+13프레임 추정, 취소·저장·채팅·MCP | `RUN=drift npm run test:browser -- sync-drift camera-time sync-audio` |
| 멀티캠 두 지점 보정, 컷 경계와 MP4 240장·기준 소리 비교 | `RUN=clocks npm run test:browser -- camera-time multicam-trim sync-audio` |
| 텍스트 탭을 불러올 때 첫 요청을 차단하고 다시 열기, 자막 5천 개 검색과 키보드 이동 | `RUN=text npm run test:browser -- panels captions many-captions languages` |
| 멀티캠 변환 전후 WAV 대조, 일정한 지연과 두 방향의 시간 차이, 30·60fps MP4 원본 번호 | `RUN=angles npm run test:browser -- flatten-camera camera-time mcp` |
| 멀티캠의 마이크 원음 비교, 무음, 컷 따라 듣기, 실제 녹음 7구간과 재생 유지 | `RUN=listen npm run test:browser -- camera-listen shortcuts multicam` |
| 두 카메라의 보정된 소리를 12프레임씩 겹쳐 WAV와 MP4 전환 14지점 및 영상 240장 대조 | `RUN=mic-fade npm run test:browser -- camera-crossfade follow-camera pin-camera mcp` |
| 2번 보조 마이크 고정과 두 지점 싱크, 다시 열기, MP4 240장·주파수·WAV 샘플 대조 | `RUN=fixed npm run test:browser -- pin-camera follow-camera camera-audio camera-listen mcp` |
| 마이크 전환, 8개 신호의 위치와 주파수, MP4 240장과 일반 컷 변환 전후 WAV 비교 | `RUN=miccuts npm run test:browser -- follow-camera camera-audio flatten-camera mcp` |
| 멀티캠 음원 두 개, 싱크가 변하는 240프레임과 WAV·AAC 신호 시점 검증 | `RUN=mics npm run test:browser -- camera-audio camera-time mcp` |
| 멀티캠 컷 드래그와 교체, 매 프레임 전환하는 240컷 | `RUN=cam npm run test:browser -- multicam-trim multicam-dense` |
| 멀티캠 재생 중 두 번째 프록시 완료, UHD 두 트랙 편집 중 영상·음향 동기 | `RUN=multi npm run test:browser -- proxy-multicam live-uhd` |
| 두 트랙의 컷을 한 장씩 왕복하며 프레임 번호, 연속 읽기, 방향 전환과 연속 입력 확인 | `RUN=step npm run test:browser -- stepping inspector-bundle` |
| BPM으로 간격 계산, 탭 템포, 마커 유지, 취소와 MCP 스키마 | `RUN=tempo npm run test:browser -- tempo montage mcp` |
| 내장 음악과 영상 6개로 배치 전 재생, 위치 보존, 복원과 MP4 대조 | `RUN=music npm run test:browser -- montage-preview` |
| 강세 마커 10개 사이에 9컷 자동 배치, 소스 구간·충돌·실행 취소·채팅, 300프레임과 WAV 대조 | `RUN=cuts npm run test:browser -- montage panels mcp` |
| 영상 속 타격음, 기존 마커 보존과 선택 적용, 채팅과 MCP | `RUN=beats npm run test:browser -- beats analysis mcp` |
| 셔틀 재생의 앞뒤 프레임 순서와 배속, 음향 전환과 반복, 모듈 로드 실패 복구 | `RUN=review npm run test:browser -- shuttle inspector-bundle mcp` |
| 오디오 준비를 66ms 늦추고 전환 시점과 음소거 전후의 샘플 위치 검증 | `RUN=defer npm run test:browser -- late-audio live-mix live-fader` |
| 700Hz 대역 EQ 드래그와 Esc, 원음 비교와 저장, 디코더 설정 횟수 및 출력 신호 7곳 | `RUN=eq-live npm run test:browser -- live-equalizer equalizer live-fader live-mix` |
| 트랙 게인 드래그 중 출력 샘플, Esc와 실행 취소, 재시작 후 값 확인 | `RUN=fader npm run test:browser -- live-fader live-mix mixer` |
| 재생 중 음소거 6회, 영상 디코더 수, 오디오 샘플, 적용 직전 취소와 화면 전환 | `RUN=mix npm run test:browser -- live-mix live-edit live-repeat` |
| 구간 반복, 실시간 트림과 실제 출력 직전 음향 | `RUN=continuous npm run test:browser -- loop live-edit` |
| 분리 음원 싱크·재결합, 리플·삽입 동기화 | `RUN=sync npm run test:browser -- pair sync` |
| 출력 MP4·WAV 재분석, FFmpeg 대조, 오디오 트랙 없는 영상과 직접 쓰기 | `RUN=delivery npm run test:browser -- postflight` |
| 2배속과 음높이 보정, 통합 음량과 트루 피크 | `RUN=mix npm run test:browser -- pitch loudness` |
| 8트랙·4,096클립 게인과 처리 대상 검색 | `RUN=plan npm run test:browser -- audio-plan` |
| 중심 주파수 440Hz에서 +9dB, 원음과 WAV·MP4 비교, 프리셋과 오디오 분리 | `RUN=eq npm run test:browser -- equalizer audio-channels split-stereo` |
| 게인, 페이드, 정규화, 덕킹과 내장 음향 분리 | `RUN=sound npm run test:browser -- detach normalize volume duck mixer fades fade-shapes fade-handles crossfade audio-channels split-stereo` |
| 23.976·60fps와 가변 간격 영상, 음원·이전 예제의 원본 정보, MCP | `RUN=info npm run test:browser -- media-info probe mcp` |
| 30·60fps 프록시 생성·복원·삭제, 450장 FFmpeg 대조와 디코더 해상도 확인 | `RUN=proxies npm run test:browser -- proxy-rate proxy-batch proxy-warm proxy` |
| 60fps 원본 화면 번호, 30fps 전환, 한 프레임 중첩 구간 반복과 실시간 전환 | `RUN=sixty npm run test:browser -- preview-rate health mcp` |
| 프레임 누락 경고·첫 누락 위치·미리보기 축소 | `RUN=alerts npm run test:browser -- health` |
| 재생 중 선택·분할·취소와 네 화면 탐색 | `RUN=playback npm run test:browser -- live live-cuts layers` |

OpenTimelineIO와 CMX 3600 어댑터가 설치된 Python 환경에서는 `python3 scripts/verify_exchange.py .loop/evidence/tracks`로 독립 검사를 실행할 수 있습니다. 540프레임의 OTIO와 EDL, 세 영상과 연결된 오디오가 있는 300프레임 OTIO의 순서·이름·소스 참조를 비교합니다.

`npm run report`의 오디오 그래프는 10개 신호를 측정한 값입니다. 덕킹 전 탭이 입력 기준선입니다. 테스트 신호를 들을 때 낮은 음량에서 시작하세요. **출력한 WAV 비교**에서 같은 217Hz 입력의 2배속과 음높이 유지 역재생, 마스터 게인 조정 전후를 들어볼 수 있습니다. 첫 그래프는 둘째 초부터 25ms 동안의 왼쪽 채널 파형을, 다음 그래프는 20초 전체를 1,200구간으로 나눈 피크를 그립니다. 음량 비교 시 재생기 볼륨을 고정하세요. ZIP 검사에서도 그래프 탭과 오디오 파일, 길이, 청취 위치 유지를 확인합니다. 이 파일은 합성 시험 신호로 제작됩니다.

## 실습 프로젝트의 재생과 응답성 비교

[실습 버전](https://github.com/9min/framecut/commit/c35dc9ee7e348938bb667e52d44068e0e66f6a43)에서 `FRAMECUT_TEST_WHISPER=1 RUN=091 npm run check`를 실행했습니다. 단위 테스트 103개와 Chrome 과제 72개가 통과했습니다. 판정 기준과 수치는 [성능 기록](PERFORMANCE.md#멀티캠-실습과-다국어-자막을-추가한-뒤)에 있습니다.

두 버전의 4K 6초 원본, 프록시, 네 영상 탐색과 시작 시간을 번갈아 비교하는 명령입니다. 먼저 전체 검사를 마쳐 `.loop/media/long-gop.mp4`와 A·B를 만들어 둡니다. 개발 서버의 탐색 검사는 같은 테스트 코드를 두 소스에서 실행합니다. 시작 시간은 두 소스를 각각 빌드한 뒤 회차마다 새 창을 다섯 번 엽니다.

```sh
BASE_REF=e6c9ddd RUN=paired npm run bench:recheck -- stepping
BASE_REF=8dc9901 RUN=paired npm run bench:recheck -- live
BASE_REF=1f6f66b RUN=paired npm run bench:recheck -- multicam-dense
BASE_REF=19d2547 RUN=paired npm run bench:recheck -- large
BASE_REF=98989f0 RUN=seek npm run bench:recheck -- frame-index
BASE_REF=19d2547 RUN=paired npm run bench:recheck -- gestures
BASE_REF=09442a1 RUN=paired npm run bench:recheck -- proxy
BASE_REF=09442a1 RUN=paired npm run bench:recheck -- layers
BASE_REF=09442a1 RUN=paired npm run bench:recheck -- startup
```

`live`는 1080p 영상 두 개와 음향, 자막을 재생하면서 클립을 100번 선택합니다. 각 버전을 세 번씩 측정하여 입력부터 DOM 선택 반영까지와 다음 애니메이션 프레임에서 선택을 확인할 때까지의 p95, 재생 프레임 간격의 p95·p99·최대와 50ms 초과 횟수, 누락, 음향 버퍼 부족을 `live-paired.json`에 기록합니다.

이전 결과 폴더 `before`에 보관한 `Framecut-web.zip`과 현재 `dist`의 같은 50개 위치를 비교하려면 `BASE_RUN=before RUN=paired node tests/retention.mjs --seeks`를 실행합니다. 1080p 영상 두 개가 포함된 60초 백업을 두 정적 편집기에서 복원해 각각 3회 탐색합니다. 각 회차의 p99는 표본이 50개여서 최댓값에 해당합니다. 메모리 정리는 이 검사와 분리했습니다.

## 085 · 트랙 배치와 재생 중 편집 재검사

소스 배치 변경까지 포함한 `09442a1`에서 `FRAMECUT_TEST_WHISPER=1 RUN=085 npm run check`를 실행했습니다. 단위 98개와 Chrome 과제 68개가 모두 통과했습니다. 파일 선택이 누락된 083의 첫 결과도 남겼습니다. M1 출력은 FFmpeg로 읽은 540프레임이 전부 일치했습니다. 자막은 210~269프레임이고 클릭과 화면 표식의 최대 차이는 0.04ms였습니다. OpenTimelineIO 0.18.1에서 OTIO와 EDL의 세 구간을 대조했습니다.

M5 Pro의 Chrome 159에서 `live-cuts`는 1080p 두 영상과 자막을 재생하며 전체 분할 50회와 실행 취소 50회를 번갈아 보냅니다. 키 입력부터 타임라인의 클립 개수가 바뀐 것을 다음 애니메이션 프레임에서 확인할 때까지 잰 값입니다. 첫 p95가 26.9ms로 070의 18.7ms보다 커서 `RUN=085-cuts-a node tests/live-cuts.mjs`처럼 실행 이름을 바꿔 세 번 더 측정했습니다. 19.3·21.5·26.8ms였고 네 번 모두 165프레임씩 제출했습니다. 누락과 오디오 예약 지연은 0건이었습니다. 한 번의 결과만으로 원인을 특정할 수 없어서 같은 기기로 기준 커밋과 번갈아 다시 측정합니다.

## 재생 중 분할과 긴 자막 목록 비교

`BASE_REF=48cf0e0 RUN=cuts npm run bench:recheck -- live-cuts`는 이전 커밋과 현재 HEAD를 임시 폴더에서 같은 테스트로 측정합니다. 두 버전의 순서를 1·2·2·1·1·2로 두고, 각 회차에서 분할과 복원을 100번 실행합니다. 측정 중 다른 브라우저 테스트는 중지합니다.

`BASE_REF=4d039a6 RUN=cues npm run bench:recheck -- many-captions`는 5천 개의 두 줄 자막을 가진 프로젝트에서 텍스트 탭을 열고, 검색 결과를 2,500개와 5천 개 사이에서 16번 바꿉니다. 한 문장으로 좁힌 뒤 검색어를 비우고 마지막 문장을 눌러 299,940프레임으로 이동하는지도 봅니다. 각 회차와 세 번의 중앙값을 `many-captions-paired.json`에 보관합니다. `RUN=cues-final npm run test:browser -- many-captions`로 표시 줄 수, 축소 클립의 폭과 키보드 탐색도 확인합니다.

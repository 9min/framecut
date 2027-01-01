# Framecut 구현 안내

## 경계와 시간

시퀀스는 초당 30개의 정수 프레임으로 표현하고 구간은 시작을 포함하고 끝을 제외합니다. 소리의 내부 기준은 48kHz이며 한 프레임은 1,600샘플입니다. 비디오는 원본 프레젠테이션 시간에서 필요한 컷을 읽습니다. 내장 음향을 포함한 원본 참조와 B 테이크의 영상 참조를 분리합니다. 텍스트에 포함된 사용자 입력은 데이터로만 처리합니다.

| 영역 | 코드 | 회귀 과제 |
| --- | --- | --- |
| 불변 프로젝트·명령 | `src/model.ts`, `motion.ts`, `fades.ts`, `commands.ts` | 잘못된 구간·잠금·중복 거절, 400개 임의 리플, 분할 후 보간, 클립 경계 |
| 미디어와 렌더 | `src/media.ts`, `playback.ts`, `stills.ts` | 단일 프레임 탐색, 프레임별 닫기, 오디오 시계에 따른 제출, 투명 PNG |
| 출력 | `src/export.worker.ts`, `delivery.ts` | 전체·범위, 1080p·UHD, OPFS 스트림과 AAC 클릭 신호, WAV 24비트, PNG 픽셀 |
| 선택과 재사용 | `src/selection.ts`, `attributes.ts`, `source.tsx` | 그룹 잠금과 실행 취소, 선택한 속성만 이식, 원본 60~119프레임 삽입 |
| 속도와 전환 | `src/retime.ts`, `speed-audio.ts`, `transitions.ts` | 역재생·가속·정지 신호 검사, 다섯 전환의 출력 픽셀 검사 |
| 이미지와 자막 | `src/grade.ts`, `color-pipeline.ts`, `titles.ts`, `overlay.tsx` | WebGL2와 CPU 경로 비교, .cube 읽기, 마스크와 색상 키, 직접 조작과 복원 |
| 음향과 대사 | `src/mixer.ts`, `mixer-ui.tsx`, `speech.worker.ts`, `speech.tsx`, `scripts/voice.mjs` | 트랙·마스터 믹스, WAV와 AAC 채널 비교, 로컬 Whisper와 한국어 구절 편집 |
| 구간 분석 | `src/analyze.ts`, `analysis.worker.ts`, `quick.ts` | 플래시와 실제 컷 분리, 무음 여백과 선택적 리플 적용 |
| 컷 목록 교환 | `src/interchange.ts`, `exchange.tsx`, `scripts/verify_exchange.py` | 30fps OTIO·EDL 내보내기와 재구성, 별도 SDK로 컷 경계와 원본 위치 대조 |
| 가벼운 미리보기 | `src/proxy.tsx`, `proxy.worker.ts`, `wave.worker.ts`, `waveform.tsx` | 프록시 전환·생성 취소·영속화·삭제, 긴 GOP의 탐색 p95, 원본 출력 동일성 |
| 프로젝트 보존 | `src/store.ts`, `archive.ts` | IndexedDB 자동 저장, 여러 프로젝트와 백업, 새 브라우저에서 재출력 |
| 제작자 인터페이스 | `src/main.tsx`, `timeline.tsx`, `library.tsx`, `inspector.tsx`, `takes.tsx`, `versions.tsx` | 트림, 잠금, 겹치기, 비교, 세로 후보 채택 |
| 로컬 명령 및 앱 내 AI | `src/quick.ts`, `assistant.tsx`, `agent-ui.tsx`, `agent-input.ts`, `scripts/agent.mjs` | 무음 검출, 일괄 취소, 전송 필드 제한, 허용되지 않은 응답 거절 |
| 외부 제어와 도구 | `scripts/mcp.mjs`, `src/bridge.ts`, `pairing.tsx`, `tools.tsx` | 실제 stdio와 HTTP SDK 왕복, 승인·거부, 중복 요청과 재연결 경계 |

## 성능 결과 읽기

Web Audio의 진행 시각에 따라 미리 디코드해 둔 프레임 중 필요한 위치를 선택합니다. 재생 중 헤드와 시간 표시는 DOM에 직접 반영합니다. 탐색 요청은 가장 최근 요청만 남기고 이미 처리 중인 오래된 결과는 닫습니다. 미리보기와 출력은 같은 프레임 합성기와 믹서를 사용합니다. 독립 검증기는 FFmpeg로 생성한 영상에 넣은 식별 비트, 자막 영역, 플래시와 테스트 음향의 중심 시점을 검사합니다.

`bench:full`은 표시 장치 갱신율과 실제 프레임 도착을 분리하지 못합니다. 운영체제 합성기 이후의 실제 표시, 기기 음향 지연과 GPU 점유는 미측정입니다. 4K 프록시 탐색은 합성 소스 6초에서 25개 지점을 비교하는 과제입니다. 장시간 4K 다중 스트림이나 실제 휴대폰 원본으로 일반화할 수 없습니다.

## 설계 참조

- [OpenCut Classic](https://github.com/OpenCut-app/opencut-classic)의 편집기와 미디어 경계, [Kdenlive 프록시](https://docs.kdenlive.org/en/project_and_asset_management/project_settings/proxy_settings.html)의 편집과 출력 경로, [Shotcut](https://www.shotcut.org/features/)의 오디오 편집 방식을 참고했습니다. 엔진은 [Mediabunny](https://mediabunny.dev/)와 브라우저 미디어 API를 사용합니다.
- [Higgsfield](https://higgsfield.ai/blog/cinema-studio-guide), [Runway](https://docs.dev.runwayml.com/)와 [Topview](https://docs.topview.ai/)는 샷 단위 조정, 대체 영상의 범위와 여러 도입부를 비교하는 작업을 설계할 때 참고했습니다. 현재는 로컬 소재를 사용합니다.
- 연결 프로토콜은 [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)를 사용합니다. 공개 배포를 위한 다중 사용자 인증과 클라우드 작업 큐는 별도 작업입니다.

## 편집과 승인 경계

1. UI의 프로젝트 변경은 `Action`으로 표현합니다. `edit`에서 원본을 보존하며 다음 상태를 구성하고 잠금·시간·겹침·미디어 길이·효과를 검증합니다. 그룹을 움직일 때 상대 간격을 유지합니다. 속성을 붙여넣을 때에는 적용할 수 있는 대상을 항목마다 다시 계산합니다.
2. `Clock`에 원본 양끝과 가상 길이, 시작·종료 속도와 방향을 보존합니다. 속도를 적분해 원본 시각을 구합니다. 잘라낸 클립은 기존 가상 시간 위에서 위치만 바꿉니다. 음높이 유지 옵션도 원래 가상 시각에 고정합니다. 영상의 광학 흐름 보간은 지원하지 않습니다.
3. 외부 편집 제안은 `operation`에 등록된 40개 형식으로 받습니다. `tests/catalog.test.mjs`가 프로젝트 변경 명령과 공개 명령을 대조합니다. 원본·LUT 가져오기, 내부 클립 생성과 시퀀스 초기화는 로컬 처리 또는 별도 명령으로 분류합니다. 이 검사는 각 화면 버튼의 동등성까지 보장하지 않습니다.
4. 한국어 빠른 명령, 두 모델 어댑터와 MCP는 `plan`을 사용합니다. 편집기가 다른 리비전으로 넘어가면 이전 제안을 확정하지 않습니다. 브라우저에서 승인한 묶음은 한 번의 실행 취소 단위입니다.
5. 앱의 대화는 공급자마다 최근 여섯 번을 선택적으로 보낼 수 있습니다. 프로젝트 요약, 현재 지시와 허용한 이력을 전송합니다. 프레임, 데이터 URL, 파형, LUT 테이블은 제외합니다. 이력의 승인 결과는 당시 기록입니다. 후속 모델 요청은 현재 상태를 우선합니다.
6. 장면·무음 분석과 음성 추출은 별도 워커에서 처리합니다. 음성 인식의 경우 변환된 소리만 개발 서버가 받아 미리 지정한 로컬 도구로 처리합니다.

## 긴 프로젝트에서 측정하는 것

- `tests/large.mjs`는 1시간짜리 1,000컷 작업에서 확대 슬라이더를 20회 바꾸고 프레임 콜백까지 잽니다. 작은 클립은 버튼으로 남겨 두고 위치와 길이를 트랙 너비에 대한 비율로 표시합니다. 확대 상태를 타임라인 안에 두고 화면에 걸치는 클립과 주변 여유 영역만 그립니다. 전체 보기, 키보드 선택, Shift 추가 선택도 확인합니다.
- `tests/live.mjs`는 1080p 영상 2개, 두 음원과 자막을 재생하면서 마우스 클릭을 100회 반복해 클립을 바꿉니다. 선택 상태를 확인한 다음 프레임 콜백까지 측정합니다. 정지 상태의 분할·취소 검사와 구분합니다. 눈금자를 클릭하면 지정한 위치에 정지합니다. [Kdenlive 재생 중 컷 편집](https://docs.kdenlive.org/en/cutting_and_assembling/editing.html)을 참고해 시청각 결과가 같은 분할·마커·그룹 변경은 재생 중인 디코더와 오디오 예약을 유지합니다. `tests/live-cuts.mjs`가 50회의 전체 분할과 취소, 다시 실행과 저장을 검사합니다.
- `src/play-queue.ts`는 새 편집 상태의 영상 2장과 첫 오디오 블록을 병렬로 준비합니다. 기존 Web Audio 시간 축의 프레임 경계에서 화면을 교체하고 두 버스의 게인을 4ms에 걸쳐 교차합니다. 준비가 늦으면 다음 경계를 다시 잡습니다. 출력 전에 다시 편집하면 가능할 때 이전 예약을 취소합니다. `tests/live-edit.mjs`는 삭제·복원·W 트림·트랙 끄기와 재실행 중 캔버스 프레임 번호와 AudioWorklet으로 읽은 48kHz 신호 5개를 대조합니다. 물리 출력 장치의 지연은 포함하지 않습니다.
- `tests/lifecycle.mjs`는 프로젝트를 바꿀 때 입력 객체와 Blob 보유 개수를 셉니다. 저장에 성공한 후 원본 참조를 해제하며 실행 취소 시 IndexedDB에서 다시 불러옵니다. 측정한 개수는 프로세스의 전체 메모리와 다릅니다.
- `npm run bench:full`은 60초 재생과 50회 탐색을 세 번 수행합니다. 회당 1,800장 계산 일치, 제출 누락률 0.5% 이하, 최장 제출 간격 100ms 미만, 오디오 예약 지연 0회와 탐색 p95 120ms 이하를 확인합니다.

### 트랙 합성 및 컷 교환

[Kdenlive 타임라인](https://docs.kdenlive.org/en/user_interface/timeline.html)과 [시퀀스 메뉴](https://docs.kdenlive.org/en/user_interface/menu/sequence_menu.html)를 참고했습니다. `tracks.ts`의 순서는 화면 위부터 아래까지입니다. 오디오와 영상은 종류별로만 재정렬하며 영상은 역순으로 그린 뒤 T1을 합성합니다. 트랙이 없는 이전 프로젝트는 V1과 A1에 더해 V2 클립·잠금·비활성화·믹서 정보가 있으면 V2를 엽니다. OTIO의 영상 트랙은 아래부터 기록하며 빈 트랙과 이름은 Framecut 메타데이터에 보관합니다. [트랙 시험](../tests/tracks.mjs)에서 재정렬, 복원과 MP4 프레임의 밝기를 비교합니다.

### 인코딩 전후의 음량

사용자가 출력 후 검수를 선택한 경우에만 출력 워커에서 각 스테레오 블록을 인코더로 넘기기 직전에 계측합니다. 브라우저 다운로드에서는 동일한 Blob을 재사용합니다. 직접 쓰기를 사용하면 쓰기 스트림을 닫은 뒤 파일 핸들에서 읽습니다. 분석 워커는 오디오만 순차적으로 디코딩하고 샘플을 읽을 때마다 닫습니다. 검수 창을 닫으면 작업을 중단하고 재생 URL을 해제합니다.

MP4의 첫 AAC 패킷에는 음수 시각의 예열 샘플이 포함될 수 있습니다. `output-level.ts`는 각 패킷의 시작을 48kHz 샘플 번호로 환산하고, 0번 이전은 부분 패킷까지 제거합니다. 끝 패딩은 플레이어가 재생하는 대로 남깁니다. `tests/postflight.mjs`는 FFmpeg로 읽은 실제 샘플 수와 두 음량 지표, 피크 위치를 검수합니다. 사용자가 검수를 중단해도 저장이 끝난 파일은 유지됩니다.

### 속도 변경과 음높이 유지

[Kdenlive의 속도 변경](https://docs.kdenlive.org/en/cutting_and_assembling/editing.html)과 [SoundTouch의 템포와 재생률 구분](https://www.surina.net/soundtouch/)을 참고했습니다. `stretch.ts`에 스테레오 WSOLA를 구현했습니다. 48kHz에서 20ms씩 전진하며 ±10ms에서 두 채널을 함께 비교해 겹치는 파형을 찾습니다. 가상 클립의 1초 경계마다 새로 시작합니다. 탐색할 때 앞부분 전체를 처리하지 않고, 트랙마다 현재 재생 중인 클립의 음높이 보정 결과를 최대 1초만 보관합니다. 이 경계에서 약한 울림이나 변조가 생길 수 있습니다. 페이드, 음량 키프레임과 믹서 게인은 보정 후 적용합니다.

`tests/pitch.mjs`는 217Hz를 2배속과 음높이 유지 역재생으로 비교하고 43프레임에서 분할한 WAV를 원본 출력과 대조합니다. 50→150% 램프 출력은 MP4 영상의 300개 원본 프레임 번호와 AAC에서 추정한 주파수로 검사합니다. `tests/voice.mjs`는 macOS 합성 대사를 125%로 재생해 로컬 음성 인식으로 전달합니다.

### 영상의 소리 분리

[Shotcut의 오디오 분리 흐름](https://forum.shotcut.org/t/how-do-i-separate-video-and-audio-on-timeline/17351)을 참고했습니다. `audio-edits.ts`가 잠금·겹침·채널 설정을 검사합니다. 새 음원 클립은 파일을 복제하지 않고 원본의 시간·속도·페이드·게인을 공유합니다. 원본 영상의 소리를 끄는 작업까지 한 번에 적용합니다. `tests/detach.mjs`는 믹서 솔로와 밸런스가 켜진 상태에서 전후 WAV를 바이트 단위로 대조합니다.

### 피크 측정

[Audacity 정규화 설명](https://manual.audacityteam.org/man/normalize.html)을 참고했습니다. 분석 워커는 선택한 클립들의 48kHz 좌우 PCM을 순서대로 읽고 클립별 최대 샘플만 보관합니다. 원본의 게인을 제외한 분석값으로부터 현재 피크와 제안 게인을 계산합니다. 그룹의 상대 음량을 유지할 때 한 클립이라도 한도에 도달하면 전체의 조정 폭을 함께 제한합니다. `tests/normalize.mjs`가 두 방식의 WAV 출력과 한국어 명령을 검사합니다.

### 동시 디코딩과 실패 처리

각 영상 트랙과 전환의 양쪽 프레임을 동시에 요청하고, 준비된 순서와 무관하게 트랙 순으로 합성합니다. 일부 요청이 실패하면 나머지까지 완료한 뒤 도착한 샘플을 닫습니다. 탐색을 취소할 때도 모든 디코더에 정리 요청을 보냅니다. `tests/layers.test.mjs`는 실패와 취소 시 호출 순서를 검사합니다. `tests/layers.mjs`는 다른 시간 위치에서 시작한 네 개의 1080p 영상을 한 캔버스에 배치하고 각 화면에 찍힌 원본 프레임 번호를 비교합니다.

### 음량 키프레임

[Kdenlive의 오디오 레벨 편집](https://docs.kdenlive.org/en/effects_and_filters/audio_effects/volume_and_dynamics/volume_keyframable.html)을 참고했습니다. `volume`은 시퀀스의 프레임과 클립 게인에 더할 dB를 받습니다. 저장할 때는 페이드와 같은 클립 내부의 시간으로 변환합니다. 분할은 시간을 유지하고 속도 변경과 속성 붙여넣기는 길이에 맞춰 위치를 바꿉니다. 일반 재생과 속도 변경 모두 같은 보간식을 사용합니다.

### 오디오 덕킹

[Audacity Auto Duck](https://manual.audacityteam.org/man/auto_duck.html)의 기준 트랙·감지 문턱·짧은 쉼 설정을 참고했습니다. 선택한 클립 구간만 분석하고, 기준 트랙 두 채널의 프레임별 평균 제곱을 비교합니다. 감지 구간 사이가 설정한 쉼 길이 또는 페이드 두 개보다 짧으면 합칩니다. 결과는 시퀀스 프레임 기준 `volume` 제안입니다. 문장을 인식하는 기능과는 별도로 동작합니다.

### 재생 중 선택과 스냅

미디어 목록은 프로젝트가 같으면 카드와 썸네일을 다시 그리지 않습니다. 이벤트 핸들러는 마지막으로 반영한 입력을 읽으므로 소스 삽입과 자막 이동은 현재 선택을 따릅니다. 타임라인은 원본 ID를 색인으로 만들고 클립별 파형과 썸네일의 입력이 바뀐 경우에만 다시 그립니다.

[Premiere의 트랙 동기화](https://helpx.adobe.com/nz/premiere/desktop/edit-projects/change-clip-sequence/sync-lock-to-prevent-changes.html)와 [Kdenlive의 간격 도구](https://docs.kdenlive.org/en/user_interface/menu/tool_menu.html)를 참고했습니다. Framecut은 삽입과 리플 참여 여부를 독립적으로 저장합니다. `tracks.sync`가 없으면 삽입은 지정한 트랙에서만, 리플은 잠기지 않은 모든 트랙에서 실행됩니다. `tests/sync.test.mjs`는 트랙 삭제와 재생성, OTIO 왕복, 잠금과 트림의 우선순위를 확인합니다. `tests/sync.mjs`는 오디오 분리 후 재시작, 삽입, 삭제 뒤의 PCM을 대조합니다.

스냅은 포인터가 실제로 이동하면 마커와 이동하지 않는 클립의 양 끝을 모아 정렬합니다. 드래그 중에는 움직이는 경계별로 이진 탐색한 위치의 양옆과 현재 재생 헤드를 비교합니다. 모두 8픽셀 밖이면 사용자의 이동량을 유지합니다. `tests/snap.test.mjs`가 후보 전체를 비교하는 방식과 대조하고 `tests/live.mjs`가 재생 중 선택 반응과 지연을 기록합니다.

### 긴 시퀀스의 오디오 처리

`audio-plan.ts`가 선택 범위와 겹치는 음원만 추립니다. 컷의 시작 순서로 한 번씩 열고 끝난 항목은 버립니다. 실제 샘플을 더하는 순서는 프로젝트에 기록한 클립 순서입니다. 48kHz는 재보간을 건너뛰고 두 채널이 같은 볼륨 키와 페이드 값을 공유합니다. 디코더에서 받은 PCM을 복사하는 공간도 재사용합니다.

- `tests/audio-plan.mjs`는 Chrome에서 합성 30분, 8트랙, 4,096개 클립, 512개 원본의 처리 대상 검색과 게인 계산을 이전 방식과 7회 교차 비교합니다. 이 수치에는 PCM 디코딩·합산·인코딩이 들어가지 않습니다.
- `tests/audio-plan.test.mjs`는 길이가 다른 48kHz 스테레오와 44.1kHz 모노 패킷, 음량 키, 페이드, 밸런스, 트랙 중첩, 구간 경계에서 혼합 후 Float32 결과를 독립 계산과 바이트 단위로 대조합니다.

### 마스터 통합 음량 측정

[ITU-R BS.1770-5 부속서 1과 2](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I%21%21PDF-E.pdf)의 48kHz 계수와 측정 절차를 참고했습니다. `loudness.ts`는 스테레오 K 가중 필터 후 400ms 구간을 100ms씩 이동하며 절대 −70 LUFS, 상대 −10 LU 기준을 적용합니다. 마지막 불완전 구간은 통합 음량에서 제외합니다. 피크는 4배 보간한 값과 입력 샘플의 최대 절댓값을 함께 비교합니다. 구간 양끝은 무음으로 연장합니다. 그래프는 최대 180개 막대에 가장 큰 순간 음량과 해당 400ms 구간의 중앙 프레임을 저장합니다.

분석 워커에서 믹서가 적용된 신호를 순차 처리합니다. 목표에 필요한 마스터 게인을 0.1dB 단위로 계산하고 트루 피크 상한에 맞춰 내림합니다. 예상 LUFS는 게인만 더한 값입니다. 적용 후에는 절대 게이트를 통과하는 신호가 달라질 수 있어 다시 측정합니다. `tests/loudness.mjs`가 조정 전후 WAV를 FFmpeg의 ebur128로 대조하며 `tests/loudness.test.mjs`는 경계, 짧은 음원, 무음과 샘플 사이 피크를 확인합니다. 공식 인증을 받은 계측기는 아닙니다.

### 구간 반복 재생

`repeat.ts`가 반복해도 계속 증가하는 출력 프레임 번호를 시퀀스의 IN·OUT 구간으로 변환합니다. 영상 번호, 오디오 예약과 미터가 같은 시간 기준을 사용합니다. 구간 중간부터 시작하면 첫 구간만 짧아집니다. 재생을 멈추거나 편집 상태가 바뀌면 큐를 닫고 비트맵과 오디오 노드를 해제합니다.

- 음향은 12프레임 이하면 한 번에 준비합니다. 13프레임부터 2초까지는 첫 회차를 스트리밍한 뒤 같은 PCM을 Web Audio의 반복 버퍼로 재사용합니다. 더 긴 구간은 순차적으로 다시 읽습니다.
- 영상은 12프레임 이하이고 미리보기 해상도의 RGBA 합계가 48MiB 이하일 때만 반복용 비트맵을 보관합니다. 더 큰 구간은 디코더가 다음 영상을 미리 준비합니다.
- `tests/loop.mjs`가 실제 출력 직전 신호와 원본 번호를 대조합니다. 반복점의 앞뒤 샘플을 임의로 바꾸거나 자동 크로스페이드하지 않습니다.

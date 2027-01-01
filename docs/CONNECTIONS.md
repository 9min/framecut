# 편집 명령과 AI 연결

[Framecut](../README.md) · [편집 가이드](EDITING.md) · [테스트와 빌드](TESTING.md)

**빠른 명령**은 로컬에서 정해진 한국어 문장 형식을 처리합니다. 한 줄에 하나씩 적고 변경 내역을 확인합니다. 여러 변경을 한 번에 적용하고 한 번에 취소할 수 있습니다. 아래 예시는 A와 B를 순서대로 배치한 시퀀스를 가정합니다.

```text
3초부터 5초까지 리플 삭제
7초부터 9초까지 자막 컷 너머의 소리
B.mp4 음량 -6dB
```

클립 선택 후 `0초에 크기 100%`와 `3초에 크기 118%`를 두 줄에 넣어 확대를 만들거나 `페이드 아웃 2초`를 입력해 보세요. 키프레임 시간은 시퀀스 기준입니다. **무음 정리**는 선택한 원본 소리에서 −42dBFS보다 조용한 구간을 분석합니다. 짧은 숨소리를 잘라내지 않도록 최소 길이와 여백을 정하고, 유지할 구간을 체크 해제하세요. 무음 정리는 분석한 트랙과 리플 동기화가 켜진 잠금 해제 트랙에 적용됩니다.

자막을 다른 언어로 준비할 때 `T1 이름 한국어`, `T1 자막 복제 English`를 순서대로 실행합니다. 원문은 숨기고 사본을 선택합니다. `T1 자막 선택`은 편집·자막 파일의 대상만 바꿉니다. `T1만 표시`는 편집 대상으로 선택하고 다른 자막을 숨깁니다. `자막 트랙 추가 일본어`는 빈 트랙을 만듭니다.

`edit_preview`에 `{"type":"captionTrack","lane":"T1","action":"duplicate","name":"English"}`를 보내고 적용한 뒤 `editor_context`로 새 클립 ID를 읽습니다. `change`의 `patch.text`로 문구를 바꿉니다. `action`은 복제 외에 `target`과 `solo`를 받습니다. `caption`은 `lane`을 생략하면 `tracks.target` 또는 T1에 씁니다. `captionStyle`의 `all`은 그 클립이 속한 자막 트랙에만 적용합니다.

`A1 리플 동기화 끄기`, `T1 삽입 동기화 켜기`로 편집에 따라 움직일 트랙을 정합니다. MCP에는 `{"type":"sync","lane":"A1","mode":"ripple","on":false}`를 사용합니다. `editor_context`의 `tracks.sync`에 기록이 없는 트랙은 리플 켜짐, 삽입 꺼짐입니다. 트림 대상은 `ripple`의 `primary`로 지정합니다. 대상 트랙의 동기화가 꺼져 있어도 직접 트림할 수 있습니다. `primary`와 `lanes`는 동시에 지정할 수 없습니다.

선택한 컷의 원본을 바꿀 때는 `{"type":"replaceSource","id":"클립 ID","asset":"새 원본 ID","offset":60,"frame":90}`처럼 요청합니다. 새 원본의 60번 프레임을 타임라인 90번 프레임에 맞춥니다. `frame`을 생략하면 `offset`은 원본 IN입니다. 영상과 분리 오디오가 같은 구간과 속도로 연결되어 있으면 둘을 한 번에 바꿉니다. 한쪽 ID만 지정하세요. 새 원본의 길이나 소리가 부족하면 변경을 거절합니다.

3점·4점 편집은 `place`의 `fit`으로 지정합니다. 예를 들어 `{"type":"place","mode":"overwrite","asset":"원본 ID","lane":"V1","audio":"A1","offset":30,"len":120,"frame":60,"fit":{"end":150,"method":"speed","preservePitch":true}}`는 원본 30~150을 타임라인 60~150에 133.333…%로 맞추고 A1도 동일하게 조절합니다. 양쪽 모두 끝은 제외합니다. `method`가 `sourceIn` 또는 `sourceOut`이면 원본의 한쪽 끝을 고정해 타임라인 길이를 맞춥니다. `timelineIn` 또는 `timelineOut`이면 원본 전체 길이를 타임라인 한쪽에 정렬합니다. `speed`는 25~400%입니다. `mode`는 `insert` 또는 `overwrite`를 사용합니다.

소스 모니터의 작업은 `place`로 제안할 수 있습니다. 예를 들어 `{"type":"place","mode":"insert","asset":"원본 ID","lane":"V1","audio":"A1","frame":90,"offset":60,"len":60}`은 재생 시간 3초에 2초 분량을 영상과 음원으로 나눠 삽입합니다. `audio`가 `"off"`이면 영상만 배치합니다. 생략하면 영상에 소리를 포함합니다. 소리만 쓰려면 `lane`에 오디오 트랙을 지정하고 `audio`를 생략하세요.

오디오를 분리한 뒤 `오디오 싱크 맞추기`, `영상과 오디오 연결`, `오디오 다시 합치기`를 사용할 수 있습니다. 여러 후보가 있을 때는 두 클립을 직접 선택하세요. MCP는 `{"type":"pairAudio","id":"영상 ID","audioId":"음원 ID","mode":"move"}`처럼 입력합니다. 모드는 싱크 복원 `move`, 그룹 연결 `link`, 영상에 음향 편집을 합치고 별도 음원을 제거하는 `merge`입니다.

`{"type":"fitDuration","id":"클립 ID","frames":197}`은 지금 쓰는 원본 구간을 고정 배속으로 바꿔 길이를 정확히 197프레임에 맞춥니다. 기존 램프도 고정 배속으로 변경됩니다. `reverse`와 `preservePitch`를 생략하면 해당 설정은 유지합니다. `speed`의 시작과 끝 속도는 소수로 지정할 수 있습니다. 두 작업 모두 허용 속도 25~400%를 벗어나면 변경을 거절합니다.

왼쪽 끝을 끄는 편집은 `{"type":"fitDuration","id":"클립 ID","frames":163,"anchor":"end"}`로 요청합니다. 끝이 고정되고 뒤의 컷은 이동하지 않습니다. `"ripple":true`와 동시에 사용할 수 없습니다. 오른쪽 끝을 끄는 편집은 `"anchor":"start","ripple":false`를 지정합니다. 이웃 클립과 겹치는 요청은 거절됩니다.

같은 원본과 구간, 재생 속도를 공유하는 영상과 분리 오디오가 둘만 연결되어 있으면 `speed`와 `fitDuration`은 두 클립을 함께 바꿉니다. 한쪽 ID만 보내세요. `"linked":true`를 지정하면 조건에 맞는 연결 상대가 없을 때 요청이 실패합니다. `"linked":false`는 해당 ID만 변경합니다. `"ripple":false`는 뒤쪽 클립의 위치를 유지합니다.

배속을 바꾸며 음높이를 보존하려면 `속도 125% 음높이 유지` 또는 `속도 50%에서 150% 역재생 음높이 유지`를 입력합니다. MCP의 `speed` 작업도 `{"type":"speed","id":"클립 ID","from":125,"preservePitch":true}`를 받습니다. `false`는 보정을 끄고, 생략하면 현재 설정을 따릅니다. 정방향 100%로 원속 복귀 시에는 일반 재생으로 돌아갑니다.

- `빈 구간 닫기 열기` 또는 `editor_transport`의 `{"type":"open_panel","name":"gaps"}`로 검색 범위와 결과를 검토합니다. `현재 빈 구간 닫기`, `V1 A1 3프레임 이하 빈 구간 제거`, `모든 빈 구간 닫기`는 변경을 먼저 제안합니다.
- `edit_preview`의 `{"type":"closeGaps","lanes":["V1","A1"],"maxFrames":3,"includeStart":false}`로 3프레임 이하의 중간 여백만 정리합니다. 트랙을 생략하면 전체에서 공통 여백을 찾습니다. `frame`으로 해당 위치 한 곳 또는 `range`의 `a`와 `b`로 검색할 구간을 지정합니다. 범위의 일부만 걸친 여백은 남습니다.

특정 트랙만 편집할 때는 `3초부터 5초까지 V1 T1 들어내기` 또는 `3초부터 5초까지 V1 리플 삭제`처럼 트랙을 적습니다. MCP의 `edit_preview`에서도 `{"type":"lift","a":90,"b":150,"lanes":["V1","T1"]}`로 뒤 클립을 남기고 해당 구간을 비웁니다. `type`을 `ripple`로 바꾸면 뒤 클립을 앞으로 당깁니다. `lanes`를 명시하면 시퀀스 마커는 제자리에 남습니다. 잠긴 트랙이나 없는 트랙을 명시하면 전체 요청이 거절됩니다.

### 채팅에서 화면 조작하기

- `현재 컷으로 구간 지정`, `선택한 클립으로 구간 설정`은 `editor_transport`에 `{"type":"mark_range","source":"clip"}` 또는 `{"type":"mark_range","source":"selection"}`을 보냅니다. 응답의 `range`는 현재 시퀀스의 시작 프레임과 포함되지 않는 끝 프레임입니다.
- `이전 편집점`, `다음 마커`, `구간 시작으로 이동`처럼 요청하거나 `{"type":"jump","to":"nextMarker"}`를 지정합니다. `previousPoint`와 `nextPoint`는 컷과 마커를 포함하고 `previousMarker`와 `nextMarker`는 마커만 찾습니다. `in`과 `out`은 해당 지점으로 이동합니다. 응답의 `frame`은 이동한 위치입니다.

빠른 명령에서 화면 조작은 한 번에 하나씩 입력합니다. **변경 미리보기**를 누른 뒤 조작할 위치와 내용을 확인하세요. 앱에서 연결한 Codex와 Claude도 화면 조작을 제안할 수 있습니다. **화면 조작 실행**을 누르면 적용됩니다. 위치 이동과 미리보기 설정은 편집 실행 취소 목록에 쌓이지 않습니다.

| 목적 | 빠른 명령 |
| --- | --- |
| 사용한 원본과 제외할 파일 확인 | `타임라인 백업 준비` |
| 프로젝트 검색과 복제 | `여름 인터뷰 프로젝트 찾기`, `프로젝트 사본 만들기` |
| 예제 프로젝트 | `멀티캠 실습 열기`, `여행 필름 샘플 열기` |
| 재생과 위치 | `재생`, `일시 정지`, `3.5초로 이동`, `원본 프레임 찾기` |
| 구간 | `1초부터 4초까지 구간 설정`, `구간 반복 켜기`, `구간 해제` |
| 여러 원본의 편집용 사본 준비 | `프록시 관리 열기` |
| 화면 분석 | `밝기 파형`, `RGB 퍼레이드`, `벡터스코프`, `히스토그램`, `영상 스코프 닫기` |
| 미리보기와 도구 | `미리보기 60fps`, `미리보기 30fps`, `미리보기 540p`, `안전 영역 켜기`, `스냅 끄기`, `트랙 관리 열기`, `오디오 믹서 열기` |
| 가독성 | `자막 가독성 검사`, `T2 자막 검사` |
| 영상 목표 비트레이트 | `8Mbps MP4 내보내기`, `구간 언어별 25fps 5.5Mbps MP4 일괄 내보내기` |
| 출력 프레임 확인 | `구간 23.976fps MP4 출력 19번째 프레임 확인`, `출력 1번 프레임 확인` |
| MP4 프레임 속도 | `23.976fps MP4 내보내기`, `구간 59.94fps MP4 내보내기`, `구간 언어별 60fps 내보내기 준비` |
| 언어별 출력 | `언어별 MP4 일괄 내보내기`, `구간 언어별 내보내기` |
| 파일 | `미디어에만 가져오기`, `타임라인에 가져오기`, `구간 WAV 내보내기`, `MP4 내보내기 준비`, `PNG 내보내기` |

창이 열려 있을 때는 다른 화면 조작을 보낼 수 없습니다. 사용자가 창을 닫은 뒤 `editor_context`의 `viewer.panel`이 비어 있는지 확인하세요. 누락된 파일을 다시 연결할 때도 브라우저에서 사용자가 직접 원본을 선택합니다.

`prepare_export`에 `bitrateMbps`를 넣으면 MP4의 H.264 목표 비트레이트를 지정합니다. 예를 들어 `{"type":"prepare_export","format":"mp4","size":1080,"fps":25,"bitrateMbps":8.2,"useRange":false}`는 저장 창에서 8.2 Mbps를 미리 채웁니다. 범위는 0.5~120, 간격은 0.1입니다. 생략하면 해상도와 출력 프레임 속도에 맞는 표준값을 제안합니다. 실제 저장은 편집기에서 확인합니다.

`prepare_export`에 `inspectFrame`을 지정하면 MP4 확인 화면을 엽니다. `{"type":"prepare_export","format":"mp4","size":1080,"fps":23.976,"useRange":true,"inspectFrame":19}`는 선택 구간에서 출력할 19번째 화면입니다. 번호는 1부터 시작하며 내보낼 프레임 수 이내여야 합니다. 화면은 브라우저에만 표시합니다. 모델에 영상이나 이미지를 전송하지 않습니다.

`prepare_export`의 `fps`에는 MP4와 언어별 ZIP에서 23.976, 24, 25, 29.97, 30, 50, 59.94, 60 중 하나를 숫자로 넣습니다. 생략하면 30입니다. 프레임 위치와 구간, 자막 시간은 항상 30fps 기준입니다.

`역방향 2배속 재생`, `4배속 재생`과 같이 탐색 방향과 속도를 지정할 수 있습니다. `editor_transport`의 `control`에 `{"type":"play","speed":-2}`를 보냅니다. 지원하는 값은 -4, -2, -1, 1, 2, 4입니다. `editor_context`의 `viewer.speed`는 정지 중 0입니다. 정방향 1배 외에는 음소거되며 셔틀 재생 중에는 `viewer.playback`에 `null`을 돌려줍니다. 클립 자체의 배속은 그대로입니다.

재생 중 `editor_transport`로 `range`, `repeat`, `clear_range`를 보내면 새 범위에 맞춰 재생이 이어집니다. 전환 직후 `editor_context`에서 `viewer.playing`과 재생 위치를 확인하세요.

`editor_transport`의 `control`에 `{"type":"prepare_project","action":"find","title":"여름 인터뷰"}`를 보내면 이 브라우저의 프로젝트 목록에서 검색합니다. 다른 프로젝트의 목록은 MCP에 반환하지 않습니다. `action`이 `archive`이면 현재 편집본의 타임라인 백업 옵션을 열고 브라우저에서 저장 결정을 기다립니다. `action`이 `duplicate`이면 `title`은 새 사본의 이름입니다. 열기와 사본 만들기는 사용자가 브라우저에서 선택합니다. 프로젝트 변경 후 새로 페어링하세요.

`editor_transport`의 `control`에 `{"type":"prepare_sample","sample":"studio"}`를 보내면 [멀티캠 실습](EDITING.md#멀티캠-실습)을 열지 묻습니다. `travel`은 여행 필름입니다. 브라우저에서 프로젝트가 바뀌면 기존 MCP 연결이 끝납니다. `editor_pair`로 새 코드를 발급해 다시 연결한 뒤 `editor_context`로 클립 ID를 확인하세요.

MCP에서 `editor_transport`의 `control`에 `{"type":"review_captions","lane":"T2","profile":"korean","minGap":2}`를 보내면 현재 프로젝트의 문제 자막을 최대 50개 반환합니다. `next` 값이 있으면 `offset`으로 이어서 받습니다. 기준은 `korean`, `children`, `plain` 중에서 고르고 `maxWidth`와 `maxCps`를 조정할 수 있습니다. `show:true`를 추가하면 브라우저에 검사 창을 엽니다. 제안된 줄바꿈은 `edit_preview`의 `change`에서 `patch.text`에 넣어 검토받습니다.

현재 시퀀스에서 언어별 영상과 자막 파일을 한 ZIP으로 받으려면 `editor_transport`의 `control`에 아래 내용을 보냅니다. `clean`은 현재 시퀀스 자막을 끈 MP4입니다. `"editions":"all"`은 숨겨진 언어까지 포함합니다. 저장 전 트랙을 다시 고를 수 있습니다. 언어별 출력에는 `checkAudio`를 켤 수 없습니다.

```json
{"type":"prepare_export","format":"mp4","size":1080,"useRange":false,"editions":["T1","T2","clean"]}
```

MCP의 `editor_transport`에서 `control`에 `{"type":"open_panel","name":"proxy"}`를 지정하면 프록시 관리 창이 열립니다. 브라우저에서 영상을 선택하고 직접 변환을 시작하세요.

**파일 선택**은 브라우저의 파일 창을 엽니다. 로컬 파일 경로나 URL을 제안에 넣을 수 없습니다. 내보내기는 저장 창을 열어 형식과 범위를 설정합니다. 실제 파일 저장은 사용자가 선택합니다. 앱에서 받는 모델 응답은 편집 목록과 화면 조작을 동시에 포함할 수 없습니다.

### 앱에서 Codex 또는 Claude에 요청하기

별도 터미널에서 원하는 공급자의 `OPENAI_API_KEY` 또는 `ANTHROPIC_API_KEY` 환경 변수를 설정한 뒤 프로젝트 폴더에서 `npm run agent`를 실행합니다. 모델은 앱에서 전송을 승인한 뒤에만 호출됩니다. API 사용료가 발생할 수 있습니다. 키를 프로젝트 파일, 브라우저 입력칸, 채팅 메시지에 넣지 마세요.

1. 터미널의 **연결 코드**를 **편집 명령 → AI 연결**에 붙여넣습니다. 코드가 유효한 동안 로컬 서버에 접근할 수 있으므로 공유하지 마세요.
2. Codex 또는 Claude를 고르고 지시를 입력합니다. [AI 전송 범위](EDITING.md#긴-프로젝트에서-필요한-편집-정보만-보내기)를 선택하세요. **전송 정보 확인 → 전송 내용 전체 보기**에서 제목, 파일명, 자막, 속성, 시간, 선택 구간과 지시를 확인합니다. 원본·썸네일·파형은 이 요청에서 제외됩니다.
3. **전송하고 제안 받기**를 누르면 대기·작성 상태와 제공되는 답변 일부가 보입니다. **요청 중지**로 중단할 수 있습니다. 답변이 끝나고 명령 검사가 끝나면 변경 목록을 표시합니다. **한 번에 적용**을 눌러야 편집됩니다. 전송한 요청은 취소하더라도 공급자 측 사용료가 남을 수 있습니다.
4. 사용이 끝나면 로컬 서버를 Ctrl+C로 종료합니다. 재시작할 때마다 다른 코드가 생성됩니다.

현재 프로젝트의 전체 정보가 12만 자를 넘으면 기본값인 **자동**에서 보내는 편집 정보의 범위를 줄입니다. **프로젝트 전체**를 직접 고르면 초과 시 전송을 막습니다. 일부만 보낼 때는 `project.partial`에 선택한 방식과 전체 컷·원본·마커 개수를 담습니다. 해당 범위에서 사용하는 원본과 카메라, LUT 이름은 포함되고 전체 프리셋 목록은 제외됩니다. 프로젝트 이름, 전체 길이와 트랙 설정은 유지됩니다. 외부 전송 전의 선택 및 재생 위치 변경 검사는 원래 프로젝트 상태를 사용합니다.

작성 중에는 설명만 표시합니다. [Codex CLI의 JSON 이벤트](https://learn.chatgpt.com/docs/non-interactive-mode)에서는 설명이 마지막에 한꺼번에 도착할 수 있습니다. [Claude의 부분 응답](https://code.claude.com/docs/en/agent-sdk/streaming-output)은 설명이 먼저 도착할 때만 이어서 표시됩니다. 도중에 연결이 끊기거나 편집 상태가 달라지면 해당 응답으로 편집을 제안하지 않습니다.

Codex CLI와 [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript)를 임시 작업 폴더에서 사용합니다. 앱의 AI 패널에서 모델별로 최근 6회의 대화를 기억합니다. 전송할 때마다 이전 대화를 포함할지 선택할 수 있습니다. 패널을 닫거나 연결을 끊으면 해당 대화는 앱 메모리에서 지워집니다. 외부 모델은 원본 장면을 보지 못합니다. API 키 없이 모의 응답으로 통신과 승인 흐름을 검사했습니다. 실제 계정별 모델 응답 품질과 과금은 확인하지 않았습니다.

### Codex·Claude Code 채팅에서 열린 탭 조작하기

MCP 서버를 클라이언트가 표준 입출력으로 직접 시작하도록 등록합니다. 저장소 루트에서 다음 명령을 실행하면 이 컴퓨터의 Node 실행 파일과 MCP 서버 경로를 확인할 수 있습니다.

```sh
node -p "process.execPath"
node -p "require('node:path').resolve('scripts/mcp.mjs')"
```

Codex 설정 예시의 두 경로를 위에서 확인한 값으로 바꾸세요. 프로젝트 자체는 사용자 설정을 수정하지 않습니다.

[Codex MCP 설정 안내](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)에 따라 `~/.codex/config.toml`에 서버 한 개를 등록할 수 있습니다.

```toml
[mcp_servers.framecut]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/framecut/scripts/mcp.mjs"]
```

[Claude Code MCP 설정 안내](https://code.claude.com/docs/en/mcp)에 따라 사용할 폴더에서 등록할 수 있습니다.

```sh
claude mcp add --transport stdio framecut -- "$(command -v node)" "$PWD/scripts/mcp.mjs"
```

- 클라이언트에서 “Framecut의 editor_pair를 호출해서 연결 코드를 보여줘”라고 지시합니다. 5분 안에 편집기 **MCP → 편집기 제어**에 일회용 코드를 넣습니다. 앱 내 AI 서버의 연결 코드와 용도가 다릅니다.
- 연결을 기다리는 동안 **연결 취소**를 누르거나 창을 닫으면 요청을 중단합니다. 15초 동안 응답이 없으면 종료합니다. 이미 사용했거나 만료된 코드는 `editor_pair`에서 다시 발급하세요. 연결된 상태에서 창을 닫으면 제어를 계속 사용할 수 있습니다. **연결 해제**를 누르거나 다른 프로젝트를 열면 종료됩니다.
- 연결하면 클라이언트가 현재 프로젝트의 파일명, 자막, 컷과 선택 상태를 읽고 재생 위치·구간·화질 등을 바꿀 수 있습니다. 작업이 바뀌면 새로 연결합니다. 클라이언트로 전달된 정보는 해당 클라이언트의 데이터 처리 설정을 따릅니다.
- “현재 프로젝트를 읽고 첫 클립의 1초~3초에 확대 키프레임을 제안해. 승인 후 세로 도입부 비교 창을 열어줘.”처럼 요청합니다. 편집기에서 변경 요청을 검토하고 승인합니다.
- `editor_loudness`에 현재 `projectId`, `revision`과 `"measurement":{"targetLufs":-16,"ceiling":-1}`을 보내면 마스터의 통합 음량과 트루 피크, 제안 게인을 반환합니다. `measurement` 안에 `"range":{"a":30,"b":150}`를 추가하면 해당 구간만 측정하고 변경은 제안하지 않습니다. 측정은 읽기 전용이며 전체 측정에서 반환한 `operations`를 `edit_preview`로 검토할 수 있습니다. 로컬 편집 명령에는 `마스터 음량 측정` 또는 `마스터 -16 LUFS 트루 피크 -1 dBTP`를 입력하세요.
- `V2 120BPM 4박 반복 배치 A.mp4 | B.mp4`는 시퀀스 전체에 두 원본을 2초마다 번갈아 배치합니다. MCP에서는 아래 `montage`에 `"tempo":{"bpm":120,"beats":4,"mark":true,"mergeTail":true}`를 추가합니다. `range`가 있으면 그 시작점부터 계산합니다. `mark`는 실제 컷 시작에 마커를 남기며 기본값은 꺼짐입니다. `mergeTail`은 반 컷 미만의 잔여 구간을 앞 컷에 합치며 기본값은 켜짐입니다.
- `마커 목록 열기`, `전체 마커 -2프레임 이동`, `전체 마커 4개마다 남기기`, `전체 마커 삭제`를 사용할 수 있습니다. `editor_transport`의 `open_panel` 이름은 `markerList`입니다. `edit_preview`의 `{"type":"editMarkers","target":{"first":30,"last":180},"mode":{"kind":"shift","frames":4}}`는 30~180번 프레임 양 끝을 포함해 4프레임 늦춥니다. `target`을 생략하면 현재 시퀀스의 모든 마커가 대상입니다. `mode`는 `{"kind":"remove"}`와 `{"kind":"thin","every":2,"keepLast":true}`도 지원합니다.
- `마커에 자동 배치 열기`로 목록을 열거나 `V2 마커에 반복 배치 B.mp4 | A.mp4`로 제안합니다. 빠른 명령은 같은 이름의 미디어가 하나일 때 원본의 첫 프레임부터 사용합니다. `반복`을 빼면 순서를 한 번만 사용합니다.
- `editor_transport`에는 `{"type":"open_panel","name":"montage"}`를 보냅니다. `edit_preview`의 작업 예시는 `{"type":"montage","lane":"V2","sources":[{"asset":"id-B","span":{"a":30,"b":90}},{"asset":"id-A"}],"repeat":true,"sound":false,"method":"trim"}`입니다. `editor_context`에서 읽은 원본 ID로 대체하세요. 필요하면 `range`로 배치 구간 양 끝을 지정하고, `method`를 `speed`로 바꿔 원본 구간 전체를 맞춥니다. 소스 모니터에서 지정한 구간은 `viewer.sourceMarks`에서 확인합니다.
- 소리가 있는 영상이나 음악을 고르고 `박자 마커`, `음악 박자 4개마다 마커`를 입력합니다. `editor_analyze`의 `analysis`에 `{"type":"beats","sensitivity":50,"minimumFrames":6,"every":4}`를 지정할 수 있습니다. 민감도는 0~100, 최소 간격은 3~300프레임입니다. `every`는 1·2·4·8 중 선택하며 첫 강세부터 셉니다. 배치할 마커를 최대 200개 제안합니다. 기존 마커는 유지하고 `edit_apply`로 확정합니다.
- `editor_select`로 여러 클립을 선택합니다. `editor_analyze`로 선택한 원본에서 컷 후보, 무음 구간, 피크를 로컬로 분석해 편집을 제안합니다. 예를 들어 `analysis`에 `{"type":"normalize","targetDb":-3}`을 전달하면 변경 전후 게인과 측정 피크, 적용할 작업이 반환됩니다. 선택한 음악의 덕킹은 `{"type":"duck","lane":"V1","reductionDb":12}`처럼 다른 트랙을 기준으로 요청합니다. `{"type":"duck","lane":"T1","reductionDb":9}`는 자막이 있는 구간을 사용합니다. 자막 기준은 `thresholdDb`를 생략하세요. 분석 결과는 승인 전에는 반영되지 않습니다.
- `editor_transport`의 `control`에 `{"type":"prepare_import","destination":"media"}`를 전달하면 편집기에서 원본을 고를 수 있습니다. 즉시 반환되는 `awaitingSelection`은 대기 상태입니다. 직접 **파일 선택**을 누르고 가져오기가 끝나면 `editor_context`로 최신 원본 ID와 리비전을 확인합니다. 대상이 `timeline`이면 V1과 A1 끝에 배치합니다. `{"type":"seek","frame":105}`는 3.5초로 이동합니다.
- `editor_transport`의 `control`에 `{"type":"prepare_export","format":"mp4","useRange":false,"size":1080,"checkAudio":true}`를 넣으면 **출력 후 음량 검수**를 켜고 저장 창을 엽니다. 사용자가 실제 저장을 결정합니다. MP4나 WAV를 검수한 뒤 `editor_context`의 `viewer.outputAudio`에서 파일명과 미디어 데이터 없이 측정값을 확인할 수 있습니다. `before`에는 인코딩 전 통합 음량과 트루 피크가 담깁니다. `peakFrame`은 재생할 오디오의 시작을 0으로 계산합니다. `start`는 시퀀스의 출력 시작 프레임입니다. 프로젝트 리비전이 달라지거나 다음 출력을 마치면 이전 측정값을 제외합니다.
- `editor_context`의 `viewer.playback`에서 현재 또는 직전 재생의 미리보기 해상도, 그린 프레임 수, 누락 수와 첫 누락 위치, 최대 간격(ms), 영상 대기열 고갈과 오디오 예약 지연 횟수를 읽습니다. 처음 재생하기 전에는 `null`입니다. `firstMissed`가 숫자이면 `editor_seek`로 해당 프레임을 검토할 수 있습니다. 값이 0인 경우도 첫 프레임의 누락을 뜻합니다.
- `editor_context`로 프로젝트와 리비전을 읽고 `editor_seek`로 이동합니다. `editor_transport`로 재생, 범위, 화질, 확대, 안내선, 스냅, 소스 모니터, 믹서, 세로 버전 비교, 교환 및 내보내기 창을 제어합니다. `edit_preview`가 반환한 제안을 `edit_apply`로 승인 요청합니다. `history_undo`와 `history_redo`도 편집기 승인이 필요합니다. 다운로드 위치는 편집기에서 선택합니다.

- `editor_transport`의 `control`에 `{"type":"prepare_import","destination":"media"}`를 전달하면 편집기에서 원본을 고를 수 있습니다. 즉시 반환되는 `awaitingSelection`은 대기 상태입니다. 직접 **파일 선택**을 누르고 가져오기가 끝나면 `editor_context`로 최신 원본 ID와 리비전을 확인합니다. 대상이 `timeline`이면 V1과 A1 끝에 배치합니다. `{"type":"seek","frame":105}`는 3.5초로 이동합니다.
- `editor_transport`의 `control`에 `{"type":"match_frame","frame":124}`를 전달하면 시퀀스에서 124번 프레임에 해당하는 원본을 엽니다. `frame`을 생략하면 재생 헤드를 사용합니다. 특정 클립의 `clipId`를 지정할 수 있으며, 결과의 `asset`과 `sourceFrame`으로 원본과 해당 위치를 확인합니다. 기존 소스 IN·OUT은 유지됩니다.

- 소스 모니터에서 보정 전후를 살펴보려면 `editor_transport`로 `{"type":"open_source","asset":"원본 ID","colorFrame":59}`를 지정합니다. 영상은 0부터 시작하는 원본 프레임을 쓰고 사진은 0으로 엽니다. 기존 IN·OUT과 타임라인은 그대로 유지됩니다. 별도로 `span`을 전달하면 원본 구간을 새로 지정합니다.
- `원본으로 프리셋 푸른 바다 옮기기`는 선택한 컷에서 같은 보정과 LUT를 제거하고 원본에 한 번만 적용합니다. `edit_preview`에서는 `{"type":"sourceColor","asset":"영상 원본 ID","name":"푸른 바다","moveFrom":"현재 시퀀스의 컷 ID"}`를 사용합니다. 기존 원본 보정이 있거나 해당 컷의 보정과 일치하지 않으면 이동할 수 없습니다. 다른 컷의 개별 보정은 유지됩니다.
- `원본 프리셋 푸른 바다 적용`, `원본 색 보정 해제`는 선택한 컷에 표시되는 원본을 기준으로 동작합니다. 멀티캠은 `visual.id`가 있으면 그 카메라를 사용하고 없으면 `asset`을 사용합니다. `editor_context`의 각 미디어에서 `sourceColor`로 적용 당시 프리셋 이름을 확인합니다. `edit_preview`에서 `{"type":"sourceColor","asset":"원본 ID","name":"푸른 바다"}`를 사용합니다. 제거하려면 `name`에 `null`을 지정합니다. 현재 프로젝트의 모든 시퀀스와 앞으로 배치할 컷에 반영됩니다.
- 영상을 선택하고 `혼합 모드 스크린`, `혼합 모드 곱하기`, `혼합 모드 해제`를 입력하세요. `edit_preview`에 `{"type":"change","id":"클립 ID","patch":{"blend":"screen"}}`을 보내면 변경을 검토할 수 있습니다. `normal`로 되돌리거나 `pasteAttributes`의 `fields`에 `blend`를 추가해 여러 영상에 복사합니다. 불투명도 애니메이션은 `keyframe`의 `opacity`로 조정합니다.
- 색 보정은 `색상 프리셋 해질녘 저장`, `색상 프리셋 해질녘 적용`, `색상 프리셋 해질녘 삭제`로 재사용합니다. 같은 이름으로 바꿀 때는 `저장` 대신 `덮어쓰기`를 입력합니다. `editor_context`의 `colorPresets`에는 이름과 수치, 선택한 LUT의 ID와 강도가 있습니다. 원본 LUT 배열은 보내지 않습니다. `edit_preview`에 `{"type":"saveColorPreset","name":"해질녘","id":"원본 ID","withLut":true}`, `{"type":"applyColorPreset","name":"해질녘","ids":["대상 ID"]}`, `{"type":"deleteColorPreset","name":"해질녘"}`를 사용할 수 있습니다. 저장 시 `replace:true`를 명시해야 덮어쓸 수 있습니다. 파일 전달은 `open_panel`의 `colorPresets`에서 사용자가 직접 선택합니다.
- `editor_analyze`에 대상 `clipId`, 현재 `projectId`와 `revision`, `"analysis":{"type":"matchColor","reference":30,"frame":180,"mode":"all","strength":75}`를 지정합니다. 기준과 대상은 현재 시퀀스의 프레임 번호입니다. `all`은 색과 노출을 맞추며 필요할 때 밝은 부분을 보호합니다. `light`는 노출만, `color`는 색온도와 색조만 바꿉니다. 강도는 1~100%입니다. 추천값을 확인하고 `edit_apply`로 반영합니다. 로컬 편집 명령으로 `1초 기준 색 맞추기 75%`를 입력하거나 Shift+B로 화면을 고정한 뒤 `색 맞추기 열기`를 사용합니다.
- `editor_transport`의 `control`에 `{"type":"open_panel","name":"whiteBalance"}`를 보내면 선택한 영상이나 조정 레이어에서 직접 회색 표본을 고릅니다. 중성색 위치를 알고 있다면 `editor_analyze`에 `clipId`와 `analysis`로 `{"type":"whiteBalance","x":37.5,"y":50,"size":3,"frame":75}`를 보냅니다. 위치는 표본 화면 왼쪽 위 기준 백분율입니다. 크기는 짧은 변의 1~20%이며 기본 3%입니다. 프레임을 생략하면 클립의 첫 프레임을 씁니다. `change`로 색온도·색조를 제안합니다. 표본 이미지와 픽셀은 응답에 포함하지 않습니다.
- `editor_transport`의 `control`에 `{"type":"preview_color","on":false}`를 보내면 재생 중인 편집 화면을 멈추고 색온도·색조·노출·명암·밝기·대비·채도·LUT를 잠시 끕니다. `on`을 `true`로 보내면 다시 켭니다. `viewer.previewColor`로 확인할 수 있습니다. 내보내기는 항상 보정을 반영합니다.
- `editor_transport`에서 `{"type":"comparison","action":"capture"}`로 현재 미리보기를 기준으로 고정합니다. `action`을 `layout`으로 바꾸면 기존 기준을 유지한 채 `layout`(좌우 `vertical`·상하 `horizontal`·나란히 `side`), `position`(0~100 정수), `swap`(기준 위치 교환 여부)을 조절합니다. `close`로 닫습니다. `viewer.comparison`은 기준 시각과 해상도, 배치값만 담습니다.
- `editor_transport`의 `control`에 `{"type":"scopes","mode":"parade"}`를 지정하세요. `waveform`·`parade`·`vectorscope`·`histogram`·`off`를 지원합니다. `editor_context`에서 `viewer.scopes.reading`의 `frame`과 `half`로 최근 측정 시점을 확인하세요. 준비 전에는 값이 비어 있을 수 있습니다. `min`·`mean`·`max`는 0~255 밝기, `black`·`white`는 양 끝의 개수, `samples`는 조사한 픽셀 수입니다. 영상이나 픽셀 배열은 전달하지 않습니다.
- 새로 가져온 원본은 `editor_context`와 AI 전송 정보의 `assets[].info`에 파일 크기 `bytes`, 파일 전체 평균 비트레이트 `containerBps`, 영상·음향 코덱 `videoCodec`·`audioCodec`, 샘플 레이트 `sampleRate`와 채널 수 `channels`를 포함할 수 있습니다. `estimatedFps`는 앞부분 `sampledFrames`장의 추정 속도입니다. `unevenTiming`이 참이면 간격이 불규칙해 조사 구간 평균을 사용합니다. 원본 경로와 다시 연결할 때 쓰는 비교용 값은 포함하지 않습니다.
- `editor_transport`의 `control`에 `{"type":"preview_rate","fps":60}` 또는 `{"type":"preview_rate","fps":30}`을 주면 미리보기 속도를 바꿉니다. 변경 시 재생이 멈춥니다. `editor_context`의 `viewer.previewRate`는 선택값이고 `viewer.playback.rate`는 마지막 재생 통계의 기준입니다. 시간 코드와 편집 명령에는 계속 30fps를 사용합니다.
- 원본에서 시퀀스 쪽으로 찾으려면 `editor_transport`에 `{"type":"find_source","asset":"원본 ID","sourceFrame":31}`을 지정합니다. `uses`에는 해당 프레임을 쓴 클립과 트랙, 시퀀스의 시작 프레임 `a`와 끝 다음 프레임 `b`가 담깁니다. 100건을 넘으면 `offset`을 100씩 늘려 조회합니다.

### 긴 시퀀스를 MCP에서 나누어 읽기

긴 목록은 `editor_context`와 `edit_preview`의 결과에서 앞부분만 표시하고 `pages`에 전체 개수와 다음 위치를 담습니다. 예를 들어 `pages.clips`가 있으면 `editor_page`에서 나머지를 읽을 수 있습니다.

```json
{
  "projectId": "editor_context에서 읽은 ID",
  "revision": 7,
  "section": "clips",
  "range": { "a": 2700, "b": 3000 },
  "limit": 50
}
```

- 같은 요청에 `nextOffset` 값을 `offset`으로 넣어 반복하세요. 구간이나 검색 조건을 바꿀 때는 0부터 다시 읽습니다. `limit`은 최대 500이고 긴 자막이나 키프레임이 많으면 그보다 적게 올 수 있습니다. `total`은 조건에 맞는 항목의 수입니다.
- `clips`, `markers`, `notes`는 프레임 단위로 `range`를 받습니다. 끝은 포함하지 않습니다. `matchIds`로 컷, 원본, LUT, 시퀀스 또는 메모 ID를 최대 200개 검색할 수 있습니다. 메모와 답글은 명시적으로 `notes`를 요청했을 때 포함됩니다.
- `section`은 `assets`, `sequences`, `looks`, `colorPresets`, `selectedIds`, `sourceMarks`도 지원합니다. 선택과 소스 구간은 현재 화면 기준입니다. 그 외 항목에는 `previewId`를 추가해 적용 전 제안을 조회할 수 있습니다.
- `projectId`와 `revision`은 같은 편집 상태에서 읽은 값을 사용하세요. 편집이 바뀌면 `editor_context`를 다시 요청하세요. 적용·실행 취소·다시 실행 후 컷 ID가 500개보다 많으면 `nextClipOffset`부터 `clips`를 계속 읽을 수 있습니다.

### 멀티캠·조정 레이어·중첩 명령

`editor_context`에서 현재 시퀀스와 선택된 클립, 미디어 ID를 읽습니다. 다음 편집은 `edit_preview`의 `operations`에 담아 미리 보고, 사용자가 확인한 변경만 적용합니다. 시퀀스를 이동하거나 편집을 적용하면 리비전과 ID를 다시 조회합니다.

| 작업 | 편집 인자 |
| --- | --- |
| `splitStereo` | `id`의 원본 채널 두 개를 각각 독립적인 소리 클립으로 만듭니다. 미리보기에서 두 트랙 위치를 확인하세요. |
| `change`의 `patch.eq` | `{"lowCut":80,"low":-1.5,"mid":3,"frequency":2600,"q":0.9,"high":1,"bypass":false}`처럼 전체 값을 넣습니다. `lowCut`은 0 또는 40~250Hz, 세 대역은 각각 ±12dB, `frequency`는 200~6,500Hz, `q`는 0.3~4입니다. 원음 비교는 `bypass`만 `true`로 바꿔 전송하세요. 중첩 안의 원본 클립을 조절하려면 먼저 시퀀스를 엽니다. `pasteAttributes`의 `fields`에 `eq`를 넣으면 다른 컷에 복사할 수 있습니다. |
| `change`의 `patch.audioChannels` | 원본이 있는 클립에서 `stereo`(원본), `left`나 `right`(한쪽만 양쪽으로), `swap`(좌우 교환), `mono`(두 채널 평균) 중 고릅니다. |
| `audioCrossfade` | 다른 트랙에 있고 끝과 시작이 겹친 소리 클립 두 개의 `ids`, `curve`는 `power`(기본), `linear`, `smooth`, `none`(일치하는 전환 제거). 기존 아웃이나 인을 교체하도록 요청한 경우에만 `replace: true`를 보냅니다. |
| `fade`, `volume` | 중첩 배치의 클립 `id`로 해당 배치에만 적용할 수 있습니다. `fade`는 `side`, `frames`와 선택 항목 `curve`를 받습니다. `curve`는 `linear`, `power`, `smooth`, `quadratic` 중 하나이며 생략하면 이전 곡선을 유지합니다. `frames`가 0이면 해당 방향의 페이드를 끕니다. `volume`에는 상위 시퀀스의 절대 `frame`과 변화량 `db`를 담은 `points` 배열을 넣습니다. 빠른 명령은 `페이드 인 1초`와 `2초에 음량 키 -6dB`입니다. |
| `flattenCamera` | `{"type":"flattenCamera","id":"멀티캠 컷 ID","scope":"run"}`으로 같은 설정의 연속 구간을 선택한 카메라의 원본으로 바꿉니다. 기본값은 `run`이며 `shot`은 한 컷만 바꿉니다. 기준 음향의 이동 트랙과 보정된 카메라 수를 미리봅니다. 되돌리기는 `history_undo`를 사용합니다. |
| `cameraCrossfade` | `{"type":"cameraCrossfade","id":"멀티캠 컷 ID","frames":6,"curve":"power"}`로 화면에 따라 마이크를 골라 두 오디오 트랙으로 분리하고 내장 음향을 끕니다. `frames`는 1~30, `curve`는 `power`(기본), `linear`, `smooth`입니다. 적용 전에 실제 길이와 줄어든 전환 수, 원본이 부족해 1번으로 바뀐 컷 수를 확인하세요. 분리한 음향은 이후 멀티캠 편집에 따라 바뀌지 않습니다. |
| `followCameraAudio` | `{"type":"followCameraAudio","id":"멀티캠 컷 ID","on":true}`로 연속 구간의 화면에 맞춰 내장 마이크를 전환합니다. 1번으로 대체하는 컷과 무음 컷 수를 미리 봅니다. `on:false`에 `camera`를 생략하면 1번으로 돌아갑니다. `{"type":"followCameraAudio","id":"멀티캠 컷 ID","on":false,"camera":2}`는 2번 마이크를 고정합니다. 2~4번은 녹음이 연속 구간 전체를 덮을 때만 사용할 수 있습니다. `pinnedMic`은 고정된 보조 마이크의 원본 ID입니다. |
| `cameraAudio` | 적용된 멀티캠의 한 컷을 지정해 `{"type":"cameraAudio","id":"클립 ID","cameras":[1,2],"listen":2}`를 제안합니다. 1번과 2번의 음원을 별도 A 트랙 두 개로 가져와 2번만 켜고 이 구간의 영상 내장 소리를 끕니다. `listen`을 생략하거나 0으로 두면 기존 소리를 유지하고 새 클립을 모두 음소거합니다. `editor_transport`의 `open_panel`에서 `name`을 `cameraAudio`로 지정해 직접 고를 수도 있습니다. |
| `cameraRoll` | 이미 적용한 멀티캠 클립의 `id`, 해당 구간의 `frame`, 부호가 있는 이동량 `delta`를 넣습니다. 예를 들어 90번 프레임이 속한 컷의 시작을 세 프레임 앞당기려면 `{"type":"cameraRoll","id":"클립 ID","frame":90,"delta":-3}`을 제안합니다. 빠른 명령은 `3초에 멀티캠 전환점 -3프레임`입니다. |
| `cameraReplace` | `id`, `frame`, `camera`를 지정해 해당 프레임이 속한 컷 전체를 바꿉니다. 동일 카메라와 이어지면 컷이 합쳐집니다. 빠른 명령은 `멀티캠 현재 컷 2번으로 교체`입니다. |
| `multicam` | `id`는 기준 영상입니다. `angles`에 동영상 미디어의 `id`와 기준 대비 `delta` 프레임을 넣습니다. 첫 항목은 기준 영상, 차이는 0입니다. `cuts`에는 첫 컷 시작부터 `frame`과 1부터 시작하는 `camera` 번호를 순서대로 넣습니다. |
| `editor_analyze`에서 `audioSync` | 영상 `clipId`와 `analysis`에 `{"type":"audioSync","audioId":"녹음 클립 ID","fit":true,"muteCamera":true,"link":true}`를 전달합니다. `frame`은 분석할 시퀀스 시각입니다. 세 옵션은 기본적으로 꺼져 있습니다. `syncRecording` 제안에는 프레임 차이 `delta`가 들어갑니다. 양수는 같은 소리가 녹음 원본에서 그만큼 늦은 경우입니다. `edit_apply`는 사용자 승인을 거칩니다. 원본 파형은 로컬에 남습니다. |
| `editor_analyze`에서 `cameraSync` | 선택한 기준 영상의 `clipId`와 `analysis`의 `camera` 번호(2~4)를 전달합니다. `frame`으로 분석할 시퀀스 위치를 지정할 수 있습니다. `alignment.delta`에 추천 프레임 차이, `score`에 상관도, `overlap`에 비교한 프레임 수가 들어갑니다. |
| `change`로 색 보정 | `patch`에 `{"temperature":25,"tint":-8,"exposure":0.3,"highlights":-20,"shadows":12}`처럼 필요한 값만 넣습니다. `exposure`는 −4~4 EV, 나머지는 −100~100입니다. 기본값은 0입니다. |
| 그라데이션 위치 키 | `patch.gradient.keys`는 1~512개의 `{"frame":0,"x1":10,"y1":50,"x2":40,"y2":50,"hold":0}`을 프레임 오름차순으로 넣습니다. `frame`은 `offset + 타임라인 프레임 - start`입니다. 그라데이션 전체를 교체하므로 트림으로 가려진 키도 함께 전송하세요. 모양과 반전은 그라데이션 전체에서 공유합니다. |
| `grade`로 그라데이션 적용 | `patch.gradient`에 `{"kind":"linear","x1":50,"y1":12,"x2":50,"y2":65,"hold":0,"reverse":false}`를 넣습니다. 좌표는 0~100%, 두 점 거리는 최소 1%, `hold`는 0~95%입니다. `radial`은 타원입니다. `reverse`는 그라데이션만 반전합니다. `null`은 해제합니다. `adjustment`의 `preset`에는 `sky` 또는 `vignette`를 쓸 수 있습니다. |
| `grade`로 다각형 적용 | `patch`에 `{"polygon":[{"x":10,"y":80},{"x":50,"y":10},{"x":90,"y":80}]}`을 지정합니다. 자른 영역의 왼쪽 위를 (0, 0), 오른쪽 아래를 (100, 100)으로 봅니다. 서로 다른 점 3~64개를 순서대로 주고 첫 점은 반복하지 않습니다. `{"polygon":null}`로 해제합니다. `editor_transport`의 `control`에 `{"type":"open_panel","name":"polygon"}`을 주면 편집 창을 엽니다. |
| `grade`로 경계 보정 | `patch`에 `{"matte":"ellipse","invertMask":true,"feather":36}`을 넣으면 타원 바깥쪽에 적용합니다. 페더는 0~108 사이의 정수입니다. 빠른 명령은 `마스크 반전 켜기`, `마스크 반전 끄기`, `마스크 페더 24`입니다. |
| `grade`로 모자이크 | `patch`에 `{"pixelSize":36}`을 넣고 적용합니다. 4~216 사이 정수, 해제는 `null`입니다. 빠른 명령은 `모자이크 72`, `모자이크 끄기`입니다. |
| `adjustment` | `a`부터 `b` 직전까지 적용합니다. `preset`은 `neutral`, `mono`, `soft`, `vivid` 중 하나입니다. `opacity`는 0~100, `lane`을 생략하면 위쪽 영상 트랙에 배치합니다. |
| `nest` | `ids`와 선택 사항인 `name`으로 시퀀스를 만듭니다. |
| 재생 위치 앞뒤의 클립 선택 | `editor_transport`의 `control`에 `{"type":"track_select","direction":"backward","lane":"V1"}`을 주면 그 위치까지 끝난 클립을, `forward`는 그 위치부터 시작하는 클립을 선택합니다. `lane` 생략 시 전체 트랙에서 찾습니다. `frame` 또는 `clipId` 중 하나로 기준을 바꿀 수 있습니다. 클립 기준은 이전 방향에서 끝, 이후 방향에서 시작입니다. 잠긴 클립이 있는 그룹은 건너뛰고 나머지 그룹은 함께 선택합니다. 재생 위치와 편집 기록을 유지합니다. 응답은 기준 `frame`, `total`과 첫 100개의 `selectedIds`이며 이후는 `editor_page`로 읽습니다. |
| 시퀀스 사용 위치 | `editor_transport`의 `control`에 `{"type":"find_sequence","sequence":"시퀀스 ID","sourceFrame":91,"offset":0}`을 주면 각 단계의 트림을 거쳐 메인에 놓인 구간을 최대 100개 반환합니다. `sourceFrame` 생략 시 전체 배치를 검색합니다. `a`와 `b`는 메인 구간, `from`과 `to`는 내부 구간으로 끝은 제외합니다. `at`은 해당 장면의 메인 프레임입니다. `clipId`는 메인 배치, `via`는 단계별 클립 ID입니다. `hidden`은 트랙 숨김과 클립 비활성화를 반영합니다. `시퀀스 사용 위치 열기` 또는 `open_panel`의 `name`에 `sequenceUses`를 지정해 목록을 엽니다. |
| 시퀀스 경로 확인 | 중첩 안에서 `시퀀스 경로 열기` 또는 `editor_transport`의 `control`에 `{"type":"open_panel","name":"sequencePath"}`를 지정합니다. 브라우저에서 상위 합성 화면을 비교할 수 있습니다. 이미지가 모델에 전달되지 않습니다. |
| `openSequence`, `closeSequence` | 열 때는 타임라인 배치의 `id`를 넣습니다. 닫을 때는 기본 한 단계씩 이동합니다. `{"type":"closeSequence","depth":0}`은 메인으로 돌아갑니다. `depth`는 메인을 0으로 하는 절대 단계이고 현재보다 작은 정수만 받습니다. 돌아갈 때 실제로 열었던 클립을 선택하고 각 배치에서 잘라낸 시간만큼 재생 위치를 보정합니다. `path`에서 현재 단계, `sequences`에서 재사용 가능한 소스 정보를 확인합니다. |
| `independentSequence` | `id`에 선택한 중첩 클립 ID를 넣고 `name`으로 새 이름을 지정할 수 있습니다. 클립 ID와 배치, 원본 파일은 유지합니다. 사본 안의 시퀀스와 클립 ID는 새로 부여하므로 `editor_context`를 다시 읽으세요. |
| `addNote` | `frame`과 `text`, 선택 사항인 `kind`로 검토 메모를 만듭니다. 분류는 편집 `edit`, 색상 `color`, 음향 `sound`, 자막 `caption`입니다. 빠른 명령은 `2초에 음향 메모 숨소리 줄이기`입니다. |
| `replyNote`, `editReply`, `removeReply` | 메모의 `id`와 `text`로 답글을 남깁니다. 수정과 삭제는 `replyId`도 지정합니다. 삭제에는 `text`가 필요 없습니다. 빠른 명령은 `1번 메모 답글 컷을 4프레임 옮겼습니다`입니다. |
| `editNote`, `removeNote` | `editor_context`에서 `{"includeNotes":true}`로 현재 시퀀스의 메모와 ID를 읽습니다. `editNote`에 `id`와 변경할 `text`, `kind`, `frame`, `done` 중 하나 이상을 넣습니다. 삭제할 때는 `removeNote`와 `id`를 사용하세요. 빠른 명령은 `1번 메모 수정 컷 앞당기기`, `1번 메모 해결`, `1번 메모 다시 열기`, `1번 메모 삭제`입니다. 번호는 필터를 적용하기 전의 시간순입니다. |
| `expandSequence` | `id`에 펼칠 배치의 클립 ID를 지정합니다. 빠른 명령은 `시퀀스 펼치기` 또는 `중첩 풀기`입니다. 적용 후 `editor_context`에서 새 클립 ID를 확인하세요. 원래 시퀀스와 더 안쪽의 시퀀스는 유지됩니다. |
| `transition` | 같은 영상 트랙에서 이어진 두 클립 중 앞쪽 클립에 `{"type":"transition","id":"앞 클립 ID","kind":"dissolve","frames":18}`을 지정합니다. 중첩 시퀀스도 사용할 수 있습니다. `none`은 해제합니다. |
| `manageSequence` | `sequence`에 시퀀스 ID를 넣습니다. `action`은 `rename`(새 `name` 필수), `duplicate`(사본 `name` 선택), `deleteUnused`(미사용 1개만 제거) 중 하나입니다. `open_panel`의 `sequenceCatalog`로 현재 사용 위치를 볼 수 있습니다. |
| `fitSequence` | `{"type":"fitSequence","id":"중첩 배치 클립 ID","shift":true}`로 원본 시작점을 보존한 채 내부 마지막 클립의 끝에 맞춥니다. `shift`를 생략하면 뒤 컷은 움직이지 않습니다. `true`면 같은 트랙의 이후 클립과 연결된 묶음도 함께 이동합니다. |
| `placeSequence` | `sequence`는 시퀀스 ID, `lane`은 대상 영상 트랙, `frame`은 타임라인 시작 위치입니다. `range`를 생략하면 전체를 씁니다. `{"a":69,"b":102}`는 0부터 세어 69~101번 프레임입니다. `mode`는 `add`(기본, 빈 곳), `insert`(삽입 동기화 반영), `overwrite`(대상 트랙만) 중 하나입니다. |

### 조정 레이어 마스크 추적

`마스크 추적 열기` 또는 `editor_transport`의 `{"type":"open_panel","name":"mask"}`로 기준 화면과 영역을 고릅니다. 이미 영역을 잘라 둔 조정 레이어에는 빠른 명령 `마스크 추적`으로 첫 프레임부터 분석을 요청할 수 있습니다.

`editor_analyze`에 현재 `projectId`, `revision`, 조정 레이어의 `clipId`와 아래 `analysis` 값을 전달하세요. `frame`은 시퀀스 절대 프레임입니다. `x`, `y`는 화면 왼쪽 위를 기준으로 재는 영역의 **중심**입니다. 네 좌표의 단위는 %입니다.

```json
{
  "type": "trackMask",
  "frame": 60,
  "region": { "x": 46.88, "y": 50, "width": 13.5, "height": 21.5 },
  "shape": "ellipse"
}
```

결과의 `tracking`에는 기준 프레임, 검사한 프레임 수, 키 수, 최저 상관도와 해당 프레임이 있습니다. `operations`의 `maskPath`는 중심 좌표를 담은 `points`로 위치 키를 만듭니다. `shape`는 `ellipse`, `round`, `none`(각진 사각형), `polygon` 중 하나입니다. 조정 레이어에 다각형이 있으면 `{"type":"trackMask","frame":60}`만 보내도 해당 윤곽을 사용합니다. `polygon`은 기존 점들의 상대 위치를 유지하고 안의 무늬를 따라갑니다. 다각형을 다른 도형으로 교체할 때는 `replace: true`가 필요합니다. 필요하면 `pixelSize`를 추가한 뒤 `edit_preview`를 다시 요청하세요. 기존 키프레임·회전·크기를 교체하려면 `replace: true`가 필요합니다. 사용자가 확인한 뒤 `edit_apply`를 승인합니다.

위치를 수동으로 고칠 때는 `maskPath`의 `points`에 보이는 범위의 전체 키를 시간순으로 넣습니다. `frame`은 시퀀스 절대 프레임입니다. 자른 조정 레이어에서 기존 경로의 숨겨진 키까지 유지하려면 `replace: true`와 `keepOutside: true`를 함께 사용합니다. 기존 경로가 선형 위치 키로만 구성되어 있어야 합니다. 잘린 시작과 끝의 위치를 유지하려면 양끝에도 키를 넣습니다. 숨겨진 키를 포함해 총 2,000개까지 지원합니다.

### 구간 미리 렌더

I와 O로 지정한 구간에 `구간 미리 렌더`를 실행하거나 `editor_transport`에 `{"type":"preview_render_range","action":"build"}`를 전달합니다. `viewer.renderedRange`에서 `a`와 `b`는 편집 프레임, `fps`와 `size`는 미리보기 속도와 해상도입니다. 상태는 `rendering`, `ready`, `failed`입니다. 진행 중에는 `progress`와 `held`, 완료 후에는 `bytes`를 확인할 수 있습니다. `구간 미리 렌더 지우기` 또는 `action`을 `clear`로 지정하면 작업을 취소하거나 임시 영상을 버립니다. 탭 밖으로 영상을 보내거나 대기열에 추가하지 않습니다.

### 렌더 대기열

빠른 명령으로 `렌더 대기열 열기`를 입력하거나 `editor_transport`의 `control`에 `{"type":"open_panel","name":"queue"}`를 지정하세요. `prepare_export`로 설정을 채운 뒤 사용자가 직접 **대기열에 추가** 또는 **저장**을 누릅니다. 출력할 원본이나 결과 파일을 MCP로 보내지 않습니다.

완료한 단일 MP4는 `viewer.renderQueue.jobs`에 `movie.fps`와 `movie.frames`를 표시합니다. `출력 결과 2번 61번째 프레임 확인` 또는 `editor_transport`의 `{"type":"preview_render","job":2,"frame":61}`로 열 수 있습니다. `frame`은 1부터 시작하는 출력 순서이며 생략하면 첫 장입니다. 클라이언트에는 영상과 파일 이름을 보내지 않습니다. 재생과 저장은 사용자가 직접 합니다.

이전 탭의 복구 목록은 로컬 대기열에서 직접 확인하세요. 복구 전의 작업 정보는 MCP로 전송되지 않습니다.

`editor_context`의 `viewer.renderQueue`는 현재 프로젝트의 작업이 있을 때만 나타납니다. `paused`는 다음 작업이 정지되어 있는지, `jobs`는 작업 번호와 편집 리비전, 상태, 진행률(0~1), 다운로드 요청 여부를 나타냅니다. `previewHold`가 참이면 미리보기 재생이 끝날 때까지 해당 작업을 보류합니다. `downloaded`는 브라우저에 저장을 요청했다는 뜻입니다. 파일이 디스크에 기록되었는지는 확인하지 못합니다.

### 멀티캠 두 지점 싱크

시간에 따라 달라지는 싱크를 측정하려면 `editor_analyze`에 현재 `projectId`, `revision`, 멀티캠 `clipId`와 `analysis` 값 `{"type":"cameraSync","camera":2,"drift":true}`를 전달합니다. `alignment.calibration`에 세 구간의 측정값 `points`, 구간 양 끝의 프레임 차이 `start`와 `end`, 보정이 들어간 카메라 `angle`이 담깁니다. 이 요청만으로 프로젝트가 바뀌지 않습니다. 결과의 `operations`를 `edit_preview`로 확인한 뒤 `edit_apply`에서 사용자 승인을 받으세요.

`multicam`의 보조 카메라에 `{"id":"보조 영상 ID","delta":3,"drift":{"a":0,"b":1049,"change":10}}`을 넣으면 1번 원본의 0번 프레임에 +3, 1049번에 +13으로 맞춥니다. `a`와 `b`는 트림 전 기준 영상의 원본 위치이며 두 지점 바깥도 같은 기울기를 따릅니다. 보정이 들어간 기존 각도를 편집할 때 `drift`를 유지하세요. 빠른 명령은 `멀티캠 2번 싱크 +3에서 +13`으로 현재 구간의 양 끝을 맞추거나 `멀티캠 2번 싱크 +3`으로 고정할 수 있습니다.

### 검토 메모를 공유하는 범위

기본 요청에는 메모와 답글 목록이 들어가지 않습니다. 메모를 포함할 경우 그 아래의 모든 답글도 함께 보냅니다. 편집기 안의 **AI 연결**에서 **검토 메모 포함**을 선택하고 **전송 정보 확인**으로 이번 요청의 내용을 검토하세요. 다음 요청은 다시 선택해야 합니다. 이전 답변에 의견이 인용되었다면 **이전 대화 포함**도 확인하세요. 연결한 MCP 클라이언트는 `editor_context`에 `includeNotes`를 지정해 직접 메모를 읽을 수 있습니다. 검토 의견을 공유해도 되는 클라이언트만 연결하세요.

### 외부 MCP 도구를 편집기에 연결하기

**MCP → 외부 도구**에서 신뢰하는 Streamable HTTP 서버의 주소와 필요한 경우 토큰을 입력합니다. HTTPS 또는 루프백만 허용합니다. 서버가 `http://127.0.0.1:5180`의 요청을 CORS로 허용해야 합니다. 도구와 리소스를 고르고 전송할 JSON을 확인한 다음 실행하세요. 요청에 따라 외부 비용이나 변경이 생길 수 있습니다. 지원되는 미디어 응답은 최대 12MB까지 검증해 프로젝트에 가져올 수 있습니다.

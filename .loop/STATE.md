# 215 · 시퀀스 3,000개에서 미디어 목록과 검색 최적화

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- 미디어에서 시퀀스 목록의 화면 안팎에 최대 16행만 만든다. 스크롤에 따라 행을 교체하고 각 이름 옆 구간 버튼과 추가 버튼의 Tab 순서를 유지한다. 위아래 방향키, PageUp·PageDown, Home·End로 전체 목록에 접근할 수 있다.
- 단위 340개와 브라우저 등 14개 작업을 통과했다. 시퀀스 3,000개에서 단일 검색과 전체 복원을 22번 반복한 이번 실행의 입력 지연은 중앙값 16.1ms, p95 33.6ms, 최대 34.1ms였다. 화면에 16행을 만들었다. 이는 입력 이벤트에서 다음 화면 갱신 콜백까지이며 실제 화면 표시 시간은 포함하지 않는다.
- PageDown 10회, Tab과 Shift+Tab, 처음과 끝 이동 후 3,000번째 시퀀스의 원본 모니터를 열었다. 같은 조건의 변경 전후 세 차례 비교는 다음 단계에서 별도로 진행한다.

로컬 증거는 `.loop/evidence/215/`에 저장했다.

## 이어서 확인할 작업

시퀀스 목록의 변경 전후를 동일한 장비에서 세 차례씩 비교하고 검색 입력 지연과 행 수를 기록한다.

`RUN=bin npm run test:browser -- sequence-bin sequence-catalog sequence-source`

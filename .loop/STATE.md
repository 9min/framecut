# 141 · 선택 도구로 돌아갈 때의 오류와 스코프 단축키 충돌 수정

공개 저장소 [9min/framecut](https://github.com/9min/framecut)의 main에서 작업한다. 테스트 영상과 음원, 백업과 배포 ZIP은 로컬에 생성한다. 이 세션 밖의 반복 실행이나 원격 배포를 예약하지 않았다.

## 실행과 재현

Node.js 24에서 `npm ci`와 `npm run dev`로 [편집기](http://127.0.0.1:5180/)를 연다. 최초 설치 후 macOS에서는 `Framecut.command`로 다시 열 수 있다. [편집 가이드](../docs/EDITING.md)와 [Codex·Claude와 MCP 연결](../docs/CONNECTIONS.md)을 참고한다.

- V가 선택 도구로 돌아갈 때 창에 Escape를 다시 보내 단축키 처리 중 오류가 발생했다. 중복 이벤트를 제거하고 편집 화면과 소스 모니터에서 실제 요소의 키 입력만 받는다. 문자 조합 중 입력을 도구 변경에서 제외했다. Shift+C로 스코프를 열어도 칼날 도구가 켜지지 않는다.
- 단위 테스트 192개와 브라우저 9개 작업 통과. C→V의 도구 전환과 다중 선택 유지, 조합 중 입력, Shift+C로 스코프를 여닫는 동작, 원본 구간 편집과 재생 중 편집을 확인했다.

로컬 증거는 `.loop/evidence/141/`에 저장했다.

## 이어서 확인할 작업

클립 양끝의 속도 조절과 키보드 도구 전환을 검증한다.

`RUN=tools npm run test:browser -- group scopes source`

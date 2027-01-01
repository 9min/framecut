#!/bin/zsh
# Local, interactive launcher. Nothing is registered as a background service.
emulate -L zsh
setopt ERR_EXIT PIPE_FAIL
cd -- "${0:A:h}"
url='http://127.0.0.1:5180/'
check=0
if [[ "${1:-}" == '--check' ]]; then check=1; fi

if html=$(curl --silent --fail --noproxy '*' --max-time 2 "$url"); then
  if [[ "$html" != *'<title>Framecut — 영상 편집기</title>'* ]]; then
    print -u2 '5180 포트를 다른 앱이 사용 중입니다. 해당 앱의 포트를 확인하세요.'
    exit 1
  fi
  print "Framecut이 실행 중입니다. $url"
  if (( !check )); then
    open -b com.google.Chrome "$url" || open "$url"
  fi
  exit 0
fi

export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24 ? 0 : 1)' >/dev/null 2>&1; then
  versions=("$HOME"/.nvm/versions/node/v24.*/bin(Nn/))
  if (( ${#versions} )); then export PATH="${versions[-1]}:$PATH"; fi
fi
if ! command -v npm >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24 ? 0 : 1)' >/dev/null 2>&1; then
  print -u2 'Node.js 24와 npm을 설치한 뒤 다시 열어 주세요.'
  exit 1
fi
if [[ ! -x node_modules/.bin/vite ]]; then
  print -u2 '처음 받은 소스라면 아래 명령으로 필요한 패키지를 설치한 뒤 다시 여세요.'
  print -u2 "cd ${(q)PWD} && npm ci"
  exit 1
fi
print "Framecut $url"
if (( check )); then exit 0; fi
print '이 창에서 Control+C를 누르면 서버가 종료됩니다.'
if [[ -d '/Applications/Google Chrome.app' ]]; then export BROWSER='google chrome'; fi
exec npm run dev -- --open

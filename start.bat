@echo off
chcp 65001 >nul
title TM 관리 시스템
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 가 설치되어 있지 않습니다.
  echo https://nodejs.org 에서 LTS 버전을 설치한 다음 다시 실행하세요.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js 버전이 낮습니다. 22.13 이상이 필요합니다. 지금 버전:
  node -v
  echo https://nodejs.org 에서 LTS 버전을 설치한 다음 다시 실행하세요.
  pause
  exit /b 1
)
if not exist node_modules (
  echo 처음 한 번 필요한 파일을 내려받습니다. 잠시 기다려 주세요.
  call npm install --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo 내려받지 못했습니다. 인터넷 연결을 확인하세요.
    pause
    exit /b 1
  )
)
if not defined PORT set PORT=8080
start "" http://localhost:%PORT%
node server/index.js
pause

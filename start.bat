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
if not defined PORT set PORT=8080
start "" http://localhost:%PORT%
node --disable-warning=ExperimentalWarning server/index.js
pause

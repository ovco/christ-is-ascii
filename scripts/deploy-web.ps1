# Cloudflare Pages build & deploy for CHRIST IS ASCii (https://christ-is-ascii.pages.dev/)
$ErrorActionPreference = "Stop"

$projRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projRoot
try {
  Write-Host "[1/2] Building production bundle (tsc && vite build)..." -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) {
    throw "Production build failed with exit code $LASTEXITCODE."
  }

  $indexFile = Join-Path $projRoot "dist\index.html"
  $ogCardFile = Join-Path $projRoot "dist\og-card.png"
  if (-not (Test-Path $indexFile)) {
    throw "Missing build output: $indexFile"
  }
  if (-not (Test-Path $ogCardFile)) {
    throw "Missing Open Graph card in build output: $ogCardFile"
  }

  Write-Host "[2/2] Deploying dist/ to Cloudflare Pages project 'christ-is-ascii'..." -ForegroundColor Cyan
  npx --yes wrangler pages deploy dist --project-name=christ-is-ascii --branch=main --commit-dirty=true
  if ($LASTEXITCODE -ne 0) {
    throw "Cloudflare Pages deploy failed with exit code $LASTEXITCODE."
  }

  Write-Host "Deploy complete -> https://christ-is-ascii.pages.dev/" -ForegroundColor Green
} finally {
  Pop-Location
}

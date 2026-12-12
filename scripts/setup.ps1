Write-Host "Setting up GeoGuardian Nexus X..." -ForegroundColor Cyan
if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "Created .env from .env.example. Add GEMINI_API_KEY if desired." -ForegroundColor Yellow
}
npm install
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Setup complete." -ForegroundColor Green

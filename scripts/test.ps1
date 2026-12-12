Write-Host "Running GeoGuardian Nexus X TypeScript lint and automated tests..." -ForegroundColor Cyan
npm run lint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "All checks passed." -ForegroundColor Green

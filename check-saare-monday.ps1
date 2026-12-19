Set-Location 'C:\Users\alfon\Desktop\CLOUD_ISV_DESARROLLO_AGOSTO'
git status --short
git log -1 --oneline
Invoke-WebRequest -Uri 'https://console.saare.es' -Method Head -UseBasicParsing | Select-Object StatusCode
Invoke-WebRequest -Uri 'https://api.saare.es/health' -Method Get -UseBasicParsing | Select-Object StatusCode, Content
pnpm --filter saare-console run typecheck
#!/bin/bash
set -euo pipefail

echo "===================================================="
echo "🛡️  S.A.A.R.E. - Aprovisionamiento Maestro de Dependencias"
echo "===================================================="

NODE_VERSION=$(node -v)
NPM_VERSION=$(npm -v)
echo "🔍 Entorno detectado: Node $NODE_VERSION | NPM $NPM_VERSION"

if [ "${1:-}" == "--clean" ]; then
  echo "🧹 Limpiando node_modules y caché (se conserva package-lock.json)..."
  rm -rf node_modules
  npm cache clean --force
fi

if [ -f "package-lock.json" ]; then
  echo "📦 Instalando dependencias con npm ci..."
  npm ci --prefer-offline --no-audit
else
  echo "📦 No existe package-lock.json; ejecutando npm install..."
  npm install --no-audit
fi

echo "🔒 Verificando vulnerabilidades de librerías..."
npm audit --audit-level=high || echo "⚠️ Advertencia: Se identificaron vulnerabilidades no bloqueantes."

echo "===================================================="
echo "✅ Dependencias aprovisionadas correctamente."
echo "===================================================="
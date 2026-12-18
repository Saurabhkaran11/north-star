#!/bin/sh
# Deploy the hosted demo (api/index.py) to Vercel.
#
# Only what the demo needs is uploaded: the page, the core package and the function. The
# function's own short dependency list becomes the root requirements.txt there, because
# Vercel installs from the root file and ours also lists the agent framework and pytest.
# Nothing from .env, data/ or the agent seeds is copied.
#
#   sh scripts/deploy_vercel.sh            production
#   sh scripts/deploy_vercel.sh --preview  preview URL
set -eu
cd "$(dirname "$0")/.."
[ -d .vercel ] || { echo "Run 'vercel link' in the repo root first." >&2; exit 1; }
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/northstar"
cp -R api web vercel.json .vercel "$stage/"
cp northstar/*.py "$stage/northstar/"
cp api/requirements.txt "$stage/requirements.txt"
find "$stage" -name __pycache__ -type d -prune -exec rm -rf {} +
if [ "${1:-}" = "--preview" ]; then
  vercel deploy --yes --cwd "$stage"
else
  vercel deploy --prod --yes --cwd "$stage"
fi

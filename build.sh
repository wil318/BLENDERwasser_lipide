#!/usr/bin/env bash
# Lokaler Blender-Build.
#   ./build.sh               → Modell (web/models), Vorschaubild, Icons, blender/wasser.blend
#   ./build.sh --no-render   → ohne Vorschaubild/Icons (schnell)
# Blender-Pfad überschreibbar:  BLENDER=/opt/blender/blender ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
BLENDER="${BLENDER:-blender}"
"$BLENDER" --version | head -1
"$BLENDER" -b --factory-startup --python-exit-code 1 --python blender/build_wasser.py -- "$@"
ls -la web/models web/img

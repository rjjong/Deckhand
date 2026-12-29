#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME}"
: "${JAVA_HOME:?Set JAVA_HOME}"
keys="$HOME/.config/deckhand/android-preview"
tools="$ANDROID_HOME/build-tools/35.0.0"
if [[ ! -e "$keys/signing.p12" || ! -e "$keys/password" ]]; then
    echo "Missing Android signing identity in $keys" >&2
    exit 1
fi
node scripts/prepare-scanner-assets.mjs
(cd android && "${GRADLE:-./gradlew}" :recognition:test :app:assembleRelease)
mkdir -p assets/android
out=assets/android/deckhand-release.apk
"$tools/apksigner" sign --ks "$keys/signing.p12" --ks-pass "file:$keys/password" \
    --out "$out" android/app/build/outputs/apk/release/app-release-unsigned.apk
"$tools/apksigner" verify --verbose "$out"
python3 - "$tools/aapt" "$out" <<'PY'
import hashlib, json, re, subprocess, sys
from pathlib import Path
apk = Path(sys.argv[2])
info = subprocess.check_output([sys.argv[1], 'dump', 'badging', apk], text=True)
code, name = re.search(r"versionCode='(\d+)' versionName='([0-9.]+)'", info).groups()
apk.with_name('release.json').write_text(json.dumps(dict(code=int(code), version=name,
    sha256=hashlib.sha256(apk.read_bytes()).hexdigest(), bytes=apk.stat().st_size))+'\n')
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
with ZipFile('assets/android/source.zip','w',ZIP_DEFLATED) as out:
    paths = ['package.json','package-lock.json','android/app/table-assets.mjs','android/app/src/main/assets/roll.html',
             'src/features/releases.js','src/core/preferences.js','src/ui/card-helpers.js','src/pages/life/roll-scene.mjs',
             'LICENSE','android/version.json','android/README.md','android/FEATURE_PARITY.md','android/package-preview.sh','android/render-symbols.py','assets/images/oracle-symbols.svg','assets/combos/deck-combos.json.gz','assets/limited/*','scripts/booster-pools.py','android/gradlew','android/gradlew.bat',
             'android/gradle.properties','android/gradle/wrapper/*','android/*.gradle','android/*/build.gradle',
             'android/*/src/**/*.kt','android/*/src/**/*.xml','android/*/src/**/*.png','android/*/src/**/*.webp','android/app/src/main/res/font/*.ttf','android/app/src/main/res/raw/cinzel_license.txt','android/app/schemas/**/*.json',
             'assets/scanner/collectorvision/LICENSE','assets/scanner/collectorvision/NOTICE.txt',
             'assets/scanner/collectorvision/ONNXRUNTIME-LICENSE.txt','assets/scanner/generated/fastweb-single-1.39-05d2b90b928a.onnx',
             'assets/scanner/generated/6138910aedad/assets/models/milo.onnx',
             'assets/scanner/generated/6138910aedad/assets/samples/mtg-sample.jpg',
             'scripts/prepare-scanner-assets.mjs','scripts/scanner-assets.mjs','tests/fixtures/scrying-glass-milo1.json']
    for pattern in paths:
        for path in Path('.').glob(pattern):
            if path.is_file(): out.write(path)
PY
sha256sum "$out" assets/android/source.zip

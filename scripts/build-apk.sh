#!/usr/bin/env bash
set -e

echo "=== Nailix Android APK Builder ==="
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "1. Building web production distribution..."
npm run build

echo "2. Preparing Android project..."
BUILD_DIR="$ROOT_DIR/android-build"
mkdir -p "$BUILD_DIR/src/app/nailix/art"
mkdir -p "$BUILD_DIR/res/values"
mkdir -p "$BUILD_DIR/res/drawable"
mkdir -p "$BUILD_DIR/res/layout"
mkdir -p "$BUILD_DIR/bin"
mkdir -p "$BUILD_DIR/obj"
mkdir -p "$BUILD_DIR/assets/www"

# Copy icon only if ImageMagick convert is available; otherwise keep bundled ic_launcher.png
if [ -f "$ROOT_DIR/public/pwa-192x192.png" ] && command -v convert >/dev/null 2>&1; then
    convert "$ROOT_DIR/public/pwa-192x192.png" -resize 192x192 "$BUILD_DIR/res/drawable/ic_launcher.png"
elif [ ! -f "$BUILD_DIR/res/drawable/ic_launcher.png" ] && [ -f "$ROOT_DIR/public/pwa-192x192.png" ]; then
    cp "$ROOT_DIR/public/pwa-192x192.png" "$BUILD_DIR/res/drawable/ic_launcher.png"
fi

# Copy dist files to assets/www
rm -rf "$BUILD_DIR/assets/www/"*
cp -r "$ROOT_DIR/dist/"* "$BUILD_DIR/assets/www/"

# Rewrite root-relative paths for file:///android_asset/www/ loading (HTML, CSS fonts/ornaments, JS chunks)
node -e '
  const fs = require("node:fs");
  const path = require("node:path");
  const wwwDir = process.argv[1];
  const indexPath = path.join(wwwDir, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");
  html = html.replace(/\s*<script[^>]*id="vite-plugin-pwa:register-sw"[^>]*><\/script>/gi, "");
  html = html.replace(/\s*<link[^>]*rel="manifest"[^>]*>/gi, "");
  html = html.replace(/(src|href)="\//g, "$1=\"");
  fs.writeFileSync(indexPath, html, "utf8");

  const assetsDir = path.join(wwwDir, "assets");
  if (fs.existsSync(assetsDir)) {
    for (const file of fs.readdirSync(assetsDir)) {
      const full = path.join(assetsDir, file);
      if (file.endsWith(".css")) {
        let css = fs.readFileSync(full, "utf8");
        css = css.replace(/url\((["\x27]?)\/assets\//g, "url($1");
        css = css.replace(/url\((["\x27]?)\/([^)"\x27]+)\1\)/g, (m, q, p) => {
          if (p.startsWith("http") || p.startsWith("data:") || p.startsWith("#") || p.startsWith("/")) return m;
          return `url(${q}../${p}${q})`;
        });
        fs.writeFileSync(full, css, "utf8");
      } else if (file.endsWith(".js")) {
        let js = fs.readFileSync(full, "utf8");
        js = js.replace(/(["\x27`])\/assets\//g, "$1assets/");
        js = js.replace(/(["\x27`])\/mediapipe\//g, "$1mediapipe/");
        js = js.replace(/(["\x27`])\/(icon\.png|pwa-192x192\.png|pwa-512x512\.png|apple-touch-icon\.png)\1/g, "$1$2$1");
        fs.writeFileSync(full, js, "utf8");
      }
    }
  }
' "$BUILD_DIR/assets/www"

# Locate Android SDK, platform android.jar, and build-tools
SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [ -z "$SDK_ROOT" ]; then
    for candidate in /usr/local/lib/android/sdk /usr/lib/android-sdk "$HOME/Android/Sdk"; do
        if [ -d "$candidate" ]; then
            SDK_ROOT="$candidate"
            break
        fi
    done
fi

if [ -z "$SDK_ROOT" ] || [ ! -d "$SDK_ROOT" ]; then
    echo "Error: Android SDK not found. Set ANDROID_HOME or ANDROID_SDK_ROOT." >&2
    exit 1
fi

ANDROID_JAR=""
if [ -f "$SDK_ROOT/platforms/android-33/android.jar" ]; then
    ANDROID_JAR="$SDK_ROOT/platforms/android-33/android.jar"
elif [ -f "$SDK_ROOT/platforms/android-23/android.jar" ]; then
    ANDROID_JAR="$SDK_ROOT/platforms/android-23/android.jar"
else
    ANDROID_JAR="$(find "$SDK_ROOT/platforms" -maxdepth 2 -name android.jar 2>/dev/null | sort -V | tail -n 1 || true)"
fi

if [ -z "$ANDROID_JAR" ] || [ ! -f "$ANDROID_JAR" ]; then
    echo "Error: No android.jar found under $SDK_ROOT/platforms." >&2
    exit 1
fi

BUILD_TOOLS_DIR=""
if [ -d "$SDK_ROOT/build-tools" ]; then
    BUILD_TOOLS_DIR="$(find "$SDK_ROOT/build-tools" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -n 1 || true)"
fi

find_tool() {
    local name="$1"
    if [ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/$name" ]; then
        echo "$BUILD_TOOLS_DIR/$name"
    elif command -v "$name" >/dev/null 2>&1; then
        command -v "$name"
    else
        echo ""
    fi
}

AAPT="$(find_tool aapt)"
D8="$(find_tool d8)"
DX="$(find_tool dx)"
ZIPALIGN="$(find_tool zipalign)"
APKSIGNER="$(find_tool apksigner)"

if [ -z "$AAPT" ] || [ -z "$ZIPALIGN" ] || [ -z "$APKSIGNER" ]; then
    echo "Error: Missing Android build tools (aapt=$AAPT, zipalign=$ZIPALIGN, apksigner=$APKSIGNER)." >&2
    exit 1
fi
if [ -z "$D8" ] && [ -z "$DX" ]; then
    echo "Error: Neither d8 nor dx found in Android SDK." >&2
    exit 1
fi

echo "   Using SDK: $SDK_ROOT"
echo "   Using android.jar: $ANDROID_JAR"
echo "   Using build-tools: ${BUILD_TOOLS_DIR:-system PATH}"

echo "3. Generating R.java..."
"$AAPT" package -f -m -J "$BUILD_DIR/src" -M "$BUILD_DIR/AndroidManifest.xml" -S "$BUILD_DIR/res" -I "$ANDROID_JAR"

echo "4. Compiling Java sources..."
rm -rf "$BUILD_DIR/obj/"*
javac -encoding UTF-8 -source 1.8 -target 1.8 -cp "$ANDROID_JAR" -d "$BUILD_DIR/obj" "$BUILD_DIR/src/app/nailix/art/"*.java

echo "5. Converting bytecode to Dalvik dex..."
rm -f "$BUILD_DIR/bin/classes.dex"
if [ -n "$D8" ]; then
    mapfile -t CLASS_FILES < <(find "$BUILD_DIR/obj" -name '*.class' | sort)
    "$D8" --min-api 21 --lib "$ANDROID_JAR" --output "$BUILD_DIR/bin" "${CLASS_FILES[@]}"
else
    "$DX" --dex --output="$BUILD_DIR/bin/classes.dex" "$BUILD_DIR/obj"
fi

echo "6. Packaging raw APK..."
rm -f "$BUILD_DIR/bin/"*.apk
"$AAPT" package -f -0 .wasm -0 .task -M "$BUILD_DIR/AndroidManifest.xml" -S "$BUILD_DIR/res" -A "$BUILD_DIR/assets" -I "$ANDROID_JAR" -F "$BUILD_DIR/bin/nailix-unaligned.apk"

cd "$BUILD_DIR/bin"
"$AAPT" add nailix-unaligned.apk classes.dex

echo "7. Running zipalign..."
"$ZIPALIGN" -f 4 nailix-unaligned.apk nailix-aligned.apk

APK_OUT_DIR="$ROOT_DIR/dist-apk"
mkdir -p "$APK_OUT_DIR"
BUILD_TYPE="${NAILIX_BUILD_TYPE:-release}"

if [ "$BUILD_TYPE" = "debug" ]; then
    echo "8. Signing debug test APK..."
    DEBUG_KEYSTORE="${NAILIX_DEBUG_KEYSTORE:-${RUNNER_TEMP:-/tmp}/nailix-debug.keystore}"
    if [ ! -f "$DEBUG_KEYSTORE" ]; then
        keytool -genkeypair -noprompt \
            -keystore "$DEBUG_KEYSTORE" \
            -storepass android \
            -alias androiddebugkey \
            -keypass android \
            -keyalg RSA \
            -keysize 2048 \
            -validity 10000 \
            -dname "CN=Android Debug,O=Android,C=US"
    fi
    OUT_APK="$APK_OUT_DIR/nailix-debug.apk"
    "$APKSIGNER" sign \
        --ks "$DEBUG_KEYSTORE" \
        --ks-pass pass:android \
        --key-pass pass:android \
        --ks-key-alias androiddebugkey \
        --out "$OUT_APK" \
        nailix-aligned.apk
else
    echo "8. Signing APK with release keystore..."
    KEYSTORE_PATH="${NAILIX_KEYSTORE_PATH:-$HOME/.android/nailix-release.keystore}"
    export NAILIX_KEYSTORE_PASS="${NAILIX_KEYSTORE_PASS:?Error: set NAILIX_KEYSTORE_PASS in your environment before signing}"
    export NAILIX_KEY_PASS="${NAILIX_KEY_PASS:-$NAILIX_KEYSTORE_PASS}"

    if [ ! -f "$KEYSTORE_PATH" ]; then
        echo "Error: Keystore not found at '$KEYSTORE_PATH'." >&2
        echo "Refusing to auto-generate a throwaway release key silently." >&2
        echo "Create one explicitly or point NAILIX_KEYSTORE_PATH to your existing release keystore (see docs/KEY_ROTATION_RUNBOOK.md)." >&2
        exit 1
    fi
    OUT_APK="$APK_OUT_DIR/nailix.apk"
    "$APKSIGNER" sign \
        --ks "$KEYSTORE_PATH" \
        --ks-pass env:NAILIX_KEYSTORE_PASS \
        --key-pass env:NAILIX_KEY_PASS \
        --out "$OUT_APK" \
        nailix-aligned.apk
fi

echo "9. Verifying APK signature..."
"$APKSIGNER" verify --verbose "$OUT_APK"

echo "=== SUCCESS: APK created at ${OUT_APK#$ROOT_DIR/} (outside public/ and gitignored) ==="
ls -lh "$OUT_APK"

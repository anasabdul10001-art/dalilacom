#!/bin/bash
# Draws Compose screens of the Android app to PNG on the computer (no phone, no emulator). See README.md.
set -e
HERE="$(cygpath -m "$(cd "$(dirname "$0")" && pwd)")"; APP="$(cygpath -m "$(cd "$(dirname "$0")/../../android" && pwd)")"
STUDIO="${STUDIO:-C:/Program Files/Android/Android Studio}"; PLATFORM="$(cygpath -m "$LOCALAPPDATA")/Android/Sdk/platforms/android-35"
export SHOT_OUT="${SHOT_OUT:-$(cygpath -m "$TEMP")/android-shot}"; OUT="$SHOT_OUT"; mkdir -p "$OUT/classes"
LIBS="$STUDIO/plugins/design-tools/lib/layoutlib.jar;$STUDIO/plugins/android/lib/layoutlib-api.jar"
TOOLS="$STUDIO/plugins/android/lib/sdk-common.jar;$STUDIO/plugins/android/lib/android-base-common.jar;$STUDIO/plugins/android/lib/kxml2-2.3.0.jar;$STUDIO/lib/lib.jar;$STUDIO/lib/util-8.jar;$STUDIO/lib/annotations.jar"

# 1. the app's debug code, and the lists of its libraries (SKIP_BUILD=1 draws again without building)
[ -n "$SKIP_BUILD" ] || (cd "$APP" && ./gradlew --offline -I "$HERE/cp.gradle" :app:printShotCp -q -Pkotlin.compiler.execution.strategy=in-process 2>&1 | { grep -v "^w:" || true; }; ./gradlew --offline --stop > /dev/null 2>&1 || true)
CP="$(tr -d '\r' < "$OUT/cp.txt" | tr '\\' '/' | tr '\n' ';')"; RES="$(tr -d '\r' < "$OUT/res.txt" | tr '\\' '/' | tr '\n' ';')"
R="$APP/app/build/intermediates/compile_and_runtime_not_namespaced_r_class_jar/debug/processDebugResources/R.jar"

# 2. once: Android's own resources, without the few tags the resource reader does not know
if [ ! -f "$OUT/platform/ready" ]; then
  rm -rf "$OUT/platform"; mkdir -p "$OUT/platform/data"; cp -r "$PLATFORM/data/res" "$OUT/platform/data/"; cp "$PLATFORM/build.prop" "$OUT/platform/"
  printf '\nro.product.cpu.abilist=x86_64\nro.product.cpu.abilist64=x86_64\nro.product.cpu.abilist32=\nro.product.cpu.abi=x86_64\n' >> "$OUT/platform/build.prop"
  rm -f "$OUT"/platform/data/res/values/public*.xml "$OUT"/platform/data/res/values/symbols*.xml
  find "$OUT/platform/data/res" -path "*/values*" -name "*.xml" -print0 | xargs -0 perl -0pi -e 's/<java-symbol\b[^>]*\/>//g; s/<overlayable\b.*?<\/overlayable>//gs'
  touch "$OUT/platform/ready"
fi

# 3. the drawing program and its stand-ins
"$STUDIO/jbr/bin/javac" -nowarn -proc:none -d "$OUT/classes" -cp "$LIBS;$CP;$TOOLS" "$HERE/Shot.java" "$HERE"/stubs/*.java 2>&1 | { grep -i "error" || true; }
printf -- '-cp\n"%s"\n' "$OUT/classes;$LIBS;$APP/app/build/tmp/kotlin-classes/debug;$R;$CP;$TOOLS" > "$OUT/args.txt"
OPENS=""; for p in lang util lang.reflect text io net; do OPENS="$OPENS --add-opens=java.base/java.$p=ALL-UNNAMED"; done
# one run per picture: the preview engine plays entrance animations only for the first picture of a run
: > "$OUT/log.txt"
for shot in "$@"; do
  "$STUDIO/jbr/bin/java" -Xmx1400m $OPENS --add-opens=java.base/jdk.internal.access=ALL-UNNAMED -Djava.awt.headless=true "@$OUT/args.txt" \
    Shot "$STUDIO/plugins/design-tools/resources/layoutlib/data" "$OUT/platform" "$R" "$OUT" "$RES;$APP/app/src/main/res" "$shot" >> "$OUT/log.txt" 2>&1 || true
done
grep "\.png$\|Exception\|^E " "$OUT/log.txt" | sort | uniq -c | cut -c1-240 | head -20

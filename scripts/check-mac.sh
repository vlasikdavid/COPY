#!/bin/bash
# Встановлює програму з .dmg так, як це робить користувач, і перевіряє підпис та запуск.
# scripts/check-mac.sh файл.dmg...   REPORT=1: лише звіт, без помилки в кінці
bad=0
for dmg in "$@"; do
  echo "=== $dmg"
  mnt=$(mktemp -d); app="/Applications/Svitlo.app"; data=$(mktemp -d)
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$mnt" "$dmg" || { echo "✗ образ не відкривається"; bad=1; continue; }
  rm -rf "$app"; ditto "$mnt/Svitlo.app" "$app"; hdiutil detach -quiet "$mnt"
  plutil -extract LSMinimumSystemVersion raw "$app/Contents/Info.plist"
  lipo -archs "$app/Contents/MacOS/Svitlo"
  # Пошкоджений підпис macOS показує як «програму пошкоджено», без кнопки «Все одно відкрити».
  if codesign --verify --deep --strict --verbose=2 "$app" 2>&1; then echo "✓ підпис цілий"; else echo "✗ підпис зламано"; bad=1; fi
  codesign -dv "$app" 2>&1 | grep -E "Identifier|flags|Signature|Sealed"
  find "$app/Contents/Resources" -type f \( -name '*.node' -o -name '*.dylib' \) | while read -r f; do echo "$f: $(codesign -v "$f" 2>&1 | tail -1)"; done
  # Як після завантаження з браузера: у відповіді має бути «no usable signature» чи «rejected», але не «damaged» і не «invalid».
  xattr -w com.apple.quarantine "0081;00000000;Safari;" "$app"
  spctl --assess --type execute -vv "$app" 2>&1
  xattr -dr com.apple.quarantine "$app"
  # Саме через open: так працюють Finder і Dock.
  open -n "$app" --args --user-data-dir="$data"
  for _ in $(seq 1 40); do [ -f "$data/library.json" ] || [ -d "$data/Local Storage" ] && break; sleep 1; done
  sleep 6
  if pgrep -f "$app/Contents/MacOS/Svitlo" >/dev/null && pgrep -f "Svitlo Helper \(Renderer\)" >/dev/null; then echo "✓ запустилася з Applications"; else echo "✗ не запустилася"; bad=1; fi
  pkill -f "$app/Contents" ; sleep 2
  ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i svitlo | head -3
done
[ -n "$REPORT" ] || exit $bad

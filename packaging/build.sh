#!/usr/bin/env bash
set -euo pipefail
umask 022
cd "$(dirname "$0")/.."
export VERSION=$(node -p "require('./package.json').version")
electron=$(node -p "require('./package.json').devDependencies.electron")
mkdir -p dist/cache dist/release
fetch() {
  local url="$1" file="dist/cache/$2" sha="$3"
  if [[ ! -f "$file" ]]; then
    curl -fL --retry 3 "$url" -o "$file.part"
    mv "$file.part" "$file"
  fi
  echo "$sha  $file" | sha256sum -c -
}
fetch https://github.com/goreleaser/nfpm/releases/download/v2.49.2/nfpm_2.49.2_Linux_x86_64.tar.gz nfpm.tar.gz 494554fc9105c0bcea5c5e8e6cb9b4ac155ff5b22f27501c9e9e8d8803ca1c15
tar -xzf dist/cache/nfpm.tar.gz -C dist/cache nfpm
fetch https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64 runtime 617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46
for platform in linux win32; do
  file=electron-v$electron-$platform-x64.zip
  sha=$(node -p "require('./node_modules/electron/checksums.json')['$file']")
  fetch "https://github.com/electron/electron/releases/download/v$electron/$file" "$file" "$sha"
  dest=dist/${platform%32}
  if [[ -d "$dest" ]]; then mv "$dest" "$(mktemp -d dist/old.XXXXXX)/"; fi
  unzip -q "dist/cache/$file" -d "$dest"
  mv "$dest/resources/default_app.asar" "$dest/../default-$platform.asar"
  mkdir -p "$dest/resources/app"
  cp -r src LICENSE package.json "$dest/resources/app/"
  chmod -R a+rX,u+w "$dest"
done
mv dist/win/electron.exe 'dist/win/LOL Browser.exe'
cp packaging/icon.ico dist/win/
# Remove only the installed files during uninstallation, even in a shared directory.
(cd dist/win
 find . -type f -printf 'Delete "$INSTDIR/%P"\n'
 find . -depth -mindepth 1 -type d -printf 'RMDir "$INSTDIR/%P"\n'
) | tr '/' '\\' > dist/uninstall.nsh
makensis -V2 "-DVERSION=$VERSION" packaging/setup.nsi
mv dist/linux/electron dist/linux/lol-browser
chmod 4755 dist/linux/chrome-sandbox
for format in deb rpm archlinux; do
  dist/cache/nfpm package -f packaging/nfpm.yml -p "$format" -t dist/release/
done
appdir=$(mktemp -d dist/AppDir.XXXXXX)
cp -al dist/linux "$appdir/usr"
ln -s usr/lol-browser "$appdir/AppRun"
cp src/icon.png "$appdir/lol-browser.png"
cp packaging/lol-browser.desktop "$appdir/"
image="dist/release/LOL-Browser-$VERSION-x86_64.AppImage"
chmod 755 "$appdir"
chmod 644 "$appdir/"*.{png,desktop}
mksquashfs "$appdir" dist/filesystem.squashfs -noappend -all-root -comp zstd -Xcompression-level 8 -no-progress
cat dist/cache/runtime dist/filesystem.squashfs > "$image"
chmod 755 "$image"
"$image" --appimage-version
(cd dist/release && sha256sum *.AppImage *.exe *.deb *.rpm *.pkg.tar.zst > SHA256SUMS)

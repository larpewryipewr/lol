"""Build the native CEF application on the current platform (x86-64)."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tarfile

os.chdir(Path(__file__).resolve().parents[1])
windows = sys.platform == "win32"
platform = "windows64" if windows else "linux64"
version = "156.0.34+g69a489b+chromium-156.0.8078.129"
digest = {
    "linux64": "4569bd3ff21934932f1790e341f8e475434eac8b6acf6aad9e846f0010740ca9",
    "windows64": "fe7827c942d14b1871d21b25cc787650bfa8eb4c3f4b4f9e50a5c8b66642936e",
}
name = f"cef_binary_{version}_{platform}_minimal"
cache = Path(".cef")
root = Path(os.environ.get("CEF_ROOT", cache / name)).resolve()
if "CEF_ROOT" not in os.environ:
    cache.mkdir(exist_ok=True)
    archive = cache / (name + ".tar.xz")
    if not archive.exists():
        url = "https://cef-builds.spotifycdn.com/" + archive.name.replace("+", "%2B")
        sp.run(["curl", "-fsSL", "--retry", "3", url, "-o", str(archive)+".part"], check=True)
        Path(str(archive)+".part").replace(archive)
    with archive.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest[platform]:
            sys.exit("Unexpected SHA256 for " + archive.name)
    if not (root / ".complete").exists():
        with tarfile.open(archive, "r:xz") as tar:
            tar.extractall(cache, filter="data")
        (root / ".complete").touch()
args = ["cmake", "-B", "build", "-DCEF_ROOT="+root.as_posix(), "-DCMAKE_BUILD_TYPE=Release"]
args += ["-A", "x64"] if windows else ["-G", "Ninja"]
sp.run(args, check=True)
sp.run(["cmake", "--build", "build", "--config", "Release", "--parallel", "3"], check=True)
dest = Path("dist/win" if windows else "dist/linux")
dest.mkdir(parents=True, exist_ok=True)
for component in ("Resources", "Release"):
    for file in (root / component).iterdir():
        if file.name in {"bootstrapc.exe", "libcef.lib"}:
            continue
        if file.is_dir():
            shutil.copytree(file, dest / file.name, dirs_exist_ok=True)
        elif file.name == "libcef.so":
            sp.run(["strip", "--strip-unneeded", "-o", dest/file.name, file], check=True)
        else:
            shutil.copy2(file, dest/("LOL Browser.exe" if file.name == "bootstrap.exe" else file.name))
shutil.copytree("src", dest/"ui", dirs_exist_ok=True)
shutil.copy("LICENSE", dest)
shutil.copy(root/"LICENSE.txt", dest/"LICENSE-cef.txt")
shutil.copy(root/"CREDITS.html", dest)
if windows:
    shutil.copy("build/Release/LOL Browser.dll", dest)
    shutil.copy("packaging/icon.ico", dest)
    sp.run(["icacls", dest, "/grant", "*S-1-15-2-2:(OI)(CI)(RX)"], check=True)
    files = sorted(dest.rglob("*"), reverse=True)
    with open("dist/uninstall.nsh", "w", encoding="utf-8") as commands:
        for path in files:
            operation = "RMDir" if path.is_dir() else "Delete"
            print(f'{operation} "$INSTDIR\\{path.relative_to(dest)}"', file=commands)
else:
    shutil.copy("build/lol-browser", dest)
    for path in [dest, *dest.rglob("*")]:
        path.chmod(0o755 if path.is_dir() or path.name in ("lol-browser", "chrome-sandbox") else 0o644)
print("Application ready:", dest)

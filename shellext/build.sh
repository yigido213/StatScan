#!/usr/bin/env bash
# Kovan Windows 11 sag tik menusu uzantisini derler, imzalar ve dist/ icinde zip yapar.
# Gerekli: x86_64-w64-mingw32-g++ (mingw-w64), osslsigncode, openssl, python3 + Pillow.
# Imza anahtari (.pfx) YALNIZ build/ altinda uretilir, repoya ve zip'e GIRMEZ; her derlemede yeni uretilir
# (sertifika .cer ve msix birlikte degisir, kullanici yeniden kurar).
set -euo pipefail
cd "$(dirname "$0")"; rm -rf build dist; mkdir -p build dist/StatScanMenu
CXX=x86_64-w64-mingw32-g++
$CXX -std=c++17 -O2 -s -shared -static -static-libgcc -static-libstdc++ -o dist/StatScanMenu/StatScanMenu.dll src/StatScanMenu.cpp src/StatScanMenu.def -lole32 -lshlwapi -luuid -ladvapi32 -lshell32
$CXX -O2 -s -static -o dist/StatScanMenu/StatScanMenuHost.exe src/host.cpp
PW="$(openssl rand -hex 16)"
cat > build/cert.cnf <<'CNF'
[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=Kovan StatScan Shell Extension
[ext]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
subjectKeyIdentifier=hash
CNF
openssl req -x509 -newkey rsa:3072 -sha256 -days 1825 -nodes -keyout build/key.pem -out build/cert.pem -config build/cert.cnf 2>/dev/null
openssl pkcs12 -export -inkey build/key.pem -in build/cert.pem -out build/sign.pfx -passout "pass:$PW" 2>/dev/null
openssl x509 -in build/cert.pem -outform DER -out dist/StatScanMenu/StatScanMenu.cer
python3 build_msix.py dist/StatScanMenu build/sign.pfx "$PW"
cp install.ps1 uninstall.ps1 README-KURULUM.txt dist/StatScanMenu/
osslsigncode verify -in dist/StatScanMenu/StatScanMenu.msix 2>&1 | tail -4 || true
(cd dist && python3 -c "import shutil;shutil.make_archive('Kovan-StatScan-SagTik-W11','zip','.','StatScanMenu')")
rm -rf build; ls -la dist

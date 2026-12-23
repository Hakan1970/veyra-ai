#!/bin/sh
# Wie build.cmd, aber unter Linux mit MinGW (zum Testen mit Wine).
set -e
cd "$(dirname "$0")"
mkdir -p bin
for a in x86:i686 x64:x86_64; do
  cc=${a#*:}-w64-mingw32-gcc arch=${a%%:*}
  $cc -O2 -Wall -Wextra -Wno-cast-function-type -s -static -o bin/veyra-j2534-$arch.exe helper.c -ladvapi32
  $cc -O2 -Wall -s -static -shared -o bin/fake-$arch.dll test/fake-driver.c test/fake-driver.def
done

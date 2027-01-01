#!/bin/sh
# Runs the mod's real code against the drawing stand-ins (after build.py). preview.sh <output folder> [extra java options]
set -e; here=$(cd "$(dirname "$0")/.." && pwd); w=$here/build/direct; out=$1; shift
mkdir -p "$w/preview" "$out"; javac -nowarn -Xlint:none -encoding UTF-8 -cp "$w/classes:$w/stubs" -d "$w/preview" $(find "$here/tools/preview" -name '*.java') 2>&1 | grep -v "Picked up" || true
run=$(mktemp -d); cd "$run"; exec java -Djava.awt.headless=true "$@" -cp "$w/preview:$w/classes:$w/stubs" gg.clawd.client.Preview "$out"

#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp "$root"/example/{format.mjs,format.test.mjs,introduce-regression.patch,server.mjs,package.json,package-lock.json} "$work/"
(
 cd "$work"
 node --test
 git apply introduce-regression.patch
 if node --test; then echo "Regression was not detected" >&2; exit 1; fi
 node --input-type=module - <<'JS'
import assert from 'node:assert/strict';
import {formatDeliveryDate} from './format.mjs';
assert.throws(()=>formatDeliveryDate(null),TypeError);
assert.equal(formatDeliveryDate('2026-12-10T09:30:00Z'),'2026-12-10');
JS
 echo "Expected regression verified: pickup fails; delivery continues to work."
)

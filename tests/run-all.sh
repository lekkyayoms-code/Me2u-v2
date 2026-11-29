#!/bin/sh
# Runs every automated check that needs no network or database. Run from the project root.
set -e
node tests/static-check.mjs
node tests/sql-contract-check.mjs
node --experimental-strip-types tests/edge-logic.test.mjs
node --experimental-strip-types tests/image-sanitiser.test.mjs
node tests/ts-syntax-check.cjs      # needs the 'typescript' package; prints SKIP if it is not installed
python3 tests/csp-test.py       # real _headers + CSP in Chromium (mocked Supabase)
python3 tests/browser-test.py   # needs playwright + Chromium; uses a MOCKED Supabase client
echo "Reminder: sql/8_tests_phase4.sql and every live check must be run by hand on a STAGING Supabase project."

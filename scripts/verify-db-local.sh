#!/usr/bin/env bash
# Runs the APEX migrations twice (idempotency) against a throw-away local PostgreSQL
# database with a minimal Supabase stub, then runs the RLS behaviour checks.
# Usage: PSQL="psql -h localhost -U postgres" scripts/verify-db-local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=${PSQL:-"sudo -u postgres psql"}
$PSQL -q -v ON_ERROR_STOP=1 < supabase/tests/local_supabase_stub.sql
for pass in 1 2; do
  for f in supabase/migrations/*.sql; do
    # taken over unchanged from production (another tool wrote them, not repeatable): applied once
    if [ $pass = 2 ] && [[ "$f" == *_dnd_reference_poc.sql || "$f" == *_dnd_srd_reference.sql || "$f" == *_dnd_subclass_index.sql || "$f" == *_create_private_dnd_owned_*.sql ]]; then continue; fi
    $PSQL -q -v ON_ERROR_STOP=1 -d apex_test < "$f" > /dev/null 2>&1 || { echo "FAILED: $f (pass $pass)"; exit 1; }
  done
done
echo "Migrations applied twice without errors."
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/rls_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_runtime_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_motion_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_travel_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_local_time_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_turn_blocks_check.sql
# APEX 4.6: the same movement rules for the faster function, and the bundled reads
sed 's/apex_write_scene_motion_v2/apex_write_scene_motion_v3/g' supabase/tests/scene_local_time_check.sql | $PSQL -q -v ON_ERROR_STOP=1 -d apex_test
sed 's/apex_write_scene_motion_v2/apex_write_scene_motion_v3/g' supabase/tests/scene_turn_blocks_check.sql | $PSQL -q -v ON_ERROR_STOP=1 -d apex_test
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/fast_paths_check.sql

# The game server (supabase/pending – not applied to production before the owner's OK), applied twice; afterwards the old ways still work
for pass in 1 2; do for f in supabase/pending/*.sql; do [ -e "$f" ] || continue; $PSQL -q -v ON_ERROR_STOP=1 -d apex_test < "$f" > /dev/null; done; done
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/game_server_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/scene_runtime_check.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/fast_paths_check.sql

# Post-deploy checks (the same file the GitHub workflow runs against production).
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/post_deploy_checks.sql
$PSQL -q -v ON_ERROR_STOP=1 -d apex_test < supabase/tests/asset_pack_catalog_check.sql
echo "Post-deploy checks passed."


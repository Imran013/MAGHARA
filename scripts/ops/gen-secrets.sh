#!/usr/bin/env bash
# Prints fresh random values for the secret keys of .env to STDOUT. Nothing is written to disk by
# this script and nothing is logged. Run it on the host that will own the .env file:
#
#   (umask 077; scripts/ops/gen-secrets.sh >> .env)
#
# Review the result, then fill the non-secret keys from .env.example. Values are lowercase hex so they
# are safe inside DATABASE_URL. Rotation: generate a new value, update .env, restart the affected
# services (see the runbook for the order; TOTP_ENC_KEY rotation needs a re-encryption task and a new TOTP_KEY_ID).
set -Eeuo pipefail
umask 077

hex() { head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

cat <<EOF
POSTGRES_PASSWORD=$(hex 24)
MG_OWNER_PASSWORD=$(hex 24)
MG_APP_PASSWORD=$(hex 24)
MG_READONLY_PASSWORD=$(hex 24)
MG_ANALYTICS_PASSWORD=$(hex 24)
CURSOR_SECRET=$(hex 32)
TOTP_ENC_KEY=$(hex 32)
LOG_HMAC_KEY=$(hex 32)
SANDBOX_WEBHOOK_SECRET=$(hex 32)
EOF

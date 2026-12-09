#!/usr/bin/env bash
# Deploy Frego API to Cloud Run (GCP project id remains voltei-e9d6d).
# Requires: gcloud auth, services/api/.env with DATABASE_URL + Firebase/Meta keys.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT=voltei-e9d6d
REGION=southamerica-east1
SERVICE=voltei-api
SA=voltei-api@voltei-e9d6d.iam.gserviceaccount.com
ENV_FILE="$ROOT/services/api/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE" >&2
  exit 1
fi

# shellcheck disable=SC1090
set -a
# Load via a temp file: `source <(grep …)` drops quoted DATABASE_URL on bash 3.2/macOS.
ENV_EXPORT="$(mktemp)"
grep -E '^[A-Z_]+=' "$ENV_FILE" | sed 's/\r$//' > "$ENV_EXPORT"
source "$ENV_EXPORT"
rm -f "$ENV_EXPORT"
set +a

: "${DATABASE_URL:?DATABASE_URL required}"
: "${FIREBASE_PROJECT_ID:=voltei-e9d6d}"
: "${META_APP_ID:?META_APP_ID required}"
: "${META_APP_SECRET:?META_APP_SECRET required}"
: "${WHATSAPP_TOKEN_ENCRYPTION_KEY:?WHATSAPP_TOKEN_ENCRYPTION_KEY required}"
: "${WHATSAPP_FREGO_PHONE_NUMBER_ID:?WHATSAPP_FREGO_PHONE_NUMBER_ID required}"
: "${WHATSAPP_FREGO_ACCESS_TOKEN:?WHATSAPP_FREGO_ACCESS_TOKEN required}"
: "${RESEND_API_KEY:?RESEND_API_KEY required}"
# Approval links must open the live painel, never a developer machine.
export ESTABLISHMENT_APP_ORIGIN="https://frego.app.br"
export MAIL_FROM="${MAIL_FROM:-Frego <noreply@frego.app.br>}"

# Local ASAAS_API_* stays the sandbox. Cloud Run gets ASAAS_PROD_* only,
# and only when that key is the Frego Tecnologia Ltda production account.
FREGO_ASAAS_CNPJ=70345687000182
if [[ -z "${ASAAS_PROD_API_KEY:-}" ]]; then
  echo "ASAAS_PROD_API_KEY is empty in services/api/.env. Cloud Run will not bill." >&2
  unset ASAAS_API_KEY ASAAS_API_URL ASAAS_WALLET_ID ASAAS_WEBHOOK_TOKEN
else
  if [[ -z "${ASAAS_PROD_WEBHOOK_TOKEN:-}" ]]; then
    echo "ASAAS_PROD_WEBHOOK_TOKEN is empty. Set the token configured on the production webhook." >&2
    exit 1
  fi
  export ASAAS_API_KEY="$ASAAS_PROD_API_KEY"
  export ASAAS_API_URL="${ASAAS_PROD_API_URL:-https://api.asaas.com/v3}"
  export ASAAS_WEBHOOK_TOKEN="$ASAAS_PROD_WEBHOOK_TOKEN"
  if [[ -n "${ASAAS_PROD_WALLET_ID:-}" ]]; then
    export ASAAS_WALLET_ID="$ASAAS_PROD_WALLET_ID"
  else
    unset ASAAS_WALLET_ID
  fi
  if [[ "$ASAAS_API_URL" == *sandbox* || "$ASAAS_API_KEY" == *hmlg* ]]; then
    echo "ASAAS_PROD_API_KEY is a sandbox key. Paste the live key from the Frego Tecnologia Ltda account." >&2
    exit 1
  fi
  export ASAAS_API_URL="https://api.asaas.com/v3"
  python3 - "$FREGO_ASAAS_CNPJ" <<'PY'
import json, os, sys, urllib.request

expected = sys.argv[1]
req = urllib.request.Request(
    "https://api.asaas.com/v3/myAccount",
    headers={"access_token": os.environ["ASAAS_API_KEY"], "User-Agent": "frego-billing"},
)
with urllib.request.urlopen(req, timeout=20) as res:
    account = json.load(res)
digits = "".join(ch for ch in str(account.get("cpfCnpj") or "") if ch.isdigit())
name = account.get("name") or account.get("company") or ""
if digits != expected:
    raise SystemExit(
        f"Asaas account {name} ({digits or 'no CNPJ'}) is not Frego Tecnologia Ltda ({expected})."
    )
print(f"Asaas account confirmed: {name}")
PY
  ASAAS_BILLING=1
fi

TAG="${1:-$(date +%Y%m%d-%H%M%S)}"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/voltei/api:${TAG}"
QUEUE=frego-earn-notify

echo "==> Cloud Tasks queue $QUEUE"
gcloud services enable cloudtasks.googleapis.com --project="$PROJECT"
if ! gcloud tasks queues describe "$QUEUE" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1; then
  gcloud tasks queues create "$QUEUE" \
    --project="$PROJECT" \
    --location="$REGION" \
    --max-dispatches-per-second=5 \
    --max-concurrent-dispatches=2 \
    --max-attempts=3
fi
gcloud tasks queues update "$QUEUE" \
  --project="$PROJECT" \
  --location="$REGION" \
  --max-dispatches-per-second=5 \
  --max-concurrent-dispatches=2
gcloud tasks queues add-iam-policy-binding "$QUEUE" \
  --project="$PROJECT" \
  --location="$REGION" \
  --member="serviceAccount:${SA}" \
  --role="roles/cloudtasks.enqueuer" >/dev/null

EXISTING_URL=$(gcloud run services describe "$SERVICE" \
  --project="$PROJECT" \
  --region="$REGION" \
  --format='value(status.url)')
export CLOUD_TASKS_QUEUE="projects/${PROJECT}/locations/${REGION}/queues/${QUEUE}"
export EARN_NOTIFY_FLUSH_URL="${EXISTING_URL}/internal/earn-notifies"

echo "==> Building $IMAGE"
gcloud builds submit \
  --project="$PROJECT" \
  --config="$ROOT/infra/cloudbuild/api.yaml" \
  --substitutions="_TAG=${TAG}" \
  --timeout=1800s \
  "$ROOT"

ENV_VARS_FILE="$(mktemp)"
trap 'rm -f "$ENV_VARS_FILE"' EXIT
# YAML file avoids comma-splitting secrets (base64 keys, URLs) that --set-env-vars breaks.
python3 - "$ENV_VARS_FILE" <<'PY'
import json, os, sys

out = sys.argv[1]
pairs = [
    ("NODE_ENV", "production"),
    ("HOST", "0.0.0.0"),
    ("AUTH_BYPASS", "false"),
    ("FIREBASE_PROJECT_ID", os.environ["FIREBASE_PROJECT_ID"]),
    ("DATABASE_URL", os.environ["DATABASE_URL"]),
    ("META_APP_ID", os.environ["META_APP_ID"]),
    ("META_APP_SECRET", os.environ["META_APP_SECRET"]),
    ("WHATSAPP_TOKEN_ENCRYPTION_KEY", os.environ["WHATSAPP_TOKEN_ENCRYPTION_KEY"]),
    ("WHATSAPP_FREGO_PHONE_NUMBER_ID", os.environ["WHATSAPP_FREGO_PHONE_NUMBER_ID"]),
    ("WHATSAPP_FREGO_ACCESS_TOKEN", os.environ["WHATSAPP_FREGO_ACCESS_TOKEN"]),
]
for key in (
    "META_EMBEDDED_CONFIG_ID",
    "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
    "WHATSAPP_GRAPH_VERSION",
    "WHATSAPP_MAINTENANCE_SECRET",
    "REMINDER_SECRET",
    "CLOUD_TASKS_QUEUE",
    "EARN_NOTIFY_FLUSH_URL",
    "RESEND_API_KEY",
    "MAIL_FROM",
    "ESTABLISHMENT_APP_ORIGIN",
    "GOOGLE_GEOCODING_API_KEY",
    "ASAAS_API_URL",
    "ASAAS_API_KEY",
    "ASAAS_WALLET_ID",
    "ASAAS_WEBHOOK_TOKEN",
):
    value = os.environ.get(key, "").strip()
    if value:
        pairs.append((key, value))

with open(out, "w", encoding="utf-8") as fh:
    for key, value in pairs:
        fh.write(f"{key}: {json.dumps(value)}\n")
PY

echo "==> Deploying Cloud Run $SERVICE"
gcloud run deploy "$SERVICE" \
  --project="$PROJECT" \
  --region="$REGION" \
  --image="$IMAGE" \
  --platform=managed \
  --allow-unauthenticated \
  --no-invoker-iam-check \
  --service-account="$SA" \
  --port=8080 \
  --memory=512Mi \
  --cpu=1 \
  --min-instances=0 \
  --max-instances=10 \
  --env-vars-file="$ENV_VARS_FILE"

URL=$(gcloud run services describe "$SERVICE" \
  --project="$PROJECT" \
  --region="$REGION" \
  --format='value(status.url)')

if [[ -n "${REMINDER_SECRET:-}" ]]; then
  echo "==> Cloud Scheduler earn-notify flush (backstop, every minute)"
  JOB=frego-earn-notify-flush
  HEADER="^|^x-reminder-secret=${REMINDER_SECRET}"
  if gcloud scheduler jobs describe "$JOB" --project="$PROJECT" --location="$REGION" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$JOB" \
      --project="$PROJECT" \
      --location="$REGION" \
      --schedule="* * * * *" \
      --uri="${URL}/internal/earn-notifies" \
      --http-method=POST \
      --update-headers="$HEADER" \
      --attempt-deadline=180s \
      || echo "Warning: could not update $JOB"
  else
    gcloud scheduler jobs create http "$JOB" \
      --project="$PROJECT" \
      --location="$REGION" \
      --schedule="* * * * *" \
      --uri="${URL}/internal/earn-notifies" \
      --http-method=POST \
      --headers="$HEADER" \
      --attempt-deadline=180s \
      || echo "Warning: could not create $JOB"
  fi
else
  echo "Skipping earn-notify scheduler (REMINDER_SECRET unset)"
fi

if [[ "${ASAAS_BILLING:-0}" == 1 ]]; then
  echo "==> Asaas webhook"
  python3 - "$URL" <<'PY'
import json, os, sys, urllib.error, urllib.request

base = "https://api.asaas.com/v3"
webhook_url = sys.argv[1].rstrip("/") + "/webhooks/asaas"
token = os.environ["ASAAS_WEBHOOK_TOKEN"]
key = os.environ["ASAAS_API_KEY"]
body = {
    "name": "Frego planos",
    "url": webhook_url,
    "email": "contato@frego.app.br",
    "enabled": True,
    "interrupted": False,
    "apiVersion": 3,
    "authToken": token,
    "sendType": "SEQUENTIALLY",
    "events": ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE"],
}

def call(method, path, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(
        base + path,
        data=data,
        method=method,
        headers={
            "access_token": key,
            "Content-Type": "application/json",
            "User-Agent": "frego-billing",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = res.read().decode()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", "replace")[:500]
        raise SystemExit(f"Asaas webhook {method} {path} failed: {err.code} {detail}")

listed = call("GET", "/webhooks")
items = listed.get("data") or []
match = next(
    (
        item
        for item in items
        if item.get("url") == webhook_url or item.get("name") == "Frego planos"
    ),
    None,
)
if match:
    call("PUT", f"/webhooks/{match['id']}", body)
    print(f"Asaas webhook updated: {webhook_url}")
else:
    created = call("POST", "/webhooks", body)
    print(f"Asaas webhook created: {created.get('id')} -> {webhook_url}")
PY
fi

echo ""
echo "API: $URL"
echo "Health: $URL/health"

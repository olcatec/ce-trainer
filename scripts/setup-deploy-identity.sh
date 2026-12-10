#!/usr/bin/env bash
# GitHub Actions から Firebase Hosting へ配るための Workload Identity を作る(プロジェクトごとに 1 回)。
# 鍵は作らない。リポジトリと ref(テスト系は main・本番は v* タグ)で絞る。
#
# 使い方: bash scripts/setup-deploy-identity.sh dev   # ce-trainer-dev-6e2b8・main だけ
#         bash scripts/setup-deploy-identity.sh prod  # ce-trainer-prod・v* タグだけ
# 終わったら、出力の 2 つの値を GitHub の environment(development / production)の変数に入れる。
set -euo pipefail

REPO='olcatec/ce-trainer'
POOL='github'
PROVIDER='ce-trainer'
SA_NAME='github-deploy'

case "${1:-}" in
  dev)
    PROJECT='ce-trainer-dev-6e2b8'
    CONDITION="assertion.repository=='${REPO}' && assertion.ref=='refs/heads/main'"
    ;;
  prod)
    PROJECT='ce-trainer-prod'
    CONDITION="assertion.repository=='${REPO}' && assertion.ref.startsWith('refs/tags/v')"
    ;;
  *)
    echo "使い方: $0 dev|prod" >&2
    exit 1
    ;;
esac

NUMBER="$(gcloud projects describe "${PROJECT}" --format='value(projectNumber)')"
SA="${SA_NAME}@${PROJECT}.iam.gserviceaccount.com"

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com firebasehosting.googleapis.com \
  --project "${PROJECT}"

gcloud iam service-accounts describe "${SA}" --project "${PROJECT}" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "${SA_NAME}" --project "${PROJECT}" \
    --display-name 'GitHub Actions から Hosting へ配る'

# Hosting へ配るのに要る権限だけ
for ROLE in roles/firebasehosting.admin roles/serviceusage.apiKeysViewer roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "${PROJECT}" --member "serviceAccount:${SA}" --role "${ROLE}" \
    --condition None >/dev/null
done

gcloud iam workload-identity-pools describe "${POOL}" --project "${PROJECT}" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "${POOL}" --project "${PROJECT}" --location global \
    --display-name 'GitHub Actions'

gcloud iam workload-identity-pools providers describe "${PROVIDER}" --project "${PROJECT}" \
  --location global --workload-identity-pool "${POOL}" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "${PROVIDER}" --project "${PROJECT}" \
    --location global --workload-identity-pool "${POOL}" \
    --display-name 'olcatec/ce-trainer' \
    --issuer-uri 'https://token.actions.githubusercontent.com' \
    --attribute-mapping 'google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref' \
    --attribute-condition "${CONDITION}"

gcloud iam service-accounts add-iam-policy-binding "${SA}" --project "${PROJECT}" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${REPO}" \
  >/dev/null

echo
echo "GitHub の environment に入れる変数(${1}):"
echo "  WIF_PROVIDER=projects/${NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"
echo "  DEPLOY_SERVICE_ACCOUNT=${SA}"

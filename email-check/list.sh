#!/bin/sh
# Passes one request to the to-do list. Usage: list.sh show | list.sh save appointment.json
# The cloud environment adds the X-Import-Key header to requests, so the key never appears here.
set -eu
: "${TODO_URL:?Set TODO_URL in the cloud environment}" "${TODO_PUBLISHABLE_KEY:?Set TODO_PUBLISHABLE_KEY in the cloud environment}"
case "${1:-}" in
  show) function=import_list; body='{}' ;;
  save) function=import_appointment; body="@${2:?Give the appointment file}" ;;
  *) echo "Usage: list.sh show | list.sh save appointment.json" >&2; exit 2 ;;
esac
curl -sS --fail-with-body --max-time 30 -X POST "$TODO_URL/rest/v1/rpc/$function" \
  -H "apikey: $TODO_PUBLISHABLE_KEY" -H "Content-Type: application/json" --data-binary "$body"
echo

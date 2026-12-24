#!/bin/sh
# Writes Shared/Settings.swift from .env.local, so your project's address and key stay out of git.
# Usage: ios/setup.sh [site address]
set -eu
cd "$(dirname "$0")"
env=../.env.local
[ -f "$env" ] || { echo "Missing .env.local. See 'Connect the database' in the README." >&2; exit 1; }
value() { sed -n "s/^$1=//p" "$env" | tail -1 | tr -d "\"' \r" | sed 's#/*$##'; }
url=$(value NEXT_PUBLIC_SUPABASE_URL)
key=$(value NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)
site=$(printf %s "${1:-https://personal-todo-list-pied.vercel.app}" | sed 's#/*$##')
[ -n "$url" ] && [ -n "$key" ] || { echo "Fill in both settings in .env.local first." >&2; exit 1; }
cat > Shared/Settings.swift <<SWIFT
// Written by setup.sh. Not in git.
enum Settings {
    static let supabaseURL = "$url"
    static let supabaseKey = "$key"
    static let siteURL = "$site"
}
SWIFT
echo "Ready. Open ios/ToDo.xcodeproj in Xcode."

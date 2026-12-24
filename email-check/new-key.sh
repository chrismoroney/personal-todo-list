#!/bin/sh
# Makes a key for the email check on a Mac. The key goes to your clipboard and isn't shown.
# What it prints is a fingerprint of the key, which is safe to share.
set -eu
key=$(openssl rand -hex 32)
printf %s "$key" | pbcopy
echo "The key is on your clipboard. Its fingerprint is:"
printf %s "$key" | shasum -a 256 | cut -d ' ' -f 1

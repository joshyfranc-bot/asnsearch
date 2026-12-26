#!/usr/bin/env bash
# Execute only on the existing asnsearch.com DigitalOcean server.
set -euo pipefail
umask 022
if [[ "$(id -u)" != 0 ]]; then echo "Run with sudo." >&2; exit 1; fi
commit="${1:-}"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "Pass the exact 40-character GitHub commit SHA."; exit 1; }
root=/var/www/asnsearch-site
[[ -f "$root/index.html" ]] || { echo "Existing website index not found. No changes made."; exit 1; }
baseline=a66292471765c80f45ed1d6aa42a9ec762ea73c0693d3df5c7959dd81138e6f4
new=6b9b24e6a4451cec9f42865e16724feebed2279f9257a1f92cc73ab8ebcff3cb
current=$(sha256sum "$root/index.html" | cut -d' ' -f1)
if [[ "$current" == "$new" ]]; then echo "Optimized homepage already installed."; exit 0; fi
[[ "$current" == "$baseline" ]] || { echo "Live homepage has changed since the audit. No changes made. Current hash: $current"; exit 1; }
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/assets"
base="https://raw.githubusercontent.com/joshyfranc-bot/asnsearch/$commit/new-design"
for file in index.html assets/brand-96.png assets/favicon-32.png assets/apple-touch-icon.png; do
  curl -fsSL --retry 2 --max-time 45 "$base/$file" -o "$stage/$file"
done
(cd "$stage"; sha256sum -c <<'SUMS'
6b9b24e6a4451cec9f42865e16724feebed2279f9257a1f92cc73ab8ebcff3cb  index.html
181548d6a510965b30d551458f35013c2ff2960314b427f6dd87515475719ab2  assets/apple-touch-icon.png
4e73402804b80c51a68be5e98bc3c8504aef3d31d8df708d81b92c30f92abbab  assets/brand-96.png
4409af924bcbfaf410750a0652afa72f05a052c6631e1e2ceab6df2cd7c080bf  assets/favicon-32.png
SUMS
)
# Fail closed on unexpected existing assets. Do not modify an unrelated file.
for file in brand-96.png favicon-32.png apple-touch-icon.png; do
  if [[ -e "$root/assets/$file" ]] && ! cmp -s "$root/assets/$file" "$stage/assets/$file"; then
    echo "Unexpected existing asset $file. No changes made."; exit 1
  fi
done
nginx -t
backup="/var/backups/asnsearch-performance-$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$backup"
cp -p "$root/index.html" "$backup/index.html"
install -d -m 755 "$root/assets"
for file in brand-96.png favicon-32.png apple-touch-icon.png; do
  if [[ ! -e "$root/assets/$file" ]]; then install -m 644 "$stage/assets/$file" "$root/assets/$file"; fi
done
# Same-filesystem atomic replacement of the HTML. No Nginx reload or backend change.
tmp=$(mktemp "$root/.index-performance.XXXXXX")
install -m 644 "$stage/index.html" "$tmp"
mv -f "$tmp" "$root/index.html"
if ! cmp -s "$root/index.html" "$stage/index.html"; then
  cp -p "$backup/index.html" "$root/index.html"
  echo "Verification failed. Previous index restored." >&2; exit 1
fi
# Check through HTTPS on the local Nginx instance, bypassing external DNS/CDN caching.
if ! (curl -fsS --max-time 15 --resolve asnsearch.com:443:127.0.0.1 https://asnsearch.com/ -o "$stage/served.html" &&
  cmp -s "$stage/served.html" "$stage/index.html" &&
  for file in brand-96.png favicon-32.png apple-touch-icon.png; do
    curl -fsS --max-time 15 --resolve asnsearch.com:443:127.0.0.1 "https://asnsearch.com/assets/$file" -o "$stage/served-$file" &&
    cmp -s "$stage/served-$file" "$stage/assets/$file" || exit 1
  done); then
  rollback=$(mktemp "$root/.index-rollback.XXXXXX")
  cp -p "$backup/index.html" "$rollback"
  mv -f "$rollback" "$root/index.html"
  echo "Local HTTPS verification failed; old homepage restored. Backup: $backup" >&2
  exit 1
fi
echo "Optimized homepage installed and HTTPS content verified."
echo "Original homepage backup: $backup/index.html"
echo "Refresh https://asnsearch.com on desktop and mobile."

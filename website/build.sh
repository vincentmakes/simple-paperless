#!/usr/bin/env bash
# Builds the whole site into website/_site/: the marketing page at / and the
# documentation at /docs/. Cloudflare Pages runs it (CF_PAGES=1) from the root of
# the repository; it can be started from any folder. Bash and Python are enough.
#
# PYTHON names the interpreter (default python3). It needs the packages of
# website/requirements.txt, which only the build on Cloudflare installs by itself.
#
# Only what is listed here is published: a new kind of file has to be added.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
python="${PYTHON:-python3}"
site=website/_site

if [ "${CF_PAGES:-}" = "1" ]; then
  "$python" -m pip install --quiet --disable-pip-version-check --require-hashes -r website/requirements.txt
fi

rm -rf "$site"
mkdir -p "$site/assets/fonts"

cp website/{robots.txt,llms.txt,site.webmanifest,favicon.ico,_headers} "$site/"
cp -R website/css website/js "$site/"
cp -R website/assets/{brand,about} "$site/assets/"

# What both sites share has its one source in docs/. The licence texts of the font
# and of the icons in the pages are in docs/fonts/ and have to be published with them.
cp docs/fonts/* "$site/assets/fonts/"
cp docs/favicon.svg "$site/assets/brand/favicon.svg"
cp docs/social-preview.png "$site/assets/brand/og.png"

# The two pages, which are templates, in every language that has texts for them.
"$python" website/tools/localize.py "$site"
"$python" website/tools/build_images.py docs "$site/assets/screens"
"$python" -m mkdocs build --strict --quiet -d "$PWD/$site/docs"
"$python" website/tools/build_pages.py "$site"
# Last, because its version is a checksum over everything under assets/.
"$python" website/tools/stamp_assets.py "$site"

echo "Built $site"

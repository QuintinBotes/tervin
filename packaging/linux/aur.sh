#!/usr/bin/env bash
#
# Fill in `PKGBUILD` from a `.deb` that exists, and print the result.
#
#   packaging/linux/aur.sh <version> <path-to-deb> [maintainer]
#
# Prints to stdout rather than writing a file, and that is the whole safety argument: this
# produces a document making three checkable claims — a version, a filename on a releases
# page, and a checksum — and the person running it should read them before they land
# anywhere. Redirect it when you have.
#
# The checksum is computed from the file on disk. It is never taken from a release page, a
# manifest or an argument, because the point of the number is to say what *this* file is;
# one copied from somewhere else vouches for whatever that somewhere else was describing.
set -euo pipefail

TEMPLATE="$(dirname "$0")/PKGBUILD"

if [ "$#" -lt 2 ]; then
  echo "usage: $0 <version> <path-to-deb> [maintainer]" >&2
  echo >&2
  echo "  version     the release, without a leading v (e.g. 1.0.2)" >&2
  echo "  deb         the built .deb, on disk. Its name and checksum both come from it." >&2
  echo "  maintainer  the AUR maintainer line, 'Name <email>'. Left unfilled if absent," >&2
  echo "              which is a PKGBUILD that is not ready to submit and says so." >&2
  exit 2
fi

VERSION="$1"
DEB="$2"
MAINTAINER="${3:-}"

if [ ! -f "$DEB" ]; then
  echo "$DEB does not exist." >&2
  echo "The checksum has to come from the file, so there is nothing to compute here." >&2
  exit 1
fi

NAME="$(basename "$DEB")"
SHA="$(sha256sum "$DEB" | cut -d' ' -f1)"

# The version is checked against the filename rather than trusted, because the two arrive
# from different places — one typed, one built — and a PKGBUILD whose `pkgver` disagrees
# with the file it downloads installs the wrong thing under the right name.
case "$NAME" in
*"$VERSION"*) ;;
*)
  echo "The .deb is named ${NAME} and the version given is ${VERSION}." >&2
  echo "One of the two is wrong, and this cannot tell which." >&2
  exit 1
  ;;
esac

sed \
  -e "s/^pkgver=.*/pkgver=${VERSION}/" \
  -e "s|REPLACE_WITH_DEB_NAME|${NAME}|" \
  -e "s/REPLACE_WITH_DEB_SHA256/${SHA}/" \
  -e "s|# Maintainer: REPLACE_WITH_MAINTAINER|${MAINTAINER:+# Maintainer: ${MAINTAINER}}|" \
  "$TEMPLATE"

# Said on stderr so it does not land in a redirected PKGBUILD.
{
  echo
  echo "# --- not done yet ---"
  echo "# Nothing above has been built or installed. Before submitting:"
  echo "#   makepkg -si          builds and installs it here, which is the only check"
  echo "#                        that the .deb's layout is one Arch can use"
  echo "#   namcap PKGBUILD      the AUR's own lint"
  echo "#   makepkg --printsrcinfo > .SRCINFO   which the AUR requires and does not generate"
  if [ -z "$MAINTAINER" ]; then
    echo "# The maintainer line is unfilled, so this is not submittable as it stands."
  fi
} >&2

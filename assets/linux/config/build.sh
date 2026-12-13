#!/bin/sh
# Reconstruction reproductible de l'image Linux des postes TSSR NEO.
# Versions epinglees : Buildroot 2025.02.20 (LTS), noyau Linux 6.12.117,
# BusyBox 1.37.0, musl 1.2.6 (versions par defaut de ce Buildroot).
# Prerequis hote (Debian/Ubuntu) : build-essential bc cpio bison flex
# libelf-dev file rsync unzip wget perl python3
set -eu
cd "$(dirname "$0")"
BR_VERSION=2025.02.20
BR_TARBALL="buildroot-${BR_VERSION}.tar.gz"
BR_URL="https://buildroot.org/downloads/${BR_TARBALL}"
BR_SHA256=44904ee44ac6750e06135454ed5cbcb8ea9354e6d5b7e2b2668581bd8b6ba1b6
mkdir -p build
cd build
[ -f "$BR_TARBALL" ] || wget "$BR_URL"
echo "${BR_SHA256}  ${BR_TARBALL}" | sha256sum -c -
[ -d "buildroot-${BR_VERSION}" ] || tar xzf "$BR_TARBALL"
cd "buildroot-${BR_VERSION}"
make BR2_DEFCONFIG=../../configs/tssr-neo-poste_defconfig defconfig
make
make legal-info
cp output/images/bzImage ../../buildroot-bzimage.bin
# Configs etendues reellement utilisees, pour le paquet de sources
cp .config ../../configs/buildroot.config
cp output/build/linux-*/.config ../../configs/linux.config
cp output/build/busybox-*/.config ../../configs/busybox.config
cd ../..
sha256sum buildroot-bzimage.bin
ls -l buildroot-bzimage.bin
# Paquet de sources correspondantes (legal-info + configs + Buildroot)
rm -rf sources-package && mkdir -p sources-package/tssr-neo-poste-linux-sources
cp -al build/buildroot-${BR_VERSION}/output/legal-info sources-package/tssr-neo-poste-linux-sources/
cp build/${BR_TARBALL} sources-package/tssr-neo-poste-linux-sources/
cp -r configs overlay build.sh README.md RECONSTRUCTION.md sources-package/tssr-neo-poste-linux-sources/
sha256sum buildroot-bzimage.bin > sources-package/tssr-neo-poste-linux-sources/SHA256SUMS
tar -C sources-package -czf tssr-neo-poste-linux-sources.tar.gz tssr-neo-poste-linux-sources
ls -l tssr-neo-poste-linux-sources.tar.gz

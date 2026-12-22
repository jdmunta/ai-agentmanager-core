# Where Rattle (Anthropic's experimental language, github.com/anthropics/rattle) is built and runs its
# proofs: x86-64 Linux with what its README asks for. Built by `agentmgr rattle setup`. The compiler
# itself is not in the image: it takes hours to build, and is kept in the volume agentmgr-rattle.
FROM ubuntu:24.04

RUN apt-get update \
  && apt-get install -y --no-install-recommends bash ca-certificates curl diffutils file gcc g++ git make patch python3 unzip xz-utils zip \
  && rm -rf /var/lib/apt/lists/*

# rustup alone: Rattle's sources name the toolchain, fetched into the volume.
ENV RUSTUP_HOME=/opt/rustup CARGO_HOME=/opt/cargo PATH=/opt/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none

ARG BAZELISK=1.27.0
RUN curl --proto '=https' -sSfL -o /usr/local/bin/bazel "https://github.com/bazelbuild/bazelisk/releases/download/v${BAZELISK}/bazelisk-linux-amd64" \
  && chmod +x /usr/local/bin/bazel

ENV BAZELISK_HOME=/cache/bazelisk
WORKDIR /project

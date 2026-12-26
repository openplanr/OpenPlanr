# The image every verify:pr gate runs in: the workflows' Playwright image, plus the tools a hosted
# ubuntu-24.04 runner has and that image lacks. The digest is the arm64 build of v1.66.1-noble.
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:741f0fb6d90c109928b4b38fa577acc2e2205993c6c4ed2a297ce0d14b2d1fc7

RUN apt-get update \
  && apt-get install -y --no-install-recommends iptables jq make python3 xz-utils \
  && rm -rf /var/lib/apt/lists/*

SHELL ["/bin/bash", "-euo", "pipefail", "-c"]
RUN install_node() { \
    curl -fsSLo /tmp/node.tar.xz "https://nodejs.org/dist/v$1/node-v$1-linux-arm64.tar.xz"; \
    echo "$2  /tmp/node.tar.xz" | sha256sum --check --strict; \
    mkdir -p "/opt/node/$1"; \
    tar -xJf /tmp/node.tar.xz -C "/opt/node/$1" --strip-components=1; \
    rm /tmp/node.tar.xz; \
  }; \
  install_node 24.22.3 6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c; \
  install_node 22.13.0 5de54a12983d0de6ba23597d4d0194e64933e26b0f04a469db3be9c3e18b6b2b

# Hosted runner jobs run as uid 1001, this image's pwuser; some tests skip or fail as root.
RUN install -d -o 1001 -g 1001 /work /runner-temp /reports
ENV PATH=/opt/node/24.22.3/bin:$PATH
WORKDIR /work

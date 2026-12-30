FROM ubuntu:24.04 AS lean

# Node.js バージョン
ARG NODE_VERSION=24
ARG USERNAME=vscode

ENV NODE_VERSION=${NODE_VERSION}
ENV DEBIAN_FRONTEND=noninteractive
ENV LANG=C.UTF-8

RUN apt-get update \
    && apt-get install -y curl ca-certificates gnupg zstd \
    && useradd -m -s /bin/bash $USERNAME \
    && curl -fsSL https://deb.nodesource.com/setup_${NODE_VERSION}.x | bash - \
    && apt-get install -y nodejs \
    && rm -rf /var/lib/apt/lists/*

# 起動後は通信制限がかかるため、開発ユーザーのホームに指定の Lean を用意する。
USER $USERNAME
COPY --from=lean-harness lean-toolchain install-linux.sh /opt/lean-harness/
RUN ELAN_HOME="$HOME/.elan" bash /opt/lean-harness/install-linux.sh \
    && echo '. "$HOME/.elan/env"' >> "$HOME/.profile"
ENV PATH="${PATH}:/home/${USERNAME}/.elan/bin"

FROM lean AS devcontainer
USER root

# fonts-noto-cjk: ubuntu:24.04 には CJK フォントが無く、Storybook や
# playwright-cli での目視確認(rules/ui-verification.md)で日本語が豆腐(□)になる。
# CI(storybook-visual-regression.yml)と同じフォントを入れて描画結果を揃える。
RUN apt-get update \
    && apt-get install -y \
        fonts-noto-cjk \
        git \
        jq \
        sudo \
        tmux \
        vim-tiny \
        build-essential \
        pkg-config \
        libssl-dev \
        libwebkit2gtk-4.1-dev \
        libayatana-appindicator3-dev \
        librsvg2-dev \
        libxdo-dev \
        libsoup-3.0-dev \
        libjavascriptcoregtk-4.1-dev \
        file \
        wget \
        zip \
        unzip \
        iptables \
        ipset \
        dnsutils \
        aggregate \
    && echo "$USERNAME ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/$USERNAME \
    && chmod 0440 /etc/sudoers.d/$USERNAME \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/16c39c3dc4682c7e2fd03c83d0f34b42/raw/install-playwright-deps.sh | bash

ENV RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:$PATH

RUN set -eux; \
    mkdir -p "$RUSTUP_HOME" "$CARGO_HOME/registry" "$CARGO_HOME/git"; \
    curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --default-toolchain stable --profile minimal; \
    rustup component add rustfmt clippy rust-src; \
    chmod -R a+w "$RUSTUP_HOME" "$CARGO_HOME"; \
    rustc --version; \
    cargo --version

USER $USERNAME

SHELL ["/bin/bash", "-l", "-c"]
# NOTE: gist scripts are fetched from the repo owner's gists.
# TODO: Pin to specific gist revisions or vendor scripts locally for supply chain safety.
RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/f5999a0512a369a232b7d4f824f0cc08/raw/install-gh-local.sh | bash
RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/dcc09dc9d2dcefceb9b0cda183e7ef8e/raw/pnpm-safe-chain-setup.sh | sh
RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/148b1392cf435ba3562da0d398bee442/raw/install-ai-tools.sh | bash
RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/356434ec2b182f71d99dc0c467555ba5/raw/tmux-setup.sh | bash
RUN curl -fsSL https://gist.githubusercontent.com/DIO0550/6e5249a1b3682e702c875851756f0373/raw/install-playwright.sh | bash
RUN --network=none lean --version

# 実行時ユーザー(vscode)から sudo 権限を剥奪する。
# ビルド中は上記スクリプトのために sudo を使えるようにしておき、
# ここで sudoers を削除して実行時には root 権限を持たせない。
# 特権が必要な初期化(firewall / VNC)はコンテナ起動時に root の
# エントリポイント(.devcontainer/entrypoint.sh)で実行する。
# コンテナ本体プロセスを root で動かすため、最終 USER は root のままにする
# （開発セッションは devcontainer.json の remoteUser: vscode で動く）。
USER root
RUN rm -f /etc/sudoers.d/$USERNAME

WORKDIR /workspace

# One image for the three programs and for the Python and JavaScript tasks of Aider Polyglot, as Harbor serves them.
# The tasks and their checks are not touched. What the official images fetch during a task is fetched here, once.
FROM node:24-bookworm
COPY ca.crt /usr/local/share/ca-certificates/build.crt
COPY pip.whl /tmp/pip-0-py3-none-any.whl
RUN update-ca-certificates
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/build.crt PIP_BREAK_SYSTEM_PACKAGES=1 PIP_CERT=/etc/ssl/certs/ca-certificates.crt
RUN python3 /tmp/pip-0-py3-none-any.whl/pip install --no-cache-dir pip pytest && rm /tmp/pip-0-py3-none-any.whl && pip3 --version
RUN npm install -g jest@^29.6.4 @babel/core@^7.25.2 @babel/preset-env@^7.25.2 babel-jest@^29.6.4 eslint@^8.49.0
# The checks run `npm install`: from this cache.
COPY exercise.json /warm/package.json
RUN cd /warm && npm install --no-audit --no-fund && rm -rf /warm
# The programs, at the versions of the duel.
RUN npm install -g @earendil-works/pi-coding-agent@1.12.0 opencode-ai@1.19.6 && mkdir -p /root/.nvm && touch /root/.nvm/nvm.sh && pi --version && opencode --version
# OpenLab itself is mounted at /opt/openlab: another version needs no other image.
COPY openlab.json /opt/package.json
RUN cd /opt && npm install --omit=dev --ignore-scripts --no-audit --no-fund
ENV npm_config_offline=true npm_config_audit=false npm_config_fund=false PI_OFFLINE=1 OPENCODE_DISABLE_AUTOUPDATE=1 NODE_ENV=development NODE_NO_WARNINGS=1 TEST_DIR=/tests LANG=C.UTF-8 LC_ALL=C.UTF-8
WORKDIR /app

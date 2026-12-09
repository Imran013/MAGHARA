# Backup runner: pg_dump 18 + zstd + age. Same PostgreSQL major as the server.
# Pin by digest for releases: docker build --build-arg POSTGRES_IMAGE=postgres:18-bookworm@sha256:... docker/backup
ARG POSTGRES_IMAGE=postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35
FROM ${POSTGRES_IMAGE}

RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends age zstd tar coreutils \
 && rm -f /usr/local/bin/gosu \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 mgbackup \
 && useradd --system --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin mgbackup \
 && mkdir -p /backups /opt/backup \
 && chown 10001:10001 /backups

COPY --chmod=0755 entrypoint.sh healthcheck.sh offsite-hook.sh /opt/backup/

USER 10001:10001
ENTRYPOINT ["/opt/backup/entrypoint.sh"]

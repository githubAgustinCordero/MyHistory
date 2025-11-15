# MyHistory Production Readiness Checklist

Date: 2025-11-12

## Configuration
- [ ] Set strong secrets via environment variables
  - `JWT_SECRET`
  - `SESSION_SECRET` (can match JWT_SECRET)
- [ ] Port and binding
  - `PORT` (e.g., 3003)
  - Bind to `127.0.0.1` behind reverse proxy if public
- [ ] CORS origins configured (server.js)
  - Include your public origin `https://agubot.ddns.net`

## File storage and permissions
- [ ] Ensure `uploads/` and `uploads/profiles/` exist under the app directory
- [ ] Ensure the service user has read/write permissions to `uploads/*`
- [ ] Default avatar path (`default-avatar.png`) is present in `public/` or handled in UI

## Database (SQLite)
- [ ] Backup strategy for `myhistory.db`
  - Periodic snapshot (e.g., cron-based copy with timestamp)
  - Off-host backup recommended
- [ ] File permissions: service user rw, backups read-only
- [ ] Monitor DB file size and disk usage

## Reverse proxy (nginx)
- [ ] If served under subpath `/MyHistory`, proxy both `/MyHistory/api/` and `/MyHistory/uploads/` to the Node app
- [ ] Static serving of `/MyHistory/` root to app `index.html`
- [ ] Gzip/brotli enabled for text assets
- [ ] SSL/TLS enabled and auto-renewal (e.g., certbot)

## Systemd service
- [ ] Unit file example
```
[Unit]
Description=MyHistory Service
After=network.target

[Service]
Environment=PORT=3003
Environment=JWT_SECRET=change_me
Environment=SESSION_SECRET=change_me
WorkingDirectory=/var/www/agubot.ddns.net/web-apps/MyHistory
ExecStart=/usr/bin/node server.js
Restart=on-failure
User=www-data
Group=www-data
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```
- [ ] `systemctl daemon-reload && systemctl enable --now myhistory`

## Monitoring and ops
- [ ] Health check: `GET /api/health`
- [ ] Basic metrics: `GET /api/stats`
- [ ] Consider rate limiting and request size limits
- [ ] Log rotation (journalctl or logrotate)
- [ ] Capture and alert on 5xx spikes

## Security
- [ ] Sessions: cookie `secure` true behind HTTPS (adjust server.js when terminating TLS at proxy)
- [ ] Validate payload sizes (uploads limited to 5MB; consider lower)
- [ ] Restrict CORS as narrowly as possible
- [ ] Keep Node LTS up-to-date

## Rollout
- [ ] Dry-run on staging port (3004) with `npm run test:smoke`
- [ ] Backup current `myhistory.db` prior to deployment
- [ ] Deploy and verify: health, login, posting, upload

# MyHistory Smoke Test Report

Date: 2025-11-12
Tester: Automated script `tests/smoke-myhistory.js`
Target: Local server on http://127.0.0.1:3004

## Scope
- User registration (2 users)
- Login and JWT issuance
- Friend request, pending list, accept
- Author posting on friend timeline + owner approval
- Timeline visibility after approval
- Profile image upload and static serving

## Result: PASS
All steps completed successfully.

## Execution Log (summary)
- Server health: OK
- Registered: userA_<ts>, userB_<ts>
- Login: tokens issued for A and B
- Friend request: A -> B (OK)
- Pending for B: includes A (OK)
- Accept friend: B accepts A (OK)
- Post: A creates on B timeline (pending) (OK)
- Approve: B approves post (OK)
- Timeline: includes approved post (OK)
- Upload: A uploads 1x1 PNG (OK)
- Image GET: 200 OK at /uploads/profiles/<file>.png (OK)

## Notes
- Server now ensures absolute upload paths and creates `uploads/profiles` on boot.
- Frontend prefixes uploaded image URLs with BASE_PATH when served under `/MyHistory`.
- No database migrations were required; SQLite schema auto-verified on boot.

## How to re-run
```
cd /var/www/agubot.ddns.net/web-apps/MyHistory
npm run test:smoke
```

This script spawns the server on port 3004 and cleans up on exit.

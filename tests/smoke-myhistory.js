#!/usr/bin/env node
/*
  Smoke test for MyHistory API
  - Starts server on PORT=3004
  - Registers two users
  - Logins both
  - Sends and accepts friend request
  - Creates a post on friend's timeline and approves it
  - Uploads a profile image
  - Verifies timeline and image accessible
*/

const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

// Use global fetch/FormData/Blob if available (Node 18+)
const hasNativeFetch = typeof fetch === 'function' && typeof FormData === 'function' && typeof Blob === 'function';
if (!hasNativeFetch) {
  console.error('This test requires Node 18+ with global fetch/FormData/Blob');
  process.exit(1);
}

const BASE_URL = 'http://127.0.0.1:3004';
const API = (p) => `${BASE_URL}${p}`;

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitForHealth(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(API('/api/health'));
      if (res.ok) return true;
      else {
        const t = await res.text();
        console.log('Health not ok:', res.status, t);
      }
    } catch (_) {}
    await wait(300);
  }
  return false;
}

async function json(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch (_) { throw new Error(`Invalid JSON: ${text}`); }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

async function main() {
  console.log('Starting MyHistory server on port 3004 for tests...');
  const serverPath = path.join(__dirname, '..', 'server.js');
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: '3004', JWT_SECRET: 'test_secret', SESSION_SECRET: 'test_secret' },
    cwd: path.join(__dirname, '..'),
    stdio: ['ignore', 'pipe', 'pipe']
  });

  child.stdout.on('data', d => process.stdout.write(`[server] ${d}`));
  child.stderr.on('data', d => process.stderr.write(`[server-err] ${d}`));

  const healthy = await waitForHealth();
  assert(healthy, 'Server health check failed');
  console.log('Health OK');

  const unique = Date.now();
  const userA = {
    username: `userA_${unique}`,
    email: `userA_${unique}@example.com`,
    password: 'Passw0rd!',
    full_name: 'User A',
    bio: 'Hello A'
  };
  const userB = {
    username: `userB_${unique}`,
    email: `userB_${unique}@example.com`,
    password: 'Passw0rd!',
    full_name: 'User B',
    bio: 'Hello B'
  };

  // Register users
  let res = await fetch(API('/api/register'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(userA)
  });
  assert(res.status === 201, `Register A failed: ${res.status}`);
  res = await fetch(API('/api/register'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(userB)
  });
  assert(res.status === 201, `Register B failed: ${res.status}`);
  console.log('Registered users');

  // Login users
  res = await fetch(API('/api/login'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emailOrUsername: userA.email, password: userA.password })
  });
  let data = await json(res);
  assert(res.ok && data.token, 'Login A failed');
  const tokenA = data.token; const idA = data.user.id;

  res = await fetch(API('/api/login'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emailOrUsername: userB.email, password: userB.password })
  });
  data = await json(res);
  assert(res.ok && data.token, 'Login B failed');
  const tokenB = data.token; const idB = data.user.id;
  console.log('Login OK');

  // A -> friend request to B
  res = await fetch(API(`/api/friend-request/${idB}`), { method: 'POST', headers: { Authorization: `Bearer ${tokenA}` } });
  assert(res.ok, 'Friend request failed');

  // B -> list pending and accept A
  res = await fetch(API('/api/pending-requests'), { headers: { Authorization: `Bearer ${tokenB}` } });
  data = await json(res);
  assert(Array.isArray(data) && data.some(r => r.id === idA), 'Pending request not found for B');
  res = await fetch(API(`/api/accept-friend/${idA}`), { method: 'POST', headers: { Authorization: `Bearer ${tokenB}` } });
  assert(res.ok, 'Accept friend failed');
  console.log('Friendship established');

  // A -> create post on B timeline
  const postPayload = { title: 'Primera memoria', content: 'Contenido de prueba', event_date: new Date().toISOString().slice(0,10) };
  res = await fetch(API(`/api/timeline/${idB}/posts`), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` }, body: JSON.stringify(postPayload)
  });
  data = await json(res);
  assert(res.status === 201 && data.post && data.post.id, 'Create post failed');
  const postId = data.post.id;

  // B -> approve post
  res = await fetch(API(`/api/posts/${postId}/approve`), { method: 'POST', headers: { Authorization: `Bearer ${tokenB}` } });
  assert(res.ok, 'Approve post failed');

  // Timeline for B should include the post
  res = await fetch(API(`/api/timeline/${idB}`), { headers: { Authorization: `Bearer ${tokenA}` } });
  data = await json(res);
  assert(Array.isArray(data) && data.some(p => p.id === postId), 'Timeline does not include approved post');
  console.log('Post flow OK');

  // A -> upload profile image (1x1 PNG)
  const png1x1 = Uint8Array.from([
    0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0x00,0x00,0x00,0x0D,0x49,0x48,0x44,0x52,
    0x00,0x00,0x00,0x01,0x00,0x00,0x00,0x01,0x08,0x06,0x00,0x00,0x00,0x1F,0x15,0xC4,
    0x89,0x00,0x00,0x00,0x0A,0x49,0x44,0x41,0x54,0x78,0x9C,0x63,0x60,0x00,0x00,0x00,
    0x02,0x00,0x01,0xE5,0x27,0xD4,0xA2,0x00,0x00,0x00,0x00,0x49,0x45,0x4E,0x44,0xAE,
    0x42,0x60,0x82
  ]);
  const fd = new FormData();
  fd.append('profileImage', new Blob([png1x1], { type: 'image/png' }), 'tiny.png');
  res = await fetch(API('/api/upload-profile-picture'), { method: 'POST', headers: { Authorization: `Bearer ${tokenA}` }, body: fd });
  data = await json(res);
  assert(res.ok && data.imageUrl && data.imageUrl.startsWith('/uploads/profiles/'), 'Upload image failed');

  // Verify image accessible
  const imgRes = await fetch(`${BASE_URL}${data.imageUrl}`);
  assert(imgRes.ok, `Uploaded image not accessible: ${imgRes.status}`);
  console.log('Profile image upload OK');

  console.log('\nALL CHECKS PASSED');

  // Cleanup: stop server
  child.kill('SIGTERM');
}

main().catch(err => {
  console.error('Smoke test FAILED:', err.message);
  process.exitCode = 1;
});

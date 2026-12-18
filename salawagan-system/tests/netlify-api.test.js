'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { promisify } = require('node:util');

const { handler } = require('../netlify/functions/api');
const scrypt = promisify(crypto.scrypt);
const originalFetch = global.fetch;
const salt = 'test-salt';
let writes = [];

const state = {
  users: [
    { id: 'resident-1', role: 'resident', name: 'Resident One', email: 'one@example.test', username: 'one', status: 'Active / Verified', isActive: true },
    { id: 'resident-2', role: 'resident', name: 'Resident Two', email: 'two@example.test', username: 'two', status: 'Active / Verified', isActive: true },
    { id: 'admin-1', role: 'admin', name: 'Admin', username: 'admin', status: 'Active / Verified', isActive: true },
  ],
  requests: [
    { id: 'request-1', userId: 'resident-1', ref: 'BSQ-2026-0001', status: 'Pending', purpose: 'Own request' },
    { id: 'request-2', userId: 'resident-2', ref: 'BSQ-2026-0002', status: 'Pending', purpose: 'Private request' },
  ],
  activities: [{ id: 'activity-1', action: 'Private activity' }],
  notifications: [{ id: 'notice-1', userId: 'resident-1', title: 'Own notice', read: false }],
  staffIncome: [{ id: 'income-1', amount: 100 }],
  masterResidents: [{ name: 'Private master list record' }],
  settings: {
    payment: { accountNumber: 'private-setting' },
    documents: [{ name: 'Clearance', fee: 10 }],
  },
  nextRef: 3,
  nextQueueNumber: 3,
};

test.beforeEach(async () => {
  writes = [];
  process.env.SUPABASE_URL = 'https://supabase.example.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  process.env.APP_SESSION_SECRET = 'test-session-secret-with-sufficient-length';
  const password_hash = (await scrypt('correct horse battery staple', salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  })).toString('hex');
  global.fetch = async (input, options = {}) => {
    const url = new URL(input);
    if (options.method === 'POST' || options.method === 'DELETE') {
      writes.push({ path: url.pathname, body: options.body ? JSON.parse(options.body) : null });
      return new Response(null, { status: 201 });
    }
    if (url.pathname.endsWith('/app_state')) {
      return Response.json([{ payload: structuredClone(state), version: 7 }]);
    }
    if (url.pathname.endsWith('/app_auth_users')) {
      return Response.json(state.users.map((user) => ({
        user_id: user.id,
        login_email: user.email || null,
        login_username: user.username || null,
        password_hash,
        password_salt: salt,
        role: user.role,
        status: user.status,
        is_active: true,
      })));
    }
    throw new Error(`Unexpected Supabase request: ${url.pathname}`);
  };
});

test.afterEach(() => {
  global.fetch = originalFetch;
});

const event = (route, method = 'GET', body, cookie = '') => ({
  httpMethod: method,
  rawUrl: `https://salawagan.example.test/api${route}`,
  path: `/api${route}`,
  headers: {
    host: 'salawagan.example.test',
    origin: 'https://salawagan.example.test',
    'x-forwarded-proto': 'https',
    ...(cookie ? { cookie } : {}),
  },
  body: body === undefined ? undefined : JSON.stringify(body),
});

test('unauthenticated reads do not disclose state or settings', async () => {
  const response = await handler(event('/db'));
  const body = JSON.parse(response.body);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body.db.users, []);
  assert.deepEqual(body.db.requests, []);
  assert.deepEqual(body.db.settings, {});
});

test('public registration stores only a password hash and a pending resident record', async () => {
  const response = await handler(event('/db', 'PUT', {
    db: {
      users: [{
        id: 'resident-new',
        role: 'resident',
        name: 'New Resident',
        address: 'Purok 1',
        phone: '09123456789',
        email: 'new@example.test',
        username: 'new.user',
        idType: 'PhilSys ID',
        idNumber: '12345',
        purok: 'Purok 1',
        status: 'Pending Verification',
        password: 'temporary-password',
      }],
    },
  }));
  assert.equal(response.statusCode, 200);
  const authWrite = writes.find((write) => write.path.endsWith('/app_auth_users'));
  const stateWrite = writes.find((write) => write.path.endsWith('/app_state'));
  assert.ok(authWrite);
  assert.notEqual(authWrite.body[0].password_hash, 'temporary-password');
  assert.equal(stateWrite.body[0].payload.users.at(-1).password, undefined);
  assert.equal(stateWrite.body[0].payload.users.at(-1).status, 'Pending Verification');
});

test('resident login returns an HTTP-only secure session cookie', async () => {
  const response = await handler(event('/auth/login', 'POST', {
    login: 'one@example.test',
    password: 'correct horse battery staple',
    role: 'resident',
    remember: true,
  }));
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['Set-Cookie'], /HttpOnly/);
  assert.match(response.headers['Set-Cookie'], /Secure/);
  assert.match(response.headers['Set-Cookie'], /SameSite=Strict/);
});

test('resident reads are scoped and omit credentials and other residents data', async () => {
  const login = await handler(event('/auth/login', 'POST', {
    login: 'one',
    password: 'correct horse battery staple',
    role: 'resident',
  }));
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  const response = await handler(event('/db', 'GET', undefined, cookie));
  const body = JSON.parse(response.body);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body.db.users.map((user) => user.id), ['resident-1']);
  assert.deepEqual(body.db.requests.map((request) => request.id), ['request-1']);
  assert.deepEqual(body.db.activities, []);
  assert.deepEqual(body.db.staffIncome, []);
  assert.deepEqual(body.db.masterResidents, []);
  assert.equal('password' in body.db.users[0], false);
  assert.equal(body.db.settings.payment.accountNumber, 'private-setting');
});

test('resident request creation uses server-controlled reference, fee, status, and QR token', async () => {
  const login = await handler(event('/auth/login', 'POST', {
    login: 'one',
    password: 'correct horse battery staple',
    role: 'resident',
  }));
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  const response = await handler(event('/db', 'PUT', {
    db: {
      users: [state.users[0]],
      requests: [
        state.requests[0],
        {
          id: 'request-new',
          userId: 'resident-1',
          ref: state.requests[0].ref,
          queueNumber: state.requests[0].queueNumber,
          qrToken: 'guessable-token',
          document: 'Clearance',
          fee: 0,
          status: 'Completed',
          purpose: 'New request',
          paymentPreference: 'Online',
          purokClearance: { name: 'proof.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,QQ==' },
        },
      ],
      notifications: [{ id: 'for-admin', userId: 'admin', title: 'New document request' }],
      nextRef: 4,
      nextQueueNumber: 4,
    },
  }, cookie));
  const result = JSON.parse(response.body);
  assert.equal(response.statusCode, 200);
  assert.notEqual(result.newRefs['request-new'].ref, state.requests[0].ref);
  assert.notEqual(result.newRefs['request-new'].qrToken, 'guessable-token');
  assert.equal(result.newRefs['request-new'].fee, 10);
  assert.equal(result.newRefs['request-new'].status, 'Pending');
  assert.equal(result.newRefs['request-new'].queueStatus, 'Waiting');
});

test('resident cannot save another resident records', async () => {
  const login = await handler(event('/auth/login', 'POST', {
    login: 'one',
    password: 'correct horse battery staple',
    role: 'resident',
  }));
  const cookie = login.headers['Set-Cookie'].split(';')[0];
  const body = {
    db: {
      users: [state.users[0]],
      requests: [state.requests[0], { ...state.requests[1] }],
      notifications: [],
    },
  };
  const response = await handler(event('/db', 'PUT', body, cookie));
  assert.equal(response.statusCode, 403);
});

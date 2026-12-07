// Load test for the FairShare API (https://k6.io).
//   k6 run -e API=https://staging-api.example.com/api/v1 load/api.k6.js
// Each virtual user signs up, makes a group with two placeholder friends, then loops on what
// people actually do: open the home screen, open the group, add an expense, check balances.
// Run against staging only: it creates real users (emails end in @load.test). From a single
// machine, give staging RATE_LIMIT_PER_MINUTE=100000 and AUTH_RATE_LIMIT_PER_MINUTE=1000 first.
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const API = __ENV.API || 'http://localhost:4000/api/v1';
const json = { headers: { 'Content-Type': 'application/json', 'X-FairShare-Client': 'android' } };

export const options = {
    scenarios: {
        // Ramp to ~200 requests/second (each iteration is ~5 requests plus 1 s think time).
        steady: {
            executor: 'ramping-arrival-rate',
            startRate: 5,
            timeUnit: '1s',
            preAllocatedVUs: 50,
            maxVUs: 300,
            stages: [
                { target: 40, duration: '1m' },
                { target: 40, duration: '3m' },
                { target: 0, duration: '30s' }
            ]
        }
    },
    thresholds: {
        http_req_failed: ['rate<0.01'],
        'http_req_duration{kind:read}': ['p(95)<150'],
        'http_req_duration{kind:write}': ['p(95)<250']
    }
};

function auth(token) {
    return { headers: { ...json.headers, Authorization: `Bearer ${token}` } };
}

export function setup() {
    const res = http.get(`${API}/health`);
    check(res, { 'api is up': (r) => r.status === 200 });
}

const state = {};

function signUp() {
    const email = `k6-${__VU}-${Date.now()}@load.test`;
    const res = http.post(`${API}/auth/register`, JSON.stringify({ name: `Load ${__VU}`, email, password: 'load-test-password-1' }), json);
    check(res, { registered: (r) => r.status === 201 });
    const token = res.json('accessToken');
    const g = http.post(`${API}/groups`, JSON.stringify({ name: 'Flat', currency: 'INR' }), auth(token));
    const groupId = g.json('id');
    for (const name of ['Asha', 'Ben']) {
        http.post(`${API}/groups/${groupId}/members`, JSON.stringify({ name }), auth(token));
    }
    const detail = http.get(`${API}/groups/${groupId}`, auth(token));
    state[__VU] = { token, groupId, members: detail.json('members').map((m) => m.id) };
}

export default function () {
    if (!state[__VU]) signUp();
    const { token, groupId, members } = state[__VU];
    const opts = (kind) => ({ ...auth(token), tags: { kind } });

    group('home', () => {
        check(http.get(`${API}/me/summary`, opts('read')), { summary: (r) => r.status === 200 });
    });
    group('group', () => {
        check(http.get(`${API}/groups/${groupId}`, opts('read')), { detail: (r) => r.status === 200 });
        check(http.get(`${API}/groups/${groupId}/expenses?limit=30`, opts('read')), { expenses: (r) => r.status === 200 });
    });
    group('add expense', () => {
        const amount = 100 + Math.floor(Math.random() * 500000);
        const body = {
            description: 'Groceries',
            amount,
            category: 'GROCERIES',
            date: new Date().toISOString(),
            payers: [{ memberId: members[0], amount }],
            splitType: 'EQUAL',
            participants: members.map((memberId) => ({ memberId }))
        };
        check(http.post(`${API}/groups/${groupId}/expenses`, JSON.stringify(body), opts('write')), { created: (r) => r.status === 201 });
    });
    group('balances', () => {
        check(http.get(`${API}/groups/${groupId}/balances`, opts('read')), { balances: (r) => r.status === 200 });
    });
    sleep(1);
}

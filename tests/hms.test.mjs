import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { stripTypeScriptTypes } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WORKSPACE = path.resolve(import.meta.dirname, '..');
const apiUrl = (rel) => pathToFileURL(path.join(WORKSPACE, 'api', rel)).href;

async function loadTsService(rel) {
  const tsCode = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src', rel), 'utf8')
    .replace(/^\s*import\s+\{[^}]*\}\s+from\s+['"]\.\.\/types['"];?\s*$/gm, '');
  const jsCode = stripTypeScriptTypes(tsCode, { mode: 'strip' });
  return import(`data:text/javascript;base64,${Buffer.from(jsCode, 'utf8').toString('base64')}`);
}

// Deterministic JWT signing secret for automated tests
process.env.JWT_SECRET = 'test-secret-hms-suite-only';

function createMockReq({ method = 'POST', url = '/', query = {}, headers = {}, body = undefined, rawBody = null } = {}) {
  const req = rawBody !== null ? Readable.from([Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody)]) : Readable.from([]);
  req.method = method;
  req.url = url;
  req.query = query;
  req.headers = headers;
  if (body !== undefined) {
    req.body = body;
  }
  return req;
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    end(payload) {
      if (payload !== undefined) this.body = payload;
      this.ended = true;
      return this;
    }
  };
}

const dbState = {
  queryHandler: async () => ({ rows: [] }),
  clientQueryHandler: async () => ({ rows: [] }),
  failConnect: false
};

const mockClient = {
  async query(sql, params) {
    return dbState.clientQueryHandler(sql, params);
  },
  release() {}
};

const mockPool = {
  async query(sql, params) {
    return dbState.queryHandler(sql, params);
  },
  async connect() {
    if (dbState.failConnect) {
      throw new Error('Simulated DB connection failure');
    }
    return mockClient;
  }
};

await mock.module(apiUrl('_lib/db.js'), {
  namedExports: {
    getPool: () => mockPool,
    query: (sql, params) => mockPool.query(sql, params)
  }
});

const requestHelpers = await import(apiUrl('_lib/request.js'));
const authHelpers = await import(apiUrl('_lib/auth.js'));
const store = await import(apiUrl('_lib/store.js'));
const saveQuestionsHandler = (await import(apiUrl('save-questions.js'))).default;
const saveBrandingHandler = (await import(apiUrl('save-branding.js'))).default;
const submitFeedbackHandler = (await import(apiUrl('submit-feedback.js'))).default;
const getResponsesHandler = (await import(apiUrl('get-responses.js'))).default;
const getPatientHandler = (await import(apiUrl('get-patient.js'))).default;
const getQuestionsHandler = (await import(apiUrl('get-questions.js'))).default;
const getHospitalsHandler = (await import(apiUrl('get-hospitals.js'))).default;
const saveOfficeUseHandler = (await import(apiUrl('save-office-use.js'))).default;
const loginAjaxHandler = (await import(apiUrl('login-ajax.js'))).default;

const exportService = await loadTsService('services/export.service.ts');
const printService = await loadTsService('services/printService.ts');

const adminToken = authHelpers.signAuthToken({
  sub: '1',
  username: 'admin_h1',
  role: 'Hospital Admin',
  hospital_id: 1,
  scope: 'admin'
});

const superAdminToken = authHelpers.signAuthToken({
  sub: 'sys_1',
  username: 'superadmin',
  role: 'SUPER_ADMIN',
  hospital_id: 0,
  scope: 'admin'
});

const portalTokenH4 = authHelpers.signAuthToken({
  sub: '4',
  username: 'portal_h4',
  role: 'Hospital Admin',
  hospital_id: 4,
  scope: 'portal'
});

const activeHospital1Query = (sql, params) => {
  if (sql.includes('FROM hospital') && sql.includes('hospital_id = $1') && sql.includes('LIMIT 1') && params?.[0] === 1) {
    return { rows: [{ hospital_id: 1 }] };
  }
  return null;
};

describe('1. api/_lib/request.js helpers (Phase 2A/2B)', () => {
  it('resolves strict positive 32-bit integer hospital IDs without hardcoded slug assumptions', () => {
    assert.equal(requestHelpers.resolveHospitalId('1'), 1);
    assert.equal(requestHelpers.resolveHospitalId('42'), 42);
    assert.equal(requestHelpers.resolveHospitalId('apl-8092'), null);
    assert.equal(requestHelpers.resolveHospitalId('cmc'), null);
    assert.equal(requestHelpers.resolveHospitalId('99abc'), null);
    assert.equal(requestHelpers.resolveHospitalId('0'), null);
    assert.equal(requestHelpers.resolveHospitalId('99999999999'), null);
    assert.equal(requestHelpers.resolveHospitalId('', 0), 0);
  });

  it('resolves dynamic active hospital numeric IDs and slugs/codes via DB and rejects inactive/unknown hospitals', async () => {
    const fakeQuery = async (sql, params) => {
      assert.ok(sql.includes("COALESCE(LOWER(TRIM(status)), 'active') = 'active'"));
      if (params[0] === 12) return { rows: [{ hospital_id: 12 }] };
      if (params[0] === 'kauvery') return { rows: [{ hospital_id: 4 }] };
      if (params[0] === 'apl-8092') return { rows: [{ hospital_id: 1 }] };
      return { rows: [] };
    };
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, 'kauvery', null), 4);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, 'apl-8092', null), 1);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, '12', null), 12);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, 12, null), 12);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, '99', null), null);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, 99, null), null);
    assert.equal(await requestHelpers.resolveHospitalIdFromDb(fakeQuery, 'unknown', null), null);
    await assert.rejects(
      () => requestHelpers.resolveHospitalIdFromDb(async () => { throw new Error('offline'); }, '12', null),
      /offline/
    );
  });

  it('validates hospital IDs strictly when validateHospitalId is called', () => {
    assert.deepEqual(requestHelpers.validateHospitalId('5'), { valid: true, hospitalId: 5 });
    assert.equal(requestHelpers.validateHospitalId('').valid, false);
    assert.equal(requestHelpers.validateHospitalId('0').valid, false);
    assert.equal(requestHelpers.validateHospitalId('-2').valid, false);
    assert.equal(requestHelpers.validateHospitalId('99abc').valid, false);
    assert.equal(requestHelpers.validateHospitalId('unknown-hospital').valid, false);
  });

  it('parses JSON strings, streams, URL-encoded forms, and multipart bodies', async () => {
    const jsonReq = createMockReq({ body: '{"hospitalName":"Test"}' });
    assert.deepEqual(await requestHelpers.parseRequestBody(jsonReq), { hospitalName: 'Test' });

    const boundary = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
    const mpPayload =
      `--${boundary}\r\nContent-Disposition: form-data; name="hospital_id"\r\n\r\napl-8092\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="hospitalName"\r\n\r\nTest Center\r\n` +
      `--${boundary}--\r\n`;
    const mpReq = createMockReq({
      headers: { 'content-type': `multipart/form-data; boundary="${boundary}"` },
      rawBody: mpPayload
    });
    assert.deepEqual(await requestHelpers.parseRequestBody(mpReq), {
      hospital_id: 'apl-8092',
      hospitalName: 'Test Center'
    });

    const urlReq = createMockReq({
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      rawBody: 'first_name=Asha&op_date=2026-12-09'
    });
    assert.deepEqual(await requestHelpers.parseRequestBody(urlReq), {
      first_name: 'Asha',
      op_date: '2026-12-09'
    });
  });
});

describe('2. api/save-questions.js & api/save-branding.js (Phase 2A/2B)', () => {
  it('fixes the 8-column fallback INSERT on rating_question with exact placeholder positions & 6 params', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const executed = [];
    dbState.clientQueryHandler = async (sql, params) => {
      executed.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id')) return { rows: [{ feedback_form_id: 1 }] };
      if (sql.includes('SELECT question_id FROM rating_question WHERE question_id')) return { rows: [] };
      if (sql.includes('INSERT INTO rating_question (question_id,')) {
        return { rows: [{ question_id: params[0] }] };
      }
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: {
        hospital_id: 1,
        questions: [
          {
            id: '99',
            category: 'doctor',
            label: 'Doctor Attitude',
            tamilLabel: 'மருத்துவர் அணுகுமுறை',
            ratingMode: 'star',
            cardColor: '#fef3c7'
          }
        ],
        yesno_questions: [],
        departments: [],
        settings: { layoutMode: '2-column', combinePages: false }
      }
    });
    const res = createMockRes();
    await saveQuestionsHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);

    const insertCall = executed.find((e) => e.sql.includes('INSERT INTO rating_question (question_id,'));
    assert.ok(insertCall);
    assert.match(insertCall.sql, /VALUES\s*\(\$1,\s*\$2,\s*\$3,\s*\$4,\s*1,\s*\$5,\s*\$6,\s*'Active'\)/);
    assert.deepEqual(insertCall.params, [
      99,
      'doctor',
      'Doctor Attitude',
      'மருத்துவர் அணுகுமுறை',
      'star|#fef3c7',
      1
    ]);
  });

  it('persists target-hospital departments and ordered rating and yes/no questions', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const executed = [];
    let nextRatingId = 101;
    let nextYesNoId = 201;
    dbState.clientQueryHandler = async (sql, params) => {
      executed.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 7 }] };
      if (sql.includes('INSERT INTO rating_question (question_tag')) {
        return { rows: [{ question_id: nextRatingId++ }] };
      }
      if (sql.includes('INSERT INTO yesno_question (question_en')) {
        return { rows: [{ yesno_question_id: nextYesNoId++ }] };
      }
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      headers: { authorization: `Bearer ${superAdminToken}` },
      body: {
        hospital_id: 1,
        departments: [' Cardiology ', 'cardiology', ' Neurology '],
        questions: [
          { id: 'new_rating_a', label: 'Reception', tamilLabel: 'வரவேற்பு', ratingMode: 'star' },
          { id: 'new_rating_b', label: 'Nursing', tamilLabel: 'செவிலியர்', ratingMode: 'emoji' }
        ],
        yesno_questions: [
          { id: 'yesno_new_a', label: 'Clean room?', tamilLabel: 'அறை சுத்தமாக உள்ளதா?', describeIssueTrigger: 'both' },
          { id: 'yesno_new_b', label: 'Staff helpful?', tamilLabel: 'ஊழியர்கள் உதவிகரமாக இருந்தார்களா?', describeIssueTrigger: 'yes' }
        ],
        settings: { layoutMode: '2-column', combinePages: false }
      }
    });
    const res = createMockRes();
    await saveQuestionsHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.departments, ['Cardiology', 'Neurology']);
    const departmentUpsert = executed.find((entry) => entry.sql.includes('INSERT INTO department'));
    assert.match(departmentUpsert.sql, /ON CONFLICT \(hospital_id, \(LOWER\(TRIM\(department_name\)\)\)\)/);
    assert.deepEqual(departmentUpsert.params, ['Cardiology', 'CARDIOLOGY', 1]);

    const ratingMappings = executed.filter((entry) => entry.sql.includes('INSERT INTO feedback_form_rating_question'));
    assert.deepEqual(ratingMappings.map((entry) => entry.params), [[7, 101, 1], [7, 102, 2]]);
    const yesNoMappings = executed.filter((entry) => entry.sql.includes('INSERT INTO feedback_form_yesno_question'));
    assert.deepEqual(yesNoMappings.map((entry) => entry.params), [[7, 201, 1], [7, 202, 2]]);
    assert.deepEqual(executed.find((entry) => entry.sql.includes('UPDATE yesno_question SET status'))?.params, [1, [201, 202]]);
  });

  it('persists empty departments and clears question mappings when every item is removed', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const executed = [];
    dbState.clientQueryHandler = async (sql, params) => {
      executed.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 7 }] };
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      headers: { authorization: `Bearer ${superAdminToken}` },
      body: { hospital_id: 1, departments: [], questions: [], yesno_questions: [], settings: {} }
    });
    const res = createMockRes();
    await saveQuestionsHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.departments, []);
    assert.deepEqual(executed.find((entry) => entry.sql.includes('UPDATE feedback_form SET'))?.params[5], '[]');
    assert.deepEqual(executed.find((entry) => entry.sql.includes('UPDATE department SET is_active'))?.params, [1, []]);
    assert.deepEqual(executed.find((entry) => entry.sql.includes('UPDATE rating_question SET active'))?.params, [1, []]);
    assert.deepEqual(executed.find((entry) => entry.sql.includes('UPDATE yesno_question SET status'))?.params, [1, []]);
    assert.ok(executed.some((entry) => entry.sql.includes('DELETE FROM feedback_form_rating_question')));
    assert.ok(executed.some((entry) => entry.sql.includes('DELETE FROM feedback_form_yesno_question')));
  });

  it('returns HTTP 500 and rolls back on DB failure without returning fake 200 success', async () => {
    delete store.SAVED_QUESTIONS_BY_HOSPITAL[1];
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const executedSql = [];
    dbState.clientQueryHandler = async (sql) => {
      executedSql.push(sql);
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
      throw new Error('DB insert constraint error');
    };

    const req = createMockReq({
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: {
        hospital_id: 1,
        questions: [{ id: 'new_1', label: 'Q1', tamilLabel: 'Q1 TA' }]
      }
    });
    const res = createMockRes();
    await saveQuestionsHandler(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, 'Unable to save questions. Please try again.');
    assert.equal(res.body.error, undefined);
    assert.ok(executedSql.includes('ROLLBACK'));
  });

  it('save-branding returns HTTP 500 on DB failure instead of HTTP 200', async () => {
    delete store.SAVED_BRANDING_BY_HOSPITAL[1];
    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('UPDATE hospital')) throw new Error('Connection terminated');
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}` },
      body: { hospital_id: '1', hospitalName: 'Center Updated', address: 'Erode' }
    });
    const res = createMockRes();
    await saveBrandingHandler(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, 'Unable to save branding settings. Please try again.');
    assert.equal(res.body.error, undefined);
  });
});

describe('3. api/submit-feedback.js (Repeat Visits, Departments & Safety)', () => {
  it('saves per-visit OP/IP fields on feedback_submission, ratings.submission_id, and referral.submission_id cleanly', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => {
      if (sql.includes('FROM hospital') && params?.[0] === 'kh-04') return { rows: [{ hospital_id: 4 }] };
      return { rows: [] };
    };
    const queries = [];
    dbState.clientQueryHandler = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 9 }] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      }
      if (sql.includes('FROM department') && sql.includes('is_active')) return { rows: [{ department_id: 14 }] };
      if (sql.includes('INSERT INTO patient')) return { rows: [{ patient_id: 77 }] };
      if (sql.includes('INSERT INTO feedback_submission')) return { rows: [{ submission_id: 505 }] };
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      body: {
        hospital_id: 'kh-04',
        feedback_form_id: 9,
        uhid: 'UH7701',
        first_name: 'Karthik',
        last_name: 'R',
        age: 42,
        gender: 'Male',
        mobile_number: '9999988888',
        visit_type: 'OP',
        op_id: 'OP-123',
        op_date: '2026-12-09',
        rating_q_30: 5,
        yesno_q_40: 'Yes',
        why_choose_us: ['selfDecision', 'friendsRelatives']
      }
    });
    const res = createMockRes();
    await submitFeedbackHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.submission_id, 505);

    const patCall = queries.find((q) => q.sql.includes('INSERT INTO patient'));
    assert.ok(!patCall.sql.includes('op_date = EXCLUDED.op_date'));
    assert.ok(!patCall.sql.includes('op_no = EXCLUDED.op_no'));
    assert.ok(!patCall.sql.includes('ip_no = EXCLUDED.ip_no'));

    const subCall = queries.find((q) => q.sql.includes('INSERT INTO feedback_submission'));
    assert.ok(subCall.sql.includes('op_date'));
    assert.deepEqual(subCall.params, [77, 4, 14, 9, 'OP', 'OP-123', '2026-12-09', null, null, null]);

    const ratingCall = queries.find((q) => q.sql.includes('INSERT INTO ratings (submission_id,'));
    assert.deepEqual(ratingCall.params, [505, 30, 9, 4, 77, 5]);

    const refDeletes = queries.filter((q) => q.sql.includes('DELETE FROM referral'));
    assert.equal(refDeletes.length, 0);
    const refInserts = queries.filter((q) => q.sql.includes('INSERT INTO referral (submission_id,'));
    assert.equal(refInserts.length, 2);
    assert.deepEqual(refInserts.map((r) => r.params), [
      [505, 77, 'Self Decision', null],
      [505, 77, 'Friends / Relatives', null]
    ]);
  });

  it('handles missing optional op_date and why_choose_us cleanly and resolves formId dynamically', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const queries = [];
    dbState.clientQueryHandler = async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 9 }] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: false, has_ref_sub_id: false }] };
      }
      if (sql.includes('FROM department')) return { rows: [{ department_id: 1 }] };
      if (sql.includes('INSERT INTO patient')) return { rows: [{ patient_id: 88 }] };
      if (sql.includes('INSERT INTO feedback_submission')) return { rows: [{ submission_id: 606 }] };
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'POST',
      body: {
        hospital_id: '1',
        uhid: 'UH8801',
        first_name: 'Meena',
        visit_type: 'OP',
        op_date: '',
        rating_q_30: 4
      }
    });
    const res = createMockRes();
    await submitFeedbackHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(queries.filter((q) => q.sql.includes('INSERT INTO referral')).length, 0);
    const subCall = queries.find((q) => q.sql.includes('INSERT INTO feedback_submission'));
    assert.equal(subCall.params[3], 9);
  });

  it('rejects inactive General Care without reactivating or linking, and serializes concurrent General Care creation', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };

    const queriesWithInactive = [];
    dbState.clientQueryHandler = async (sql, params) => {
      queriesWithInactive.push({ sql, params });
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 1 }] };
      if (sql.includes('information_schema.columns')) return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      if (sql.includes('COALESCE(is_active, true) = true')) return { rows: [] }; // 0 active departments
      if (sql.includes("TRIM(LOWER(department_name)) = 'general care'")) {
        return { rows: [{ department_id: 55, is_active: false }] }; // inactive General Care exists
      }
      return { rows: [] };
    };

    const res1 = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', first_name: 'A', rating_q_30: 5 } }), res1);
    assert.equal(res1.statusCode, 400);
    assert.equal(res1.body.success, false);
    assert.ok(queriesWithInactive.some((q) => q.sql.includes('pg_advisory_xact_lock') && q.params?.[0] === 1));
    assert.ok(queriesWithInactive.some((q) => q.sql === 'ROLLBACK'));
    assert.equal(queriesWithInactive.some((q) => q.sql.includes('INSERT INTO department')), false);
    assert.equal(queriesWithInactive.some((q) => q.sql.includes('UPDATE department')), false);
    assert.equal(queriesWithInactive.some((q) => q.sql.includes('INSERT INTO feedback_submission')), false);

    // Simulate two concurrent submissions on a fresh hospital serialized by pg_advisory_xact_lock
    let lockChain = Promise.resolve();
    let releaseLock = null;
    const deptTable = [];
    let nextDeptId = 91;
    let nextSubId = 702;
    let lockCalls = 0;

    dbState.clientQueryHandler = async (sql, params) => {
      if (sql.includes('pg_advisory_xact_lock')) {
        lockCalls += 1;
        const prev = lockChain;
        let myRelease;
        lockChain = new Promise((resolve) => { myRelease = resolve; });
        await prev;
        releaseLock = myRelease;
        return { rows: [] };
      }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') {
        if (releaseLock) {
          const fn = releaseLock;
          releaseLock = null;
          fn();
        }
        return { rows: [] };
      }
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 1 }] };
      if (sql.includes('information_schema.columns')) return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      if (sql.includes('FROM department') && sql.includes('COALESCE(is_active, true) = true') && sql.includes('ORDER BY department_id')) {
        return { rows: deptTable.filter((d) => d.hospital_id === params[0] && d.is_active) };
      }
      if (sql.includes("TRIM(LOWER(department_name)) = 'general care'")) {
        return { rows: deptTable.filter((d) => d.hospital_id === params[0] && d.department_name.toLowerCase() === 'general care') };
      }
      if (sql.includes('INSERT INTO department')) {
        const created = { department_id: nextDeptId++, department_name: params[0], hospital_id: params[2], is_active: true };
        deptTable.push(created);
        return { rows: [{ department_id: created.department_id }] };
      }
      if (sql.includes('INSERT INTO patient')) return { rows: [{ patient_id: 10 }] };
      if (sql.includes('INSERT INTO feedback_submission')) return { rows: [{ submission_id: nextSubId++ }] };
      return { rows: [] };
    };

    const resA = createMockRes();
    const resB = createMockRes();
    await Promise.all([
      submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', first_name: 'Concurrent A', rating_q_30: 5 } }), resA),
      submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', first_name: 'Concurrent B', rating_q_30: 4 } }), resB)
    ]);

    assert.equal(resA.statusCode, 200);
    assert.equal(resB.statusCode, 200);
    assert.equal(lockCalls, 2);
    assert.equal(deptTable.length, 1);
    assert.equal(deptTable[0].department_id, 91);
  });

  it('validates active, inactive, cross-hospital, and nonexistent department_id & department_name without fallback', async () => {
    dbState.failConnect = false;
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };

    const deptCatalog = {
      14: { department_id: 14, department_name: 'Cardiology', hospital_id: 1, is_active: true },
      15: { department_id: 15, department_name: 'Old Ortho', hospital_id: 1, is_active: false },
      25: { department_id: 25, department_name: 'Neurology', hospital_id: 2, is_active: true }
    };

    let insertedSubmissions = [];
    let executedSql = [];
    dbState.clientQueryHandler = async (sql, params) => {
      executedSql.push(sql);
      if (sql.includes('SELECT feedback_form_id FROM feedback_form')) return { rows: [{ feedback_form_id: 1 }] };
      if (sql.includes('information_schema.columns')) return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      if (sql.includes('FROM department') && sql.includes('WHERE department_id = $1')) {
        const d = deptCatalog[params[0]];
        return { rows: d ? [d] : [] };
      }
      if (sql.includes('FROM department') && sql.includes('TRIM(LOWER(department_name)) = TRIM(LOWER($1))')) {
        const needle = String(params[0]).trim().toLowerCase();
        const matches = Object.values(deptCatalog).filter(
          (d) => d.hospital_id === params[1] && d.department_name.toLowerCase() === needle
        );
        return { rows: matches };
      }
      if (sql.includes('INSERT INTO patient')) return { rows: [{ patient_id: 11 }] };
      if (sql.includes('INSERT INTO feedback_submission')) {
        insertedSubmissions.push(params[2]);
        return { rows: [{ submission_id: 801 }] };
      }
      return { rows: [] };
    };

    // 1. Active explicit department_id for same hospital -> 200
    const activeRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_id: 14, first_name: 'Active', rating_q_30: 5 } }), activeRes);
    assert.equal(activeRes.statusCode, 200);
    assert.equal(insertedSubmissions[0], 14);

    // 2. Inactive explicit department_id -> 400 (no submission, no fallback)
    insertedSubmissions = [];
    const inactiveIdRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_id: 15, first_name: 'Inactive', rating_q_30: 5 } }), inactiveIdRes);
    assert.equal(inactiveIdRes.statusCode, 400);
    assert.equal(insertedSubmissions.length, 0);

    // 3. Inactive department_name -> 400 (no reactivation, no duplicate insert, no submission)
    executedSql = [];
    const inactiveNameRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_name: 'Old Ortho', first_name: 'InactiveName', rating_q_30: 5 } }), inactiveNameRes);
    assert.equal(inactiveNameRes.statusCode, 400);
    assert.equal(executedSql.some((s) => s.includes('UPDATE department')), false);
    assert.equal(executedSql.some((s) => s.includes('INSERT INTO department')), false);
    assert.equal(insertedSubmissions.length, 0);

    // 4. Cross-hospital department_id -> 403
    const crossRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_id: 25, first_name: 'Cross', rating_q_30: 5 } }), crossRes);
    assert.equal(crossRes.statusCode, 403);
    assert.equal(insertedSubmissions.length, 0);

    // 5. Nonexistent & malformed department_id -> 400 without substitution
    const missingRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_id: 99999, first_name: 'Missing', rating_q_30: 5 } }), missingRes);
    assert.equal(missingRes.statusCode, 400);

    const badFormatRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '1', department_id: '14abc', first_name: 'BadFmt', rating_q_30: 5 } }), badFormatRes);
    assert.equal(badFormatRes.statusCode, 400);
    assert.equal(insertedSubmissions.length, 0);
  });

  const phase2cMigrationPath = path.join(WORKSPACE, 'database_migration_phase2c_visits_and_departments.sql');
  it('verifies Phase 2C SQL migration preflight duplicate-active-department check runs before index without destructive writes', {
    skip: !fs.existsSync(phase2cMigrationPath)
  }, () => {
    const migrationSql = fs.readFileSync(phase2cMigrationPath, 'utf8');

    const doStart = migrationSql.indexOf('DO $$');
    const preflightEnd = migrationSql.indexOf('RAISE EXCEPTION');
    const uniqueIdxPos = migrationSql.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS idx_department_hospital_active_name_unique');
    assert.ok(doStart !== -1 && preflightEnd > doStart);
    assert.ok(uniqueIdxPos > preflightEnd, 'Preflight duplicate check must run before CREATE UNIQUE INDEX');
    assert.ok(migrationSql.includes('GROUP BY hospital_id, LOWER(TRIM(department_name))'));
    assert.ok(migrationSql.includes('HAVING COUNT(*) > 1'));
    assert.ok(migrationSql.includes('WHERE COALESCE(is_active, true) = true'));
    assert.equal(/\b(DELETE|DROP|TRUNCATE|UPDATE)\b\s+(FROM\s+|TABLE\s+|public\.)?department/i.test(migrationSql), false);

    // Verify normalization & COALESCE(is_active, true) matching semantics
    const findActiveDuplicates = (rows) => {
      const counts = new Map();
      for (const r of rows) {
        if ((r.is_active ?? true) !== true) continue;
        const key = `${r.hospital_id}::${String(r.department_name).trim().toLowerCase()}`;
        counts.set(key, [...(counts.get(key) || []), r.department_id]);
      }
      return [...counts.entries()].filter(([, ids]) => ids.length > 1);
    };

    assert.equal(findActiveDuplicates([
      { department_id: 14, hospital_id: 1, department_name: 'Neurology', is_active: false },
      { department_id: 15, hospital_id: 1, department_name: 'Neurology', is_active: false }
    ]).length, 0);

    const activeDups = findActiveDuplicates([
      { department_id: 1, hospital_id: 1, department_name: ' General Care ', is_active: true },
      { department_id: 2, hospital_id: 1, department_name: 'general care', is_active: null }
    ]);
    assert.equal(activeDups.length, 1);
    assert.deepEqual(activeDups[0][1], [1, 2]);
  });

  it('returns HTTP 500 on DB failure and rolls back', async () => {
    dbState.queryHandler = async (sql, params) => activeHospital1Query(sql, params) || { rows: [] };
    const executed = [];
    dbState.clientQueryHandler = async (sql) => {
      executed.push(sql);
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
      throw new Error('PG write timeout');
    };

    const req = createMockReq({
      method: 'POST',
      body: { hospital_id: '1', first_name: 'Test', rating_q_30: 5 }
    });
    const res = createMockRes();
    await submitFeedbackHandler(req, res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.success, false);
    assert.equal(res.body.message, 'Unable to submit feedback. Please try again.');
    assert.ok(executed.includes('ROLLBACK'));
  });
});

describe('4. api/get-responses.js & api/get-questions.js (Phase 2A/2B/2C)', () => {
  it('reloads mapped questions in display order and preserves an explicitly empty department list', async () => {
    dbState.queryHandler = async (sql) => {
      if (sql.includes('FROM hospital')) {
        return { rows: [{ hospital_id: 1, hospital_code: 'H1', name: 'Hospital One' }] };
      }
      if (sql.includes('FROM feedback_form WHERE')) {
        return { rows: [{ feedback_form_id: 7, hospital_id: 1, departments: '[]', layout_mode: 2, combine_pages: 0 }] };
      }
      if (sql.includes('FROM feedback_form_rating_question ffrq')) {
        return {
          rows: [
            { id: 101, label: 'Reception', tamilLabel: 'வரவேற்பு', rating_grade: 'star', display_order: 1 },
            { id: 102, label: 'Nursing', tamilLabel: 'செவிலியர்', rating_grade: 'emoji', display_order: 2 }
          ]
        };
      }
      if (sql.includes('FROM feedback_form_yesno_question ffyq')) {
        return {
          rows: [
            { id: 201, label: 'Clean room?', tamilLabel: 'அறை சுத்தமாக உள்ளதா?', describe_issue_trigger: 'both', display_order: 1 },
            { id: 202, label: 'Staff helpful?', tamilLabel: 'ஊழியர்கள் உதவிகரமாக இருந்தார்களா?', describe_issue_trigger: 'yes', display_order: 2 }
          ]
        };
      }
      if (sql.includes('FROM department WHERE')) return { rows: [] };
      return { rows: [] };
    };

    const req = createMockReq({ method: 'GET', query: { hospital_id: '1' } });
    const res = createMockRes();
    await getQuestionsHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.data.map((question) => question.id), ['101', '102']);
    assert.deepEqual(res.body.yesno_data.map((question) => question.id), ['201', '202']);
    assert.equal(res.body.yesno_data[0].describeIssueTrigger, 'both');
    assert.deepEqual(res.body.departments, []);
    assert.deepEqual(res.body.settings.departments, []);
  });

  it('returns nullable-reference submissions for ABC1, CIT2, and GOV3 without crossing hospital boundaries', async () => {
    const hospitals = { ABC1: 11, CIT2: 22, GOV3: 33 };
    dbState.queryHandler = async (sql, params) => {
      if (sql.includes('hospital_code')) {
        const hospitalId = hospitals[String(params?.[0]).toUpperCase()];
        return { rows: hospitalId ? [{ hospital_id: hospitalId }] : [] };
      }
      if (sql.includes('SELECT name, address1, address2, mobile, email, logo FROM hospital')) {
        return { rows: [{ name: `Hospital ${params[0]}`, address1: '', address2: '', mobile: '', email: '', logo: '' }] };
      }
      if (sql.includes('FROM department WHERE')) return { rows: [] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      }
      if (sql.includes('FROM feedback_submission fs')) {
        assert.ok(sql.includes('LEFT JOIN patient p'));
        assert.ok(sql.includes('LEFT JOIN department d'));
        assert.ok(sql.includes('d.hospital_id = fs.hospital_id'));
        assert.ok(sql.includes('COALESCE(d.is_active, true) = true'));
        assert.ok(sql.includes('WHERE fs.hospital_id = $1'));
        const hospitalId = params[0];
        return {
          rows: [
            {
              submission_id: hospitalId * 100 + 1,
              submitted_at: '2026-12-10T10:00:00Z',
              patient_id: null,
              hospital_id: hospitalId,
              department_id: null,
              feedback_form_id: null,
              full_name: null,
              department_name: null
            },
            {
              submission_id: hospitalId * 100 + 2,
              submitted_at: '2026-12-10T11:00:00Z',
              patient_id: hospitalId * 10,
              hospital_id: hospitalId,
              department_id: hospitalId,
              feedback_form_id: hospitalId,
              full_name: `Patient ${hospitalId}`,
              department_name: `Department ${hospitalId}`
            }
          ]
        };
      }
      return { rows: [] };
    };

    for (const [hospitalCode, hospitalId] of Object.entries(hospitals)) {
      const res = createMockRes();
      await getResponsesHandler(
        createMockReq({
          method: 'GET',
          query: { hospital_id: hospitalCode },
          headers: { authorization: `Bearer ${superAdminToken}` }
        }),
        res
      );

      assert.equal(res.statusCode, 200, hospitalCode);
      assert.equal(res.body.summary.totalResponses, 2, hospitalCode);
      assert.deepEqual(res.body.data.map((response) => response.id), [hospitalId * 100 + 1, hospitalId * 100 + 2]);
      assert.ok(res.body.data.every((response) => response.hospital_id === hospitalId));
      assert.equal(res.body.data[0].patientName, 'Anonymous');
      assert.equal(res.body.data[0].departmentName, 'General');
      assert.equal(res.body.data[0].departmentId, null);
      assert.equal(res.body.data[1].patientName, `Patient ${hospitalId}`);
    }
  });

  it('isolates repeat visits (OP/IP dates, ratings, referrals, Office Use) and counts JS Date todayResponses', async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayDateObj = new Date(`${todayIso}T09:30:00.000Z`);

    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('FROM hospital WHERE')) {
        return { rows: [{ name: 'Hospital One', address1: 'Erode', mobile: '123', email: 'a@b.com', logo: '' }] };
      }
      if (sql.includes('FROM department WHERE')) {
        return { rows: [{ department_id: 1, department_name: 'Cardiology', department_code: 'CARD' }] };
      }
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      }
      if (sql.includes('FROM feedback_submission fs')) {
        return {
          rows: [
            {
              submission_id: 202,
              submitted_at: todayDateObj,
              office_status: 'Pending',
              patient_id: 10,
              hospital_id: 1,
              department_id: 1,
              feedback_form_id: 1,
              sub_visit_type: 'IP',
              sub_op_no: null,
              sub_op_date: null,
              sub_ip_no: 'IP-202',
              sub_admission_date: todayIso,
              sub_discharge_date: todayIso,
              uhid: 'UH10',
              full_name: 'Repeat Patient',
              mobile_number: '99999',
              op_no: 'OP-LEGACY-1',
              op_date: '2026-11-01',
              department_name: 'Cardiology'
            },
            {
              submission_id: 201,
              submitted_at: '2026-11-01T10:00:00Z',
              office_status: 'Reviewed',
              patient_id: 10,
              hospital_id: 1,
              department_id: 1,
              feedback_form_id: 1,
              sub_visit_type: 'OP',
              sub_op_no: 'OP-201',
              sub_op_date: '2026-11-01',
              sub_ip_no: null,
              sub_admission_date: null,
              sub_discharge_date: null,
              uhid: 'UH10',
              full_name: 'Repeat Patient',
              mobile_number: '99999',
              op_no: 'OP-201',
              op_date: '2026-11-01',
              department_name: 'General Medicine',
              complaint_review: 'Visit 1 resolved',
              incharge_name: 'Quality Lead'
            },
            {
              submission_id: 99,
              submitted_at: '2026-08-01T10:00:00Z',
              office_status: 'Pending',
              patient_id: 50,
              hospital_id: 1,
              department_id: 1,
              feedback_form_id: 1,
              sub_visit_type: null,
              sub_op_no: null,
              sub_op_date: null,
              sub_ip_no: null,
              sub_admission_date: null,
              sub_discharge_date: null,
              uhid: 'UH50',
              full_name: 'Legacy Patient',
              mobile_number: '88888',
              op_no: 'OP0',
              op_date: '2026-08-01',
              department_name: 'Cardiology'
            }
          ]
        };
      }
      if (sql.includes('FROM ratings r')) {
        return {
          rows: [
            { rating_id: 1, submission_id: 201, question_id: 30, patient_id: 10, rating: '5', question_text: 'Overall' },
            { rating_id: 2, submission_id: 202, question_id: 30, patient_id: 10, rating: '2', question_text: 'Overall' },
            { rating_id: 3, submission_id: null, question_id: 30, patient_id: 50, rating: '4', question_text: 'Overall' }
          ]
        };
      }
      if (sql.includes('FROM referral')) {
        return {
          rows: [
            { referral_id: 1, submission_id: 201, patient_id: 10, referral_source: 'Doctor Recommendation', referral_other_text: null },
            { referral_id: 2, submission_id: 202, patient_id: 10, referral_source: 'Self Decision', referral_other_text: null }
          ]
        };
      }
      return { rows: [] };
    };

    const req = createMockReq({
      method: 'GET',
      query: { hospital_id: '1' },
      headers: { authorization: `Bearer ${adminToken}` }
    });
    const res = createMockRes();
    await getResponsesHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.summary.todayResponses, 1);

    const sub202 = res.body.data.find((x) => x.id === 202);
    const sub201 = res.body.data.find((x) => x.id === 201);
    const sub99 = res.body.data.find((x) => x.id === 99);

    assert.equal(sub202.visitType, 'IP');
    assert.equal(sub202.ipNumber, 'IP-202');
    assert.equal(sub202.opNumber, '');
    assert.equal(sub202.overallRating, 2);
    assert.deepEqual(sub202.whyChooseUs, ['Self Decision']);
    assert.equal(sub202.officeUse.status, 'Pending');

    assert.equal(sub201.visitType, 'OP');
    assert.equal(sub201.opNumber, 'OP-201');
    assert.equal(sub201.opDate, '2026-11-01');
    assert.equal(sub201.overallRating, 5);
    assert.deepEqual(sub201.whyChooseUs, ['Doctor Recommendation']);
    assert.equal(sub201.officeUse.status, 'Reviewed');

    assert.equal(sub99.overallRating, 4);
    assert.equal(sub99.opDate, '2026-08-01');
    assert.deepEqual(sub99.whyChooseUs, []);
  });

  it('prevents newer zero-referral visits from inheriting unresolved NULL-submission_id legacy referrals', async () => {
    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('FROM hospital WHERE')) return { rows: [{ name: 'Hospital One', address1: '', mobile: '', email: '', logo: '' }] };
      if (sql.includes('FROM department WHERE')) return { rows: [] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: true, has_sub_visit_cols: true, has_ref_sub_id: true }] };
      }
      if (sql.includes('FROM feedback_submission fs')) {
        return {
          rows: [
            // Repeat patient #10: post-migration visit 202 with NO referrals + legacy visit 200
            { submission_id: 202, submitted_at: '2026-12-09T10:00:00Z', office_status: 'Pending', patient_id: 10, hospital_id: 1, department_id: 1, feedback_form_id: 1, sub_visit_type: 'OP', sub_op_no: 'OP-202', sub_op_date: '2026-12-09', uhid: 'UH10', full_name: 'Repeat Pat', department_name: 'OPD' },
            { submission_id: 200, submitted_at: '2026-06-01T10:00:00Z', office_status: 'Pending', patient_id: 10, hospital_id: 1, department_id: 1, feedback_form_id: 1, sub_visit_type: null, sub_op_no: null, sub_op_date: null, uhid: 'UH10', full_name: 'Repeat Pat', op_no: 'OP-OLD', op_date: '2026-06-01', department_name: 'OPD' },
            // Single-visit legacy patient #30 (no newer submission): safe to retain single-visit legacy referral
            { submission_id: 300, submitted_at: '2026-05-01T10:00:00Z', office_status: 'Pending', patient_id: 30, hospital_id: 1, department_id: 1, feedback_form_id: 1, sub_visit_type: null, sub_op_no: null, sub_op_date: null, uhid: 'UH30', full_name: 'Legacy Single', op_no: 'OP-30', op_date: '2026-05-01', department_name: 'OPD' }
          ]
        };
      }
      if (sql.includes('FROM ratings r')) return { rows: [] };
      if (sql.includes('FROM referral')) {
        return {
          rows: [
            { referral_id: 1, submission_id: null, patient_id: 10, referral_source: 'Advertisement / News', referral_other_text: null },
            { referral_id: 2, submission_id: null, patient_id: 30, referral_source: 'Corporate', referral_other_text: null }
          ]
        };
      }
      return { rows: [] };
    };

    const res = createMockRes();
    await getResponsesHandler(
      createMockReq({ method: 'GET', query: { hospital_id: '1' }, headers: { authorization: `Bearer ${adminToken}` } }),
      res
    );

    assert.equal(res.statusCode, 200);
    const sub202 = res.body.data.find((x) => x.id === 202);
    const sub200 = res.body.data.find((x) => x.id === 200);
    const sub300 = res.body.data.find((x) => x.id === 300);

    assert.deepEqual(sub202.whyChooseUs, []);
    assert.deepEqual(sub200.whyChooseUs, []);
    assert.deepEqual(sub300.whyChooseUs, ['Corporate']);
  });

  it('gracefully falls back pre-migration when ratings.submission_id and visit columns are absent', async () => {
    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('FROM hospital WHERE')) return { rows: [{ name: 'Hospital One', address1: '', mobile: '', email: '', logo: '' }] };
      if (sql.includes('FROM department WHERE')) return { rows: [] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ has_ratings_sub_id: false, has_sub_visit_cols: false, has_ref_sub_id: false }] };
      }
      if (sql.includes('FROM feedback_submission fs')) {
        assert.ok(!sql.includes('sub_visit_type'));
        return {
          rows: [
            { submission_id: 10, submitted_at: '2026-10-01T10:00:00Z', office_status: 'Pending', patient_id: 5, hospital_id: 1, department_id: 1, feedback_form_id: 1, uhid: 'UH5', full_name: 'PreMig', op_no: 'OP5', op_date: '2026-10-01', department_name: 'OPD' }
          ]
        };
      }
      if (sql.includes('FROM ratings r')) {
        assert.ok(!sql.includes('r.submission_id'));
        return { rows: [{ rating_id: 1, question_id: 30, patient_id: 5, rating: '5', question_text: 'Overall' }] };
      }
      if (sql.includes('FROM referral')) {
        assert.ok(!sql.includes('submission_id,'));
        return { rows: [{ referral_id: 1, patient_id: 5, referral_source: 'Corporate', referral_other_text: null }] };
      }
      return { rows: [] };
    };

    const req = createMockReq({ method: 'GET', query: { hospital_id: '1' }, headers: { authorization: `Bearer ${adminToken}` } });
    const res = createMockRes();
    await getResponsesHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.data[0].overallRating, 5);
    assert.deepEqual(res.body.data[0].whyChooseUs, ['Corporate']);
  });

  it('get-responses distinguishes empty DB (200 []) from DB failure (500), and get-hospitals fails with 500', async () => {
    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('FROM hospital WHERE')) return { rows: [{ name: 'Hospital One', address1: '', mobile: '', email: '', logo: '' }] };
      return { rows: [] };
    };
    const emptyRes = createMockRes();
    await getResponsesHandler(
      createMockReq({ method: 'GET', query: { hospital_id: '1' }, headers: { authorization: `Bearer ${adminToken}` } }),
      emptyRes
    );
    assert.equal(emptyRes.statusCode, 200);
    assert.equal(emptyRes.body.success, true);
    assert.deepEqual(emptyRes.body.data, []);
    assert.equal(emptyRes.body.summary.totalResponses, 0);
    assert.equal(emptyRes.body.summary.averageRating, 0);

    dbState.queryHandler = async () => { throw new Error('DB read error'); };
    const failRes = createMockRes();
    await getResponsesHandler(
      createMockReq({ method: 'GET', query: { hospital_id: '1' }, headers: { authorization: `Bearer ${adminToken}` } }),
      failRes
    );
    assert.equal(failRes.statusCode, 500);
    assert.equal(failRes.body.success, false);

    const hospFailRes = createMockRes();
    await getHospitalsHandler(createMockReq({ method: 'GET' }), hospFailRes);
    assert.equal(hospFailRes.statusCode, 500);
    assert.equal(hospFailRes.body.success, false);
  });

  it('get-questions returns dynamic DB questions/empty arrays without hardcoded fallbacks and HTTP 500 on DB failure', async () => {
    delete store.SAVED_QUESTIONS_BY_HOSPITAL[4];
    dbState.queryHandler = async (sql, params) => {
      if (sql.includes('FROM hospital') && params?.[0] === 'kauvery') return { rows: [{ hospital_id: 4 }] };
      if (sql.includes('FROM hospital') && params?.[0] === 4) {
        return { rows: [{ hospital_id: 4, hospital_code: 'KH-04', slug: 'kauvery', name: 'Kauvery Specialty' }] };
      }
      if (sql.includes('FROM feedback_form WHERE')) return { rows: [{ feedback_form_id: 9, layout_mode: 1, combine_pages: 1 }] };
      if (sql.includes('FROM rating_question')) {
        assert.ok(!sql.includes('IN (30,31,32,33,34,35)'));
        assert.ok(!sql.includes('hospital_id IS NULL'));
        return { rows: [] };
      }
      if (sql.includes('FROM yesno_question')) {
        assert.ok(!sql.includes('IN (40,41,42,1,2,3)'));
        assert.ok(!sql.includes('LIMIT 3'));
        return { rows: [] };
      }
      return { rows: [] };
    };

    const emptyRes = createMockRes();
    await getQuestionsHandler(createMockReq({ method: 'GET', query: { hospital_id: 'kauvery' } }), emptyRes);
    assert.equal(emptyRes.statusCode, 200);
    assert.equal(emptyRes.body.success, true);
    assert.equal(emptyRes.body.feedback_form_id, 9);
    assert.deepEqual(emptyRes.body.data, []);
    assert.deepEqual(emptyRes.body.yesno_data, []);
    assert.deepEqual(emptyRes.body.departments, []);

    dbState.queryHandler = async () => { throw new Error('DB outage'); };
    const errRes = createMockRes();
    await getQuestionsHandler(createMockReq({ method: 'GET', query: { hospital_id: '4' } }), errRes);
    assert.equal(errRes.statusCode, 500);
    assert.equal(errRes.body.success, false);
  });

  it('get-questions loads cold-start DB config preserving EN/TA labels, star mode, cardColor, and describeIssueTrigger', async () => {
    delete store.SAVED_QUESTIONS_BY_HOSPITAL[4];
    dbState.queryHandler = async (sql, params) => {
      if (sql.includes('FROM hospital') && sql.includes("COALESCE(LOWER(TRIM(status)), 'active') = 'active'") && sql.includes('LIMIT 1')) {
        if (params?.[0] === 4) return { rows: [{ hospital_id: 4 }] };
      }
      if (sql.includes('FROM hospital WHERE hospital_id')) {
        return { rows: [{ hospital_id: 4, hospital_code: 'KH-04', slug: 'kauvery', name: 'Kauvery Specialty' }] };
      }
      if (sql.includes('FROM feedback_form WHERE')) return { rows: [{ feedback_form_id: 11, layout_mode: 2, combine_pages: 1 }] };
      if (sql.includes('FROM rating_question')) {
        return {
          rows: [{ id: 88, label: 'Nursing Care', tamilLabel: 'செவிலியர் கவனிப்பு', rating_grade: 'star|#d1fae5', display_order: 1 }]
        };
      }
      if (sql.includes('FROM yesno_question')) {
        return {
          rows: [{ id: 71, label: 'Clean washrooms?', tamilLabel: 'சுத்தமான கழிப்பறைகள்?', describe_issue_trigger: 'Yes', display_order: 1 }]
        };
      }
      if (sql.includes('FROM department')) {
        return { rows: [{ department_name: 'Orthopedics' }] };
      }
      return { rows: [] };
    };

    const res = createMockRes();
    await getQuestionsHandler(createMockReq({ method: 'GET', query: { hospital_id: '4' } }), res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.is_custom, undefined);
    assert.equal(res.body.data[0].id, '88');
    assert.equal(res.body.data[0].label, 'Nursing Care');
    assert.equal(res.body.data[0].tamilLabel, 'செவிலியர் கவனிப்பு');
    assert.equal(res.body.data[0].ratingMode, 'star');
    assert.equal(res.body.data[0].cardColor, '#d1fae5');
    assert.equal(res.body.yesno_data[0].id, '71');
    assert.equal(res.body.yesno_data[0].describeIssueTrigger, 'yes');
    assert.deepEqual(res.body.departments, ['Orthopedics']);
  });
});

describe('5. Auth, Hospital Isolation & save-office-use 404/403/405', () => {
  it('get-patient enforces auth (401/403), resolves slug via DB, avoids wildcards, and returns 200 with parameterized SQL', async () => {
    const unauthRes = createMockRes();
    await getPatientHandler(createMockReq({ method: 'GET', query: { uhid: 'UH4', hospital_id: 'kauvery' } }), unauthRes);
    assert.equal(unauthRes.statusCode, 401);

    const expiredToken = authHelpers.signAuthToken(
      { sub: '4', username: 'portal_k', role: 'Hospital Admin', hospital_id: 4, scope: 'portal' },
      -10
    );
    const expRes = createMockRes();
    await getPatientHandler(
      createMockReq({ method: 'GET', query: { uhid: 'UH4', hospital_id: '4' }, headers: { authorization: `Bearer ${expiredToken}` } }),
      expRes
    );
    assert.equal(expRes.statusCode, 401);

    dbState.queryHandler = async (sql, params) => {
      if (sql.includes('FROM hospital') && params?.[0] === 'apl-8092') return { rows: [{ hospital_id: 1 }] };
      if (sql.includes('FROM hospital') && params?.[0] === 'kauvery') return { rows: [{ hospital_id: 4 }] };
      if (sql.includes('FROM patient')) {
        assert.ok(sql.includes('LOWER(TRIM(uhid)) = LOWER($1) AND hospital_id = $2'));
        assert.ok(!sql.includes('ILIKE'));
        assert.ok(!sql.includes('hospital_id = 0'));
        return {
          rows: [
            {
              patient_id: 44,
              uhid: 'UH4',
              first_name: 'Lakshmi Devi',
              age: 29,
              gender: 'Female',
              mobile: '9876500000',
              op_no: 'OP-40',
              op_date: '2026-12-09',
              hospital_id: 4
            }
          ]
        };
      }
      return { rows: [] };
    };

    const crossRes = createMockRes();
    await getPatientHandler(
      createMockReq({ method: 'GET', query: { uhid: 'UH4', hospital_id: 'apl-8092' }, headers: { authorization: `Bearer ${portalTokenH4}` } }),
      crossRes
    );
    assert.equal(crossRes.statusCode, 403);

    const okRes = createMockRes();
    await getPatientHandler(
      createMockReq({ method: 'GET', query: { uhid: 'UH4', hospital_id: 'kauvery' }, headers: { authorization: `Bearer ${portalTokenH4}` } }),
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.data.op_date, '2026-12-09');
  });

  it('rejects inactive or nonexistent numeric & slug hospital IDs across all 6 data endpoints without fallback', async () => {
    dbState.queryHandler = async () => ({ rows: [] });
    dbState.clientQueryHandler = async () => ({ rows: [] });

    const qRes = createMockRes();
    await getQuestionsHandler(createMockReq({ method: 'GET', query: { hospital_id: '99' } }), qRes);
    assert.equal(qRes.statusCode, 400);

    const fbRes = createMockRes();
    await submitFeedbackHandler(createMockReq({ method: 'POST', body: { hospital_id: '99', first_name: 'Test', rating_q_30: 5 } }), fbRes);
    assert.equal(fbRes.statusCode, 400);

    const rRes = createMockRes();
    await getResponsesHandler(createMockReq({ method: 'GET', query: { hospital_id: '99' }, headers: { authorization: `Bearer ${adminToken}` } }), rRes);
    assert.equal(rRes.statusCode, 400);

    const sqRes = createMockRes();
    await saveQuestionsHandler(createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { hospital_id: 'inactive-slug', questions: [] } }), sqRes);
    assert.equal(sqRes.statusCode, 400);

    const sbRes = createMockRes();
    await saveBrandingHandler(createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { hospital_id: 99, hospitalName: 'Inactive' } }), sbRes);
    assert.equal(sbRes.statusCode, 400);

    const pRes = createMockRes();
    await getPatientHandler(createMockReq({ method: 'GET', query: { uhid: 'UH1', hospital_id: '99' }, headers: { authorization: `Bearer ${portalTokenH4}` } }), pRes);
    assert.equal(pRes.statusCode, 400);
  });

  it('login-ajax rejects inactive hospital on login even when hospital_id is omitted', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    const pwHash = await bcrypt.hash('SecretPass123!', 4);

    dbState.queryHandler = async (sql) => {
      if (sql.includes('FROM hospital_admin')) {
        return {
          rows: [{ admin_id: 10, hospital_id: 9, username: 'admin_inactive', password_hash: pwHash, role: 'Hospital Admin', status: 'Active' }]
        };
      }
      return { rows: [] };
    };
    const loginRes = createMockRes();
    await loginAjaxHandler(createMockReq({ method: 'POST', body: { username: 'admin_inactive', password: 'SecretPass123!' } }), loginRes);
    assert.equal(loginRes.statusCode, 401);
  });

  it('save-office-use rejects GET (405), missing submission ID (400), non-existent submission (404), and cross-hospital (403)', async () => {
    const getRes = createMockRes();
    await saveOfficeUseHandler(createMockReq({ method: 'GET' }), getRes);
    assert.equal(getRes.statusCode, 405);

    const seenSql = [];
    dbState.queryHandler = async (sql, params) => {
      seenSql.push({ sql, params });
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('SELECT hospital_id FROM feedback_submission WHERE submission_id')) {
        if (params[0] === 999999) return { rows: [] }; // non-existent
        if (params[0] === 888) return { rows: [{ hospital_id: 2 }] }; // belongs to Hospital 2
        if (params[0] === 201) return { rows: [{ hospital_id: 1 }] }; // belongs to Hospital 1
      }
      return { rows: [] };
    };

    // Missing submission on UHID lookup -> 400 + hospital scoped SQL
    const missRes = createMockRes();
    await saveOfficeUseHandler(
      createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { hospital_id: 1, uhid: 'UH_MISSING', review_comments: 'Checked' } }),
      missRes
    );
    assert.equal(missRes.statusCode, 400);
    assert.ok(seenSql.find((q) => q.sql.includes('FROM feedback_submission fs') && q.sql.includes('fs.hospital_id = $2')));

    // Non-existent submission_id -> 404 (Hospital Admin AND SuperAdmin)
    for (const tok of [adminToken, superAdminToken]) {
      const notFoundRes = createMockRes();
      await saveOfficeUseHandler(
        createMockReq({ method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: { submission_id: 999999, review_comments: 'X' } }),
        notFoundRes
      );
      assert.equal(notFoundRes.statusCode, 404);
    }

    // Existing submission in Hospital 2 accessed by Hospital 1 admin -> 403
    const crossRes = createMockRes();
    await saveOfficeUseHandler(
      createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { submission_id: 888, review_comments: 'X' } }),
      crossRes
    );
    assert.equal(crossRes.statusCode, 403);

    // Valid submission in Hospital 1 -> 200
    dbState.clientQueryHandler = async (sql) => {
      if (sql.includes('UPDATE feedback_submission')) return { rows: [{ submission_id: 201 }] };
      return { rows: [] };
    };
    const okRes = createMockRes();
    await saveOfficeUseHandler(
      createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { submission_id: 201, hospital_id: 1, review_comments: 'Resolved', incharge_name: 'Lead' } }),
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.success, true);
  });
});

describe('6. Multi-Visit Exports, Print & Frontend Isolation Checks', () => {
  it('export.service & printService render repeat visits independently without mixing Office Use/CAPA', () => {
    const responses = [
      {
        id: 201,
        uhid: 'UH10',
        patientName: 'Repeat Patient',
        date: '01/11/2026',
        departmentName: 'Orthopedics',
        overallRating: 5,
        wouldRecommend: true,
        ratings: {},
        yesNoAnswers: {},
        suggestions: '',
        appreciations: [],
        visitType: 'OP',
        opNumber: 'OP-201',
        opDate: '2026-11-01',
        mobile: '',
        email: '',
        address: '',
        city: '',
        state: '',
        pincode: '',
        country: '',
        whyChooseUs: ['Doctor Recommendation'],
        officeUse: {
          status: 'Reviewed',
          reviewOfComplaint: 'Visit 1 complaint reviewed',
          dateOfReview: '2026-11-02',
          correctiveAction: 'Visit 1 fixed',
          preventiveAction: '',
          inchargeName: 'Quality Officer A'
        }
      },
      {
        id: 202,
        uhid: 'UH10',
        patientName: 'Repeat Patient',
        date: '09/12/2026',
        departmentName: '',
        overallRating: 2,
        wouldRecommend: false,
        ratings: {},
        yesNoAnswers: {},
        suggestions: 'Wait time issue',
        appreciations: [],
        visitType: 'IP',
        ipNumber: 'IP-202',
        admissionDate: '2026-12-09',
        mobile: '',
        email: '',
        address: '',
        city: '',
        state: '',
        pincode: '',
        country: '',
        whyChooseUs: ['Self Decision'],
        officeUse: {
          status: 'Pending',
          reviewOfComplaint: '',
          dateOfReview: '',
          correctiveAction: '',
          preventiveAction: '',
          inchargeName: ''
        }
      }
    ];

    // Even if officeUseByResponse also has an entry under key '201', Visit #202 MUST remain Pending Action
    const officeUseMap = {
      '201': responses[0].officeUse
    };

    const csv = exportService.generateFeedbackReportCSV([], responses, officeUseMap, 'Test Center');
    assert.ok(csv.includes('Visit 1 complaint reviewed'));
    assert.ok(csv.includes('Pending Action'));
    assert.ok(csv.includes('Resolved'));
    assert.ok(csv.includes('"General Care"'));
    assert.equal(csv.includes('"Cardiology"'), false);
    assert.ok(csv.includes('01/11/2026'));
    assert.ok(csv.includes('09/12/2026'));

    const excelHtml = exportService.generateFeedbackReportExcel([], responses, officeUseMap, 'Test Center');
    assert.ok(excelHtml.includes('Visit 1 complaint reviewed'));
    assert.ok(excelHtml.includes('badge-resolved'));
    assert.ok(excelHtml.includes('badge-pending'));

    // Mock minimal browser document to capture printService HTML output
    const fakeIframe = {
      id: 'print-isolation-frame',
      style: { cssText: '' },
      contentWindow: {
        document: {
          written: '',
          open() {},
          write(h) { this.written = h; },
          close() {}
        },
        focus() {},
        print() {}
      }
    };
    const origDocument = globalThis.document;
    globalThis.document = {
      getElementById() { return fakeIframe; },
      createElement() { return fakeIframe; },
      body: { appendChild() {} }
    };
    try {
      printService.printFeedbackReport({
        hospitalName: 'Test Center',
        responses,
        officeUseByResponse: officeUseMap,
        departmentReportData: []
      });
      const printedHtml = fakeIframe.contentWindow.document.written;
      assert.ok(printedHtml.includes('Test Center'));
      assert.ok(printedHtml.includes('<div class="k-title">Resolution Rate</div>\n        <div class="k-val">50%</div>'));
      assert.ok(printedHtml.includes('<div class="k-title">Resolved Problems</div>\n        <div class="k-val" style="color: #16a34a;">1</div>'));
      assert.ok(printedHtml.includes('badge-res">Resolved'));
      assert.ok(printedHtml.includes('badge-pend">Pending'));

      printService.printFeedbackDetail(responses[1], {}, 'Test Center');
      const detailHtml = fakeIframe.contentWindow.document.written;
      assert.ok(detailHtml.includes('Test Center'));
      assert.equal(detailHtml.includes('Dr. Ramesh Kumar'), false);
      assert.ok(detailHtml.includes('>— ('));
    } finally {
      globalThis.document = origDocument;
    }
  });

  it('frontend sources maintain storage isolation, remove mockResponses/static trends, and keep loading/401 handlers', () => {
    const appSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/App.tsx'), 'utf8');
    const adminSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/components/AdminDashboard.tsx'), 'utf8');
    const exportSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/services/export.service.ts'), 'utf8');
    const printSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/services/printService.ts'), 'utf8');
    const apiSvcSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/services/api.service.ts'), 'utf8');

    assert.equal(fs.existsSync(path.join(WORKSPACE, 'frontend_source/src/app/real_db_data.ts')), false);
    assert.equal(fs.existsSync(path.join(WORKSPACE, 'api/_lib/fallback_data.js')), false);
    assert.equal(adminSrc.includes('mockResponses'), false);
    assert.equal(adminSrc.includes('↑ 8% this month'), false);
    assert.equal(adminSrc.includes('↑ 2% this week'), false);
    assert.equal(adminSrc.includes('↑ 12% vs yesterday'), false);

    for (const key of ['hms_saved_departments', 'hms_saved_office_use', 'hms_layout_mode', 'hms_combine_pages']) {
      assert.equal(new RegExp(`['"\`]${key}['"\`]`).test(appSrc), false, `Unexpected global key ${key} in App.tsx`);
      assert.equal(new RegExp(`['"\`]${key}['"\`]`).test(adminSrc), false, `Unexpected global key ${key} in AdminDashboard.tsx`);
    }

    assert.equal(adminSrc.includes('seenIds.has(uhid)'), false);
    assert.ok(appSrc.includes('res.status === 401 || res.status === 403'));
    assert.ok(adminSrc.includes('isLoadingResponses ?'));
    assert.ok(adminSrc.includes('resolveOfficeUseRecord'));
    assert.ok(adminSrc.includes('persistOfficeUseRecord'));
    assert.equal(apiSvcSrc.includes('apollo-hospital'), false);
    assert.equal(exportSrc.includes("'Cardiology'"), false);
    assert.equal(printSrc.includes('Dr. Ramesh Kumar'), false);
  });
});

describe('7. Phase 2D Security Hardening & Code Consolidation', () => {
  it('enforces explicit CORS origin allowlist and rejects untrusted credentials/preflights', async () => {
    const trustedRes = createMockRes();
    const trustedCors = authHelpers.applyCorsHeaders(
      createMockReq({ method: 'OPTIONS', headers: { origin: 'https://hms-2-4.vercel.app', host: 'hms-2-4.vercel.app' } }),
      trustedRes,
      { allowCredentials: true }
    );
    assert.equal(trustedCors.trusted, true);
    assert.equal(trustedRes.getHeader('access-control-allow-origin'), 'https://hms-2-4.vercel.app');
    assert.equal(trustedRes.getHeader('access-control-allow-credentials'), 'true');

    const localRes = createMockRes();
    authHelpers.applyCorsHeaders(
      createMockReq({ method: 'GET', headers: { origin: 'http://localhost:5173', host: 'localhost:3000' } }),
      localRes,
      { allowCredentials: true }
    );
    assert.equal(localRes.getHeader('access-control-allow-origin'), 'http://localhost:5173');
    assert.equal(localRes.getHeader('access-control-allow-credentials'), 'true');

    const evilReq = createMockReq({ method: 'OPTIONS', headers: { origin: 'https://evil-attacker.example', host: 'hms-2-4.vercel.app' } });
    const evilRes = createMockRes();
    await loginAjaxHandler(evilReq, evilRes);
    assert.equal(evilRes.statusCode, 403);
    assert.equal(evilRes.getHeader('access-control-allow-origin'), undefined);
    assert.equal(evilRes.getHeader('access-control-allow-credentials'), undefined);

    const noOriginRes = createMockRes();
    authHelpers.applyCorsHeaders(createMockReq({ method: 'GET' }), noOriginRes, { allowCredentials: true });
    assert.equal(noOriginRes.getHeader('access-control-allow-origin'), undefined);
    assert.equal(noOriginRes.getHeader('access-control-allow-credentials'), undefined);
  });

  it('bypasses stale in-memory store in get-questions, uses COALESCE(is_active, true) = true, and drops runtime DDL in save-office-use', async () => {
    // Populate stale in-memory store entry — get-questions MUST ignore it and read authoritative DB
    store.SAVED_QUESTIONS_BY_HOSPITAL[4] = {
      feedback_form_id: 999,
      data: [{ id: 'stale', label: 'Stale Cached Q', tamilLabel: 'Stale' }],
      yesno_data: [],
      departments: ['StaleDept']
    };

    const seenQueries = [];
    dbState.queryHandler = async (sql, params) => {
      seenQueries.push(sql);
      if (sql.includes('FROM hospital') && params?.[0] === 4) {
        return { rows: [{ hospital_id: 4, hospital_code: 'KH-04', slug: 'kauvery', name: 'Kauvery' }] };
      }
      if (sql.includes('FROM feedback_form WHERE')) return { rows: [{ feedback_form_id: 11, layout_mode: 2, combine_pages: 0 }] };
      if (sql.includes('FROM rating_question')) {
        return { rows: [{ id: 88, label: 'Fresh DB Q', tamilLabel: 'புதிய கேள்வி', rating_grade: 'emoji', display_order: 1 }] };
      }
      if (sql.includes('FROM yesno_question')) return { rows: [] };
      if (sql.includes('FROM department')) {
        assert.ok(sql.includes('COALESCE(is_active, true) = true'));
        return { rows: [{ department_name: 'General Medicine' }] };
      }
      return { rows: [] };
    };

    const qRes = createMockRes();
    await getQuestionsHandler(createMockReq({ method: 'GET', query: { hospital_id: '4' } }), qRes);
    assert.equal(qRes.statusCode, 200);
    assert.equal(qRes.body.data[0].label, 'Fresh DB Q');
    assert.deepEqual(qRes.body.departments, ['General Medicine']);
    delete store.SAVED_QUESTIONS_BY_HOSPITAL[4];

    // Confirm save-office-use executes zero CREATE TABLE DDL inside transactions
    dbState.queryHandler = async (sql, params) => {
      const h = activeHospital1Query(sql, params);
      if (h) return h;
      if (sql.includes('SELECT hospital_id FROM feedback_submission')) return { rows: [{ hospital_id: 1 }] };
      return { rows: [] };
    };
    const txSql = [];
    dbState.clientQueryHandler = async (sql) => {
      txSql.push(sql);
      if (sql.includes('UPDATE feedback_submission')) return { rows: [{ submission_id: 201 }] };
      return { rows: [] };
    };
    const ouRes = createMockRes();
    await saveOfficeUseHandler(
      createMockReq({ method: 'POST', headers: { authorization: `Bearer ${adminToken}` }, body: { submission_id: 201, hospital_id: 1, review_comments: 'Reviewed cleanly' } }),
      ouRes
    );
    assert.equal(ouRes.statusCode, 200);
    assert.equal(txSql.some((s) => /CREATE\s+TABLE/i.test(s)), false);
  });

  it('api.service prevents HTTP 500 double-POST retry while preserving 404 XAMPP fallback and strict frontend consolidation', async () => {
    const apiSvc = await loadTsService('services/api.service.ts');
    const origWindow = globalThis.window;
    const origFetch = globalThis.fetch;
    const origSessionStorage = globalThis.sessionStorage;
    const origLocalStorage = globalThis.localStorage;

    const memStore = new Map();
    const fakeStorage = {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k)
    };
    globalThis.sessionStorage = fakeStorage;
    globalThis.localStorage = fakeStorage;
    globalThis.window = { location: { pathname: '/', search: '?hospital_id=4' } };

    try {
      // 1. Primary endpoint returns JSON 500 -> must NOT double-POST to legacy .php alias
      const calls500 = [];
      globalThis.fetch = async (url) => {
        calls500.push(url);
        return {
          ok: false,
          status: 500,
          async json() { return { success: false, message: 'Unable to submit feedback. Please try again.' }; }
        };
      };
      const submit500 = await apiSvc.submitFeedbackForm({ hospital_id: 4 });
      assert.equal(submit500.ok, false);
      assert.equal(submit500.status, 500);
      assert.deepEqual(calls500, ['/api/submit-feedback']);

      // 2. Primary endpoint returns 404 (XAMPP/Apache) -> falls through cleanly to legacy .php path
      const calls404 = [];
      globalThis.fetch = async (url) => {
        calls404.push(url);
        if (url === '/api/submit-feedback') {
          return { ok: false, status: 404, async json() { return null; } };
        }
        return {
          ok: true,
          status: 200,
          async json() { return { success: true, submission_id: 999 }; }
        };
      };
      const submit404 = await apiSvc.submitFeedbackForm({ hospital_id: 4 });
      assert.equal(submit404.ok, true);
      assert.equal(submit404.data.submission_id, 999);
      assert.deepEqual(calls404, ['/api/submit-feedback', '../api/backend/ajax/submit-feedback.php']);

      // 3. Static consolidation assertions
      const appSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/App.tsx'), 'utf8');
      const hospSelSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/components/HospitalSelection.tsx'), 'utf8');
      const adminSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/components/AdminDashboard.tsx'), 'utf8');
      const modalSrc = fs.readFileSync(path.join(WORKSPACE, 'frontend_source/src/app/components/admin/OfficeUseModal.tsx'), 'utf8');
      const tsconfig = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'frontend_source/tsconfig.json'), 'utf8'));

      assert.equal(/const\s+getApiUrl\s*=/.test(appSrc), false);
      assert.equal(/const\s+getApiUrl\s*=/.test(hospSelSrc), false);
      assert.equal(/const\s+getApiUrl\s*=/.test(adminSrc), false);
      assert.ok(adminSrc.includes('<OfficeUseModal'));
      assert.equal(adminSrc.includes('Office Use Modal (Global') && adminSrc.includes('padding: \'20px\', display: \'flex\', flexDirection: \'column\''), false);
      assert.equal(modalSrc.includes('Dr. Ramesh Kumar'), false);
      assert.equal(tsconfig.compilerOptions.strict, true);
    } finally {
      globalThis.window = origWindow;
      globalThis.fetch = origFetch;
      globalThis.sessionStorage = origSessionStorage;
      globalThis.localStorage = origLocalStorage;
    }
  });

  it('api/_lib/db.js preserves ssl: { rejectUnauthorized: false } when DATABASE_URL sets sslmode=require', async () => {
    const origDatabaseUrl = process.env.DATABASE_URL;
    try {
      const realDb = await import(`${apiUrl('_lib/db.js')}?real=1`);
      const { default: pg } = await import('pg');

      const reqCfg = realDb.getDatabaseUrlSslConfig(
        'postgresql://postgres.stgref:placeholder@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true'
      );
      assert.equal(
        reqCfg.connectionString,
        'postgresql://postgres.stgref:placeholder@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true'
      );
      assert.deepEqual(reqCfg.ssl, { rejectUnauthorized: false });

      const disabledCfg = realDb.getDatabaseUrlSslConfig(
        'postgresql://postgres:local@127.0.0.1:5432/postgres?sslmode=disable'
      );
      assert.equal(disabledCfg.ssl, false);

      process.env.DATABASE_URL =
        'postgresql://postgres.stgref:placeholder@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require';
      const pool = realDb.getPool();
      const client = new pg.Client(pool.options);
      assert.deepEqual(client.connectionParameters.ssl, { rejectUnauthorized: false });
      await pool.end();
    } finally {
      if (origDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = origDatabaseUrl;
      }
    }
  });
});

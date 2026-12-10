import { query, getPool } from './_lib/db.js';
import { applyCorsHeaders } from './_lib/auth.js';
import { parseRequestBody, resolveHospitalIdFromDb } from './_lib/request.js';

const WHY_CHOOSE_US_LABELS = {
  selfDecision: 'Self Decision',
  advertisement: 'Advertisement / News',
  friendsRelatives: 'Friends / Relatives',
  corporate: 'Corporate',
  employee: 'Employee',
  referralDoctor: 'Referral Doctor',
  others: 'Others'
};

function parseWhyChooseUs(raw) {
  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) items = parsed;
      } catch (_) {
        items = trimmed.split(',');
      }
    } else {
      items = trimmed.split(',');
    }
  }
  const seen = new Set();
  const normalized = [];
  for (const item of items) {
    const s = String(item || '').trim();
    if (!s) continue;
    const mapped = WHY_CHOOSE_US_LABELS[s] || s;
    const key = mapped.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(mapped);
    }
  }
  return normalized;
}

export default async function handler(req, res) {
  const cors = applyCorsHeaders(req, res, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type',
    allowCredentials: false
  });

  if (req.method === 'OPTIONS') {
    return res.status(cors.origin && !cors.trusted ? 403 : 200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  try {
    const body = await parseRequestBody(req);

    const firstName = body.first_name || body.firstName || 'Patient';
    const lastName = body.last_name || body.lastName || '';
    const fullName = (firstName + ' ' + lastName).trim() || 'Patient';
    const uhid = body.uhid || ('UHID' + Math.floor(1000 + Math.random() * 9000));
    const parsedAge = parseInt(body.age || '30', 10);
    const age = Number.isFinite(parsedAge) && parsedAge >= 0 ? parsedAge : null;
    const gender = body.gender || 'Male';
    const mobile = body.mobile_number || body.mobile || '9876543210';
    const email = body.email || '';
    const address = body.address || '';
    const pincode = body.pincode || '';
    const city = body.city || '';
    const state = body.state || 'Tamil Nadu';
    const country = body.country || 'India';
    const visitType = body.visit_type || body.visitType || 'OP';
    const opNo = visitType === 'OP' ? ((body.op_id || body.opNo || '').toString().trim() || null) : null;
    const opDate = visitType === 'OP' ? ((body.op_date || body.opDate || '').toString().trim() || null) : null;
    const ipNo = visitType === 'IP' ? ((body.ip_id || body.ipNo || '').toString().trim() || null) : null;
    const admissionDate = (body.admission_date || body.admissionDate || '').toString().trim() || null;
    const dischargeDate = (body.discharge_date || body.dischargeDate || '').toString().trim() || null;
    const whyChooseUsSources = parseWhyChooseUs(body.why_choose_us ?? body.whyChooseUs);
    const whyOtherText = (body.why_other_text || body.whyOtherText || body.referral_other_text || '').toString().trim() || null;
    const hospitalId = await resolveHospitalIdFromDb(query, body.hospital_id, null);
    if (!hospitalId) {
      return res.status(400).json({
        success: false,
        message: 'Valid hospital identifier is required.'
      });
    }

    const parsedFormId = parseInt(body.feedback_form_id || '0', 10);
    let formId = Number.isInteger(parsedFormId) && parsedFormId > 0 ? parsedFormId : null;

    // Extract department name from body or appreciations
    let targetDeptName = body.department_name || body.department || '';
    if (!targetDeptName && Array.isArray(body.appreciations)) {
      const appWithDept = body.appreciations.find(a => a && a.department && String(a.department).trim());
      if (appWithDept) {
        targetDeptName = String(appWithDept.department).trim();
      }
    }

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');

      // Resolve feedback_form_id dynamically for this hospital if not provided
      if (!formId) {
        const activeFormRes = await client.query(
          'SELECT feedback_form_id FROM feedback_form WHERE hospital_id = $1 ORDER BY feedback_form_id ASC LIMIT 1',
          [hospitalId]
        );
        if (activeFormRes.rows.length > 0) {
          formId = activeFormRes.rows[0].feedback_form_id;
        } else {
          const createdForm = await client.query(
            `INSERT INTO feedback_form (name_en, name_ta, hospital_id, created_at, status)
             VALUES ('Patient Feedback Form', 'நோயாளி கருத்து படிவம்', $1, NOW(), 'Active')
             RETURNING feedback_form_id`,
            [hospitalId]
          );
          formId = createdForm.rows[0].feedback_form_id;
        }
      }

      // Check optional migration columns on target DB once per transaction
      const schemaCapsRes = await client.query(
        `SELECT
           EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'submission_id'
           ) AS has_ratings_sub_id,
           EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'feedback_submission' AND column_name = 'op_no'
           ) AS has_sub_visit_cols,
           EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'referral' AND column_name = 'submission_id'
           ) AS has_ref_sub_id`
      );
      const schemaCaps = schemaCapsRes.rows?.[0] || {};
      const hasRatingsSubmissionId = schemaCaps.has_ratings_sub_id !== false && schemaCaps.has_sub_id !== false;
      const hasSubVisitCols = schemaCaps.has_sub_visit_cols === true;
      const hasRefSubId = schemaCaps.has_ref_sub_id === true;

      // Resolve & strictly validate department_id with transaction-level advisory lock to prevent duplicates and block inactive/cross-hospital IDs
      const hasExplicitDeptId = body.department_id !== undefined && body.department_id !== null && String(body.department_id).trim() !== '';
      let departmentId = null;

      if (hasExplicitDeptId) {
        const rawDeptId = String(body.department_id).trim();
        const parsedDeptId = /^[1-9]\d*$/.test(rawDeptId) ? Number(rawDeptId) : NaN;
        if (!Number.isInteger(parsedDeptId) || parsedDeptId <= 0 || parsedDeptId > 2147483647) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            success: false,
            message: 'Invalid department identifier.'
          });
        }

        const explicitDeptRes = await client.query(
          `SELECT department_id, hospital_id, COALESCE(is_active, true) AS is_active
           FROM department
           WHERE department_id = $1
           LIMIT 1`,
          [parsedDeptId]
        );
        if (!explicitDeptRes.rows || explicitDeptRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            success: false,
            message: 'Selected department does not exist.'
          });
        }
        const explicitDept = explicitDeptRes.rows[0];
        if (Number(explicitDept.hospital_id) !== Number(hospitalId)) {
          await client.query('ROLLBACK');
          return res.status(403).json({
            success: false,
            message: 'Selected department does not belong to this hospital.'
          });
        }
        if (explicitDept.is_active === false) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            success: false,
            message: 'Selected department is inactive.'
          });
        }
        departmentId = explicitDept.department_id;
      } else {
        await client.query('SELECT pg_advisory_xact_lock($1)', [hospitalId]);
        const trimmedTargetDept = String(targetDeptName || '').trim();

        if (trimmedTargetDept) {
          const deptChk = await client.query(
            `SELECT department_id, COALESCE(is_active, true) AS is_active
             FROM department
             WHERE (TRIM(LOWER(department_name)) = TRIM(LOWER($1)) OR department_code = $1)
               AND hospital_id = $2
             ORDER BY COALESCE(is_active, true) DESC, department_id ASC
             LIMIT 1`,
            [trimmedTargetDept, hospitalId]
          );
          if (deptChk.rows.length > 0) {
            if (deptChk.rows[0].is_active === false) {
              await client.query('ROLLBACK');
              return res.status(400).json({
                success: false,
                message: 'Selected department is inactive.'
              });
            }
            departmentId = deptChk.rows[0].department_id;
          } else {
            const insDept = await client.query(
              'INSERT INTO department (department_name, department_code, hospital_id, is_active) VALUES ($1, $2, $3, true) RETURNING department_id',
              [trimmedTargetDept, trimmedTargetDept.substring(0, 10).toUpperCase(), hospitalId]
            );
            departmentId = insDept.rows[0].department_id;
          }
        } else {
          // 1. Prefer first active department for this hospital
          const activeDept = await client.query(
            `SELECT department_id
             FROM department
             WHERE hospital_id = $1 AND COALESCE(is_active, true) = true
             ORDER BY department_id ASC
             LIMIT 1`,
            [hospitalId]
          );
          if (activeDept.rows.length > 0) {
            departmentId = activeDept.rows[0].department_id;
          } else {
            // 2. If General Care exists while 0 active departments exist, it is inactive: never reactivate or assign submissions to it
            const existingGeneral = await client.query(
              `SELECT department_id, COALESCE(is_active, true) AS is_active
               FROM department
               WHERE hospital_id = $1 AND TRIM(LOWER(department_name)) = 'general care'
               ORDER BY COALESCE(is_active, true) DESC, department_id ASC
               LIMIT 1`,
              [hospitalId]
            );
            if (existingGeneral.rows.length > 0) {
              await client.query('ROLLBACK');
              return res.status(400).json({
                success: false,
                message: 'No active General Care department is available for this hospital.'
              });
            }
            const insDefaultDept = await client.query(
              'INSERT INTO department (department_name, department_code, hospital_id, is_active) VALUES ($1, $2, $3, true) RETURNING department_id',
              ['General Care', 'GENERAL', hospitalId]
            );
            departmentId = insDefaultDept.rows[0].department_id;
          }
        }
      }

      // 1. Insert new patient with initial visit details, updating ONLY permanent demographic fields on conflict
      // so repeat submissions never overwrite an earlier visit's OP/IP dates.
      const patSql = `INSERT INTO patient
                      (patient_uuid, uhid, first_name, age, gender, mobile, p_email, address,
                       pin_code, city, state, country, op_no, op_date, ip_no, admission_date, discharge_date, hospital_id, feedback_form_id)
                      VALUES
                      (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
                      ON CONFLICT ON CONSTRAINT uq_patient_uhid 
                      DO UPDATE SET 
                          first_name = EXCLUDED.first_name,
                          age = EXCLUDED.age,
                          gender = EXCLUDED.gender,
                          mobile = EXCLUDED.mobile,
                          p_email = EXCLUDED.p_email,
                          address = EXCLUDED.address,
                          pin_code = EXCLUDED.pin_code,
                          city = EXCLUDED.city,
                          state = EXCLUDED.state,
                          country = EXCLUDED.country,
                          hospital_id = EXCLUDED.hospital_id
                      RETURNING patient_id`;

      const patRes = await client.query(patSql, [
        uhid, fullName, age, gender, mobile, email || null, address || null,
        pincode || null, city || null, state, country, opNo, opDate, ipNo,
        admissionDate, dischargeDate, hospitalId, formId
      ]);
      const patientId = patRes.rows[0].patient_id;

      // 2. Insert feedback_submission with immutable per-visit details when supported
      const subSql = hasSubVisitCols
        ? `INSERT INTO feedback_submission
             (patient_id, hospital_id, department_id, feedback_form_id, status, visit_type, op_no, op_date, ip_no, admission_date, discharge_date)
           VALUES ($1, $2, $3, $4, 'Pending', $5, $6, $7, $8, $9, $10)
           RETURNING submission_id`
        : `INSERT INTO feedback_submission (patient_id, hospital_id, department_id, feedback_form_id, status)
           VALUES ($1, $2, $3, $4, 'Pending')
           RETURNING submission_id`;
      const subParams = hasSubVisitCols
        ? [patientId, hospitalId, departmentId, formId, visitType, opNo, opDate, ipNo, admissionDate, dischargeDate]
        : [patientId, hospitalId, departmentId, formId];
      const subRes = await client.query(subSql, subParams);
      const submissionId = subRes.rows[0].submission_id;

      // 3. Insert ratings (handling both numeric and dynamic new question IDs)
      const insertedQuestions = new Set();
      const ratingsMeta = Array.isArray(body.ratings_meta) ? body.ratings_meta : [];

      for (const [k, v] of Object.entries(body)) {
        if (k.startsWith('rating_q_') && v) {
          const rawQKey = k.replace('rating_q_', '');
          let qId = parseInt(rawQKey, 10);
          
          if (isNaN(qId) || qId <= 0) {
            const meta = ratingsMeta.find(m => String(m.id) === String(rawQKey)) || {};
            const qLabel = meta.label || rawQKey;
            const qTamil = meta.tamilLabel || qLabel;
            
            const existingQ = await client.query(
              'SELECT question_id FROM rating_question WHERE LOWER(question_text_en) = LOWER($1) AND (hospital_id = $2 OR hospital_id IS NULL) LIMIT 1',
              [qLabel, hospitalId]
            );
            if (existingQ.rows.length > 0) {
              qId = existingQ.rows[0].question_id;
            } else {
              const insQ = await client.query(
                'INSERT INTO rating_question (question_tag, question_text_en, question_text_ta, active, rating_grade, hospital_id, status) VALUES ($1, $2, $3, 1, $4, $5, $6) RETURNING question_id',
                ['custom', qLabel, qTamil, 'emoji', hospitalId, 'Active']
              );
              qId = insQ.rows[0].question_id;
            }
          }

          const numericScore = parseInt(v, 10);
          if (qId > 0 && Number.isFinite(numericScore) && !insertedQuestions.has(qId)) {
            insertedQuestions.add(qId);
            if (hasRatingsSubmissionId) {
              await client.query(
                'INSERT INTO ratings (submission_id, question_id, feedback_form_id, hospital_id, patient_id, rating) VALUES ($1, $2, $3, $4, $5, $6)',
                [submissionId, qId, formId, hospitalId, patientId, numericScore]
              );
            } else {
              await client.query(
                'INSERT INTO ratings (question_id, feedback_form_id, hospital_id, patient_id, rating) VALUES ($1, $2, $3, $4, $5)',
                [qId, formId, hospitalId, patientId, numericScore]
              );
            }
          }
        }
      }

      // If no dynamic rating_q_* keys were submitted but an overall score was supplied, attach to this hospital's active DB question(s)
      const fallbackScore = parseInt(body.rating_overall || '', 10);
      if (insertedQuestions.size === 0 && Number.isFinite(fallbackScore)) {
        const activeQs = await client.query(
          `SELECT question_id FROM rating_question WHERE hospital_id = $1 AND (status = 'Active' OR active = 1) ORDER BY display_order ASC NULLS LAST, question_id ASC`,
          [hospitalId]
        );
        for (const rRow of activeQs.rows) {
          if (hasRatingsSubmissionId) {
            await client.query(
              'INSERT INTO ratings (submission_id, question_id, feedback_form_id, hospital_id, patient_id, rating) VALUES ($1, $2, $3, $4, $5, $6)',
              [submissionId, rRow.question_id, formId, hospitalId, patientId, fallbackScore]
            );
          } else {
            await client.query(
              'INSERT INTO ratings (question_id, feedback_form_id, hospital_id, patient_id, rating) VALUES ($1, $2, $3, $4, $5)',
              [rRow.question_id, formId, hospitalId, patientId, fallbackScore]
            );
          }
        }
      }

      // 4. Insert yes/no answers (handling both numeric and dynamic new question IDs)
      const insertedYesNo = new Set();
      const yesnoMeta = Array.isArray(body.yesno_meta) ? body.yesno_meta : [];

      for (const [k, v] of Object.entries(body)) {
        if (k.startsWith('yesno_q_') && !k.endsWith('_text') && v !== undefined && v !== null) {
          const rawYKey = k.replace('yesno_q_', '');
          let yId = parseInt(rawYKey, 10);
          const rem = body[`yesno_q_${rawYKey}_text`] || body[`yesno_q_${yId}_text`] || null;

          if (isNaN(yId) || yId <= 0) {
            const meta = yesnoMeta.find(m => String(m.id) === String(rawYKey)) || {};
            const yLabel = meta.label || rawYKey;
            const yTamil = meta.tamilLabel || yLabel;

            const existingY = await client.query(
              'SELECT yesno_question_id FROM yesno_question WHERE LOWER(question_en) = LOWER($1) AND (hospital_id = $2 OR hospital_id IS NULL) LIMIT 1',
              [yLabel, hospitalId]
            );
            if (existingY.rows.length > 0) {
              yId = existingY.rows[0].yesno_question_id;
            } else {
              const insY = await client.query(
                'INSERT INTO yesno_question (question_en, question_ta, hospital_id, status) VALUES ($1, $2, $3, $4) RETURNING yesno_question_id',
                [yLabel, yTamil, hospitalId, 'Active']
              );
              yId = insY.rows[0].yesno_question_id;
            }
          }

          if (yId > 0 && !insertedYesNo.has(yId)) {
            insertedYesNo.add(yId);
            const ans = (v === 'Yes' || v === '1' || v === 1 || v === true || String(v).toLowerCase() === 'ஆம்') ? 1 : 0;
            await client.query(
              'INSERT INTO yesno_answer (yesno_question_id, patient_id, submission_id, feedback_form_id, hospital_id, answer, remarks) VALUES ($1, $2, $3, $4, $5, $6, $7)',
              [yId, patientId, submissionId, formId, hospitalId, ans, rem]
            );
          }
        }
      }

      // 5. Suggestions
      if (body.suggestions) {
        await client.query(
          'INSERT INTO suggestion (submission_id, patient_id, hospital_id, suggestion_text) VALUES ($1, $2, $3, $4)',
          [submissionId, patientId, hospitalId, body.suggestions]
        );
      }

      // 6. Appreciations
      if (Array.isArray(body.appreciations) && body.appreciations.length > 0) {
        for (const app of body.appreciations) {
          const pName = (app.name || app.person_name || '').trim();
          const dept = (app.department || '').trim();
          const note = (app.note || app.comments || '').trim();
          if (pName || note) {
            await client.query(
              'INSERT INTO appreciation (submission_id, person_name, department, comments, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
              [submissionId, pName || null, dept || null, note || null]
            );
          }
        }
      } else if (body.appreciation_name || body.appreciation_note) {
        await client.query(
          'INSERT INTO appreciation (submission_id, person_name, department, comments, created_at, updated_at) VALUES ($1, $2, $3, $4, NOW(), NOW())',
          [submissionId, body.appreciation_name || null, body.appreciation_department || null, body.appreciation_note || null]
        );
      }

      // 7. Referrals (why_choose_us) — preserve earlier visits by linking to submission_id and never deleting historical rows
      if (whyChooseUsSources.length > 0) {
        for (const source of whyChooseUsSources) {
          const otherText = source.toLowerCase() === 'others' ? whyOtherText : null;
          if (hasRefSubId) {
            await client.query(
              'INSERT INTO referral (submission_id, patient_id, referral_source, referral_other_text) VALUES ($1, $2, $3, $4)',
              [submissionId, patientId, source, otherText]
            );
          } else {
            await client.query(
              'INSERT INTO referral (patient_id, referral_source, referral_other_text) VALUES ($1, $2, $3)',
              [patientId, source, otherText]
            );
          }
        }
      }

      await client.query('COMMIT');
      return res.status(200).json({
        success: true,
        submission_id: submissionId,
        message: 'Feedback submitted successfully'
      });

    } catch (txErr) {
      try { await client.query('ROLLBACK'); } catch (rbErr) { console.warn('submit-feedback rollback error:', rbErr.message); }
      throw txErr;
    } finally {
      client.release();
    }

  } catch (err) {
    console.error('submit-feedback error:', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to submit feedback. Please try again.'
    });
  }
}

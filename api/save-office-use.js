import { query, getPool } from './_lib/db.js';
import { applyCorsHeaders, isSuperAdminRole, requireAdminAuth } from './_lib/auth.js';
import { parseRequestBody, resolveHospitalIdFromDb } from './_lib/request.js';

export default async function handler(req, res) {
  const cors = applyCorsHeaders(req, res, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type, Authorization',
    allowCredentials: true
  });

  if (req.method === 'OPTIONS') {
    return res.status(cors.origin && !cors.trusted ? 403 : 200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  const authUser = requireAdminAuth(req, res);
  if (!authUser) return;

  try {
    const body = await parseRequestBody(req);

    let submissionId = parseInt(body.submission_id || body.response_id || '0', 10);
    const uhid = (body.uhid || '').trim();
    const reviewComments = body.review_comments || body.reviewOfComplaint || '';
    const reviewDate = body.review_date || body.dateOfReview || new Date().toISOString().slice(0, 10);
    const correctiveAction = body.corrective_action || body.correctiveAction || '';
    const preventiveAction = body.preventive_action || body.preventiveAction || '';
    const inchargeName = body.incharge_name || body.inchargeName || '';

    const rawHospitalId = body.hospital_id || req.query?.hospital_id || '';
    const requestedHospitalId = rawHospitalId
      ? await resolveHospitalIdFromDb(query, rawHospitalId, null)
      : null;
    if (rawHospitalId && !requestedHospitalId) {
      return res.status(400).json({ success: false, message: 'Valid hospital identifier is required.' });
    }
    const scopedHospitalId = isSuperAdminRole(authUser.role)
      ? requestedHospitalId
      : (Number(authUser.hospital_id) || requestedHospitalId);

    // If submission_id not provided but UHID is provided, look up latest submission_id scoped to hospital
    if (!submissionId || isNaN(submissionId) || submissionId <= 0) {
      if (uhid) {
        const lookupParams = [uhid];
        let lookupSql = `SELECT fs.submission_id 
           FROM feedback_submission fs
           JOIN patient p ON p.patient_id = fs.patient_id
           WHERE LOWER(TRIM(p.uhid)) = LOWER($1)`;
        if (scopedHospitalId && Number(scopedHospitalId) > 0) {
          lookupParams.push(Number(scopedHospitalId));
          lookupSql += ` AND fs.hospital_id = $2`;
        }
        lookupSql += ` ORDER BY fs.submission_id DESC LIMIT 1`;
        const lookupRes = await query(lookupSql, lookupParams);
        if (lookupRes.rows.length > 0) {
          submissionId = parseInt(lookupRes.rows[0].submission_id, 10);
        }
      }
    }

    if (!submissionId || isNaN(submissionId) || submissionId <= 0) {
      return res.status(400).json({ success: false, message: 'Missing valid submission ID or UHID.' });
    }

    // Verify submission existence (404) and enforce hospital isolation (403) across all roles
    const ownerRes = await query(
      'SELECT hospital_id FROM feedback_submission WHERE submission_id = $1 LIMIT 1',
      [submissionId]
    );
    if (!ownerRes.rows || ownerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Feedback submission not found.' });
    }

    const ownerHospitalId = Number(ownerRes.rows[0].hospital_id);
    if (!isSuperAdminRole(authUser.role) && ownerHospitalId !== Number(authUser.hospital_id)) {
      return res.status(403).json({ success: false, message: 'Forbidden: submission belongs to another hospital.' });
    }
    if (requestedHospitalId && Number(requestedHospitalId) !== ownerHospitalId) {
      return res.status(403).json({ success: false, message: 'Forbidden: submission belongs to another hospital.' });
    }

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');

      // Check if complaint_review row already exists
      const existing = await client.query(
        'SELECT review_id FROM complaint_review WHERE submission_id = $1 LIMIT 1',
        [submissionId]
      );

      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE complaint_review 
           SET review_comments = $1, review_date = $2, corrective_action = $3, preventive_action = $4, incharge_name = $5, updated_at = NOW()
           WHERE submission_id = $6`,
          [reviewComments, reviewDate || null, correctiveAction, preventiveAction, inchargeName, submissionId]
        );
      } else {
        await client.query(
          `INSERT INTO complaint_review (submission_id, review_comments, review_date, corrective_action, preventive_action, incharge_name, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
          [submissionId, reviewComments, reviewDate || null, correctiveAction, preventiveAction, inchargeName]
        );
      }

      // Mark feedback_submission as Reviewed / Resolved
      const subUpdRes = await client.query(
        `UPDATE feedback_submission 
         SET status = 'Reviewed', updated_at = NOW()
         WHERE submission_id = $1
         RETURNING submission_id`,
        [submissionId]
      );
      if (!subUpdRes.rows || subUpdRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Feedback submission not found.' });
      }

      await client.query('COMMIT');

      return res.status(200).json({
        success: true,
        message: 'Office Use details saved successfully and marked as Reviewed.',
        submission_id: submissionId
      });
    } catch (dbErr) {
      await client.query('ROLLBACK');
      console.error('Database error in save-office-use:', dbErr);
      return res.status(500).json({ success: false, message: 'Unable to save office use details. Please try again.' });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Save office use error:', err);
    return res.status(500).json({ success: false, message: 'Unable to save office use details. Please try again.' });
  }
}

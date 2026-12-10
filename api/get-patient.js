import { query } from './_lib/db.js';
import {
  ADMIN_COOKIE_NAME,
  PORTAL_COOKIE_NAME,
  applyCorsHeaders,
  extractBearerToken,
  isSuperAdminRole,
  parseCookies,
  verifyAuthToken
} from './_lib/auth.js';
import { resolveHospitalIdFromDb } from './_lib/request.js';

export default async function handler(req, res) {
  const cors = applyCorsHeaders(req, res, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type, Authorization',
    allowCredentials: true
  });

  if (req.method === 'OPTIONS') {
    return res.status(cors.origin && !cors.trusted ? 403 : 200).end();
  }

  const cookies = parseCookies(req);
  const bearer = extractBearerToken(req);
  const token = bearer || cookies[PORTAL_COOKIE_NAME] || cookies[ADMIN_COOKIE_NAME] || null;
  const claims = verifyAuthToken(token);

  if (!claims || (claims.scope !== 'portal' && claims.scope !== 'admin')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required to look up patient details.'
    });
  }

  const uhid = String(req.query?.uhid || '').trim();
  const rawHospitalId = req.query?.hospital_id || req.query?.id || '';

  if (!uhid || uhid.length > 50) {
    return res.status(400).json({
      success: false,
      message: 'Valid UHID is required.'
    });
  }

  try {
    const hospitalId = await resolveHospitalIdFromDb(query, rawHospitalId, null);
    if (!hospitalId) {
      return res.status(400).json({
        success: false,
        message: 'Valid hospital identifier is required.'
      });
    }

    if (!isSuperAdminRole(claims.role) && Number(claims.hospital_id) !== Number(hospitalId)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: you do not have permission to access another hospital.'
      });
    }

    const patRes = await query(
      `SELECT patient_id, uhid, first_name, age, gender, mobile, p_email, address,
              pin_code, city, state, country, op_no, op_date, ip_no, admission_date, discharge_date, hospital_id
       FROM patient
       WHERE LOWER(TRIM(uhid)) = LOWER($1) AND hospital_id = $2
       ORDER BY patient_id DESC LIMIT 1`,
      [uhid, hospitalId]
    );

    if (patRes.rows.length > 0) {
      const p = patRes.rows[0];
      const nameParts = (p.first_name || '').split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      let latestVisit = {
        op_no: p.op_no || '',
        op_date: p.op_date || '',
        ip_no: p.ip_no || '',
        admission_date: p.admission_date || '',
        discharge_date: p.discharge_date || ''
      };

      const visitColsRes = await query(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'feedback_submission' AND column_name = 'op_no'
         ) AS has_sub_visit_cols`
      );
      if (visitColsRes.rows?.[0]?.has_sub_visit_cols === true) {
        const subVisitRes = await query(
          `SELECT op_no, op_date, ip_no, admission_date, discharge_date
           FROM feedback_submission
           WHERE patient_id = $1 AND hospital_id = $2
           ORDER BY submission_id DESC
           LIMIT 1`,
          [p.patient_id, hospitalId]
        );
        if (subVisitRes.rows.length > 0) {
          const sv = subVisitRes.rows[0];
          if (sv.op_no || sv.op_date || sv.ip_no || sv.admission_date || sv.discharge_date) {
            latestVisit = {
              op_no: sv.op_no || '',
              op_date: sv.op_date || '',
              ip_no: sv.ip_no || '',
              admission_date: sv.admission_date || '',
              discharge_date: sv.discharge_date || ''
            };
          }
        }
      }

      res.status(200).json({
        success: true,
        data: {
          patient_id: p.patient_id,
          uhid: p.uhid,
          first_name: firstName,
          last_name: lastName,
          full_name: p.first_name,
          age: p.age,
          gender: p.gender,
          mobile_number: p.mobile,
          email: p.p_email || '',
          address: p.address || '',
          pincode: p.pin_code || '',
          city: p.city || '',
          state: p.state || 'Tamil Nadu',
          country: p.country || 'India',
          op_id: latestVisit.op_no,
          op_date: latestVisit.op_date,
          ip_id: latestVisit.ip_no,
          admission_date: latestVisit.admission_date,
          discharge_date: latestVisit.discharge_date
        }
      });
    } else {
      res.status(200).json({
        success: false,
        message: 'Patient not found'
      });
    }

  } catch (err) {
    console.error('Error in get-patient API:', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to look up patient details. Please try again.'
    });
  }
}

import { query } from './_lib/db.js';
import { applyCorsHeaders, requireAdminAuth } from './_lib/auth.js';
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

  const rawHospitalId = req.query?.hospital_id || req.query?.id || '';

  try {
    const hospitalId = await resolveHospitalIdFromDb(query, rawHospitalId, null);
    if (!hospitalId) {
      return res.status(400).json({
        success: false,
        message: 'Valid hospital identifier is required.'
      });
    }

    const authUser = requireAdminAuth(req, res, hospitalId);
    if (!authUser) return;

    // 1. Fetch Hospital info from database
    let hospitalDetails = {
      hospitalName: '',
      address: '',
      contactNumber: '',
      email: '',
      logoUrl: ''
    };

    const hRes = await query(
      'SELECT name, address1, address2, mobile, email, logo FROM hospital WHERE hospital_id = $1',
      [hospitalId]
    );
    if (hRes.rows.length > 0) {
      const h = hRes.rows[0];
      hospitalDetails = {
        hospitalName: h.name || '',
        address: [h.address1, h.address2].filter(Boolean).join(', '),
        contactNumber: h.mobile || '',
        email: h.email || '',
        logoUrl: h.logo || ''
      };
    }

    // 2. Fetch Departments scoped to this hospital
    const deptRes = await query(
      'SELECT department_id, department_name, department_code FROM department WHERE hospital_id = $1 AND COALESCE(is_active, true) = true ORDER BY department_name ASC',
      [hospitalId]
    );
    const hospitalDepartments = deptRes.rows;

    // 3. Detect optional Phase 2A/2C migration columns before building queries
    const schemaCapsRes = await query(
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

    // 4. Fetch Submissions with strict DISTINCT ON (fs.submission_id) to eliminate any join duplication
    const params = [];
    const subVisitSelect = hasSubVisitCols
      ? ', fs.visit_type AS sub_visit_type, fs.op_no AS sub_op_no, fs.op_date AS sub_op_date, fs.ip_no AS sub_ip_no, fs.admission_date AS sub_admission_date, fs.discharge_date AS sub_discharge_date'
      : '';
    let sql = `SELECT DISTINCT ON (fs.submission_id)
                      fs.submission_id, fs.submission_date AS submitted_at, fs.status AS office_status, fs.patient_id, fs.hospital_id, fs.department_id, fs.feedback_form_id${subVisitSelect},
                      p.uhid, p.first_name AS full_name, p.mobile AS mobile_number, p.p_email as patient_email, p.address as patient_address, p.pin_code, p.city, p.state, p.country,
                      p.op_no, p.op_date, p.ip_no, p.admission_date, p.discharge_date,
                      cr.review_comments AS complaint_review, cr.review_date, cr.corrective_action, cr.preventive_action, cr.incharge_name,
                      d.department_name
               FROM feedback_submission fs
               LEFT JOIN patient p ON p.patient_id = fs.patient_id
               LEFT JOIN (
                 SELECT DISTINCT ON (submission_id) submission_id, review_comments, review_date, corrective_action, preventive_action, incharge_name
                 FROM complaint_review
                 ORDER BY submission_id, review_id DESC
               ) cr ON cr.submission_id = fs.submission_id
               LEFT JOIN department d
                 ON d.department_id = fs.department_id
                AND d.hospital_id = fs.hospital_id
                AND COALESCE(d.is_active, true) = true`;

    if (hospitalId > 0) {
      sql += ' WHERE fs.hospital_id = $1';
      params.push(hospitalId);
    }
    sql += ' ORDER BY fs.submission_id DESC, fs.submission_date DESC LIMIT 200';

    const subRes = await query(sql, params);
    const submissions = subRes.rows;

    let fullResponses = [];
    if (submissions.length > 0) {
      const subIds = submissions.map(s => s.submission_id);
      const patIds = [...new Set(submissions.map(s => s.patient_id))];
      const subCountByPat = {};
      for (const s of submissions) {
        subCountByPat[s.patient_id] = (subCountByPat[s.patient_id] || 0) + 1;
      }

      // Ratings (group by submission_id when present; fall back to patient_id ONLY for unresolved legacy rows)
      const ratingsRes = hasRatingsSubmissionId
        ? await query(
            `SELECT r.rating_id, r.submission_id, r.question_id, r.patient_id, r.feedback_form_id, r.rating, r.created_at, q.question_text_en as question_text
             FROM ratings r
             LEFT JOIN rating_question q ON (r.question_id = q.question_id)
             WHERE r.submission_id = ANY($1::bigint[])
                OR (r.submission_id IS NULL AND r.patient_id = ANY($2::bigint[]))`,
            [subIds, patIds]
          )
        : await query(
            `SELECT r.rating_id, r.question_id, r.patient_id, r.feedback_form_id, r.rating, r.created_at, q.question_text_en as question_text
             FROM ratings r
             LEFT JOIN rating_question q ON (r.question_id = q.question_id)
             WHERE r.patient_id = ANY($1::bigint[])`,
            [patIds]
          );

      const ratingsBySub = {};
      const legacyRatingsByPat = {};
      for (const r of ratingsRes.rows) {
        if (r.submission_id !== undefined && r.submission_id !== null) {
          if (!ratingsBySub[r.submission_id]) ratingsBySub[r.submission_id] = [];
          ratingsBySub[r.submission_id].push(r);
        } else {
          if (!legacyRatingsByPat[r.patient_id]) legacyRatingsByPat[r.patient_id] = [];
          legacyRatingsByPat[r.patient_id].push(r);
        }
      }

      // Yes/No
      const yesnoRes = await query(
        `SELECT y.yesno_answer_id, y.yesno_question_id, y.submission_id, y.answer, y.remarks, q.question_en, q.question_ta, COALESCE(NULLIF(q.question_en, ''), q.question_ta) as question_text 
         FROM yesno_answer y 
         LEFT JOIN yesno_question q ON (y.yesno_question_id = q.yesno_question_id) 
         WHERE y.submission_id = ANY($1::bigint[])`,
        [subIds]
      );
      const yesnoBySub = {};
      for (const y of yesnoRes.rows) {
        if (!yesnoBySub[y.submission_id]) yesnoBySub[y.submission_id] = [];
        yesnoBySub[y.submission_id].push(y);
      }

      // Suggestions
      const suggRes = await query('SELECT submission_id, suggestion_text FROM suggestion WHERE submission_id = ANY($1::bigint[])', [subIds]);
      const suggBySub = {};
      for (const s of suggRes.rows) {
        suggBySub[s.submission_id] = s.suggestion_text;
      }

      // Appreciations
      const appRes = await query('SELECT submission_id, person_name, department, comments FROM appreciation WHERE submission_id = ANY($1::bigint[])', [subIds]);
      const appBySub = {};
      for (const a of appRes.rows) {
        if (!appBySub[a.submission_id]) appBySub[a.submission_id] = [];
        appBySub[a.submission_id].push({
          name: a.person_name || 'Medical Staff',
          person_name: a.person_name || 'Medical Staff',
          department: a.department || 'General Care',
          comments: a.comments || a.person_name || 'Excellent and compassionate patient care.',
          note: a.comments || a.person_name || 'Excellent and compassionate patient care.'
        });
      }

      // Referrals (why_choose_us) — group by submission_id when available, leaving unresolved historical rows on patient_id fallback
      const refRes = hasRefSubId
        ? await query(
            `SELECT referral_id, submission_id, patient_id, referral_source, referral_other_text
             FROM referral
             WHERE submission_id = ANY($1::bigint[])
                OR (submission_id IS NULL AND patient_id = ANY($2::bigint[]))
             ORDER BY referral_id ASC`,
            [subIds, patIds]
          )
        : await query(
            `SELECT referral_id, patient_id, referral_source, referral_other_text
             FROM referral
             WHERE patient_id = ANY($1::bigint[])
             ORDER BY referral_id ASC`,
            [patIds]
          );
      const referralBySub = {};
      const legacyReferralByPat = {};
      const patHasScopedReferrals = {};
      for (const refRow of refRes.rows) {
        const source = String(refRow.referral_source || '').trim();
        const otherText = String(refRow.referral_other_text || '').trim();
        if (!source && !otherText) continue;
        const label = otherText && source.toLowerCase() === 'others'
          ? `Others: ${otherText}`
          : (source || otherText);
        if (refRow.submission_id !== undefined && refRow.submission_id !== null) {
          patHasScopedReferrals[refRow.patient_id] = true;
          if (!referralBySub[refRow.submission_id]) referralBySub[refRow.submission_id] = [];
          if (!referralBySub[refRow.submission_id].includes(label)) {
            referralBySub[refRow.submission_id].push(label);
          }
        } else {
          if (!legacyReferralByPat[refRow.patient_id]) legacyReferralByPat[refRow.patient_id] = [];
          if (!legacyReferralByPat[refRow.patient_id].includes(label)) {
            legacyReferralByPat[refRow.patient_id].push(label);
          }
        }
      }

      for (const r of submissions) {
        const rawR = (ratingsBySub[r.submission_id] && ratingsBySub[r.submission_id].length > 0)
          ? ratingsBySub[r.submission_id]
          : (legacyRatingsByPat[r.patient_id] || []);
        const rawY = yesnoBySub[r.submission_id] || [];
        const rawA = appBySub[r.submission_id] || [];

        const hasPerSubVisitData = Boolean(
          r.sub_visit_type || r.sub_op_no || r.sub_op_date || r.sub_ip_no || r.sub_admission_date || r.sub_discharge_date
        );
        const allowLegacyReferralFallback =
          !patHasScopedReferrals[r.patient_id] &&
          !hasPerSubVisitData &&
          (!hasRefSubId || (subCountByPat[r.patient_id] || 0) <= 1);
        const rawWhyChooseUs = (referralBySub[r.submission_id] && referralBySub[r.submission_id].length > 0)
          ? referralBySub[r.submission_id]
          : (allowLegacyReferralFallback ? (legacyReferralByPat[r.patient_id] || []) : []);

        const allowLegacyPatientVisitFallback = !hasPerSubVisitData && (!hasSubVisitCols || (subCountByPat[r.patient_id] || 0) <= 1);
        const resolvedOpNo = hasPerSubVisitData ? (r.sub_op_no || '') : (allowLegacyPatientVisitFallback ? (r.op_no || '') : '');
        const resolvedOpDate = hasPerSubVisitData ? (r.sub_op_date || '') : (allowLegacyPatientVisitFallback ? (r.op_date || '') : '');
        const resolvedIpNo = hasPerSubVisitData ? (r.sub_ip_no || '') : (allowLegacyPatientVisitFallback ? (r.ip_no || '') : '');
        const resolvedAdmissionDate = hasPerSubVisitData ? (r.sub_admission_date || '') : (allowLegacyPatientVisitFallback ? (r.admission_date || '') : '');
        const resolvedDischargeDate = hasPerSubVisitData ? (r.sub_discharge_date || '') : (allowLegacyPatientVisitFallback ? (r.discharge_date || '') : '');
        const resolvedVisitType = hasPerSubVisitData
          ? (r.sub_visit_type || (resolvedIpNo ? 'IP' : 'OP'))
          : (resolvedOpNo ? 'OP' : (resolvedIpNo ? 'IP' : 'OP'));

        let avgRating = 0;
        if (rawR.length > 0) {
          const sum = rawR.reduce((acc, cur) => {
            const num = parseInt(cur.rating, 10);
            return acc + (isNaN(num) ? 5 : num);
          }, 0);
          avgRating = Math.round((sum / rawR.length) * 10) / 10;
        }

        let wouldRec = true;
        const recObj = rawY.find(y => {
          const t = String(y.question_text || y.question_en || y.question_ta || '').toLowerCase();
          return t.includes('refer') || t.includes('recommend') || t.includes('family') || t.includes('friends') || t.includes('பரிந்துரை');
        });
        if (recObj) {
          const ansStr = String(recObj.answer).toLowerCase();
          wouldRec = (ansStr === '1' || ansStr === 'yes' || ansStr === 'true' || ansStr === 'ஆம்');
        }

        let formattedDate = '';
        if (r.submitted_at) {
          const d = new Date(r.submitted_at);
          const day = String(d.getDate()).padStart(2, '0');
          const month = String(d.getMonth() + 1).padStart(2, '0');
          const year = d.getFullYear();
          formattedDate = `${day}/${month}/${year}`;
        }

        const primaryAppDept = rawA.find(a => a && a.department && String(a.department).trim())?.department;
        const resolvedDeptName = primaryAppDept || r.department_name || 'General';

        fullResponses.push({
          id: r.submission_id,
          hospital_id: r.hospital_id,
          uhid: r.uhid || ('UHID' + r.submission_id),
          patientName: r.full_name || 'Anonymous',
          date: formattedDate,
          submittedAt: r.submitted_at,
          visitType: resolvedVisitType,
          departmentId: r.department_id,
          departmentName: resolvedDeptName,
          mobile: r.mobile_number || '',
          email: r.patient_email || '',
          address: r.patient_address || '',
          city: r.city || '',
          state: r.state || 'Tamil Nadu',
          pincode: r.pin_code || '',
          country: r.country || 'India',
          opNumber: resolvedOpNo,
          opDate: resolvedOpDate,
          ipNumber: resolvedIpNo,
          admissionDate: resolvedAdmissionDate,
          dischargeDate: resolvedDischargeDate,
          overallRating: (rawR.length > 0 ? (rawR.find(x => String(x.question_text || '').toLowerCase().includes('overall'))?.rating || rawR[0]?.rating) : 5) ? parseInt((rawR.find(x => String(x.question_text || '').toLowerCase().includes('overall'))?.rating || rawR[0]?.rating || 5), 10) : (avgRating ? Math.round(avgRating) : 5),
          consolidatedRating: avgRating || 5,
          wouldRecommend: wouldRec,
          isProblem: false,
          isResolved: false,
          suggestions: suggBySub[r.submission_id] || '',
          rawRatings: rawR,
          rawYesNo: rawY,
          rawAppreciations: rawA,
          appreciations: rawA,
          whyChooseUs: rawWhyChooseUs,
          officeUse: {
            status: r.office_status || 'Pending',
            reviewOfComplaint: r.complaint_review || '',
            dateOfReview: r.review_date || '',
            correctiveAction: r.corrective_action || '',
            preventiveAction: r.preventive_action || '',
            inchargeName: r.incharge_name || ''
          }
        });
      }
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayCount = fullResponses.filter(r => {
      if (!r.submittedAt) return false;
      if (r.submittedAt instanceof Date) {
        return !isNaN(r.submittedAt.getTime()) && r.submittedAt.toISOString().slice(0, 10) === todayStr;
      }
      const s = String(r.submittedAt).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10) === todayStr;
      const parsed = new Date(s);
      return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === todayStr;
    }).length;
    const totalCount = fullResponses.length;
    const recommendCount = fullResponses.filter(r => r.wouldRecommend).length;
    const recommendRate = totalCount > 0 ? Math.round((recommendCount / totalCount) * 1000) / 10 : 0;
    const overallSum = fullResponses.reduce((acc, cur) => acc + (cur.overallRating || 0), 0);
    const avgOverall = totalCount > 0 ? Math.round((overallSum / totalCount) * 10) / 10 : 0;

    return res.status(200).json({
      success: true,
      data: fullResponses,
      hospital: hospitalDetails,
      departments: hospitalDepartments,
      summary: {
        totalResponses: totalCount,
        recommendRate: recommendRate,
        averageRating: avgOverall,
        todayResponses: todayCount
      }
    });

  } catch (error) {
    console.error('Error in get-responses API:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to load feedback responses. Please try again.'
    });
  }
}

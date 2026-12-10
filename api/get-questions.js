import { query } from './_lib/db.js';
import { applyCorsHeaders } from './_lib/auth.js';
import { resolveHospitalIdFromDb } from './_lib/request.js';

export default async function handler(req, res) {
  const cors = applyCorsHeaders(req, res, {
    methods: 'GET, POST, OPTIONS',
    headers: 'Content-Type',
    allowCredentials: false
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

    // 1. Fetch hospital branding info and feedback form
    const [hospRes, formRes] = await Promise.all([
      query(
        `SELECT hospital_id, hospital_code, slug, name, address1, address2, mobile, email, logo
         FROM hospital
         WHERE hospital_id = $1
         LIMIT 1`,
        [hospitalId]
      ),
      query(
        `SELECT * FROM feedback_form WHERE hospital_id = $1 ORDER BY feedback_form_id ASC LIMIT 1`,
        [hospitalId]
      )
    ]);

    const hRow = hospRes.rows[0] || null;
    const hospitalInfo = hRow
      ? {
          hospitalId: hRow.hospital_id,
          hospitalCode: hRow.hospital_code || '',
          slug: hRow.slug || '',
          hospitalName: hRow.name || '',
          address: [hRow.address1, hRow.address2].filter(Boolean).join(', '),
          contactNumber: hRow.mobile || '',
          email: hRow.email || '',
          logoUrl: hRow.logo || ''
        }
      : null;

    const form = formRes.rows[0] || null;

    // 2. Fetch active rating questions linked to this form
    let qRes = null;
    if (form) {
      qRes = await query(
        `SELECT q.question_id as id, q.question_text_en as label, q.question_text_ta as "tamilLabel", q.rating_grade, ffrq.display_order
         FROM feedback_form_rating_question ffrq
         JOIN rating_question q ON q.question_id = ffrq.question_id
         WHERE ffrq.feedback_form_id = $1 AND ffrq.status = 'Active' AND (q.status = 'Active' OR q.active = 1)
         ORDER BY ffrq.display_order ASC, ffrq.id ASC`,
        [form.feedback_form_id]
      );
    }

    // Fallback to hospital-scoped active questions if none mapped to feedback_form yet
    if (!qRes || qRes.rows.length === 0) {
      qRes = await query(
        `SELECT question_id as id, question_text_en as label, question_text_ta as "tamilLabel", rating_grade, display_order
         FROM rating_question
         WHERE hospital_id = $1
           AND (status = 'Active' OR active = 1)
         ORDER BY display_order ASC NULLS LAST, question_id ASC`,
        [hospitalId]
      );
    }

    const questions = (qRes?.rows || []).map(q => {
      let ratingMode = 'emoji';
      let cardColor = undefined;
      if (q.rating_grade) {
        const parts = q.rating_grade.split('|');
        ratingMode = parts[0] || 'emoji';
        if (parts.length > 1) cardColor = parts[1];
      }
      return {
        id: String(q.id),
        label: (q.label || '').trim(),
        tamilLabel: (q.tamilLabel || '').trim(),
        ratingMode,
        cardColor,
        backgroundColor: cardColor
      };
    });

    // 3. Fetch active Yes/No questions for this hospital/form (no fixed count limit)
    let ynRes = null;
    if (form) {
      ynRes = await query(
        `SELECT yq.yesno_question_id as id, yq.question_en as label, yq.question_ta as "tamilLabel", yq.describe_issue_trigger, ffyq.display_order
         FROM feedback_form_yesno_question ffyq
         JOIN yesno_question yq ON yq.yesno_question_id = ffyq.yesno_question_id
         WHERE ffyq.feedback_form_id = $1 AND ffyq.status = 'Active' AND yq.status = 'Active'
         ORDER BY ffyq.display_order ASC, ffyq.id ASC`,
        [form.feedback_form_id]
      );
    }

    if (!ynRes || ynRes.rows.length === 0) {
      ynRes = await query(
        `SELECT yesno_question_id as id, question_en as label, question_ta as "tamilLabel", describe_issue_trigger
         FROM yesno_question
         WHERE hospital_id = $1
           AND status = 'Active'
         ORDER BY yesno_question_id ASC`,
        [hospitalId]
      );
    }

    const yesno = (ynRes?.rows || []).map(y => {
      const trig = (y.describe_issue_trigger || 'no').toLowerCase().trim();
      return {
        id: String(y.id),
        label: (y.label || y.tamilLabel || '').trim(),
        tamilLabel: (y.tamilLabel || y.label || '').trim(),
        describeIssueTrigger: trig,
        describe_issue_trigger: trig
      };
    });

    // 4. Fetch active departments for this hospital
    const deptRes = await query(
      `SELECT department_name FROM department WHERE hospital_id = $1 AND COALESCE(is_active, true) = true ORDER BY department_id ASC`,
      [hospitalId]
    );
    let departments = deptRes.rows.map(r => r.department_name);
    if (departments.length === 0 && form?.departments) {
      try {
        const parsedDepts = typeof form.departments === 'string' ? JSON.parse(form.departments) : form.departments;
        if (Array.isArray(parsedDepts)) departments = parsedDepts;
      } catch (parseErr) {
        console.warn('Invalid form.departments JSON in get-questions:', parseErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      feedback_form_id: form?.feedback_form_id || null,
      data: questions,
      yesno_data: yesno,
      departments,
      hospital: hospitalInfo,
      settings: {
        departments,
        layoutMode: form?.layout_mode === 1 ? '1-column' : '2-column',
        combinePages: !!form?.combine_pages,
        themeColor: form?.theme_color || undefined,
        fontSize: form?.font_size || undefined,
        showPageTitleLabels: form?.show_title_labels !== undefined ? !!form.show_title_labels : true
      }
    });
  } catch (err) {
    console.error('Error in get-questions API:', err);
    return res.status(500).json({
      success: false,
      message: 'Unable to load form questions. Please try again.'
    });
  }
}

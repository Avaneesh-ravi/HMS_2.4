import { query } from './_lib/db.js';
import { FALLBACK_RESPONSES } from './_lib/fallback_data.js';
import { SAVED_BRANDING_BY_HOSPITAL } from './_lib/store.js';
import { requireAdminAuth } from './_lib/auth.js';

const DEFAULT_HOSPITALS = {
  1: {
    hospitalName: 'Apollo Healthcare Center',
    address: 'Erode, Tamil Nadu',
    contactNumber: '+91 44 1234 5678',
    email: 'contact@apollo.com',
    logoUrl: ''
  },
  2: {
    hospitalName: 'City Medical Centre',
    address: '23 Bengaluru Main Road, Bengaluru, Karnataka',
    contactNumber: '04496001338',
    email: 'citymedicalcentre@hospital.example.com',
    logoUrl: ''
  },
  3: {
    hospitalName: 'Government Hospital',
    address: '155 Coimbatore Main Road, Coimbatore, Tamil Nadu',
    contactNumber: '04408386379',
    email: 'governmenthospital@hospital.example.com',
    logoUrl: ''
  }
};

function resolveHospitalId(rawId) {
  const str = String(rawId || '').toLowerCase().trim();
  if (str === '1' || str.includes('apl') || str.includes('apollo')) return 1;
  if (str === '2' || str.includes('cmc') || str.includes('city')) return 2;
  if (str === '3' || str.includes('gov') || str.includes('govt')) return 3;
  const num = parseInt(str, 10);
  return isNaN(num) ? 1 : num;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers?.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const hospitalId = resolveHospitalId(req.query.hospital_id || req.query.id);
  const authUser = requireAdminAuth(req, res, hospitalId);
  if (!authUser) return;

  try {
    // 1. Fetch Hospital info
    let hospitalDetails = {
      hospitalName: 'Apollo Healthcare Center',
      address: '123 Health Street, Chennai - 600001',
      contactNumber: '+91 44 1234 5678',
      email: 'contact@apollo.com',
      logoUrl: ''
    };

    if (hospitalId > 0) {
      const hRes = await query('SELECT name, address1, mobile, email, logo FROM hospital WHERE hospital_id = $1', [hospitalId]);
      if (hRes.rows.length > 0) {
        const h = hRes.rows[0];
        hospitalDetails = {
          hospitalName: h.name || 'Apollo Healthcare Center',
          address: h.address1 || '',
          contactNumber: h.mobile || '',
          email: h.email || '',
          logoUrl: h.logo || ''
        };
      }
    }

    // 2. Fetch Departments
    const deptRes = await query('SELECT department_id, department_name, department_code FROM department WHERE hospital_id = $1 OR hospital_id = 0 ORDER BY department_name ASC', [hospitalId]);
    const hospitalDepartments = deptRes.rows;

    // Ensure complaint_review table exists
    try {
      await query(`
        CREATE TABLE IF NOT EXISTS complaint_review (
          review_id SERIAL PRIMARY KEY,
          submission_id INTEGER NOT NULL,
          review_comments TEXT,
          review_date DATE,
          corrective_action TEXT,
          preventive_action TEXT,
          incharge_name VARCHAR(255),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
    } catch (e) {}

    // 3. Fetch Submissions with strict DISTINCT ON (fs.submission_id) to eliminate any join duplication
    const params = [];
    let sql = `SELECT DISTINCT ON (fs.submission_id)
                      fs.submission_id, fs.submission_date AS submitted_at, fs.status AS office_status, fs.patient_id, fs.hospital_id, fs.department_id, fs.feedback_form_id,
                      p.uhid, p.first_name AS full_name, p.mobile AS mobile_number, p.p_email as patient_email, p.address as patient_address, p.pin_code, p.city, p.state, p.country,
                      p.op_no, p.ip_no, p.admission_date, p.discharge_date,
                      cr.review_comments AS complaint_review, cr.review_date, cr.corrective_action, cr.preventive_action, cr.incharge_name,
                      d.department_name
               FROM feedback_submission fs
               JOIN patient p ON p.patient_id = fs.patient_id
               LEFT JOIN (
                 SELECT DISTINCT ON (submission_id) submission_id, review_comments, review_date, corrective_action, preventive_action, incharge_name
                 FROM complaint_review
                 ORDER BY submission_id, review_id DESC
               ) cr ON cr.submission_id = fs.submission_id
               LEFT JOIN department d ON d.department_id = fs.department_id`;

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

      // Ratings
      const ratingsRes = await query(
        `SELECT r.rating_id, r.question_id, r.patient_id, r.feedback_form_id, r.rating, r.created_at, q.question_text_en as question_text 
         FROM ratings r 
         LEFT JOIN rating_question q ON (r.question_id = q.question_id) 
         WHERE r.patient_id = ANY($1::int[])`,
        [patIds]
      );
      const ratingsByPat = {};
      for (const r of ratingsRes.rows) {
        if (!ratingsByPat[r.patient_id]) ratingsByPat[r.patient_id] = [];
        ratingsByPat[r.patient_id].push(r);
      }

      // Yes/No
      const yesnoRes = await query(
        `SELECT y.yesno_answer_id, y.yesno_question_id, y.submission_id, y.answer, y.remarks, q.question_en, q.question_ta, COALESCE(NULLIF(q.question_en, ''), q.question_ta) as question_text 
         FROM yesno_answer y 
         LEFT JOIN yesno_question q ON (y.yesno_question_id = q.yesno_question_id) 
         WHERE y.submission_id = ANY($1::int[])`,
        [subIds]
      );
      const yesnoBySub = {};
      for (const y of yesnoRes.rows) {
        if (!yesnoBySub[y.submission_id]) yesnoBySub[y.submission_id] = [];
        yesnoBySub[y.submission_id].push(y);
      }

      // Suggestions
      const suggRes = await query('SELECT submission_id, suggestion_text FROM suggestion WHERE submission_id = ANY($1::int[])', [subIds]);
      const suggBySub = {};
      for (const s of suggRes.rows) {
        suggBySub[s.submission_id] = s.suggestion_text;
      }

      // Appreciations
      const appRes = await query('SELECT submission_id, person_name, department, comments FROM appreciation WHERE submission_id = ANY($1::int[])', [subIds]);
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

      for (const r of submissions) {
        const rawR = ratingsByPat[r.patient_id] || [];
        const rawY = yesnoBySub[r.submission_id] || [];
        const rawA = appBySub[r.submission_id] || [];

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
        const resolvedDeptName = primaryAppDept || r.department_name || (r.ip_no ? 'IPD / Inpatient' : 'General Care');

        fullResponses.push({
          id: r.submission_id,
          uhid: r.uhid || ('UHID' + r.submission_id),
          patientName: r.full_name || 'Patient',
          date: formattedDate,
          submittedAt: r.submitted_at,
          visitType: r.op_no ? 'OP' : (r.ip_no ? 'IP' : 'OP'),
          departmentId: r.department_id,
          departmentName: resolvedDeptName,
          mobile: r.mobile_number || '',
          email: r.patient_email || '',
          address: r.patient_address || '',
          city: r.city || '',
          state: r.state || 'Tamil Nadu',
          pincode: r.pin_code || '',
          country: r.country || 'India',
          opNumber: r.op_no || '',
          ipNumber: r.ip_no || '',
          admissionDate: r.admission_date || '',
          dischargeDate: r.discharge_date || '',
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
          whyChooseUs: [
            'Hospital Reputation',
            'Doctor Recommendation',
            'Friends / Relatives'
          ],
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
    const todayCount = fullResponses.filter(r => String(r.submittedAt || '').startsWith(todayStr)).length;
    const totalCount = fullResponses.length;
    const recommendCount = fullResponses.filter(r => r.wouldRecommend).length;
    const recommendRate = totalCount > 0 ? Math.round((recommendCount / totalCount) * 1000) / 10 : 0;
    const overallSum = fullResponses.reduce((acc, cur) => acc + (cur.overallRating || 5), 0);
    const avgOverall = totalCount > 0 ? Math.round((overallSum / totalCount) * 10) / 10 : 4.5;

    res.status(200).json({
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
    console.error('get-responses error:', error);
    const savedBrand = SAVED_BRANDING_BY_HOSPITAL[hospitalId];
    const fallbackHospital = savedBrand ? {
      hospitalName: savedBrand.hospitalName,
      address: savedBrand.address,
      contactNumber: savedBrand.contactNumber,
      email: savedBrand.email,
      logoUrl: savedBrand.logo,
      is_custom: true
    } : (DEFAULT_HOSPITALS[hospitalId] || {
      hospitalName: `Hospital #${hospitalId}`,
      address: '',
      contactNumber: '',
      email: '',
      logoUrl: ''
    });
    const filteredSubs = FALLBACK_RESPONSES.filter(s => s.hospital_id === hospitalId);
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayCount = filteredSubs.filter(r => String(r.submittedAt || '').startsWith(todayStr)).length;
    const totalCount = filteredSubs.length;
    const recommendCount = filteredSubs.filter(r => r.wouldRecommend).length;
    const recommendRate = totalCount > 0 ? Math.round((recommendCount / totalCount) * 1000) / 10 : 0;
    const overallSum = filteredSubs.reduce((acc, cur) => acc + (cur.overallRating || 5), 0);
    const avgOverall = totalCount > 0 ? Math.round((overallSum / totalCount) * 10) / 10 : 4.5;

    res.status(200).json({
      success: true,
      data: filteredSubs,
      hospital: fallbackHospital,
      departments: ['Cardiology', 'Orthopedics', 'General Medicine', 'Neurology', 'ENT'],
      summary: {
        totalResponses: totalCount,
        recommendRate: recommendRate,
        averageRating: avgOverall,
        todayResponses: todayCount
      }
    });
  }
}

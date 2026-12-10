import { query } from './_lib/db.js';
import { applyCorsHeaders, requireAdminAuth } from './_lib/auth.js';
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

  try {
    const body = await parseRequestBody(req);
    const rawHospitalId = body.hospital_id || req.query?.hospital_id || '';
    const hospitalId = await resolveHospitalIdFromDb(query, rawHospitalId, null);
    if (!hospitalId) {
      return res.status(400).json({
        success: false,
        message: 'Valid hospital identifier is required.'
      });
    }
    const authUser = requireAdminAuth(req, res, hospitalId);
    if (!authUser) return;

    const hospitalName = body.hospitalName || body.name || '';
    const address = body.address || body.address1 || '';
    const contactNumber = body.contactNumber || body.mobile || body.phone || '';
    const email = body.email || '';
    const logo = body.logo || '';
    const brandData = {
      hospital_id: hospitalId,
      hospitalName,
      address,
      contactNumber,
      email,
      logo,
      is_custom: true
    };

    if (logo) {
      await query(
        `UPDATE hospital SET name = $1, address1 = $2, mobile = $3, email = $4, logo = $5 WHERE hospital_id = $6`,
        [hospitalName, address, contactNumber, email, logo, hospitalId]
      );
    } else {
      await query(
        `UPDATE hospital SET name = $1, address1 = $2, mobile = $3, email = $4 WHERE hospital_id = $5`,
        [hospitalName, address, contactNumber, email, hospitalId]
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Branding saved successfully',
      hospital: {
        hospital_id: hospitalId,
        hospitalName,
        address,
        contactNumber,
        email,
        logo
      }
    });
  } catch (error) {
    console.error('Error in save-branding:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to save branding settings. Please try again.'
    });
  }
}

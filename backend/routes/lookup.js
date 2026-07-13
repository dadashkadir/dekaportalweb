const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('plakaNo', validateNumericParam('plakaNo'));

// GET /api/lookup/iller
router.get('/iller', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT plaka_no AS "plakaNo", il_adi AS "ilAdi" FROM iller ORDER BY il_adi'
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Iller lookup error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/lookup/ilceler/:plakaNo
router.get('/ilceler/:plakaNo', async (req, res) => {
  try {
    const { plakaNo } = req.params;
    const result = await db.query(
      `SELECT ilce_id AS "ilceId", ilce_adi AS "ilceAdi", plaka_no AS "plakaNo"
       FROM ilceler
       WHERE plaka_no = $1
       ORDER BY ilce_adi`,
      [plakaNo]
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Ilceler lookup error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/lookup/emlaktipi
router.get('/emlaktipi', async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id AS "emlakTipiId", tip_adi AS "emlakTipiAdi" FROM emlaktipi ORDER BY tip_adi'
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Emlaktipi lookup error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/lookup/danismanlar
router.get('/danismanlar', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id AS "danismanId", ad_soyad AS "adSoyad", rol
       FROM kullanicilar
       WHERE aktif = true
       ORDER BY ad_soyad`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Danismanlar lookup error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
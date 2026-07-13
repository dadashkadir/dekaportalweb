const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// Admin only check middleware
function adminOnly(req, res, next) {
  if (req.user.rol !== 'Yönetici') {
    return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  next();
}

// GET /api/kullanicilar
router.get('/', authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, userkodu AS "userKodu", ad_soyad AS "adSoyad", telefon, rol, aktif,
              olusturma_tarihi AS "olusturmaTarihi"
       FROM kullanicilar
       ORDER BY ad_soyad`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Kullanicilar GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/kullanicilar
router.post('/', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { userKodu, sifre, adSoyad, telefon, rol, aktif } = req.body;

    if (!userKodu || !sifre || !adSoyad || !rol) {
      return res.status(400).json({ error: 'userKodu, sifre, adSoyad ve rol zorunludur.' });
    }

    // Check duplicate userkodu
    const existing = await db.query(
      'SELECT id FROM kullanicilar WHERE userkodu = $1',
      [userKodu]
    );
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Bu kullanıcı kodu zaten kullanılıyor.' });
    }

    const sifreHash = await bcrypt.hash(sifre, 10);
    const result = await db.query(
      `INSERT INTO kullanicilar (userkodu, sifre, ad_soyad, telefon, rol, aktif, olusturma_tarihi)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING id, userkodu AS "userKodu", ad_soyad AS "adSoyad", telefon, rol, aktif, olusturma_tarihi AS "olusturmaTarihi"`,
      [userKodu, sifreHash, adSoyad, telefon || null, rol, aktif !== undefined ? aktif : true]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Kullanicilar POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/kullanicilar/:id
router.put('/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const { userKodu, sifre, adSoyad, telefon, rol, aktif } = req.body;

    const existing = await db.query('SELECT id FROM kullanicilar WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    // Check duplicate userkodu (exclude current user)
    if (userKodu) {
      const dupCheck = await db.query(
        'SELECT id FROM kullanicilar WHERE userkodu = $1 AND id != $2',
        [userKodu, id]
      );
      if (dupCheck.rows.length > 0) {
        return res.status(409).json({ error: 'Bu kullanıcı kodu zaten kullanılıyor.' });
      }
    }

    const fields = [];
    const values = [];
    let idx = 1;

    if (userKodu !== undefined) { fields.push(`userkodu = $${idx++}`); values.push(userKodu); }
    if (sifre !== undefined && sifre !== '') {
      const sifreHash = await bcrypt.hash(sifre, 10);
      fields.push(`sifre = $${idx++}`); values.push(sifreHash);
    }
    if (adSoyad !== undefined) { fields.push(`ad_soyad = $${idx++}`); values.push(adSoyad); }
    if (telefon !== undefined) { fields.push(`telefon = $${idx++}`); values.push(telefon); }
    if (rol !== undefined) { fields.push(`rol = $${idx++}`); values.push(rol); }
    if (aktif !== undefined) { fields.push(`aktif = $${idx++}`); values.push(aktif); }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'Güncellenecek alan bulunamadı.' });
    }

    values.push(id);
    const result = await db.query(
      `UPDATE kullanicilar SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, userkodu AS "userKodu", ad_soyad AS "adSoyad", telefon, rol, aktif, olusturma_tarihi AS "olusturmaTarihi"`,
      values
    );

    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Kullanicilar PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
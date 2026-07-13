const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// GET /api/aramalar  (supports ?q= search)
router.get('/', async (req, res) => {
  try {
    const { q } = req.query;
    const isAdmin = req.user.rol === 'Yönetici';

    let queryText = `
      SELECT id, arayan_adi AS "arayanAdi", telefon,
             arama_sebebi AS "aramaSebebi",
             arama_tarihi AS "aramaTarihi",
             olusturan_kullanici AS "olusturanKullanici",
             upd_user AS "updUser", upd_date AS "updDate"
      FROM aramalar
    `;
    const values = [];
    const conditions = [];

    if (q && q.trim() !== '') {
      const paramIdx = values.length + 1;
      conditions.push(`(arayan_adi ILIKE $${paramIdx} OR telefon ILIKE $${paramIdx} OR arama_sebebi ILIKE $${paramIdx})`);
      values.push(`%${q.trim()}%`);
    }

    if (conditions.length > 0) {
      queryText += ` WHERE ${conditions.join(' AND ')}`;
    }

    queryText += ' ORDER BY arama_tarihi DESC';

    const result = await db.query(queryText, values);
    return res.json(result.rows);
  } catch (err) {
    console.error('Aramalar GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/aramalar/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT id, arayan_adi AS "arayanAdi", telefon,
              arama_sebebi AS "aramaSebebi",
              arama_tarihi AS "aramaTarihi",
              olusturan_kullanici AS "olusturanKullanici",
              upd_user AS "updUser", upd_date AS "updDate"
       FROM aramalar
       WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Arama kaydı bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Aramalar GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/aramalar
router.post('/', async (req, res) => {
  try {
    const { arayanAdi, telefon, aramaSebebi, aramaTarihi } = req.body;

    if (!arayanAdi) {
      return res.status(400).json({ error: 'Arayan adı zorunludur.' });
    }

    const result = await db.query(
      `INSERT INTO aramalar (arayan_adi, telefon, arama_sebebi, arama_tarihi, olusturan_kullanici, upd_user, upd_date)
       VALUES ($1, $2, $3, $4, $5, $5, NOW())
       RETURNING id, arayan_adi AS "arayanAdi", telefon,
                 arama_sebebi AS "aramaSebebi",
                 arama_tarihi AS "aramaTarihi",
                 olusturan_kullanici AS "olusturanKullanici",
                 upd_user AS "updUser", upd_date AS "updDate"`,
      [
        arayanAdi, telefon || null, aramaSebebi || null,
        aramaTarihi || new Date().toISOString(), req.user.adSoyad
      ]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Aramalar POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/aramalar/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await db.query('SELECT id FROM aramalar WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Arama kaydı bulunamadı.' });
    }

    const { arayanAdi, telefon, aramaSebebi, aramaTarihi } = req.body;

    const fields = [];
    const values = [];
    let idx = 1;

    if (arayanAdi !== undefined) { fields.push(`arayan_adi = $${idx++}`); values.push(arayanAdi); }
    if (telefon !== undefined) { fields.push(`telefon = $${idx++}`); values.push(telefon); }
    if (aramaSebebi !== undefined) { fields.push(`arama_sebebi = $${idx++}`); values.push(aramaSebebi); }
    if (aramaTarihi !== undefined) { fields.push(`arama_tarihi = $${idx++}`); values.push(aramaTarihi); }

    fields.push(`upd_user = $${idx++}`); values.push(req.user.adSoyad);
    fields.push(`upd_date = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    const result = await db.query(
      `UPDATE aramalar SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, arayan_adi AS "arayanAdi", telefon,
                 arama_sebebi AS "aramaSebebi",
                 arama_tarihi AS "aramaTarihi",
                 olusturan_kullanici AS "olusturanKullanici",
                 upd_user AS "updUser", upd_date AS "updDate"`,
      values
    );

    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Aramalar PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/aramalar/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT olusturan_kullanici FROM aramalar WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Arama kaydı bulunamadı.' });
      if (check.rows[0].olusturan_kullanici !== req.user.adSoyad) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    const result = await db.query('DELETE FROM aramalar WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Arama kaydı bulunamadı.' });
    }
    return res.json({ message: 'Arama kaydı silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Aramalar DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
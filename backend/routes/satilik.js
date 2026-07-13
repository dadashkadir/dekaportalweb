const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { isValidTcKimlikNo } = require('../utils/validation');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

const SELECT_COLS = `
  s.id, s.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
  s.plaka_no AS "plakaNo", il.il_adi AS "ilAdi",
  s.ilce_id AS "ilceId", ilc.ilce_adi AS "ilceAdi",
  s.mevki, s.ada_no AS "adaNo", s.parsel_no AS "parselNo",
  s.daire_no AS "daireNo", s.nevi, s.adres,
  s.satici_adi AS "saticiAdi", s.satici_tc AS "saticiTc",
  s.alici_adi AS "aliciAdi", s.alici_tc AS "aliciTc",
  s.komisyoncu_adi AS "komisyoncuAdi",
  s.vergi_dairesi AS "vergiDairesi", s.vergi_no AS "vergiNo",
  s.anapara, s.pesinat, s.dbkredi, s.kapora, s.kalan,
  s.taksit_sayisi AS "taksitSayisi",
  s.taksit_tutari AS "taksitTutari",
  s.taksit_baslangic_tarihi AS "taksitBaslangicTarihi",
  s.kayit_tarihi AS "kayitTarihi",
  s.kayit_kullanici AS "kayitKullanici",
  s.upd_user AS "updUser",
  s.upd_date AS "updDate"
`;

// GET /api/satilik
router.get('/', async (req, res) => {
  try {
    const isAdmin = req.user.rol === 'Yönetici';
    const whereClause = isAdmin ? '' : `WHERE (s.kayit_kullanici = $1 OR s.kayit_kullanici = $2)`;
    const values = isAdmin ? [] : [req.user.userKodu, req.user.adSoyad];

    const result = await db.query(
      `SELECT ${SELECT_COLS}
       FROM satilik s
       LEFT JOIN emlaktipi e ON s.emlaktipiid = e.id
       LEFT JOIN iller il ON s.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON s.ilce_id = ilc.ilce_id
       ${whereClause}
       ORDER BY s.kayit_tarihi DESC`,
      values
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Satilik GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/satilik/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM satilik WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT ${SELECT_COLS}
       FROM satilik s
       LEFT JOIN emlaktipi e ON s.emlaktipiid = e.id
       LEFT JOIN iller il ON s.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON s.ilce_id = ilc.ilce_id
       WHERE s.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Satilik GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/satilik
router.post('/', async (req, res) => {
  try {
    const {
      emlakTipiId, plakaNo, ilceId, mevki, adaNo, parselNo,
      daireNo, nevi, adres, saticiAdi, saticiTc, aliciAdi, aliciTc,
      komisyoncuAdi, vergiDairesi, vergiNo, anapara, pesinat,
      dbkredi, kapora, kalan, taksitSayisi, taksitTutari, taksitBaslangicTarihi
    } = req.body;

    if (!isValidTcKimlikNo(saticiTc) || !isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const result = await db.query(
      `INSERT INTO satilik
         (emlaktipiid, plaka_no, ilce_id, mevki, ada_no, parsel_no,
          daire_no, nevi, adres, satici_adi, satici_tc, alici_adi, alici_tc,
          komisyoncu_adi, vergi_dairesi, vergi_no, anapara, pesinat,
          dbkredi, kapora, kalan, taksit_sayisi, taksit_tutari, taksit_baslangic_tarihi,
          kayit_tarihi, kayit_kullanici)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,NOW(),$25)
       RETURNING id`,
      [
        emlakTipiId || null, plakaNo || null, ilceId || null, mevki || null,
        adaNo || null, parselNo || null, daireNo || null, nevi || null,
        adres || null, saticiAdi || null, saticiTc || null, aliciAdi || null,
        aliciTc || null, komisyoncuAdi || null, vergiDairesi || null, vergiNo || null,
        anapara || null, pesinat || null, dbkredi || null, kapora || null,
        kalan || null, taksitSayisi || null, taksitTutari || null,
        taksitBaslangicTarihi || null, req.user.adSoyad
      ]
    );

    const newId = result.rows[0].id;
    const newRecord = await db.query(
      `SELECT ${SELECT_COLS}
       FROM satilik s
       LEFT JOIN emlaktipi e ON s.emlaktipiid = e.id
       LEFT JOIN iller il ON s.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON s.ilce_id = ilc.ilce_id
       WHERE s.id = $1`,
      [newId]
    );

    return res.status(201).json(newRecord.rows[0]);
  } catch (err) {
    console.error('Satilik POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/satilik/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    const existing = await db.query('SELECT id, kayit_kullanici FROM satilik WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
    }
    if (!isAdmin) {
      const owner = existing.rows[0].kayit_kullanici;
      if (owner !== req.user.adSoyad && owner !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kaydı güncelleme yetkiniz yok.' });
      }
    }

    const {
      emlakTipiId, plakaNo, ilceId, mevki, adaNo, parselNo,
      daireNo, nevi, adres, saticiAdi, saticiTc, aliciAdi, aliciTc,
      komisyoncuAdi, vergiDairesi, vergiNo, anapara, pesinat,
      dbkredi, kapora, kalan, taksitSayisi, taksitTutari, taksitBaslangicTarihi
    } = req.body;

    if (!isValidTcKimlikNo(saticiTc) || !isValidTcKimlikNo(aliciTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (col, val) => {
      if (val !== undefined) { fields.push(`${col} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('emlaktipiid', emlakTipiId);
    addField('plaka_no', plakaNo);
    addField('ilce_id', ilceId);
    addField('mevki', mevki);
    addField('ada_no', adaNo);
    addField('parsel_no', parselNo);
    addField('daire_no', daireNo);
    addField('nevi', nevi);
    addField('adres', adres);
    addField('satici_adi', saticiAdi);
    addField('satici_tc', saticiTc);
    addField('alici_adi', aliciAdi);
    addField('alici_tc', aliciTc);
    addField('komisyoncu_adi', komisyoncuAdi);
    addField('vergi_dairesi', vergiDairesi);
    addField('vergi_no', vergiNo);
    addField('anapara', anapara);
    addField('pesinat', pesinat);
    addField('dbkredi', dbkredi);
    addField('kapora', kapora);
    addField('kalan', kalan);
    addField('taksit_sayisi', taksitSayisi);
    addField('taksit_tutari', taksitTutari);
    addField('taksit_baslangic_tarihi', taksitBaslangicTarihi);

    fields.push(`upd_user = $${idx++}`); values.push(req.user.adSoyad);
    fields.push(`upd_date = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    await db.query(
      `UPDATE satilik SET ${fields.join(', ')} WHERE id = $${idx}`,
      values
    );

    const updatedRecord = await db.query(
      `SELECT ${SELECT_COLS}
       FROM satilik s
       LEFT JOIN emlaktipi e ON s.emlaktipiid = e.id
       LEFT JOIN iller il ON s.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON s.ilce_id = ilc.ilce_id
       WHERE s.id = $1`,
      [id]
    );

    return res.json(updatedRecord.rows[0]);
  } catch (err) {
    console.error('Satilik PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/satilik/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT kayit_kullanici FROM satilik WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
      if (check.rows[0].kayit_kullanici !== req.user.adSoyad && check.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    const result = await db.query('DELETE FROM satilik WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Satılık kayıt bulunamadı.' });
    }
    return res.json({ message: 'Satılık kayıt silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Satilik DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');
const { isValidTcKimlikNo } = require('../utils/validation');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// GET /api/kiralik
router.get('/', async (req, res) => {
  try {
    const isAdmin = req.user.rol === 'Yönetici';
    const whereClause = isAdmin ? '' : `WHERE (k.kayit_kullanici = $1 OR k.kayit_kullanici = $2)`;
    const values = isAdmin ? [] : [req.user.userKodu, req.user.adSoyad];

    const result = await db.query(
      `SELECT k.id, k.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              k.plaka_no AS "plakaNo", il.il_adi AS "ilAdi",
              k.ilce_id AS "ilceId", ilc.ilce_adi AS "ilceAdi",
              k.adres, k.kiraya_veren AS "kirayaVeren",
              k.kiraya_veren_tc AS "kirayaVerenTc",
              k.kiraya_veren_tel AS "kirayaVerenTel",
              k.kiralayan_adi AS "kiralayanAdi",
              k.kiralayan_tc AS "kiralayanTc",
              k.kiralayan_tel AS "kiralayanTel",
              k.yillik_tutar AS "yillikTutar",
              k.aylik_tutar AS "aylikTutar",
              k.odeme_sekli AS "odemeSekli",
              k.iban_no AS "ibanNo",
              k.kira_tarihi AS "kiraTarihi",
              k.kira_bitis_tarihi AS "kiraBitisTarihi",
              k.kiralik_durum AS "kiralikDurum",
              k.kira_amac AS "kiraAmac",
              k.kira_demirbas AS "kiraDemirbas",
              k.kayit_tarihi AS "kayitTarihi",
              k.kayit_kullanici AS "kayitKullanici",
              k.upd_user AS "updUser",
              k.upd_date AS "updDate",
              k.kira_sure AS "kiraSure"
       FROM kiralik k
       LEFT JOIN emlaktipi e ON k.emlaktipiid = e.id
       LEFT JOIN iller il ON k.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON k.ilce_id = ilc.ilce_id
       ${whereClause}
       ORDER BY k.kayit_tarihi DESC`,
      values
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Kiralik GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/kiralik/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM kiralik WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
      if (ownerCheck.rows[0].kayit_kullanici !== req.user.adSoyad && ownerCheck.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kayda erişim yetkiniz yok.' });
      }
    }

    const result = await db.query(
      `SELECT k.id, k.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              k.plaka_no AS "plakaNo", il.il_adi AS "ilAdi",
              k.ilce_id AS "ilceId", ilc.ilce_adi AS "ilceAdi",
              k.adres, k.kiraya_veren AS "kirayaVeren",
              k.kiraya_veren_tc AS "kirayaVerenTc",
              k.kiraya_veren_tel AS "kirayaVerenTel",
              k.kiralayan_adi AS "kiralayanAdi",
              k.kiralayan_tc AS "kiralayanTc",
              k.kiralayan_tel AS "kiralayanTel",
              k.yillik_tutar AS "yillikTutar",
              k.aylik_tutar AS "aylikTutar",
              k.odeme_sekli AS "odemeSekli",
              k.iban_no AS "ibanNo",
              k.kira_tarihi AS "kiraTarihi",
              k.kira_bitis_tarihi AS "kiraBitisTarihi",
              k.kiralik_durum AS "kiralikDurum",
              k.kira_amac AS "kiraAmac",
              k.kira_demirbas AS "kiraDemirbas",
              k.kayit_tarihi AS "kayitTarihi",
              k.kayit_kullanici AS "kayitKullanici",
              k.upd_user AS "updUser",
              k.upd_date AS "updDate",
              k.kira_sure AS "kiraSure"
       FROM kiralik k
       LEFT JOIN emlaktipi e ON k.emlaktipiid = e.id
       LEFT JOIN iller il ON k.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON k.ilce_id = ilc.ilce_id
       WHERE k.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Kiralik GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/kiralik
router.post('/', async (req, res) => {
  try {
    const {
      emlakTipiId, plakaNo, ilceId, adres,
      kirayaVeren, kirayaVerenTc, kirayaVerenTel,
      kiralayanAdi, kiralayanTc, kiralayanTel,
      yillikTutar, aylikTutar, odemeSekli, ibanNo,
      kiraTarihi, kiraBitisTarihi, kiralikDurum,
      kiraAmac, kiraDemirbas, kiraSure
    } = req.body;

    if (!isValidTcKimlikNo(kirayaVerenTc) || !isValidTcKimlikNo(kiralayanTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const result = await db.query(
      `INSERT INTO kiralik
         (emlaktipiid, plaka_no, ilce_id, adres,
          kiraya_veren, kiraya_veren_tc, kiraya_veren_tel,
          kiralayan_adi, kiralayan_tc, kiralayan_tel,
          yillik_tutar, aylik_tutar, odeme_sekli, iban_no,
          kira_tarihi, kira_bitis_tarihi, kiralik_durum,
          kira_amac, kira_demirbas, kayit_tarihi, kayit_kullanici, kira_sure)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,NOW(),$20,$21)
       RETURNING id`,
      [
        emlakTipiId || null, plakaNo || null, ilceId || null, adres || null,
        kirayaVeren || null, kirayaVerenTc || null, kirayaVerenTel || null,
        kiralayanAdi || null, kiralayanTc || null, kiralayanTel || null,
        yillikTutar || null, aylikTutar || null, odemeSekli || null, ibanNo || null,
        kiraTarihi || null, kiraBitisTarihi || null, kiralikDurum || null,
        kiraAmac || null, kiraDemirbas || null,
        req.user.adSoyad, kiraSure || null
      ]
    );

    const newId = result.rows[0].id;
    const newRecord = await db.query(
      `SELECT k.id, k.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              k.plaka_no AS "plakaNo", il.il_adi AS "ilAdi",
              k.ilce_id AS "ilceId", ilc.ilce_adi AS "ilceAdi",
              k.adres, k.kiraya_veren AS "kirayaVeren",
              k.kiraya_veren_tc AS "kirayaVerenTc",
              k.kiraya_veren_tel AS "kirayaVerenTel",
              k.kiralayan_adi AS "kiralayanAdi",
              k.kiralayan_tc AS "kiralayanTc",
              k.kiralayan_tel AS "kiralayanTel",
              k.yillik_tutar AS "yillikTutar",
              k.aylik_tutar AS "aylikTutar",
              k.odeme_sekli AS "odemeSekli",
              k.iban_no AS "ibanNo",
              k.kira_tarihi AS "kiraTarihi",
              k.kira_bitis_tarihi AS "kiraBitisTarihi",
              k.kiralik_durum AS "kiralikDurum",
              k.kira_amac AS "kiraAmac",
              k.kira_demirbas AS "kiraDemirbas",
              k.kayit_tarihi AS "kayitTarihi",
              k.kayit_kullanici AS "kayitKullanici",
              k.upd_user AS "updUser",
              k.upd_date AS "updDate",
              k.kira_sure AS "kiraSure"
       FROM kiralik k
       LEFT JOIN emlaktipi e ON k.emlaktipiid = e.id
       LEFT JOIN iller il ON k.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON k.ilce_id = ilc.ilce_id
       WHERE k.id = $1`,
      [newId]
    );

    return res.status(201).json(newRecord.rows[0]);
  } catch (err) {
    console.error('Kiralik POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/kiralik/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    const existing = await db.query('SELECT id, kayit_kullanici FROM kiralik WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
    }
    if (!isAdmin) {
      const owner = existing.rows[0].kayit_kullanici;
      if (owner !== req.user.adSoyad && owner !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kaydı güncelleme yetkiniz yok.' });
      }
    }

    const {
      emlakTipiId, plakaNo, ilceId, adres,
      kirayaVeren, kirayaVerenTc, kirayaVerenTel,
      kiralayanAdi, kiralayanTc, kiralayanTel,
      yillikTutar, aylikTutar, odemeSekli, ibanNo,
      kiraTarihi, kiraBitisTarihi, kiralikDurum,
      kiraAmac, kiraDemirbas, kiraSure
    } = req.body;

    if (!isValidTcKimlikNo(kirayaVerenTc) || !isValidTcKimlikNo(kiralayanTc)) {
      return res.status(400).json({ error: 'Geçersiz T.C. Kimlik No.' });
    }

    const fields = [];
    const values = [];
    let idx = 1;

    const addField = (colName, val) => {
      if (val !== undefined) { fields.push(`${colName} = $${idx++}`); values.push(val === '' ? null : val); }
    };

    addField('emlaktipiid', emlakTipiId);
    addField('plaka_no', plakaNo);
    addField('ilce_id', ilceId);
    addField('adres', adres);
    addField('kiraya_veren', kirayaVeren);
    addField('kiraya_veren_tc', kirayaVerenTc);
    addField('kiraya_veren_tel', kirayaVerenTel);
    addField('kiralayan_adi', kiralayanAdi);
    addField('kiralayan_tc', kiralayanTc);
    addField('kiralayan_tel', kiralayanTel);
    addField('yillik_tutar', yillikTutar);
    addField('aylik_tutar', aylikTutar);
    addField('odeme_sekli', odemeSekli);
    addField('iban_no', ibanNo);
    addField('kira_tarihi', kiraTarihi);
    addField('kira_bitis_tarihi', kiraBitisTarihi);
    addField('kiralik_durum', kiralikDurum);
    addField('kira_amac', kiraAmac);
    addField('kira_demirbas', kiraDemirbas);
    addField('kira_sure', kiraSure);

    fields.push(`upd_user = $${idx++}`); values.push(req.user.adSoyad);
    fields.push(`upd_date = $${idx++}`); values.push(new Date().toISOString());

    values.push(id);
    await db.query(
      `UPDATE kiralik SET ${fields.join(', ')} WHERE id = $${idx}`,
      values
    );

    const updatedRecord = await db.query(
      `SELECT k.id, k.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              k.plaka_no AS "plakaNo", il.il_adi AS "ilAdi",
              k.ilce_id AS "ilceId", ilc.ilce_adi AS "ilceAdi",
              k.adres, k.kiraya_veren AS "kirayaVeren",
              k.kiraya_veren_tc AS "kirayaVerenTc",
              k.kiraya_veren_tel AS "kirayaVerenTel",
              k.kiralayan_adi AS "kiralayanAdi",
              k.kiralayan_tc AS "kiralayanTc",
              k.kiralayan_tel AS "kiralayanTel",
              k.yillik_tutar AS "yillikTutar",
              k.aylik_tutar AS "aylikTutar",
              k.odeme_sekli AS "odemeSekli",
              k.iban_no AS "ibanNo",
              k.kira_tarihi AS "kiraTarihi",
              k.kira_bitis_tarihi AS "kiraBitisTarihi",
              k.kiralik_durum AS "kiralikDurum",
              k.kira_amac AS "kiraAmac",
              k.kira_demirbas AS "kiraDemirbas",
              k.kayit_tarihi AS "kayitTarihi",
              k.kayit_kullanici AS "kayitKullanici",
              k.upd_user AS "updUser",
              k.upd_date AS "updDate",
              k.kira_sure AS "kiraSure"
       FROM kiralik k
       LEFT JOIN emlaktipi e ON k.emlaktipiid = e.id
       LEFT JOIN iller il ON k.plaka_no = il.plaka_no
       LEFT JOIN ilceler ilc ON k.ilce_id = ilc.ilce_id
       WHERE k.id = $1`,
      [id]
    );

    return res.json(updatedRecord.rows[0]);
  } catch (err) {
    console.error('Kiralik PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/kiralik/:id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const check = await db.query('SELECT kayit_kullanici FROM kiralik WHERE id = $1', [id]);
      if (check.rows.length === 0) return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
      if (check.rows[0].kayit_kullanici !== req.user.adSoyad && check.rows[0].kayit_kullanici !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu kaydı silme yetkiniz yok.' });
      }
    }

    const result = await db.query('DELETE FROM kiralik WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Kiralık kayıt bulunamadı.' });
    }
    return res.json({ message: 'Kiralık kayıt silindi.', id: result.rows[0].id });
  } catch (err) {
    console.error('Kiralik DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
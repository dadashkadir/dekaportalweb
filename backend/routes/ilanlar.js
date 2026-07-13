const express = require('express');
const router = express.Router();
const db = require('../db');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

const { validateNumericParam } = require('../middleware/validateId');
router.param('id', validateNumericParam('id'));

// GET /api/ilanlar
router.get('/', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT i.id, i.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              i.ilanadi AS "ilanAdi", i.sahibindenilanno AS "sahibindenIlanNo",
              i.brutmkare AS "brutMkare", i.netmkare AS "netMkare",
              i.odasayisi AS "odaSayisi", i.binayasi AS "binaYasi",
              i.kat, i.fiyat, i.kayit_tarihi AS "kayitTarihi",
              i.kayit_kullanici AS "kayitKullanici", i.aktif, i.durum
       FROM ilanlar i
       LEFT JOIN emlaktipi e ON i.emlaktipiid = e.id
       WHERE i.aktif = true
       ORDER BY i.kayit_tarihi DESC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Ilanlar GET error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// GET /api/ilanlar/:id
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query(
      `SELECT i.id, i.emlaktipiid AS "emlakTipiId", e.tip_adi AS "emlakTipiAdi",
              i.ilanadi AS "ilanAdi", i.sahibindenilanno AS "sahibindenIlanNo",
              i.brutmkare AS "brutMkare", i.netmkare AS "netMkare",
              i.odasayisi AS "odaSayisi", i.binayasi AS "binaYasi",
              i.kat, i.fiyat, i.kayit_tarihi AS "kayitTarihi",
              i.kayit_kullanici AS "kayitKullanici", i.aktif, i.durum
       FROM ilanlar i
       LEFT JOIN emlaktipi e ON i.emlaktipiid = e.id
       WHERE i.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'İlan bulunamadı.' });
    }
    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Ilanlar GET/:id error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// POST /api/ilanlar
router.post('/', async (req, res) => {
  try {
    const {
      emlakTipiId, ilanAdi, sahibindenIlanNo, brutMkare, netMkare,
      odaSayisi, binaYasi, kat, fiyat, durum
    } = req.body;

    const result = await db.query(
      `INSERT INTO ilanlar
         (emlaktipiid, ilanadi, sahibindenilanno, brutmkare, netmkare, odasayisi, binayasi, kat, fiyat, kayit_tarihi, kayit_kullanici, aktif, durum)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, true, $11)
       RETURNING id, emlaktipiid AS "emlakTipiId", ilanadi AS "ilanAdi",
                 sahibindenilanno AS "sahibindenIlanNo", brutmkare AS "brutMkare",
                 netmkare AS "netMkare", odasayisi AS "odaSayisi", binayasi AS "binaYasi",
                 kat, fiyat, kayit_tarihi AS "kayitTarihi", kayit_kullanici AS "kayitKullanici",
                 aktif, durum`,
      [
        emlakTipiId || null, ilanAdi || null, sahibindenIlanNo || null,
        brutMkare || null, netMkare || null, odaSayisi || null,
        binaYasi || null, kat || null, fiyat || null,
        req.user.adSoyad, durum || null
      ]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Ilanlar POST error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/ilanlar/:id
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      emlakTipiId, ilanAdi, sahibindenIlanNo, brutMkare, netMkare,
      odaSayisi, binaYasi, kat, fiyat, aktif, durum
    } = req.body;

    const existing = await db.query('SELECT id, kayit_kullanici FROM ilanlar WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'İlan bulunamadı.' });
    }
    const isAdmin = req.user.rol === 'Yönetici';
    if (!isAdmin) {
      const owner = existing.rows[0].kayit_kullanici;
      if (owner !== req.user.adSoyad && owner !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu ilanı güncelleme yetkiniz yok.' });
      }
    }

    const fields = [];
    const values = [];
    let idx = 1;

    if (emlakTipiId !== undefined) { fields.push(`emlaktipiid = $${idx++}`); values.push(emlakTipiId); }
    if (ilanAdi !== undefined) { fields.push(`ilanadi = $${idx++}`); values.push(ilanAdi); }
    if (sahibindenIlanNo !== undefined) { fields.push(`sahibindenilanno = $${idx++}`); values.push(sahibindenIlanNo); }
    if (brutMkare !== undefined) { fields.push(`brutmkare = $${idx++}`); values.push(brutMkare); }
    if (netMkare !== undefined) { fields.push(`netmkare = $${idx++}`); values.push(netMkare); }
    if (odaSayisi !== undefined) { fields.push(`odasayisi = $${idx++}`); values.push(odaSayisi); }
    if (binaYasi !== undefined) { fields.push(`binayasi = $${idx++}`); values.push(binaYasi); }
    if (kat !== undefined) { fields.push(`kat = $${idx++}`); values.push(kat); }
    if (fiyat !== undefined) { fields.push(`fiyat = $${idx++}`); values.push(fiyat); }
    if (aktif !== undefined) { fields.push(`aktif = $${idx++}`); values.push(aktif); }
    if (durum !== undefined) { fields.push(`durum = $${idx++}`); values.push(durum); }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'Güncellenecek alan bulunamadı.' });
    }

    values.push(id);
    const result = await db.query(
      `UPDATE ilanlar SET ${fields.join(', ')} WHERE id = $${idx}
       RETURNING id, emlaktipiid AS "emlakTipiId", ilanadi AS "ilanAdi",
                 sahibindenilanno AS "sahibindenIlanNo", brutmkare AS "brutMkare",
                 netmkare AS "netMkare", odasayisi AS "odaSayisi", binayasi AS "binaYasi",
                 kat, fiyat, kayit_tarihi AS "kayitTarihi", kayit_kullanici AS "kayitKullanici",
                 aktif, durum`,
      values
    );

    return res.json(result.rows[0]);
  } catch (err) {
    console.error('Ilanlar PUT error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// DELETE /api/ilanlar/:id  (soft delete - set aktif=false)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const isAdmin = req.user.rol === 'Yönetici';

    if (!isAdmin) {
      const ownerCheck = await db.query('SELECT kayit_kullanici FROM ilanlar WHERE id = $1', [id]);
      if (ownerCheck.rows.length === 0) return res.status(404).json({ error: 'İlan bulunamadı.' });
      const owner = ownerCheck.rows[0].kayit_kullanici;
      if (owner !== req.user.adSoyad && owner !== req.user.userKodu) {
        return res.status(403).json({ error: 'Bu ilanı silme yetkiniz yok.' });
      }
    }

    const result = await db.query(
      'UPDATE ilanlar SET aktif = false WHERE id = $1 RETURNING id',
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'İlan bulunamadı.' });
    }
    return res.json({ message: 'İlan pasif yapıldı.', id: result.rows[0].id });
  } catch (err) {
    console.error('Ilanlar DELETE error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
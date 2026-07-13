const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../db');
const authMiddleware = require('../middleware/auth');

// bcrypt hash'leri her zaman "$2" ile başlar (ör. $2a$, $2b$, $2y$)
const isBcryptHash = (val) => typeof val === 'string' && /^\$2[aby]\$/.test(val);

// Şifreyi doğrular. Eski (düz metin) kayıtlarla geriye dönük uyumluluk için:
// - Hash ise bcrypt.compare kullanılır.
// - Hash değilse (eski düz metin şifre) doğrudan karşılaştırılır ve
//   doğruysa çağıran kod bu bilgiyi kullanarak şifreyi otomatik hash'e yükseltebilir.
async function verifyPassword(plain, stored) {
  if (isBcryptHash(stored)) {
    return { ok: await bcrypt.compare(plain, stored), needsUpgrade: false };
  }
  return { ok: stored === plain, needsUpgrade: true };
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { userKodu, userkodu: userkodu2, sifre } = req.body;
    const userkodu = userKodu || userkodu2;

    if (!userkodu || !sifre) {
      return res.status(400).json({ error: 'Kullanıcı kodu ve şifre zorunludur.' });
    }

    const result = await db.query(
      `SELECT id, userkodu, sifre, ad_soyad, telefon, rol, aktif
       FROM kullanicilar
       WHERE LOWER(userkodu) = LOWER($1) AND aktif = true`,
      [userkodu.trim()]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Kullanıcı bulunamadı veya hesap aktif değil.' });
    }

    const user = result.rows[0];

    const { ok, needsUpgrade } = await verifyPassword(sifre, user.sifre);
    if (!ok) {
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
    }

    // Eski düz metin şifreyle başarılı giriş yapıldıysa, sessizce bcrypt hash'e yükselt.
    if (needsUpgrade) {
      try {
        const newHash = await bcrypt.hash(sifre, 10);
        await db.query('UPDATE kullanicilar SET sifre = $1 WHERE id = $2', [newHash, user.id]);
      } catch (upgradeErr) {
        console.error('Şifre otomatik hash yükseltme hatası:', upgradeErr);
        // Yükseltme başarısız olsa bile girişe izin ver, bir sonraki girişte tekrar denenecek.
      }
    }

    const payload = {
      id: user.id,
      userKodu: user.userkodu,
      adSoyad: user.ad_soyad,
      rol: user.rol,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '8h' });

    return res.json({
      token,
      user: {
        id: user.id,
        userKodu: user.userkodu,
        adSoyad: user.ad_soyad,
        telefon: user.telefon,
        rol: user.rol,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

// PUT /api/auth/change-password
router.put('/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    if (!newPassword) {
      return res.status(400).json({ error: 'Yeni şifre zorunludur.' });
    }

    // Verify current password first
    if (currentPassword !== undefined) {
      const check = await db.query(
        'SELECT sifre FROM kullanicilar WHERE id = $1',
        [userId]
      );
      if (check.rows.length === 0) {
        return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
      }
      const { ok } = await verifyPassword(currentPassword, check.rows[0].sifre);
      if (!ok) {
        return res.status(400).json({ error: 'Mevcut şifre hatalı.' });
      }
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await db.query(
      'UPDATE kullanicilar SET sifre = $1 WHERE id = $2',
      [newHash, userId]
    );

    return res.json({ message: 'Şifre başarıyla güncellendi.' });
  } catch (err) {
    console.error('Change password error:', err);
    return res.status(500).json({ error: 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' });
  }
});

module.exports = router;
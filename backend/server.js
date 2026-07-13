require('dotenv').config();
require('express-async-errors');

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const authRoutes = require('./routes/auth');
const lookupRoutes = require('./routes/lookup');
const kullanicilarRoutes = require('./routes/kullanicilar');
const ilanlarRoutes = require('./routes/ilanlar');
const kiralikRoutes = require('./routes/kiralik');
const satilikRoutes = require('./routes/satilik');
const sozlesmeRoutes = require('./routes/sozlesme');
const satisSozlesmeRoutes = require('./routes/satissozlesme');
const sunumlarRoutes = require('./routes/sunumlar');
const aramalarRoutes = require('./routes/aramalar');
const projelerRoutes = require('./routes/projeler');
const projeSatisRoutes = require('./routes/projesatis');

const app = express();

app.set('trust proxy', 1);

// Güvenlik header'ları (X-Frame-Options, X-Content-Type-Options, HSTS vb.)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS: ALLOWED_ORIGINS .env değişkeniyle sınırlandırılabilir (virgülle ayrılmış liste).
// Tanımlı değilse geriye dönük uyumluluk için '*' kullanılır, ancak production'da
// .env'de ALLOWED_ORIGINS=https://dekaportal.dekalife.com şeklinde ayarlanması önerilir.
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim())
  : null;

app.use(cors({
  origin: allowedOrigins && allowedOrigins.length > 0 ? allowedOrigins : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false,
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Genel API rate limiti: her IP için 15 dakikada 300 istek
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin.' },
});

// Login uç noktasına özel, çok daha sıkı bir limit (brute-force koruması):
// her IP için 15 dakikada 10 deneme
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Çok fazla giriş denemesi yapıldı. Lütfen 15 dakika sonra tekrar deneyin.' },
  skipSuccessfulRequests: true,
});

app.use('/api/', apiLimiter);
app.use('/api/auth/login', loginLimiter);

// GÜVENLİK NOTU: /sozlesmeler ve /sunumlar klasörleri kasıtlı olarak express.static
// ile servis EDİLMİYOR. Bu dosyalarda TC kimlik no, IBAN, tutar gibi kişisel/mali
// veriler bulunuyor. Bunun yerine kimlik doğrulama + sahiplik kontrolü yapan route'lar
// üzerinden servis ediliyorlar:
//   - Kira sözleşmesi:  GET /api/sozlesme/generate-word/:kiralikId, /api/sozlesme/saved-word/:kiralikId
//   - Satış sözleşmesi: GET /api/satissozlesme/generate-word/:satilikId, /api/satissozlesme/saved-word/:satilikId
//   - Proje satış:      GET /api/projesatis/generate-word/:id, /api/projesatis/saved-word/:id
//   - Sunumlar:         GET /api/sunumlar/download/:id
// Logo
app.use('/logo.png', express.static(path.join(__dirname, 'logo.png')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'DekaPortal API çalışıyor.', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/lookup', lookupRoutes);
app.use('/api/kullanicilar', kullanicilarRoutes);
app.use('/api/ilanlar', ilanlarRoutes);
app.use('/api/kiralik', kiralikRoutes);
app.use('/api/satilik', satilikRoutes);
app.use('/api/sozlesme', sozlesmeRoutes);
app.use('/api/satissozlesme', satisSozlesmeRoutes);
app.use('/api/sunumlar', sunumlarRoutes);
app.use('/api/aramalar', aramalarRoutes);
app.use('/api/projeler', projelerRoutes);
app.use('/api/projesatis', projeSatisRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: `Route bulunamadı: ${req.method} ${req.originalUrl}` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  const status = err.status || err.statusCode || 500;
  // 5xx hatalarda istemciye iç detay (SQL, stack, dosya yolu vb.) sızdırma; 4xx'lerde
  // (ör. multer dosya doğrulama hataları) mesaj zaten güvenli ve kullanıcı dostu.
  const message = status >= 500 ? 'Sunucu hatası oluştu. Lütfen tekrar deneyin.' : (err.message || 'İstek hatası.');
  res.status(status).json({ error: message });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`DekaPortal API sunucusu port ${PORT} üzerinde çalışıyor.`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
});

module.exports = app;
// Route parametresi (ör. :id, :kiralikId) sayısal değilse 400 döner.
// Bu olmadan, örn. /api/kiralik/abc gibi bir istek PostgreSQL'den ham bir
// "invalid input syntax for type integer" hatası fırlatmasına ve bunun
// istemciye sızmasına yol açıyordu.
function validateNumericParam(paramName) {
  return (req, res, next, value) => {
    if (!/^\d+$/.test(value)) {
      return res.status(400).json({ error: `Geçersiz ${paramName} parametresi.` });
    }
    next();
  };
}

module.exports = { validateNumericParam };
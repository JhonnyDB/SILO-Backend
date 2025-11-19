const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
  const authHeader = req.headers['authorization']; // Obtener el token del header

  if (!authHeader) {
    return res.status(403).json({ message: 'Token no proporcionado' });
  }

  try {
    const token = authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;

    const decoded = jwt.verify(token, process.env.ENCRIPT_SECRET);

    if (!decoded.id_usuario) {
      return res.status(401).json({ message: 'Token inválido: no contiene id_usuario' });
    }

    req.user = decoded;

    next(); // Continuar al siguiente middleware/controlador
  } catch (err) {
    console.error('Error al verificar el token:', err);
    return res.status(401).json({ message: 'Token inválido o expirado' });
  }
};

module.exports = verifyToken;

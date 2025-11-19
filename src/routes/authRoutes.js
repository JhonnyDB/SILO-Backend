const express = require('express');
const { 
    loginUser, 
    registerUser, 
    updatePassword, 
    login, 
    getUsuariosSincronizados, 
    actualizarUsuario,
    sincronizarUsuarios  // <-- importar la nueva función
} = require('../controllers/authController'); 
const verifyToken = require('../../middlewares/authMiddleware');

const router = express.Router();

router.post('/login', loginUser);
router.post('/register', registerUser); 
router.put('/update', verifyToken, updatePassword); 
router.post('/login_user', login);
router.put('/usuarios/actualizar', actualizarUsuario);
router.post('/usuarios/sincronizar', sincronizarUsuarios);

router.get('/protected-route', verifyToken, (req, res) => {
    res.json({ message: 'Ruta protegida, token verificado!' });
});

router.get('/usuarios/sincronizados', getUsuariosSincronizados);

module.exports = router;

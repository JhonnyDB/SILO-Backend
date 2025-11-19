const express = require('express');
const {
    registrarChoferVehiculo,
    obtenerChoferesVehiculos,
    actualizarChoferVehiculo 
} = require('../controllers/chofer_vehiculo_Controller');

const router = express.Router();

router.post('/registrar', registrarChoferVehiculo);
router.get('/listar', obtenerChoferesVehiculos);  // Aquí agregas la ruta GET para listar
router.put('/actualizar', actualizarChoferVehiculo);

module.exports = router;

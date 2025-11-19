// src/routes/materialOutputRoutes.js
const express = require('express');
const router = express.Router();
const { getAllOutputs, createOutput } = require('../controllers/salidaMaterialController');

// Ruta para obtener todas las salidas de materiales
router.get('/', getAllOutputs);

// Ruta para registrar la salida de materiales
router.post('/', createOutput);

module.exports = router;
